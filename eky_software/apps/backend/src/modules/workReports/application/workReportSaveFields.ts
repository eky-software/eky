import { isWellFormedWorkReportText, isWorkReportCalendarDate, workReportIdPattern } from '../domain/workReportV1.js';
import {
  workReportMaxEntries, workReportMaxMaterials, type WorkingReportContent,
} from '../domain/workReportWorkingCopy.js';
import type { WorkReportSaveFieldError } from './workReportSave.js';

type Field = WorkReportSaveFieldError['field'];
type Code = WorkReportSaveFieldError['code'];
type RecordValue = Record<string, unknown>;
type RowReference = Pick<WorkReportSaveFieldError, 'entryId' | 'materialId'>;

const nonWhitespace = /[^\p{White_Space}\uFEFF]/u;
const invalidUnitCharacter = /[^\p{L}\p{N}.\-]/u;
const maxFieldErrorCount = 20;
// Leave room in the 2 KiB error envelope for its fixed fields and operation context.
const maxFieldErrorListBytes = 1700;

export const invalidWorkReportNumericPrecision = Symbol('invalidWorkReportNumericPrecision');

export class SaveFieldErrors {
  private readonly errors: WorkReportSaveFieldError[] = [];
  private bytes = 2;
  private truncated = false;

  add(error: WorkReportSaveFieldError): void {
    if (this.truncated) return;
    const bytes = new TextEncoder().encode(JSON.stringify(error)).byteLength;
    if (this.errors.length >= maxFieldErrorCount || this.bytes + 1 + bytes > maxFieldErrorListBytes) {
      this.truncated = true;
      return;
    }
    this.errors.push(error);
    this.bytes += 1 + bytes;
  }

  validation() {
    return this.errors.length === 0 ? undefined :
      { fieldErrors: this.errors, fieldErrorsTruncated: this.truncated };
  }
}

function record(value: unknown): RecordValue | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as RecordValue : undefined;
}

function rowId(value: unknown): value is string {
  return typeof value === 'string' && value.length === 36 && workReportIdPattern.test(value);
}

function countId(counts: Map<string, number>, id: unknown): void {
  if (rowId(id)) counts.set(id, (counts.get(id) ?? 0) + 1);
}

function textError(value: unknown, maximum: number, required = false): Code | undefined {
  if (value === undefined) return required ? 'REQUIRED' : undefined;
  if (typeof value !== 'string' || !isWellFormedWorkReportText(value)) return 'INVALID_TYPE';
  if (value.length > maximum) return 'TOO_LONG';
  if (required && !nonWhitespace.test(value)) return 'REQUIRED';
  return undefined;
}

function hundredthsError(value: unknown, maximum: number): Code | undefined {
  if (value === undefined) return 'REQUIRED';
  if (value === invalidWorkReportNumericPrecision) return 'INVALID_PRECISION';
  if (typeof value !== 'number') return 'INVALID_TYPE';
  if (!Number.isFinite(value) || value > maximum || value < 1) return 'OUT_OF_RANGE';
  return Number.isSafeInteger(value) ? undefined : 'INVALID_PRECISION';
}

export function readWorkingCopy(value: unknown, errors: SaveFieldErrors): WorkingReportContent {
  function add(field: Field, code: Code | undefined, reference: RowReference = {}) {
    if (code !== undefined) errors.add({ field, code, ...reference });
  }
  function strict(object: RecordValue, keys: readonly string[]) {
    if (Object.keys(object).some(key => !keys.includes(key))) add('form', 'UNEXPECTED_FIELD');
  }
  const content = record(value);
  if (content === undefined) {
    add('form', value === undefined ? 'REQUIRED' : 'INVALID_TYPE');
    return value as WorkingReportContent;
  }
  strict(content, ['title', 'site', 'entries']);
  add('title', textError(content.title, 200, true));
  const site = record(content.site);
  if (site === undefined) {
    add('site', content.site === undefined ? 'REQUIRED' : 'INVALID_TYPE');
  } else {
    const siteKeys = ['name', 'address', 'organizationName'] as const;
    strict(site, siteKeys);
    for (const key of siteKeys) add(`site.${key}`, textError(site[key], 500));
    if (![site.name, site.address].some(text => typeof text === 'string' && nonWhitespace.test(text))) {
      add('site', 'REQUIRED');
    }
  }
  if (!Array.isArray(content.entries)) {
    add('entries', content.entries === undefined ? 'REQUIRED' : 'INVALID_TYPE');
    return value as WorkingReportContent;
  }
  if (content.entries.length > workReportMaxEntries) add('entries', 'TOO_MANY_ROWS');

  const entryIds = new Map<string, number>();
  const materialIds = new Map<string, number>();
  let materialCount = 0;
  for (const candidate of content.entries) {
    const entry = record(candidate);
    if (entry === undefined) continue;
    countId(entryIds, entry.entryId);
    if (!Array.isArray(entry.materials)) continue;
    materialCount += entry.materials.length;
    for (const candidateMaterial of entry.materials) countId(materialIds, record(candidateMaterial)?.materialId);
  }
  if (materialCount > workReportMaxMaterials) add('entries', 'TOO_MANY_ROWS');

  for (const candidate of content.entries) {
    const entry = record(candidate);
    if (entry === undefined) {
      add('entries', 'INVALID_TYPE');
      continue;
    }
    strict(entry, ['entryId', 'workDate', 'description', 'workHoursHundredths', 'materials']);
    const { entryId } = entry;
    const validEntryId = rowId(entryId) && entryIds.get(entryId) === 1;
    if (!validEntryId) add('entries', rowId(entryId) ? 'DUPLICATE_ROW_ID' : 'INVALID_ROW_ID');
    if (validEntryId) {
      const entryRef = { entryId };
      if (entry.workDate !== undefined && !isWorkReportCalendarDate(entry.workDate)) {
        add('entry.workDate', typeof entry.workDate === 'string' ? 'INVALID_DATE' : 'INVALID_TYPE', entryRef);
      }
      add('entry.description', textError(entry.description, 5000), entryRef);
      if (entry.workHoursHundredths !== undefined) {
        add('entry.workHoursHundredths', hundredthsError(entry.workHoursHundredths, 2400), entryRef);
      }
      if (entry.materials !== undefined && !Array.isArray(entry.materials)) add('entry.materials', 'INVALID_TYPE', entryRef);
      if (Array.isArray(entry.materials) && entry.materials.length > workReportMaxMaterials) {
        add('entry.materials', 'TOO_MANY_ROWS', entryRef);
      }
    }
    if (!Array.isArray(entry.materials)) continue;
    for (const candidateMaterial of entry.materials) {
      const material = record(candidateMaterial);
      if (material === undefined) {
        if (validEntryId) add('entry.materials', 'INVALID_TYPE', { entryId });
        continue;
      }
      strict(material, ['materialId', 'name', 'quantityHundredths', 'unit']);
      const { materialId, unit } = material;
      if (!rowId(materialId) || materialIds.get(materialId) !== 1) {
        add('entries', rowId(materialId) ? 'DUPLICATE_ROW_ID' : 'INVALID_ROW_ID');
        continue;
      }
      if (!validEntryId) continue;
      const reference = { entryId, materialId };
      add('material.name', textError(material.name, 5000, true), reference);
      add('material.quantityHundredths', hundredthsError(material.quantityHundredths, 99_999_999), reference);
      add('material.unit', textError(unit, 8, true) ??
        (typeof unit === 'string' && invalidUnitCharacter.test(unit) ? 'INVALID_UNIT' : undefined), reference);
    }
  }
  return value as WorkingReportContent;
}
