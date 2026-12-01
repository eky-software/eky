import { requestWorkReportJson, workReportReadBytes } from './workReportsHttp.js';
import { createWorkReportListRequest, createWorkReportPath } from './workReportsRequest.js';
import { parseOriginalWorkReport, parseWorkReportDetail, parseWorkReportPage } from './workReportsResponse.js';
import type {
  OriginalWorkReport,
  WorkReportDetail,
  WorkReportListQuery,
  WorkReportPage,
  WorkReportViewContext,
} from './workReportsTypes.js';

export interface WorkReportsApi {
  listWorkReports(query: WorkReportListQuery, context: WorkReportViewContext, signal?: AbortSignal): Promise<WorkReportPage>;
  getWorkReport(reportId: string, context: WorkReportViewContext, signal?: AbortSignal): Promise<WorkReportDetail>;
  getOriginalWorkReport(reportId: string, context: WorkReportViewContext, signal?: AbortSignal): Promise<OriginalWorkReport>;
}

export function createWorkReportsApi(fetchImplementation: typeof fetch, baseUrl: string): WorkReportsApi {
  return {
    async listWorkReports(query, context, signal) {
      const request = createWorkReportListRequest(query);
      const body = await requestWorkReportJson(fetchImplementation, baseUrl + request.path,
        context, workReportReadBytes.list, signal);
      return parseWorkReportPage(body, request);
    },
    async getWorkReport(reportId, context, signal) {
      const path = createWorkReportPath(reportId, false);
      const body = await requestWorkReportJson(fetchImplementation, baseUrl + path,
        context, workReportReadBytes.detail, signal);
      return parseWorkReportDetail(body, reportId);
    },
    async getOriginalWorkReport(reportId, context, signal) {
      const path = createWorkReportPath(reportId, true);
      const body = await requestWorkReportJson(fetchImplementation, baseUrl + path,
        context, workReportReadBytes.original, signal);
      return parseOriginalWorkReport(body, reportId);
    },
  };
}
