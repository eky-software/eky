import type { DatabaseConnection } from '../../../database/connection/createDatabaseConnection.js';
import {
  isWellFormedWorkReportText,
  isWorkReportCalendarDate,
  workReportIdPattern,
} from '../domain/workReportV1.js';
import {
  workReportMaxEntries, workReportMaxMaterials, type WorkingReportContent, type WorkingReportEntry,
} from '../domain/workReportWorkingCopy.js';
import { boundedTextColumn, readText } from './workReportSnapshotSqliteValues.js';

export interface WorkingReportCopy {
  source: 'workingCopy';
  revision: string;
  value: WorkingReportContent;
}

interface CopyRow {
  title: unknown;
  site_name: unknown;
  site_address: unknown;
  site_organization_name: unknown;
  revision: unknown;
}

interface EntryRow {
  entry_id: unknown;
  position: unknown;
  work_date: unknown;
  description: unknown;
  work_hours_hundredths: unknown;
}

interface MaterialRow {
  material_id: unknown;
  entry_id: unknown;
  position: unknown;
  name: unknown;
  quantity_hundredths: unknown;
  unit: unknown;
}

const maxWorkingProjectionBytes = 512 * 1024;

function requireStored(condition: unknown): asserts condition {
  if (!condition) throw new Error('workReportWorkingCopyInvalid');
}

function requiredText(value: unknown, maximum: number): string {
  const text = readText(value);
  requireStored(text.length <= maximum && isWellFormedWorkReportText(text));
  return text;
}

function optionalText(value: unknown, maximum: number): string | undefined {
  return value === null ? undefined : requiredText(value, maximum);
}

function id(value: unknown): string {
  const text = readText(value);
  requireStored(workReportIdPattern.test(text));
  return text;
}

function hasText(value: string | undefined): boolean {
  return value !== undefined && /[^\p{White_Space}\uFEFF]/u.test(value);
}

function hundredths(value: unknown, maximum: number): number {
  requireStored(typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= maximum);
  return value;
}

// Called only from an already company-bound, consistent SQLite read.
export function readStoredWorkReportWorkingCopy(
  database: DatabaseConnection,
  companyId: string,
  reportId: string,
): WorkingReportCopy | undefined {
  const copy = database.prepare<[string, string], CopyRow>(`
    SELECT ${boundedTextColumn('title', 600)}, ${boundedTextColumn('site_name', 1_500)},
           ${boundedTextColumn('site_address', 1_500)}, ${boundedTextColumn('site_organization_name', 1_500)},
           ${boundedTextColumn('revision', 36)}
    FROM work_report_working_copies
    WHERE company_id = ? AND report_id = ?
  `).get(companyId, reportId);
  if (copy === undefined) return undefined;
  const title = requiredText(copy.title, 200);
  const name = optionalText(copy.site_name, 500);
  const address = optionalText(copy.site_address, 500);
  const organizationName = optionalText(copy.site_organization_name, 500);
  requireStored(hasText(title) && (hasText(name) || hasText(address)));
  const site = {
    ...(name === undefined ? {} : { name }),
    ...(address === undefined ? {} : { address }),
    ...(organizationName === undefined ? {} : { organizationName }),
  };

  const entries = new Map<string, WorkingReportEntry>();
  let projectedBytes = 0;
  const addBytes = (projected: object) => {
    projectedBytes += Buffer.byteLength(JSON.stringify(projected), 'utf8');
    requireStored(projectedBytes <= maxWorkingProjectionBytes);
  };
  for (const row of database.prepare<[string, string], EntryRow>(`
    SELECT ${boundedTextColumn('entry_id', 36)}, position, ${boundedTextColumn('work_date', 10)},
           ${boundedTextColumn('description', 15_000)}, work_hours_hundredths
    FROM work_report_working_entries WHERE company_id = ? AND report_id = ?
    ORDER BY position LIMIT ${workReportMaxEntries + 1}
  `).iterate(companyId, reportId)) {
    const entryId = id(row.entry_id);
    requireStored(entries.size < workReportMaxEntries && row.position === entries.size && !entries.has(entryId));
    const workDate = row.work_date === null ? null : readText(row.work_date);
    requireStored(workDate === null || isWorkReportCalendarDate(workDate));
    const description = optionalText(row.description, 5_000);
    const entry = {
      entryId, ...(workDate === null ? {} : { workDate }),
      ...(description === undefined ? {} : { description }),
      ...(row.work_hours_hundredths === null ? {} : { workHoursHundredths: hundredths(row.work_hours_hundredths, 2_400) }),
    };
    addBytes(entry);
    entries.set(entryId, entry);
  }
  const materialIds = new Set<string>();
  for (const row of database.prepare<[string, string], MaterialRow>(`
    SELECT ${boundedTextColumn('material_id', 36)}, ${boundedTextColumn('entry_id', 36)}, position,
           ${boundedTextColumn('name', 15_000)}, quantity_hundredths, ${boundedTextColumn('unit', 24)}
    FROM work_report_working_materials WHERE company_id = ? AND report_id = ?
    ORDER BY entry_id, position LIMIT ${workReportMaxMaterials + 1}
  `).iterate(companyId, reportId)) {
    const materialId = id(row.material_id);
    const entry = entries.get(id(row.entry_id));
    requireStored(entry !== undefined && materialIds.size < workReportMaxMaterials && !materialIds.has(materialId));
    const materials = entry.materials ??= [];
    requireStored(row.position === materials.length);
    const materialName = requiredText(row.name, 5_000);
    const unit = requiredText(row.unit, 8);
    requireStored(hasText(materialName) && unit.length > 0 && !/[^\p{L}\p{N}.\-]/u.test(unit));
    const material = { materialId, name: materialName, quantityHundredths: hundredths(row.quantity_hundredths, 99_999_999), unit };
    addBytes(material);
    materials.push(material);
    materialIds.add(materialId);
  }
  const value = { title, site, entries: [...entries.values()] };
  requireStored(Buffer.byteLength(JSON.stringify(value), 'utf8') <= maxWorkingProjectionBytes);
  return { source: 'workingCopy', revision: id(copy.revision), value };
}
