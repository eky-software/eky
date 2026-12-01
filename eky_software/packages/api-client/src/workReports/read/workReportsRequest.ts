import { EkyApiError } from '../../http.js';
import type {
  WorkReportListQuery,
  WorkReportPageSize,
  WorkReportSort,
  WorkReportViewContext,
} from './workReportsTypes.js';

const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
export const workReportPageSizes = Object.freeze([5, 20, 50, 100] as const);
export const workReportSorts = Object.freeze([
  'cloudReceivedAtDesc', 'cloudReceivedAtAsc', 'titleAsc', 'siteAsc',
] as const);
export const workReportListDefaults: Readonly<{
  page: number;
  pageSize: WorkReportPageSize;
  sort: WorkReportSort;
}> = Object.freeze({ page: 1, pageSize: 20, sort: 'cloudReceivedAtDesc' });
export const workReportsPath = '/work-reports';

export function isWorkReportUuid(value: unknown): value is string {
  return typeof value === 'string' && value.length === 36 && uuidV4.test(value);
}

export function readWorkReportViewContext(value: unknown): WorkReportViewContext | undefined {
  return isWorkReportUuid(value) ? value as WorkReportViewContext : undefined;
}

export function isValidWorkReportSearch(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 200 &&
    !/[\p{Cc}\uD800-\uDFFF]/u.test(value) &&
    value.normalize('NFC').toLocaleLowerCase('fi').trim().replace(/\s+/gu, ' ').length <= 200;
}

export function createWorkReportListRequest(query: WorkReportListQuery) {
  const { handlingState, search, page = workReportListDefaults.page,
    pageSize = workReportListDefaults.pageSize, sort = workReportListDefaults.sort } = query;
  if ((handlingState !== 'unhandled' && handlingState !== 'handled') ||
    !workReportSorts.includes(sort) || !workReportPageSizes.includes(pageSize) ||
    !Number.isSafeInteger(page) || page < 1 || page > 1_000_000 ||
    (search !== undefined && !isValidWorkReportSearch(search))) {
    throw new EkyApiError('Invalid work report list request.');
  }
  const params = new URLSearchParams({ handlingState });
  if (search !== undefined) params.set('search', search);
  params.set('sort', sort);
  params.set('page', String(page));
  params.set('pageSize', String(pageSize));
  const path = `${workReportsPath}?${params.toString().replaceAll('+', '%20')}`;
  if (path.length > 4 * 1024) throw new EkyApiError('Invalid work report list request.');
  return { path, handlingState, page, pageSize };
}

export function createWorkReportPath(reportId: string, original: boolean): string {
  if (!isWorkReportUuid(reportId)) throw new EkyApiError('Invalid work report identifier.');
  return `${workReportsPath}/${reportId}${original ? '/original' : ''}`;
}
