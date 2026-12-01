import {
  isWellFormedWorkReportText,
  isWorkReportCalendarDate,
  validateWorkReportV1,
  type WorkReportV1,
} from './workReportV1.js';

export interface WorkReportSource {
  readonly environmentId: string;
  readonly cloudCompanyId: string;
}

export interface ReceivedWorkReport {
  readonly report: WorkReportV1;
  readonly submittedByUid: string;
  readonly cloudReceivedAt: string;
}

export const maxWorkReportPageBytes = 1024 * 1024;

function readExactRecord(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value) ||
    Object.keys(value).length !== keys.length || !keys.every(key => Object.hasOwn(value, key))) {
    throw new Error('invalidWorkReportRecord');
  }
  return value as Record<string, unknown>;
}

export function isWorkReportSource(value: unknown): value is WorkReportSource {
  try {
    const source = readExactRecord(value, ['environmentId', 'cloudCompanyId']);
    return typeof source.environmentId === 'string' && /^[a-zA-Z0-9_-]{1,64}$/u.test(source.environmentId) &&
      typeof source.cloudCompanyId === 'string' && /^[a-zA-Z0-9_-]{1,128}$/u.test(source.cloudCompanyId);
  } catch {
    return false;
  }
}

export function isWorkReportReceipt(uid: unknown, time: unknown): boolean {
  return typeof uid === 'string' && uid.length >= 1 && uid.length <= 128 && isWellFormedWorkReportText(uid) &&
    new TextEncoder().encode(uid).byteLength <= 512 && isCloudReceivedAt(time);
}

export function isCloudReceivedAt(time: unknown): time is string {
  if (typeof time !== 'string' ||
    time.length !== 27 || !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{6}Z$/u.test(time)) {
    return false;
  }
  return isWorkReportCalendarDate(time.slice(0, 10));
}

export function validateWorkReportPage(value: unknown): {
  source: WorkReportSource;
  items: readonly unknown[];
  nextCursor: string | null;
} {
  const page = readExactRecord(value, ['responseVersion', 'source', 'items', 'nextCursor']);
  if (typeof page.responseVersion === 'number' && page.responseVersion !== 1) throw new Error('unsupportedPageVersion');
  if (page.responseVersion !== 1 || !isWorkReportSource(page.source) ||
    !Array.isArray(page.items) || page.items.length > 20 ||
    !(page.nextCursor === null || (typeof page.nextCursor === 'string' &&
      /^[A-Za-z0-9_.-]{1,512}$/u.test(page.nextCursor) && page.items.length > 0))) {
    throw new Error('invalidWorkReportPage');
  }
  return { source: page.source, items: page.items, nextCursor: page.nextCursor };
}

export function validateReceivedWorkReport(value: unknown): ReceivedWorkReport {
  const item = readExactRecord(value, ['report', 'receipt']);
  const { submittedByUid, cloudReceivedAt } = readExactRecord(item.receipt, ['submittedByUid', 'cloudReceivedAt']);
  if (typeof submittedByUid !== 'string' || typeof cloudReceivedAt !== 'string' ||
    !isWorkReportReceipt(submittedByUid, cloudReceivedAt)) throw new Error('invalidWorkReportReceipt');
  return { report: validateWorkReportV1(item.report), submittedByUid, cloudReceivedAt };
}
