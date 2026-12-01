import type { ActorContext } from '@eky/auth';

import {
  normalizeWorkReportSearch,
  type WorkReportHandlingState,
  type WorkReportListQuery,
} from '../domain/workReportListQuery.js';

export interface WorkReportListRow {
  reportId: string;
  title: string;
  site: { name: string | null; address: string | null };
  contentSource: 'original' | 'workingCopy';
  handlingState: WorkReportHandlingState;
  cloudReceivedAt: string;
}

export interface WorkReportListMetadata extends WorkReportListRow {
  organizationName: string | null;
}

export interface WorkReportListReader {
  readListMetadata(actor: Pick<ActorContext, 'companyId' | 'actorId'>, handlingState: WorkReportHandlingState):
    readonly WorkReportListMetadata[];
}

const finnishSort = new Intl.Collator('fi', { numeric: true, sensitivity: 'base' });

function compareAscii(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function matches(row: WorkReportListMetadata, words: readonly string[]): boolean {
  if (words.length === 0) return true;
  const fields = [row.title, row.site.name, row.site.address, row.organizationName]
    .map(field => normalizeWorkReportSearch(field ?? ''));
  return words.every(word => fields.some(field => field.includes(word)));
}

export function listWorkReports(actor: ActorContext, query: WorkReportListQuery, reader: WorkReportListReader) {
  if (Intl.Collator.supportedLocalesOf(['fi']).length !== 1) throw new Error('workReportListLocaleUnavailable');
  const matchesQuery = reader.readListMetadata(actor, query.handlingState).filter(row => matches(row, query.searchWords));
  matchesQuery.sort((a, b) => {
    let textOrder = 0;
    if (query.sort === 'titleAsc') textOrder = finnishSort.compare(a.title.trim().normalize('NFC'), b.title.trim().normalize('NFC'));
    if (query.sort === 'siteAsc') {
      const site = (row: WorkReportListRow) => (row.site.name?.trim() || row.site.address?.trim() || '').normalize('NFC');
      textOrder = finnishSort.compare(site(a), site(b));
    }
    const dateOrder = compareAscii(a.cloudReceivedAt, b.cloudReceivedAt) * (query.sort === 'cloudReceivedAtAsc' ? 1 : -1);
    return textOrder || dateOrder || compareAscii(a.reportId, b.reportId);
  });
  return {
    reports: matchesQuery.slice(query.offset, query.offset + query.pageSize).map(({ organizationName: _, ...report }) => report),
    handlingState: query.handlingState,
    page: query.page,
    pageSize: query.pageSize,
    totalCount: matchesQuery.length,
    totalPages: Math.ceil(matchesQuery.length / query.pageSize),
  };
}
