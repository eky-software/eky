import { isWellFormedWorkReportText } from './workReportV1.js';

export const workReportListSorts = ['cloudReceivedAtDesc', 'cloudReceivedAtAsc', 'titleAsc', 'siteAsc'] as const;
export type WorkReportListSort = (typeof workReportListSorts)[number];
export type WorkReportHandlingState = 'unhandled' | 'handled';

export interface WorkReportListQuery {
  handlingState: WorkReportHandlingState;
  searchWords: readonly string[];
  sort: WorkReportListSort;
  page: number;
  pageSize: 5 | 20 | 50 | 100;
  offset: number;
}

const allowedKeys = new Set(['handlingState', 'search', 'sort', 'page', 'pageSize']);
const maxPathBytes = 4 * 1024;
const maxSearchLength = 200;
const maxPage = 1_000_000;

export function normalizeWorkReportSearch(value: string): string {
  return value.normalize('NFC').toLocaleLowerCase('fi').trim().replace(/\s+/gu, ' ');
}

function decodePart(value: string): string {
  return decodeURIComponent(value.replace(/\+/gu, ' '));
}

function readPage(value: string): number | undefined {
  if (/^[1-9][0-9]{0,6}$/u.test(value)) {
    const page = Number(value);
    if (page <= maxPage) return page;
  }
  return undefined;
}

export function parseWorkReportListQuery(relativeUrl: string): WorkReportListQuery | undefined {
  if (Buffer.byteLength(relativeUrl, 'utf8') > maxPathBytes) return undefined;
  const query = new Map<string, string>();
  const queryStart = relativeUrl.indexOf('?');
  try {
    if (queryStart !== -1) {
      for (const part of relativeUrl.slice(queryStart + 1).split('&')) {
        const equals = part.indexOf('=');
        if (equals === -1) return undefined;
        const key = decodePart(part.slice(0, equals));
        if (!allowedKeys.has(key) || query.has(key)) return undefined;
        query.set(key, decodePart(part.slice(equals + 1)));
      }
    }
  } catch {
    return undefined;
  }
  const handlingState = query.get('handlingState');
  const sort = query.get('sort') ?? 'cloudReceivedAtDesc';
  const page = readPage(query.get('page') ?? '1');
  const size = query.get('pageSize') ?? '20';
  if ((handlingState !== 'unhandled' && handlingState !== 'handled') ||
    !workReportListSorts.some(candidate => candidate === sort) || page === undefined ||
    (size !== '5' && size !== '20' && size !== '50' && size !== '100')) return undefined;
  const pageSize = Number(size) as WorkReportListQuery['pageSize'];
  const offset = (page - 1) * pageSize;
  if (!Number.isSafeInteger(offset)) return undefined;
  const search = query.get('search') ?? '';
  if (search.length > maxSearchLength || !isWellFormedWorkReportText(search) || /\p{Cc}/u.test(search)) return undefined;
  const normalized = normalizeWorkReportSearch(search);
  if (normalized.length > maxSearchLength) return undefined;
  return { handlingState, searchWords: normalized === '' ? [] : normalized.split(' '), sort: sort as WorkReportListSort,
    page, pageSize, offset };
}
