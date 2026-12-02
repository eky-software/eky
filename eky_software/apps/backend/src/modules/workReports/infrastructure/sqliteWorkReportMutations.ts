import { randomUUID } from 'node:crypto';

import type { ActorContext } from '@eky/auth';

import type { DatabaseConnection } from '../../../database/connection/createDatabaseConnection.js';
import {
  isSaveId, WorkReportSaveFailure, workReportSaveRequestBytes,
  type WorkReportMutationStore, type WorkReportSaveInput, type WorkReportSaveReceipt,
  type WorkReportSaveTechnicalCode,
} from '../application/workReportSave.js';
import { assertWorkReportLocalReadAvailable, markWorkReportConnectionUnresolved } from './sqliteWorkReportOriginals.js';
import type { SqliteWorkReportReceiptElapsedClock } from './sqliteWorkReportReceiptElapsedClock.js';
import { findWorkReportReceipt, getWorkReportSavePayload, hashWorkReportSave, insertWorkReportReceipt } from './sqliteWorkReportSaveReceipts.js';
import { planWorkReportSave } from './sqliteWorkReportSaveSections.js';

const auditActions = {
  workingCopy: 'workingCopyChanged',
  officeNotes: 'officeNotesChanged',
  handlingState: 'handlingStateChanged',
} as const;

function assertPermission(actor: ActorContext, access: 'view' | 'manage'): void {
  const permission: string = access === 'view' ? 'viewWorkReports' : 'manageWorkReports';
  if (actor.authenticationMode !== 'local' || !actor.permissions.some(value => value === permission)) {
    throw new WorkReportSaveFailure('WR_FORBIDDEN');
  }
}

function assertCurrent(input: WorkReportSaveInput): void {
  try {
    input.assertCurrent();
  } catch (error) {
    if (error instanceof WorkReportSaveFailure) throw error;
    throw new WorkReportSaveFailure('WR_CONTEXT_CHANGED');
  }
}

export class SqliteWorkReportMutations implements WorkReportMutationStore {
  private readonly now: () => Date;
  private readonly receiptClock: {
    recordCommitTime(): { time: Date; needsProtection: boolean };
    elapsed: SqliteWorkReportReceiptElapsedClock;
  } | undefined;

  constructor(private readonly database: DatabaseConnection, options?: {
    now?: () => Date;
    receiptClock?: SqliteWorkReportMutations['receiptClock'];
  }) {
    this.now = options?.now ?? (() => new Date());
    this.receiptClock = options?.receiptClock;
  }

  assertReport(actor: ActorContext, reportId: string, access: 'view' | 'manage'): void {
    assertPermission(actor, access);
    if (!isSaveId(reportId)) throw new WorkReportSaveFailure('WR_INVALID_REQUEST');
    try {
      assertWorkReportLocalReadAvailable(this.database);
    } catch (error) {
      if (access === 'manage') throw new WorkReportSaveFailure('WR_WRITE_UNAVAILABLE');
      throw error;
    }
    this.requireReport(actor, reportId);
  }

  readReceipt(actor: ActorContext, reportId: string, mutationId: string): WorkReportSaveReceipt | undefined {
    assertPermission(actor, 'view');
    if (!isSaveId(reportId) || !isSaveId(mutationId)) throw new WorkReportSaveFailure('WR_INVALID_REQUEST');
    assertWorkReportLocalReadAvailable(this.database);
    return this.database.transaction(() => {
      this.requireReport(actor, reportId);
      return findWorkReportReceipt(this.database, actor.companyId, reportId, mutationId, actor.actorId)?.receipt;
    }).deferred();
  }

