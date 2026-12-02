import { isDeepStrictEqual } from 'node:util';

import type { DatabaseConnection } from '../../../database/connection/createDatabaseConnection.js';
import { WorkReportSaveFailure, type WorkReportSaveRequest } from '../application/workReportSave.js';
import { isWellFormedWorkReportText } from '../domain/workReportV1.js';
import { workReportMaxOfficeNotesLength, type WorkingReportContent } from '../domain/workReportWorkingCopy.js';
import { readStoredWorkReportWorkingCopy } from './readStoredWorkReportWorkingCopy.js';
import { findStoredWorkReportOriginal, validateStoredWorkReportOriginal } from './sqliteWorkReportOriginals.js';
import { boundedTextColumn, readText, readUuid } from './workReportSnapshotSqliteValues.js';

type Key = [companyId: string, reportId: string];
type Identity = { companyId: string; actorId: string };
type SectionPlan = {
  changed: boolean;
  write: (revision: string, now: string) => void;
};

function assertRevision(expected: string | null, current: string | null): void {
  if (expected !== current) throw new WorkReportSaveFailure('WR_REVISION_CONFLICT');
}

function withoutEmptyMaterials({ entries, ...content }: WorkingReportContent): WorkingReportContent {
  return { ...content, entries: entries.map(({ materials, ...entry }) =>
    materials?.length ? { ...entry, materials } : entry) };
}

function assertMaterialOwnership(current: WorkingReportContent, next: WorkingReportContent): void {
  const owners = new Map<string, string>();
  for (const entry of current.entries) {
    for (const material of entry.materials ?? []) owners.set(material.materialId, entry.entryId);
  }
  for (const entry of next.entries) {
    for (const material of entry.materials ?? []) {
      const owner = owners.get(material.materialId);
      if (owner !== undefined && owner !== entry.entryId) {
        throw new WorkReportSaveFailure('WR_VALIDATION_FAILED', {
          validation: { fieldErrors: [{ field: 'entries', code: 'ROW_OWNERSHIP_INVALID' }], fieldErrorsTruncated: false },
        });
      }
    }
  }
}

function sameWorkingContent(
  database: DatabaseConnection, actor: Identity, key: Key, content: WorkingReportContent, expectedRevision: string | null,
): boolean {
  const current = readStoredWorkReportWorkingCopy(database, ...key);
  assertRevision(expectedRevision, current?.revision ?? null);
  const next = withoutEmptyMaterials(content);
  if (current !== undefined) {
    assertMaterialOwnership(current.value, content);
    return isDeepStrictEqual(next, current.value);
  }
  const original = findStoredWorkReportOriginal(database, actor, key[1]);
  if (original === undefined) throw new WorkReportSaveFailure('WR_NOT_FOUND');
  const { report } = validateStoredWorkReportOriginal(original, key[1]);
  const { title, site, entries } = next;
  return isDeepStrictEqual({ title, site, entries: entries.map(({ entryId: _id, materials, ...entry }) =>
    materials === undefined ? entry :
      { ...entry, materials: materials.map(({ materialId: _id, ...material }) => material) },
  ) }, {
    title: report.title, site: report.site, entries: report.entries.map(({ materials, ...entry }) =>
      materials?.length ? { ...entry, materials } : entry),
  });
}

function writeWorkingCopy(
  database: DatabaseConnection, key: Key, actorId: string, content: WorkingReportContent, revision: string, now: string,
): void {
  const { title, site, entries } = content;
  database.prepare(`
    INSERT INTO work_report_working_copies
      (company_id, report_id, title, site_name, site_address, site_organization_name, revision, updated_by_actor_id, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (company_id, report_id) DO UPDATE SET
      title = excluded.title, site_name = excluded.site_name, site_address = excluded.site_address,
      site_organization_name = excluded.site_organization_name, revision = excluded.revision,
      updated_by_actor_id = excluded.updated_by_actor_id, updated_at = excluded.updated_at
  `).run(...key, title, site.name ?? null, site.address ?? null, site.organizationName ?? null, revision, actorId, now);
  database.prepare('DELETE FROM work_report_working_materials WHERE company_id = ? AND report_id = ?').run(...key);
  database.prepare('DELETE FROM work_report_working_entries WHERE company_id = ? AND report_id = ?').run(...key);
  const insertEntry = database.prepare(`
    INSERT INTO work_report_working_entries
      (company_id, report_id, entry_id, position, work_date, description, work_hours_hundredths)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const insertMaterial = database.prepare(`
    INSERT INTO work_report_working_materials
      (company_id, report_id, material_id, entry_id, position, name, quantity_hundredths, unit)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  entries.forEach((entry, position) => {
    insertEntry.run(...key, entry.entryId, position, entry.workDate ?? null, entry.description ?? null,
      entry.workHoursHundredths ?? null);
    entry.materials?.forEach((material, position) => {
      insertMaterial.run(...key, material.materialId, entry.entryId, position, material.name, material.quantityHundredths,
        material.unit);
    });
  });
}

export function planWorkReportSave(
  database: DatabaseConnection, actor: Identity, reportId: string, request: WorkReportSaveRequest,
): SectionPlan {
  const key: Key = [actor.companyId, reportId];
  switch (request.section) {
    case 'workingCopy':
      return {
        changed: !sameWorkingContent(database, actor, key, request.content, request.expectedRevision),
        write: (revision, now) => writeWorkingCopy(database, key, actor.actorId, request.content, revision, now),
      };
    case 'officeNotes': {
      const row = database.prepare<Key, { text: unknown; revision: unknown }>(`
        SELECT ${boundedTextColumn('text', 30_000)}, ${boundedTextColumn('revision', 36)}
        FROM work_report_office_notes WHERE company_id = ? AND report_id = ?
      `).get(...key);
      assertRevision(request.expectedRevision, row === undefined ? null : readUuid(row.revision));
      const current = row === undefined ? '' : readText(row.text);
      if (current.length > workReportMaxOfficeNotesLength || !isWellFormedWorkReportText(current)) {
        throw new Error('workReportOfficeNotesInvalid');
      }
      return {
        changed: current !== request.officeNotes,
        write: (revision, now) => database.prepare(`
          INSERT INTO work_report_office_notes (company_id, report_id, text, revision, updated_by_actor_id, updated_at)
          VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT (company_id, report_id) DO UPDATE SET
            text = excluded.text, revision = excluded.revision,
            updated_by_actor_id = excluded.updated_by_actor_id, updated_at = excluded.updated_at
        `).run(...key, request.officeNotes, revision, actor.actorId, now),
      };
    }
    case 'handlingState': {
      const row = database.prepare<Key, { handling_state: unknown; revision: unknown }>(`
        SELECT ${boundedTextColumn('handling_state', 9)}, ${boundedTextColumn('revision', 36)}
        FROM work_report_local_state WHERE company_id = ? AND report_id = ?
      `).get(...key);
      if (row === undefined) throw new Error('workReportHandlingStateMissing');
      const current = readText(row.handling_state);
      if (current !== 'handled' && current !== 'unhandled') throw new Error('workReportHandlingStateInvalid');
      assertRevision(request.expectedRevision, readUuid(row.revision));
      return {
        changed: current !== request.handlingState,
        write: (revision, now) => {
          const result = database.prepare(`
            UPDATE work_report_local_state SET handling_state = ?, revision = ?, updated_by_actor_id = ?, updated_at = ?
            WHERE company_id = ? AND report_id = ?
          `).run(request.handlingState, revision, actor.actorId, now, ...key);
          if (result.changes !== 1) throw new Error('workReportHandlingStateMissing');
        },
      };
    }
  }
}
