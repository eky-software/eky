import type { ActorContext } from '@eky/auth';

import type { DatabaseConnection } from '../../../database/connection/createDatabaseConnection.js';
import { isWellFormedWorkReportText, workReportIdPattern } from '../domain/workReportV1.js';
import { readStoredWorkReportWorkingCopy } from './readStoredWorkReportWorkingCopy.js';
import {
  assertWorkReportLocalReadAvailable,
  findStoredWorkReportOriginal,
  validateStoredWorkReportOriginal,
} from './sqliteWorkReportOriginals.js';
import { boundedTextColumn, readText, readUuid } from './workReportSnapshotSqliteValues.js';

export class SqliteWorkReportDetails {
  constructor(private readonly database: DatabaseConnection) {}

  read(actor: Pick<ActorContext, 'companyId' | 'actorId'>, reportId: string) {
    return this.readSnapshot(actor, reportId, snapshot => snapshot);
  }

  readSnapshot<T>(
    actor: Pick<ActorContext, 'companyId' | 'actorId'>, reportId: string,
    select: (snapshot: NonNullable<ReturnType<SqliteWorkReportDetails['readDetail']>>) => T,
  ): T | undefined {
    assertWorkReportLocalReadAvailable(this.database);
    return this.database.transaction(() => {
      const snapshot = this.readDetail(actor, reportId);
      return snapshot === undefined ? undefined : select(snapshot);
    }).deferred();
  }

  private readDetail(actor: Pick<ActorContext, 'companyId' | 'actorId'>, reportId: string) {
    const row = findStoredWorkReportOriginal(this.database, actor, reportId);
    if (row === undefined) return undefined;
    const { report, received } = validateStoredWorkReportOriginal(row, reportId);
    const state = this.database.prepare<[string, string], { handling_state: 'unhandled' | 'handled'; revision: string }>(`
      SELECT handling_state, revision FROM work_report_local_state WHERE company_id = ? AND report_id = ?
    `).get(actor.companyId, reportId);
    if (state === undefined || !workReportIdPattern.test(state.revision) ||
      (state.handling_state !== 'unhandled' && state.handling_state !== 'handled')) {
      throw new Error('workReportHandlingStateInvalid');
    }
    const noteRow = this.database.prepare<[string, string], { text: unknown; revision: unknown }>(`
      SELECT ${boundedTextColumn('text', 30_000)}, ${boundedTextColumn('revision', 36)}
      FROM work_report_office_notes WHERE company_id = ? AND report_id = ?
    `).get(actor.companyId, reportId);
    const notes = noteRow === undefined ? undefined : { text: readText(noteRow.text), revision: readUuid(noteRow.revision) };
    if (notes !== undefined && (notes.text.length > 10_000 || !isWellFormedWorkReportText(notes.text))) {
      throw new Error('workReportOfficeNotesInvalid');
    }
    const workingCopy = readStoredWorkReportWorkingCopy(this.database, actor.companyId, reportId);
    return {
      reportId, authorName: report.authorName ?? null, officeMessage: report.officeMessage ?? null,
      content: workingCopy ?? {
        source: 'original' as const, revision: null, value: { title: report.title, site: report.site, entries: report.entries },
      },
      officeNotes: notes ?? { text: '', revision: null },
      handlingState: { value: state.handling_state, revision: state.revision },
      received,
    };
  }
}
