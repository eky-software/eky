import { isCloudReceivedAt, isWorkReportSource, maxWorkReportPageBytes } from '../src/modules/workReports/domain/workReportSource.js';
import { validateWorkReportV1, type WorkReportV1 } from '../src/modules/workReports/domain/workReportV1.js';

export interface WorkReportJointOriginal {
  readonly report: WorkReportV1;
  readonly cloudReceivedAt: string;
}

export interface WorkReportJointHandoff {
  readonly cloudCompanyId: string;
  readonly reports: readonly [WorkReportJointOriginal, WorkReportJointOriginal];
}

export const workReportJointDemoEnvironment = 'demo-eky-work-reports';

export function validateWorkReportJointHandoff(value: unknown): WorkReportJointHandoff {
  if (!isRecord(value) || Object.keys(value).length !== 2 ||
      typeof value.cloudCompanyId !== 'string' || !isWorkReportSource({
        environmentId: workReportJointDemoEnvironment, cloudCompanyId: value.cloudCompanyId,
      }) ||
      !Array.isArray(value.reports) || value.reports.length !== 2) throw new Error();
  const readOriginal = (entry: unknown): WorkReportJointOriginal => {
    if (!isRecord(entry) || Object.keys(entry).length !== 2 || !isCloudReceivedAt(entry.cloudReceivedAt)) throw new Error();
    return { report: validateWorkReportV1(entry.report), cloudReceivedAt: entry.cloudReceivedAt };
  };
  const first = readOriginal(value.reports[0]);
  const second = readOriginal(value.reports[1]);
  if (first.report.reportId === second.report.reportId ||
      Buffer.byteLength(JSON.stringify(value), 'utf8') > maxWorkReportPageBytes) throw new Error();
  return { cloudCompanyId: value.cloudCompanyId, reports: [first, second] };
}

export function validateWorkReportJointOfficeInput(input: unknown): {
  handoff: WorkReportJointHandoff;
  officeToken: string;
} {
  try {
    if (!isRecord(input) || Object.keys(input).length !== 2 || typeof input.officeToken !== 'string' ||
        input.officeToken.length > 16 * 1024 ||
        !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.$/u.test(input.officeToken)) throw new Error();
    return { handoff: validateWorkReportJointHandoff(input.handoff), officeToken: input.officeToken };
  } catch {
    throw new Error('WR_JOINT_LOCAL_HANDOFF_INVALID');
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
