import { EkyApiError, isRecord } from '../../http.js';
import { isWorkReportUuid } from './workReportsRequest.js';
import type {
  OriginalWorkReport,
  WorkReportDetail,
  WorkReportPage,
} from './workReportsTypes.js';

const maxOriginalContentBytes = 256 * 1024;
const maxWorkingCopyContentBytes = 512 * 1024;

function requireValid(condition: unknown): asserts condition {
  if (!condition) throw new EkyApiError('Invalid work report response.', { status: 200 });
}

function record(value: unknown, required: readonly string[], optional: readonly string[] = []) {
  requireValid(isRecord(value) &&
    required.every(key => Object.hasOwn(value, key)) &&
    Object.keys(value).every(key => required.includes(key) || optional.includes(key)));
  return value;
}

function isText(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length <= max && !/[\uD800-\uDFFF]/u.test(value);
}

function hasText(value: unknown): boolean {
  return typeof value === 'string' && /[^\p{White_Space}\uFEFF]/u.test(value);
}

function isAuthor(value: unknown): boolean {
  return isText(value, 200) && hasText(value) && !/[\n\r\v\f\u0085\u2028\u2029]/u.test(value);
}

function isInteger(value: unknown, minimum: number, maximum = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum && value <= maximum;
}

function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || value.length !== 10 ||
    !/^\d{4}-\d{2}-\d{2}$/u.test(value) || value.startsWith('0000')) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function isTimestamp(value: unknown, precision: 3 | 6): boolean {
  return typeof value === 'string' && value.length === 21 + precision &&
    /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d+Z$/u.test(value) &&
    isCalendarDate(value.slice(0, 10));
}

function validateReceived(value: unknown): void {
  const received = record(value, ['cloudReceivedAt', 'localImportedAt']);
  requireValid(isTimestamp(received.cloudReceivedAt, 6) && isTimestamp(received.localImportedAt, 3));
}

export function parseWorkReportPage(
  value: unknown,
  expected: Pick<WorkReportPage, 'handlingState' | 'page' | 'pageSize'>,
): WorkReportPage {
  const page = record(record(value, ['workReportPage']).workReportPage,
    ['reports', 'handlingState', 'page', 'pageSize', 'totalCount', 'totalPages']);
  requireValid(page.handlingState === expected.handlingState && page.page === expected.page &&
    page.pageSize === expected.pageSize && isInteger(page.totalCount, 0) &&
    page.totalPages === Math.ceil(page.totalCount / expected.pageSize) &&
    Array.isArray(page.reports) &&
    page.reports.length === Math.min(expected.pageSize,
      Math.max(0, page.totalCount - (expected.page - 1) * expected.pageSize)));
  const ids = new Set<string>();
  for (const item of page.reports) {
    const row = record(item, ['reportId', 'title', 'site', 'contentSource', 'handlingState', 'cloudReceivedAt']);
    const site = record(row.site, ['name', 'address']);
    requireValid(isWorkReportUuid(row.reportId) && !ids.has(row.reportId) &&
      isText(row.title, 200) && hasText(row.title) &&
      (site.name === null || isText(site.name, 500)) &&
      (site.address === null || isText(site.address, 500)) &&
      (hasText(site.name) || hasText(site.address)) &&
      (row.contentSource === 'original' || row.contentSource === 'workingCopy') &&
      row.handlingState === expected.handlingState && isTimestamp(row.cloudReceivedAt, 6));
    ids.add(row.reportId);
  }
  return page as unknown as WorkReportPage;
}

