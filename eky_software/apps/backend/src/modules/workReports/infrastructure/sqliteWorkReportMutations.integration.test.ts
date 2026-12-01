import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ActorContext } from '@eky/auth';
import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  readSaveRequest, WorkReportSaveFailure, type WorkReportSaveInput, type WorkReportSaveRequest,
} from '../application/workReportSave.js';
import { workReportMutationKey } from '../application/workReportMutationAdmission.js';
import { createWorkReportRetiredReceipts, type WorkReportReceiptKey } from '../application/workReportReceiptRetention.js';
import type { WorkReportV1 } from '../domain/workReportV1.js';
import type { WorkingReportContent } from '../domain/workReportWorkingCopy.js';
import { SqliteWorkReportDetails } from './sqliteWorkReportDetails.js';
import { SqliteWorkReportMutations } from './sqliteWorkReportMutations.js';
import { SqliteWorkReportOriginals } from './sqliteWorkReportOriginals.js';
import { SqliteWorkReportReceiptRetention } from './sqliteWorkReportReceiptRetention.js';
import { SqliteWorkReportSnapshotValidator } from './sqliteWorkReportSnapshotValidator.js';

const migration = readFileSync(new URL('../../../database/migrations/040_create_work_reports.sql', import.meta.url), 'utf8');
const clockMigration = readFileSync(new URL('../../../database/migrations/041_work_report_receipt_retention_clock.sql', import.meta.url), 'utf8');
const companyId = 'synthetic-company';
const actor: ActorContext = {
  companyId, actorId: 'local-owner', authenticationMode: 'local',
  permissions: ['viewWorkReports', 'manageWorkReports'],
};
const viewingActor: ActorContext = { ...actor, permissions: ['viewWorkReports'] };
const id = (suffix: number) => '00000000-0000-4000-8000-' + String(suffix).padStart(12, '0');
const reportId = id(1);
const now = new Date('2026-11-25T09:00:00.000Z');
const report: WorkReportV1 = {
  schemaVersion: 1, reportId, title: 'Fixture bathroom', site: { name: 'Unit A', address: '' },
  entries: [{
    workDate: '2026-11-24', description: 'Waterproofing', workHoursHundredths: 800,
    materials: [{ name: 'Sealant', quantityHundredths: 450, unit: 'l' }],
  }, { workDate: '2026-11-25', workHoursHundredths: 400 }],
  officeMessage: 'Worker message remains original.',
};
const baseWorkingCopy = {
  title: report.title, site: report.site, entries: [
    { ...report.entries[0]!, entryId: id(10), materials: [{ ...report.entries[0]!.materials![0]!, materialId: id(11) }] },
    { ...report.entries[1]!, entryId: id(12), materials: [] },
  ],
};

function copy(mutation: number, expectedRevision: string | null, content: WorkingReportContent = baseWorkingCopy) {
  return readSaveRequest('workingCopy', { mutationId: id(mutation), expectedRevision, content });
}
function notes(mutation: number, expectedRevision: string | null, officeNotes: string) {
  return readSaveRequest('officeNotes', { mutationId: id(mutation), expectedRevision, officeNotes });
}
function handling(mutation: number, expectedRevision: string, handlingState: 'unhandled' | 'handled') {
  return readSaveRequest('handlingState', { mutationId: id(mutation), expectedRevision, handlingState });
}

