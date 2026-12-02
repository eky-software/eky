import type { ActorContext } from '@eky/auth';

import { isWellFormedWorkReportText, workReportIdPattern } from '../domain/workReportV1.js';
import { workReportMaxOfficeNotesLength, type WorkingReportContent } from '../domain/workReportWorkingCopy.js';
import { SaveFieldErrors, readWorkingCopy } from './workReportSaveFields.js';

export const workReportSaveRequestBytes = {
  workingCopy: 384 * 1024,
  officeNotes: 64 * 1024,
  handlingState: 1024,
} as const;
export type WorkReportSaveSection = keyof typeof workReportSaveRequestBytes;

type WorkReportSaveRequestBase = { mutationId: string; expectedRevision: string | null };
export type WorkReportSaveRequest = WorkReportSaveRequestBase & (
  | { section: 'workingCopy'; content: WorkingReportContent }
  | { section: 'officeNotes'; officeNotes: string }
  | { section: 'handlingState'; expectedRevision: string; handlingState: 'unhandled' | 'handled' }
);

export type WorkReportSaveReceipt = { reportId: string; mutationId: string } & (
  | { section: WorkReportSaveSection; outcome: 'changed'; revision: string }
  | { section: 'handlingState'; outcome: 'unchanged'; revision: string }
  | { section: 'workingCopy' | 'officeNotes'; outcome: 'unchanged'; revision: string | null }
);

export type WorkReportSaveFailureCode =
  | 'WR_INVALID_REQUEST' | 'WR_VALIDATION_FAILED' | 'WR_REQUEST_TOO_LARGE'
  | 'WR_FORBIDDEN' | 'WR_NOT_FOUND' | 'WR_REVISION_CONFLICT' | 'WR_CONTEXT_CHANGED'
  | 'WR_MUTATION_CONFLICT' | 'WR_WRITE_UNAVAILABLE' | 'WR_STORAGE_FULL'
  | 'WR_SAVE_FAILED' | 'WR_SAVE_OUTCOME_UNKNOWN';

export type WorkReportSaveTechnicalCode = 'WR_SAVE_AUDIT_WRITE_FAILED' |
  'WR_SAVE_RECEIPT_WRITE_FAILED' | 'WR_SAVE_COMMIT_UNKNOWN';

export class WorkReportSaveFailure extends Error {
  readonly fieldErrors: readonly WorkReportSaveFieldError[] | undefined;
  readonly fieldErrorsTruncated: boolean | undefined;
  readonly technicalCode: WorkReportSaveTechnicalCode | undefined;

  constructor(readonly code: WorkReportSaveFailureCode, options?: {
    validation?: { fieldErrors: readonly WorkReportSaveFieldError[]; fieldErrorsTruncated: boolean };
    technicalCode?: WorkReportSaveTechnicalCode;
  }) {
    super(code);
    this.name = 'WorkReportSaveFailure';
    this.fieldErrors = options?.validation?.fieldErrors;
    this.fieldErrorsTruncated = options?.validation?.fieldErrorsTruncated;
    this.technicalCode = options?.technicalCode;
  }
}

export type WorkReportSaveFieldError = {
  field: 'form' | 'title' | 'site' | 'site.name' | 'site.address' | 'site.organizationName' |
    'entries' | 'entry.workDate' | 'entry.description' | 'entry.workHoursHundredths' |
    'entry.materials' | 'material.name' | 'material.quantityHundredths' | 'material.unit' |
    'officeNotes' | 'handlingState';
  code: 'REQUIRED' | 'INVALID_TYPE' | 'TOO_LONG' | 'INVALID_DATE' | 'OUT_OF_RANGE' |
    'INVALID_PRECISION' | 'INVALID_UNIT' | 'TOO_MANY_ROWS' | 'INVALID_ROW_ID' |
    'DUPLICATE_ROW_ID' | 'ROW_OWNERSHIP_INVALID' | 'UNEXPECTED_FIELD' | 'INVALID_TEXT' | 'INVALID_VALUE';
  entryId?: string;
  materialId?: string;
};

export interface WorkReportMutationStore {
  assertReport(actor: ActorContext, reportId: string, access: 'view' | 'manage'): void;
  readReceipt(actor: ActorContext, reportId: string, mutationId: string): WorkReportSaveReceipt | undefined;
  save(input: WorkReportSaveInput): WorkReportSaveReceipt;
}

export interface WorkReportSaveInput {
  actor: ActorContext;
  reportId: string;
  request: WorkReportSaveRequest;
  allowNewWrite: boolean;
  assertCurrent: () => void;
}

export function isSaveId(value: unknown): value is string {
  return typeof value === 'string' && value.length === 36 && workReportIdPattern.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function readSaveRequest(section: WorkReportSaveSection, value: unknown): WorkReportSaveRequest {
  if (!isRecord(value)) throw new WorkReportSaveFailure('WR_INVALID_REQUEST');
  const { mutationId, expectedRevision } = value;
  if (!Object.hasOwn(value, 'mutationId') || !Object.hasOwn(value, 'expectedRevision') ||
    !isSaveId(mutationId) || (expectedRevision !== null && !isSaveId(expectedRevision)) ||
    (expectedRevision === null && section === 'handlingState')) {
    throw new WorkReportSaveFailure('WR_INVALID_REQUEST');
  }

  const fields = new SaveFieldErrors();
  const assertValid = () => {
    const validation = fields.validation();
    if (validation !== undefined) throw new WorkReportSaveFailure('WR_VALIDATION_FAILED', { validation });
  };
  const payloadKey = section === 'workingCopy' ? 'content' : section;
  if (Object.keys(value).some(key => key !== 'mutationId' && key !== 'expectedRevision' && key !== payloadKey)) {
    fields.add({ field: 'form', code: 'UNEXPECTED_FIELD' });
  }
  switch (section) {
    case 'workingCopy': {
      const content = readWorkingCopy(value.content, fields);
      assertValid();
      return { section, mutationId, expectedRevision, content };
    }
    case 'officeNotes': {
      const { officeNotes } = value;
      if (typeof officeNotes !== 'string') {
        fields.add({ field: 'officeNotes', code: Object.hasOwn(value, 'officeNotes') ? 'INVALID_TYPE' : 'REQUIRED' });
      } else if (officeNotes.length > workReportMaxOfficeNotesLength) {
        fields.add({ field: 'officeNotes', code: 'TOO_LONG' });
      } else if (!isWellFormedWorkReportText(officeNotes)) {
        fields.add({ field: 'officeNotes', code: 'INVALID_TEXT' });
      }
      assertValid();
      return { section, mutationId, expectedRevision, officeNotes: officeNotes as string };
    }
    case 'handlingState': {
      const { handlingState } = value;
      if (typeof handlingState !== 'string') {
        fields.add({ field: 'handlingState', code: Object.hasOwn(value, 'handlingState') ? 'INVALID_TYPE' : 'REQUIRED' });
      } else if (handlingState !== 'unhandled' && handlingState !== 'handled') {
        fields.add({ field: 'handlingState', code: 'INVALID_VALUE' });
      }
      assertValid();
      return { section, mutationId, expectedRevision: expectedRevision as string, handlingState: handlingState as 'unhandled' | 'handled' };
    }
  }
}
