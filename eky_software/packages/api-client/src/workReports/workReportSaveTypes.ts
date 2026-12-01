import type { WorkingEntry, WorkReportContent, WorkReportHandlingState } from './read/workReportsTypes.js';

export type WorkReportWorkingContent = WorkReportContent<WorkingEntry>;

export type WorkReportSaveCommand =
  | { section: 'workingCopy'; mutationId: string; expectedRevision: string | null; content: WorkReportWorkingContent }
  | { section: 'officeNotes'; mutationId: string; expectedRevision: string | null; officeNotes: string }
  | { section: 'handlingState'; mutationId: string; expectedRevision: string; handlingState: WorkReportHandlingState };

export type WorkReportSaveSection = WorkReportSaveCommand['section'];

interface WorkReportMutation {
  reportId: string;
  mutationId: string;
}

export type WorkReportSaveReceipt = WorkReportMutation & { section: WorkReportSaveSection } & (
  | { outcome: 'changed'; revision: string }
  | { outcome: 'unchanged'; revision: string | null }
);

export type WorkReportSaveResult = WorkReportMutation & (
  | { status: 'committed'; receipt: WorkReportSaveReceipt }
  | { status: 'running' | 'unknown' }
);

export type WorkReportSaveClose = WorkReportMutation & { closed: true };

export const workReportSaveLimits = Object.freeze({
  workingCopyBytes: 384 * 1024,
  officeNotesBytes: 64 * 1024,
  handlingStateBytes: 1024,
  responseBytes: 4 * 1024,
  errorBytes: 8 * 1024,
  putMs: 30_000,
  readMs: 5_000,
  closeMs: 5_000,
});