describe('WR-02 SQLite saves', () => {
  let directory: string;
  let path: string;
  let db: Database.Database;
  let store: SqliteWorkReportMutations;

  function open() {
    db = new Database(path);
    db.pragma('foreign_keys = ON');
    store = new SqliteWorkReportMutations(db, { now: () => now });
  }

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), 'eky-work-report-save-'));
    path = join(directory, 'work-reports.sqlite');
    open();
    db.exec(`
      CREATE TABLE local_runtime_identity (
        singleton_key TEXT PRIMARY KEY, actor_id TEXT NOT NULL, company_id TEXT NOT NULL
      );
    `);
    db.prepare('INSERT INTO local_runtime_identity VALUES (?, ?, ?)').run('local-runtime', actor.actorId, companyId);
    db.exec(migration);
    db.exec(clockMigration);
    const originals = new SqliteWorkReportOriginals(db, () => now);
    originals.receive({
      actor, source: { environmentId: 'synthetic', cloudCompanyId: 'fixture-cloud' }, writeScope: originals.writeScope,
      item: { report, submittedByUid: 'fixture-worker', cloudReceivedAt: '2026-11-25T08:00:00.000000Z' },
      assertCurrent() {},
    });
  });

  afterEach(() => {
    if (db.open) db.close();
    rmSync(directory, { recursive: true, force: true });
  });

  const detail = () => new SqliteWorkReportDetails(db).read(actor, reportId)!;
  const save = (request: WorkReportSaveRequest, override?: Partial<WorkReportSaveInput>) => store.save({
    actor, reportId, request, allowNewWrite: true, assertCurrent() {}, ...override,
  });
  const auditCount = () => db.prepare('SELECT count(*) FROM work_report_audit_events').pluck().get();
  const receiptCount = () => db.prepare('SELECT count(*) FROM work_report_mutation_receipts').pluck().get();

  it('saves independent revisions, keeps original and stable ordered row IDs, and reopens a valid snapshot', () => {
    const opened = detail();
    const original = db.prepare('SELECT original_json FROM work_reports').pluck().get();
    expect(save(copy(20, null))).toMatchObject({ outcome: 'unchanged', revision: null });
    expect(save(notes(21, null, ''))).toMatchObject({ outcome: 'unchanged', revision: null });
    expect(auditCount()).toBe(1);
    expect(detail()).toEqual(opened);

    const note = save(notes(22, null, '  Synthetic office note\r\n\u{1F642}\u0000end  '));
    expect(detail().content).toEqual(opened.content);
    expect(detail().handlingState).toEqual(opened.handlingState);
    expect(detail().officeNotes.revision).toBe(note.revision);
    const updated = {
      ...baseWorkingCopy,
      entries: [{ ...baseWorkingCopy.entries[0]!, workHoursHundredths: 725 }, { entryId: id(12) }],
    };
    const firstCopy = save(copy(23, null, updated));
    expect(firstCopy).toMatchObject({ outcome: 'changed', section: 'workingCopy' });
    const handled = save(handling(24, opened.handlingState.revision, 'handled'));
    expect(handled).toMatchObject({ outcome: 'changed', section: 'handlingState' });
    const reordered = { ...updated, entries: [...updated.entries].reverse() };
    const secondCopy = save(copy(25, firstCopy.revision, reordered));
    expect(secondCopy).toMatchObject({ outcome: 'changed' });
    expect(secondCopy.revision).not.toBe(firstCopy.revision);
    expect(save(copy(26, secondCopy.revision, reordered))).toMatchObject({ outcome: 'unchanged', revision: secondCopy.revision });
    expect(save(handling(27, handled.revision!, 'handled'))).toMatchObject({ outcome: 'unchanged', revision: handled.revision });
    const emptied = save(notes(28, note.revision, ''));
    expect(emptied).toMatchObject({ outcome: 'changed' });
    expect(save(notes(29, emptied.revision, ''))).toMatchObject({ outcome: 'unchanged', revision: emptied.revision });
    const reopened = save(handling(30, handled.revision!, 'unhandled'));
    expect(reopened).toMatchObject({ outcome: 'changed' });
    expect(auditCount()).toBe(7);
    expect(receiptCount()).toBe(11);
    expect(db.prepare('SELECT original_json FROM work_reports').pluck().get()).toBe(original);

    db.close();
    open();
    expect(store.readReceipt(viewingActor, reportId, id(23))).toEqual(firstCopy);
    expect(detail()).toMatchObject({
      officeMessage: report.officeMessage,
      officeNotes: { text: '', revision: emptied.revision },
      handlingState: { value: 'unhandled', revision: reopened.revision },
      content: { source: 'workingCopy', revision: secondCopy.revision, value: reordered },
    });
    expect(db.pragma('foreign_key_check')).toEqual([]);
    expect(() => db.transaction(() => new SqliteWorkReportSnapshotValidator(db).validate(companyId, 'v1'))()).not.toThrow();
  });

  it('replays before checking stale revisions, resists cross-section reuse, and never writes a closed key', () => {
    const first = notes(20, null, 'First');
    const receipt = save(first);
    save(notes(21, receipt.revision, 'Second'));
    expect(save(first, { allowNewWrite: false })).toEqual(receipt);
    expect(save(first)).toEqual(receipt);
    expect(() => save(notes(20, null, 'other'), { allowNewWrite: false })).toThrow(expect.objectContaining({ code: 'WR_MUTATION_CONFLICT' }));
    expect(() => save(copy(20, null))).toThrow(expect.objectContaining({ code: 'WR_MUTATION_CONFLICT' }));
    expect(() => save(notes(22, receipt.revision, 'Second'))).toThrow(expect.objectContaining({ code: 'WR_REVISION_CONFLICT' }));
    expect(() => save(notes(22, null, ''), { allowNewWrite: false })).toThrow(expect.objectContaining({ code: 'WR_WRITE_UNAVAILABLE' }));
    expect(receiptCount()).toBe(2);
    expect(auditCount()).toBe(3);
    expect(detail().officeNotes.text).toBe('Second');
  });

  it('commits a canonical scoped hash and distinguishes omitted fields and array order', () => {
    const request = copy(20, null);
    const receipt = save(request);
    const scrambled = readSaveRequest('workingCopy', {
      content: { entries: baseWorkingCopy.entries, site: { address: '', name: 'Unit A' }, title: report.title },
      expectedRevision: null, mutationId: id(20),
    });
    expect(save(scrambled)).toEqual(receipt);
    const shape = { content: {
      entries: [{
        description: 'Waterproofing', entryId: id(10),
        materials: [{ materialId: id(11), name: 'Sealant', quantityHundredths: 450, unit: 'l' }],
        workDate: '2026-11-24', workHoursHundredths: 800,
      }, { entryId: id(12), materials: [], workDate: '2026-11-25', workHoursHundredths: 400 }],
      site: { address: '', name: 'Unit A' }, title: report.title,
    } };
    const sha = createHash('sha256').update('eky.work-report-mutation.v1\0')
      .update(JSON.stringify([companyId, reportId, actor.actorId, 'workingCopy', null, shape])).digest('hex');
    expect(db.prepare('SELECT request_sha256 FROM work_report_mutation_receipts').pluck().get()).toBe(sha);
    expect(() => save(copy(20, null, { ...baseWorkingCopy, site: { name: 'Unit A' } }))).toThrow(
      expect.objectContaining({ code: 'WR_MUTATION_CONFLICT' }),
    );
    expect(() => save(copy(20, null, { ...baseWorkingCopy, entries: [...baseWorkingCopy.entries].reverse() }))).toThrow(
      expect.objectContaining({ code: 'WR_MUTATION_CONFLICT' }),
    );
  });

  it('scopes reads and writes by permission, local identity, report and receipt actor', () => {
    const request = notes(20, null, 'Scoped');
    const receipt = save(request);
    expect(store.readReceipt(viewingActor, reportId, id(20))).toEqual(receipt);
    expect(() => save(request, { actor: viewingActor })).toThrow(expect.objectContaining({ code: 'WR_FORBIDDEN' }));
    expect(() => save(request, { actor: { ...actor, authenticationMode: 'firebase' } }))
      .toThrow(expect.objectContaining({ code: 'WR_FORBIDDEN' }));
    expect(() => store.readReceipt({ ...actor, companyId: 'other-company' }, reportId, id(20)))
      .toThrow(expect.objectContaining({ code: 'WR_NOT_FOUND' }));
    expect(() => save(request, { actor: { ...actor, companyId: 'other-company' } }))
      .toThrow(expect.objectContaining({ code: 'WR_NOT_FOUND' }));
    const nextActor = { ...actor, actorId: 'synthetic-next-actor' };
    db.prepare('UPDATE local_runtime_identity SET actor_id = ?').run(nextActor.actorId);
    expect(store.readReceipt(nextActor, reportId, id(20))).toBeUndefined();
    expect(() => save(request, { actor: nextActor })).toThrow(expect.objectContaining({ code: 'WR_MUTATION_CONFLICT' }));
    expect(() => store.readReceipt(nextActor, id(2), id(20))).toThrow(expect.objectContaining({ code: 'WR_NOT_FOUND' }));
    expect(receiptCount()).toBe(1);
  });

  it.each([
    ['work_report_audit_events', 'WR_SAVE_AUDIT_WRITE_FAILED'],
    ['work_report_mutation_receipts', 'WR_SAVE_RECEIPT_WRITE_FAILED'],
  ])('rolls back an already changed copy when %s rejects the write', (table, technicalCode) => {
    const first = save(copy(20, null, { ...baseWorkingCopy, title: 'First copy' }));
    const before = detail();
    db.exec(`
      CREATE TRIGGER reject_save BEFORE INSERT ON ${table}
      BEGIN SELECT RAISE(ABORT, 'private fixture SQL detail'); END;
    `);
    expect(() => save(copy(21, first.revision, { ...baseWorkingCopy, title: 'Second copy', entries: [] })))
      .toThrow(expect.objectContaining({ code: 'WR_SAVE_FAILED', technicalCode, message: 'WR_SAVE_FAILED' }));
    expect(detail()).toEqual(before);
    expect(auditCount()).toBe(2);
    expect(receiptCount()).toBe(1);
    expect(db.inTransaction).toBe(false);
  });

  it('rechecks the lifecycle immediately before writes and immediately before commit', () => {
    let current = true;
    db.function('revoke_test_authority', () => { current = false; });
    db.exec(`
      CREATE TRIGGER revoke_save AFTER INSERT ON work_report_mutation_receipts
      BEGIN SELECT revoke_test_authority(); END;
    `);
    const assertCurrent = vi.fn(() => {
      if (!current) throw new WorkReportSaveFailure('WR_FORBIDDEN');
    });
    expect(() => save(notes(20, null, 'Fixture'), { assertCurrent })).toThrow(expect.objectContaining({ code: 'WR_FORBIDDEN' }));
    expect(assertCurrent).toHaveBeenCalledTimes(3);
    expect(detail().officeNotes).toEqual({ text: '', revision: null });
    expect(auditCount()).toBe(1);
    expect(receiptCount()).toBe(0);
  });

  it('never reports rollback after loss of commit acknowledgement and can read back on a new connection', () => {
    const exec = db.exec.bind(db);
    const injected = vi.spyOn(db, 'exec').mockImplementation(sql => {
      const result = exec(sql);
      if (sql === 'COMMIT') throw new Error('private fixture commit error');
      return result;
    });
    const request = notes(20, null, 'Committed');
    expect(() => save(request)).toThrow(expect.objectContaining({
      code: 'WR_SAVE_OUTCOME_UNKNOWN', technicalCode: 'WR_SAVE_COMMIT_UNKNOWN',
    }));
    expect(() => store.readReceipt(viewingActor, reportId, id(20))).toThrow();
    expect(() => save(request)).toThrow(expect.objectContaining({ code: 'WR_WRITE_UNAVAILABLE' }));
    injected.mockRestore();
    db.close();
    open();
    const committed = store.readReceipt(viewingActor, reportId, id(20));
    expect(committed).toMatchObject({ outcome: 'changed' });
    expect(save(request, { allowNewWrite: false })).toEqual(committed);
  });

  it('rejects moving a stable material ID to a different parent', () => {
    const initial = save(copy(20, null, { ...baseWorkingCopy, title: 'Working copy' }));
    const material = baseWorkingCopy.entries[0]!.materials[0]!;
    const invalid = {
      ...baseWorkingCopy,
      entries: [{ entryId: id(10), materials: [] }, { entryId: id(12), materials: [material] }],
    };
    expect(() => save(copy(21, initial.revision, invalid))).toThrow(expect.objectContaining({
      code: 'WR_VALIDATION_FAILED', fieldErrors: [{ field: 'entries', code: 'ROW_OWNERSHIP_INVALID' }],
    }));
    expect(receiptCount()).toBe(1);
  });

  it('enforces the 100,000-receipt cap and admits a fresh save after retention frees space', () => {
    const previous = notes(20, null, 'First office note');
    store = new SqliteWorkReportMutations(db, { now: () => new Date('2026-11-17T09:00:00.000Z') });
    const previousReceipt = save(previous);
    store = new SqliteWorkReportMutations(db, { now: () => now });
    // Seed historical receipts in one SQL statement. Exercise the actual save
    // path for the last available slot, replay, and both rejected mutations.
    db.prepare(`
      WITH RECURSIVE seed(n) AS (
        VALUES (1) UNION ALL SELECT n + 1 FROM seed WHERE n < 99998
      )
      INSERT INTO work_report_mutation_receipts
        (company_id, report_id, mutation_id, section, actor_id, comparison_version, request_sha256, outcome, committed_at)
      SELECT ?, ?, printf('00000000-0000-4000-8000-%012d', 1000000 + n),
             'officeNotes', ?, 1, ?, 'unchanged', ?
      FROM seed
    `).run(companyId, reportId, actor.actorId, 'a'.repeat(64), now.toISOString());
    expect(receiptCount()).toBe(99_999);

    const lastReceipt = save(notes(21, previousReceipt.revision, 'Current office note'));
    expect(lastReceipt.outcome).toBe('changed');
    expect(receiptCount()).toBe(100_000);
    const before = detail();
    const auditsBefore = db.prepare('SELECT * FROM work_report_audit_events').all();

    expect(save(previous)).toEqual(previousReceipt);
    expect(save(previous, { allowNewWrite: false })).toEqual(previousReceipt);
    for (const request of [
      notes(22, lastReceipt.revision, 'Would change the office note'),
      notes(23, lastReceipt.revision, 'Current office note'),
    ]) {
      expect(() => save(request)).toThrow(expect.objectContaining({
        code: 'WR_SAVE_FAILED', technicalCode: 'WR_SAVE_RECEIPT_WRITE_FAILED',
      }));
      expect(detail()).toEqual(before);
      expect(db.prepare('SELECT * FROM work_report_audit_events').all()).toEqual(auditsBefore);
      expect(receiptCount()).toBe(100_000);
      expect(store.readReceipt(viewingActor, reportId, request.mutationId)).toBeUndefined();
      expect(db.inTransaction).toBe(false);
    }
    expect(store.readReceipt(viewingActor, reportId, previous.mutationId)).toEqual(previousReceipt);
    expect(store.readReceipt(viewingActor, reportId, id(21))).toEqual(lastReceipt);

    const retired = createWorkReportRetiredReceipts();
    const retention = new SqliteWorkReportReceiptRetention(db, { now: () => now });
    const reserveRetired = vi.fn((keys: readonly WorkReportReceiptKey[]) =>
      retired.reserve(keys.map(key => workReportMutationKey(companyId, key.actorId, key.reportId, key.mutationId))));
    expect(retention.pruneBatch({ companyId, isCurrent: () => true, isProtected: () => false, reserveRetired }))
      .toEqual({ status: 'pruned', deleted: 1 });
    expect(reserveRetired).toHaveBeenCalledExactlyOnceWith([{ actorId: actor.actorId, reportId, mutationId: id(20) }]);
    expect(store.readReceipt(viewingActor, reportId, previous.mutationId)).toBeUndefined();
    expect(receiptCount()).toBe(99_999);
    expect(save(notes(24, lastReceipt.revision, 'Current office note'))).toMatchObject({
      outcome: 'unchanged', revision: lastReceipt.revision,
    });
    expect(receiptCount()).toBe(100_000);
    expect(detail()).toEqual(before);
    expect(db.prepare('SELECT * FROM work_report_audit_events').all()).toEqual(auditsBefore);
  });
});