export function parseWorkReportDetail(value: unknown, expectedId: string): WorkReportDetail {
  const detail = record(record(value, ['workReport']).workReport,
    ['reportId', 'authorName', 'content', 'officeMessage', 'officeNotes', 'handlingState', 'received'],
    ['canManageWorkReports']);
  const content = record(detail.content, ['source', 'revision', 'value']);
  const notes = record(detail.officeNotes, ['text', 'revision']);
  const handling = record(detail.handlingState, ['value', 'revision']);
  requireValid(detail.reportId === expectedId &&
    (!Object.hasOwn(detail, 'canManageWorkReports') || typeof detail.canManageWorkReports === 'boolean') &&
    (detail.authorName === null || isAuthor(detail.authorName)) &&
    (detail.officeMessage === null || isText(detail.officeMessage, 10_000)) &&
    (content.source === 'original' && content.revision === null ||
      content.source === 'workingCopy' && isWorkReportUuid(content.revision)) &&
    isText(notes.text, 10_000) &&
    (notes.revision === null ? notes.text === '' : isWorkReportUuid(notes.revision)) &&
    (handling.value === 'unhandled' || handling.value === 'handled') && isWorkReportUuid(handling.revision));
  const fields = record(content.value, ['title', 'site', 'entries']);
  const workingCopy = content.source === 'workingCopy';
  validateContent(fields, workingCopy, detail.officeMessage);
  validateReceived(detail.received);
  validateContentSize(fields, workingCopy ? maxWorkingCopyContentBytes : maxOriginalContentBytes);
  return detail as unknown as WorkReportDetail;
}

export function parseOriginalWorkReport(value: unknown, expectedId: string): OriginalWorkReport {
  const original = record(record(value, ['originalWorkReport']).originalWorkReport, ['report', 'received']);
  const report = record(original.report, ['schemaVersion', 'reportId', 'title', 'site', 'entries'],
    ['authorName', 'officeMessage']);
  requireValid(report.schemaVersion === 1 && report.reportId === expectedId &&
    (!Object.hasOwn(report, 'authorName') || isAuthor(report.authorName)) &&
    (!Object.hasOwn(report, 'officeMessage') || isText(report.officeMessage, 10_000)));
  validateContent(report, false, report.officeMessage);
  validateReceived(original.received);
  validateContentSize(report, maxOriginalContentBytes);
  return original as unknown as OriginalWorkReport;
}

function validateContentSize(content: Record<string, unknown>, maxBytes: number): void {
  requireValid(new TextEncoder().encode(JSON.stringify(content)).byteLength <= maxBytes);
}

function validateContent(content: Record<string, unknown>, working: boolean, officeMessage: unknown): void {
  const site = record(content.site, [], ['name', 'address', 'organizationName']);
  requireValid(isText(content.title, 200) && hasText(content.title) &&
    Object.values(site).every(value => isText(value, 500)) &&
    (hasText(site.name) || hasText(site.address)) &&
    Array.isArray(content.entries) && content.entries.length <= 200 &&
    (working || content.entries.length > 0 || hasText(officeMessage)));

  const entryIds = new Set<string>();
  const materialIds = new Set<string>();
  let materialCount = 0;
  for (const value of content.entries) {
    const entry = working
      ? record(value, ['entryId'], ['workDate', 'description', 'workHoursHundredths', 'materials'])
      : record(value, ['workDate'], ['description', 'workHoursHundredths', 'materials']);
    if (working) checkUniqueId(entry.entryId, entryIds);
    requireValid((!Object.hasOwn(entry, 'workDate') || isCalendarDate(entry.workDate)) &&
      (!Object.hasOwn(entry, 'description') || isText(entry.description, 5_000)) &&
      (!Object.hasOwn(entry, 'workHoursHundredths') || isInteger(entry.workHoursHundredths, 1, 2_400)) &&
      (!Object.hasOwn(entry, 'materials') || Array.isArray(entry.materials)));
    const materials = Array.isArray(entry.materials) ? entry.materials : [];
    requireValid(working || hasText(entry.description) || entry.workHoursHundredths !== undefined || materials.length > 0);
    materialCount += materials.length;
    requireValid(materialCount <= 500);
    for (const value of materials) {
      const material = record(value, working
        ? ['name', 'quantityHundredths', 'unit', 'materialId'] : ['name', 'quantityHundredths', 'unit']);
      if (working) checkUniqueId(material.materialId, materialIds);
      requireValid(isText(material.name, 5_000) && hasText(material.name) &&
        isInteger(material.quantityHundredths, 1, 99_999_999) &&
        isText(material.unit, 8) && /^[\p{L}\p{N}.-]+$/u.test(material.unit));
    }
  }
}

function checkUniqueId(id: unknown, ids: Set<string>): void {
  requireValid(isWorkReportUuid(id) && !ids.has(id));
  ids.add(id);
}