  save(input: WorkReportSaveInput): WorkReportSaveReceipt {
    const { actor, reportId, request, allowNewWrite } = input;
    assertPermission(actor, 'manage');
    if (!isSaveId(reportId) || !isSaveId(request.mutationId)) throw new WorkReportSaveFailure('WR_INVALID_REQUEST');
    assertCurrent(input);
    try {
      assertWorkReportLocalReadAvailable(this.database);
      if (allowNewWrite && this.database.pragma('foreign_keys', { simple: true }) !== 1) throw new Error();
    } catch {
      throw new WorkReportSaveFailure('WR_WRITE_UNAVAILABLE');
    }
    const hash = hashWorkReportSave(input);
    if (Buffer.byteLength(JSON.stringify({
      mutationId: request.mutationId, expectedRevision: request.expectedRevision, ...getWorkReportSavePayload(request),
    }), 'utf8') > workReportSaveRequestBytes[request.section]) throw new WorkReportSaveFailure('WR_REQUEST_TOO_LARGE');

    if (!allowNewWrite) {
      return this.database.transaction(() => {
        this.requireReport(actor, reportId);
        const existing = this.replay(input, hash);
        if (existing === undefined) throw new WorkReportSaveFailure('WR_WRITE_UNAVAILABLE');
        assertCurrent(input);
        return existing;
      }).deferred();
    }

    try {
      this.database.exec('BEGIN IMMEDIATE');
    } catch {
      if (this.database.inTransaction) this.rollbackOrStop();
      throw new WorkReportSaveFailure('WR_WRITE_UNAVAILABLE');
    }

    let receipt: WorkReportSaveReceipt;
    let technicalCode: WorkReportSaveTechnicalCode | undefined;
    let protectedAt: number | undefined;
    try {
      this.requireReport(actor, reportId);
      const existing = this.replay(input, hash);
      if (existing !== undefined) {
        receipt = existing;
      } else {
        const sectionPlan = planWorkReportSave(this.database, actor, reportId, request);
        const commitTime = this.receiptClock?.recordCommitTime();
        const now = (commitTime?.time ?? this.now()).toISOString();
        const key = { reportId, mutationId: request.mutationId, section: request.section };
        assertCurrent(input);
        if (sectionPlan.changed) {
          const revision = randomUUID();
          sectionPlan.write(revision, now);
          technicalCode = 'WR_SAVE_AUDIT_WRITE_FAILED';
          this.insertAudit(input, revision, now);
          receipt = { ...key, outcome: 'changed', revision };
        } else {
          receipt = request.section === 'handlingState' ?
            { ...key, section: 'handlingState', outcome: 'unchanged', revision: request.expectedRevision } :
            { ...key, section: request.section, outcome: 'unchanged', revision: request.expectedRevision };
        }
        technicalCode = 'WR_SAVE_RECEIPT_WRITE_FAILED';
        const elapsed = this.receiptClock?.elapsed;
        const observed = elapsed?.observe();
        const notBefore = elapsed !== undefined && observed !== undefined && commitTime?.needsProtection === true ?
          elapsed.protect(observed) : null;
        if (notBefore !== null) protectedAt = observed;
        insertWorkReportReceipt(this.database, input, receipt, hash, now, notBefore);
        technicalCode = undefined;
      }
      assertCurrent(input);
    } catch (error) {
      // No COMMIT was attempted; SQLite may already have rolled back the write.
      if (this.database.inTransaction) this.rollbackOrStop();
      throw this.writeFailure(error, technicalCode);
    }
    try {
      this.database.exec('COMMIT');
    } catch (error) {
      // An error with a closed transaction does not prove the commit failed.
      if (!this.database.inTransaction) throw this.unresolved();
      this.rollbackOrStop();
      throw this.writeFailure(error);
    }
    if (this.database.inTransaction) throw this.unresolved();
    if (protectedAt !== undefined) this.receiptClock?.elapsed.afterProtectedCommit(protectedAt);
    return receipt;
  }

  private requireReport(actor: ActorContext, reportId: string): void {
    const exists = this.database.prepare<[string, string, string]>(`
      SELECT 1 FROM work_reports WHERE company_id = ? AND report_id = ? AND EXISTS (
        SELECT 1 FROM local_runtime_identity
        WHERE singleton_key = 'local-runtime' AND actor_id = ? AND company_id = work_reports.company_id
      )
    `).get(actor.companyId, reportId, actor.actorId);
    if (exists === undefined) throw new WorkReportSaveFailure('WR_NOT_FOUND');
  }

  private replay(input: WorkReportSaveInput, hash: string): WorkReportSaveReceipt | undefined {
    const { actor, reportId, request } = input;
    const existing = findWorkReportReceipt(this.database, actor.companyId, reportId, request.mutationId);
    if (existing === undefined) return undefined;
    if (existing.actorId !== actor.actorId || existing.receipt.section !== request.section ||
      existing.expectedRevision !== request.expectedRevision || existing.hash !== hash) {
      throw new WorkReportSaveFailure('WR_MUTATION_CONFLICT');
    }
    return existing.receipt;
  }

  private insertAudit(input: WorkReportSaveInput, revision: string, now: string): void {
    const { actor, reportId, request } = input;
    const result = this.database.prepare(`
      INSERT INTO work_report_audit_events
        (company_id, report_id, event_id, action, actor_id, occurred_at, mutation_id, previous_revision, result_revision)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(actor.companyId, reportId, randomUUID(), auditActions[request.section], actor.actorId, now,
      request.mutationId, request.expectedRevision, revision);
    if (result.changes !== 1) throw new Error('workReportAuditNotWritten');
  }

  private rollbackOrStop(): void {
    try {
      this.database.exec('ROLLBACK');
      if (!this.database.inTransaction) return;
    } catch {
      // Leave resolution to the connection owner.
    }
    throw this.unresolved();
  }

  private unresolved(): WorkReportSaveFailure {
    markWorkReportConnectionUnresolved(this.database);
    return new WorkReportSaveFailure('WR_SAVE_OUTCOME_UNKNOWN', { technicalCode: 'WR_SAVE_COMMIT_UNKNOWN' });
  }

  private writeFailure(error: unknown, technicalCode?: WorkReportSaveTechnicalCode): WorkReportSaveFailure {
    if (error instanceof WorkReportSaveFailure) return error;
    const full = error !== null && typeof error === 'object' && 'code' in error && error.code === 'SQLITE_FULL';
    const options = technicalCode === undefined ? undefined : { technicalCode };
    return new WorkReportSaveFailure(full ? 'WR_STORAGE_FULL' : 'WR_SAVE_FAILED', options);
  }
}
