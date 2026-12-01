import { isDeepStrictEqual } from 'node:util';

import type { OriginalWorkReportView } from '../../../backend/src/modules/workReports/application/readWorkReportOriginal.js';

export type WorkReportJointOriginalRead =
  | { kind: 'viewContextMissing' | 'dispatchFailed' }
  | { kind: 'response'; status: number; urlMatches: boolean; json: 'unreadable' }
  | { kind: 'response'; status: number; urlMatches: boolean; json: 'read'; body: unknown };

export function compareWorkReportJointOriginal(read: WorkReportJointOriginalRead, expected: OriginalWorkReportView) {
  const receivedResponse = read.kind === 'response';
  const json = receivedResponse ? read.json : 'notAttempted';
  const body = receivedResponse && read.json === 'read' ? read.body : undefined;
  const original = readRecord(readRecord(body)?.originalWorkReport);
  const report = readRecord(original?.report);
  const receipt = readRecord(original?.received);
  return {
    phase: read.kind,
    httpStatus: receivedResponse ? read.status : null,
    urlMatches: receivedResponse ? read.urlMatches : null,
    json,
    idMatches: report === undefined ? null : report.reportId === expected.report.reportId,
    reportMatches: report === undefined ? null : isDeepStrictEqual(report, expected.report),
    cloudReceivedAtMatches: receipt === undefined ? null : receipt.cloudReceivedAt === expected.received.cloudReceivedAt,
    localImportedAtMatches: receipt === undefined ? null : receipt.localImportedAt === expected.received.localImportedAt,
    exactDtoMatches: json === 'read' ? isDeepStrictEqual(body, { originalWorkReport: expected }) : null,
  };
}

function readRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
}
