export interface WorkReportV1 {
  schemaVersion: 1;
  reportId: string;
  authorName?: string;
  title: string;
  site: { name?: string; address?: string; organizationName?: string };
  entries: {
    workDate: string;
    description?: string;
    workHoursHundredths?: number;
    materials?: { name: string; quantityHundredths: number; unit: string }[];
  }[];
  officeMessage?: string;
}

export const workReportIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
export const maxWorkReportBytes = 256 * 1024;

export class WorkReportInputError extends Error {
  constructor(readonly code: 'invalidReport' | 'unsupportedReportVersion' | 'reportTooLarge') {
    super(code);
  }
}

function requireValid(condition: unknown): asserts condition {
  if (!condition) throw new WorkReportInputError('invalidReport');
}

function record(value: unknown, allowed: readonly string[]): Record<string, unknown> {
  requireValid(value !== null && typeof value === 'object' && !Array.isArray(value));
  requireValid(Object.keys(value).every(key => allowed.includes(key)));
  return value as Record<string, unknown>;
}

export function isWellFormedWorkReportText(value: string): boolean {
  return !/[\uD800-\uDFFF]/u.test(value);
}

function text(value: unknown, maximum: number): asserts value is string {
  requireValid(typeof value === 'string' && value.length <= maximum && isWellFormedWorkReportText(value));
}

function hasText(value: unknown): boolean {
  return typeof value === 'string' && /[^\p{White_Space}\uFEFF]/u.test(value);
}

function hundredths(value: unknown, maximum: number): void {
  requireValid(typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= maximum);
}

export function isWorkReportCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(value) || value.startsWith('0000')) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function stringifyWorkReportV1(report: WorkReportV1): string {
  return JSON.stringify({
    schemaVersion: report.schemaVersion,
    reportId: report.reportId,
    authorName: report.authorName,
    title: report.title,
    site: {
      name: report.site.name,
      address: report.site.address,
      organizationName: report.site.organizationName,
    },
    entries: report.entries.map(entry => ({
      workDate: entry.workDate,
      description: entry.description,
      workHoursHundredths: entry.workHoursHundredths,
      materials: entry.materials?.map(material => ({
        name: material.name,
        quantityHundredths: material.quantityHundredths,
        unit: material.unit,
      })),
    })),
    officeMessage: report.officeMessage,
  });
}

export function validateWorkReportV1(value: unknown): WorkReportV1 {
  const report = record(value, ['schemaVersion', 'reportId', 'authorName', 'title', 'site', 'entries', 'officeMessage']);
  if (typeof report.schemaVersion === 'number' && report.schemaVersion !== 1) {
    throw new WorkReportInputError('unsupportedReportVersion');
  }
  requireValid(report.schemaVersion === 1 && typeof report.reportId === 'string' && workReportIdPattern.test(report.reportId));
  text(report.title, 200);
  requireValid(hasText(report.title));
  if (Object.hasOwn(report, 'authorName')) {
    text(report.authorName, 200);
    requireValid(hasText(report.authorName) && !/[\n\r\v\f\u0085\u2028\u2029]/u.test(report.authorName));
  }
  const site = record(report.site, ['name', 'address', 'organizationName']);
  for (const value of Object.values(site)) text(value, 500);
  requireValid(hasText(site.name) || hasText(site.address));
  requireValid(Array.isArray(report.entries) && report.entries.length <= 200);
  let materialCount = 0;
  for (const value of report.entries) {
    const entry = record(value, ['workDate', 'description', 'workHoursHundredths', 'materials']);
    requireValid(isWorkReportCalendarDate(entry.workDate));
    if (Object.hasOwn(entry, 'description')) text(entry.description, 5_000);
    if (Object.hasOwn(entry, 'workHoursHundredths')) hundredths(entry.workHoursHundredths, 2_400);
    if (Object.hasOwn(entry, 'materials')) {
      requireValid(Array.isArray(entry.materials));
      materialCount += entry.materials.length;
      requireValid(materialCount <= 500);
      for (const value of entry.materials) {
        const material = record(value, ['name', 'quantityHundredths', 'unit']);
        text(material.name, 5_000);
        text(material.unit, 8);
        requireValid(hasText(material.name) && /^[\p{L}\p{N}.\-]+$/u.test(material.unit));
        hundredths(material.quantityHundredths, 99_999_999);
      }
    }
    requireValid(hasText(entry.description) || entry.workHoursHundredths !== undefined ||
      (Array.isArray(entry.materials) && entry.materials.length > 0));
  }
  if (Object.hasOwn(report, 'officeMessage')) text(report.officeMessage, 10_000);
  requireValid(report.entries.length > 0 || hasText(report.officeMessage));
  const validated = value as WorkReportV1;
  if (new TextEncoder().encode(stringifyWorkReportV1(validated)).byteLength > maxWorkReportBytes) {
    throw new WorkReportInputError('reportTooLarge');
  }
  return validated;
}
