import type { ActorContext } from '@eky/auth';

import { workReportIdPattern, type WorkReportV1 } from '../domain/workReportV1.js';
import type { WorkReportLocalAuthority, WorkReportLocalAuthorityRequest } from './workReportLocalAuthority.js';

type Material = Readonly<NonNullable<WorkReportV1['entries'][number]['materials']>[number]>;
type Entry = Readonly<Omit<WorkReportV1['entries'][number], 'workDate' | 'materials'>> & {
  readonly workDate?: string;
  readonly materials?: readonly Material[];
};

export interface WorkReportPdfExpected {
  readonly content: { readonly source: 'original'; readonly revision: null } |
    { readonly source: 'workingCopy'; readonly revision: string };
  readonly officeNotesRevision: string | null;
  readonly handlingStateRevision: string;
}

export interface WorkReportPdfSnapshot {
  readonly reportId: string;
  readonly authorName: string | null;
  readonly officeMessage: string | null;
  readonly content: WorkReportPdfExpected['content'] & {
    readonly value: {
      readonly title: string;
      readonly site: Readonly<WorkReportV1['site']>;
      readonly entries: readonly Entry[];
    };
  };
  readonly officeNotes: { readonly text: string; readonly revision: string | null };
  readonly handlingState: { readonly value: 'unhandled' | 'handled'; readonly revision: string };
}

export interface WorkReportPdfContent {
  readonly reportId: string;
  readonly formedAt: string;
  readonly source: WorkReportPdfExpected['content']['source'];
  readonly title: string;
  readonly site: WorkReportPdfSnapshot['content']['value']['site'];
  readonly authorName: string | null;
  readonly workerMessage: string | null;
  readonly officeNotes: string;
  readonly handlingState: WorkReportPdfSnapshot['handlingState']['value'];
  readonly entries: readonly Entry[];
  readonly summary: {
    readonly firstDate?: string;
    readonly lastDate?: string;
    readonly hoursHundredths?: number;
    readonly materials: readonly Material[];
  };
}

type Selected = { status: 'selected'; content: WorkReportPdfContent } | { status: 'revisionConflict' };
export type WorkReportPdfPreparation = Selected |
  { status: 'denied' | 'invalidRequest' | 'notFound' | 'readFailed' };

export function createWorkReportPdfPreparation(dependencies: {
  authorize: WorkReportLocalAuthority;
  readSnapshot(
    actor: ActorContext, reportId: string, select: (snapshot: WorkReportPdfSnapshot) => Selected,
  ): Selected | undefined;
  now?: () => Date;
}) {
  const now = dependencies.now ?? (() => new Date());
  return function prepare(
    request: WorkReportLocalAuthorityRequest & { reportId: string; expected: WorkReportPdfExpected },
  ): WorkReportPdfPreparation {
    try {
      const actor = dependencies.authorize(request, 'view');
      if (!actor?.permissions.includes('viewWorkReports')) return { status: 'denied' };
      if (!workReportIdPattern.test(request.reportId)) return { status: 'invalidRequest' };
      const { expected } = request;
      return dependencies.readSnapshot(actor, request.reportId, snapshot => {
        if (snapshot.content.source !== expected.content.source ||
          snapshot.content.revision !== expected.content.revision ||
          snapshot.officeNotes.revision !== expected.officeNotesRevision ||
          snapshot.handlingState.revision !== expected.handlingStateRevision) return { status: 'revisionConflict' };
        return { status: 'selected', content: detachPdfContent(snapshot, now().toISOString()) };
      }) ?? { status: 'notFound' };
    } catch {
      return { status: 'readFailed' };
    }
  };
}

function detachPdfContent(snapshot: WorkReportPdfSnapshot, formedAt: string): WorkReportPdfContent {
  const { title, site, entries } = snapshot.content.value;
  let firstDate: string | undefined;
  let lastDate: string | undefined;
  let hoursHundredths: number | undefined;
  const totals = new Map<string, Material>();
  const printableEntries = entries.map(({ workDate, description, workHoursHundredths, materials }): Entry => {
    if (workDate !== undefined) {
      if (firstDate === undefined || workDate < firstDate) firstDate = workDate;
      if (lastDate === undefined || workDate > lastDate) lastDate = workDate;
    }
    if (workHoursHundredths !== undefined) hoursHundredths = (hoursHundredths ?? 0) + workHoursHundredths;
    return {
      ...(workDate === undefined ? {} : { workDate }),
      ...(description === undefined ? {} : { description }),
      ...(workHoursHundredths === undefined ? {} : { workHoursHundredths }),
      ...(materials?.length ? {
        materials: materials.map(({ name, unit, quantityHundredths }) => {
          const key = JSON.stringify([name, unit]);
          totals.set(key, { name, unit, quantityHundredths: (totals.get(key)?.quantityHundredths ?? 0) + quantityHundredths });
          return { name, unit, quantityHundredths };
        }),
      } : {}),
    };
  });
  return {
    reportId: snapshot.reportId, formedAt, source: snapshot.content.source, title, site: { ...site },
    authorName: snapshot.authorName, workerMessage: snapshot.officeMessage, officeNotes: snapshot.officeNotes.text,
    handlingState: snapshot.handlingState.value, entries: printableEntries,
    summary: {
      ...(firstDate === undefined ? {} : { firstDate }),
      ...(lastDate === undefined ? {} : { lastDate }),
      ...(hoursHundredths === undefined ? {} : { hoursHundredths }),
      materials: [...totals.values()],
    },
  };
}
