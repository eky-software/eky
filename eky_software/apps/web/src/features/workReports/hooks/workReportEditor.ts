import {
  readWorkReportViewContext,
  type WorkReportDetail, type WorkReportHandlingState, type WorkReportSaveApi, type WorkReportSaveSection,
  type WorkReportsApi, type WorkReportViewContext,
} from '@eky/api-client';
import type {
  OpenWorkReportPdf, SaveWorkReportPdf, WorkReportPdfExportResult, WorkReportPdfResult, WorkReportPdfTarget,
} from '../workReportPdf.js';
import {
  editorLimits, inspectWorkingDraft, matchesWorkingContent, sameEditorValue, toWorkingDraft, validEditorText,
  type WorkingDraft,
} from './workReportEditorForm.js';
import { createWorkReportSaveSection } from './workReportSaveSection.js';

export type WorkReportEditorLeaveReason = 'navigation' | 'close' | 'workspace-switch' | 'restore' | 'runtime-restart';
export type WorkReportEditorLeaveResult = 'ready' | 'blocked';
export interface WorkReportEditorLeaveGuard {
  readonly context: WorkReportViewContext;
  prepareLeave(reason: WorkReportEditorLeaveReason): Promise<WorkReportEditorLeaveResult>;
  cancelPrepareLeave(): void;
}

interface EditorOptions {
  api: WorkReportsApi & WorkReportSaveApi;
  context: WorkReportViewContext;
  report: WorkReportDetail;
  createId(): string;
  openWorkReportPdf?: OpenWorkReportPdf | undefined;
  saveWorkReportPdf?: SaveWorkReportPdf | undefined;
}

const saveDrainTimeoutMs = 120_000;

export function createWorkReportEditor({ api, context, report, createId, openWorkReportPdf, saveWorkReportPdf }: EditorOptions) {
  const canManage = report.canManageWorkReports === true;
  const listeners = new Set<() => void>();
  let content = report.content;
  let editing = false;
  let stale = false;
  let workspaceConfirmed = true;
  let disposed = false;
  let workingCopy: ReturnType<typeof makeWorkingCopy> | undefined;
  let leave: { ready: boolean; abort: AbortController } | undefined;
  let pdfAttempt: AbortController | undefined;
  let pdfRequestInFlight: AbortController | undefined;
  let pdfResult: Extract<WorkReportPdfResult, string> | 'opened' | 'saveBlocked' | undefined;
  let pdfHandle: string | undefined;
  let pdfExportInFlight = false;
  let pdfExportResult: WorkReportPdfExportResult | undefined;
  const common = {
    api, context, reportId: report.reportId, createId,
    canRequest: () => canManage && !stale && !disposed,
    canWrite: () => workspaceConfirmed,
    contextChanged,
    changed: publish,
  };
  const officeNotes = createWorkReportSaveSection({
    ...common,
    section: 'officeNotes',
    initial: report.officeNotes.text,
    revision: report.officeNotes.revision,
    equal: Object.is,
    valid: value => validEditorText(value, editorLimits.notes),
    command: (officeNotes, expectedRevision, mutationId) => ({ section: 'officeNotes', mutationId, expectedRevision, officeNotes }),
    read: detail => ({ value: detail.officeNotes.text, revision: detail.officeNotes.revision }),
    readRevision: detail => detail.officeNotes.revision,
    matchesConfirmed: (detail, value) => detail.officeNotes.text === value,
    matches: (detail, command) => command.section === 'officeNotes' && detail.officeNotes.text === command.officeNotes,
    onConfirmed: () => undefined,
  });
  const handlingState = createWorkReportSaveSection<WorkReportHandlingState>({
    ...common,
    section: 'handlingState',
    initial: report.handlingState.value,
    revision: report.handlingState.revision,
    equal: Object.is,
    valid: () => true,
    command: (handlingState, expectedRevision, mutationId) => {
      if (expectedRevision === null) throw new Error('Missing work report handling revision.');
      return { section: 'handlingState', mutationId, expectedRevision, handlingState };
    },
    read: detail => detail.handlingState,
    readRevision: detail => detail.handlingState.revision,
    matchesConfirmed: (detail, value) => detail.handlingState.value === value,
    matches: (detail, command) => command.section === 'handlingState' && detail.handlingState.value === command.handlingState,
    onConfirmed: () => undefined,
  });

  function makeWorkingCopy(initial: WorkReportDetail['content']) {
    return createWorkReportSaveSection<WorkingDraft>({
      ...common,
      section: 'workingCopy',
      initial: toWorkingDraft(initial, createId),
      revision: initial.revision,
      equal: sameEditorValue,
      valid: value => inspectWorkingDraft(value).issues.length === 0,
      command: (value, expectedRevision, mutationId) => ({
        section: 'workingCopy', expectedRevision, mutationId, content: inspectWorkingDraft(value).content,
      }),
      read: detail => ({ value: toWorkingDraft(detail.content, createId), revision: detail.content.revision }),
      readRevision: detail => detail.content.revision,
      matchesConfirmed: (detail, value) => matchesWorkingContent(detail, inspectWorkingDraft(value).content),
      matches: (detail, command) => command.section === 'workingCopy' && matchesWorkingContent(detail, command.content),
      onConfirmed: (value, revision, current) => {
        if (current !== undefined) content = current.content;
        else if (revision !== null) content = { source: 'workingCopy', revision, value: inspectWorkingDraft(value).content };
      },
    });
  }

  function sections() { return [workingCopy, officeNotes, handlingState] as const; }
  function getSection(section: WorkReportSaveSection) {
    return section === 'workingCopy' ? workingCopy : section === 'officeNotes' ? officeNotes : handlingState;
  }
  function snapshot() {
    return {
      canManage, editing, stale, locked: leave !== undefined || pdfAttempt !== undefined,
      leaving: leave !== undefined, preparing: leave !== undefined && !leave.ready,
      pdf: openWorkReportPdf === undefined ? undefined : {
        enabled: canOpenPdf(), preparing: pdfAttempt !== undefined, result: pdfResult,
        export: saveWorkReportPdf === undefined ? undefined : {
          available: pdfHandle !== undefined,
          enabled: canSavePdf(),
          saving: pdfHandle !== undefined && pdfExportInFlight,
          result: pdfExportResult,
        },
      },
      content, workingCopy: workingCopy?.snapshot(),
      officeNotes: officeNotes.snapshot(), handlingState: handlingState.snapshot(),
    };
  }
  let state = snapshot();
  function publish() {
    if (disposed) return;
    state = snapshot();
    for (const listener of listeners) listener();
  }
  function contextChanged() {
    if (stale) return;
    stale = true;
    cancelPdf();
    clearPdfHandle();
    for (const section of sections()) section?.suspend();
    publish();
  }

  function savesSettled() {
    return sections().every(section => {
      const saved = section?.snapshot();
      return saved === undefined || saved.phase === 'clean' && !saved.pending && !saved.busy;
    });
  }

  function waitForSaves(signal: AbortSignal): Promise<boolean> {
    return new Promise(resolve => {
      const finish = (ready: boolean) => {
        clearTimeout(timer);
        listeners.delete(evaluate);
        signal.removeEventListener('abort', cancel);
        resolve(ready);
      };
      const cancel = () => finish(false);
      const evaluate = () => {
        if (savesSettled()) return finish(true);
        if (!workspaceConfirmed || stale || sections().some(section => {
          const save = section?.snapshot();
          return save !== undefined && !save.busy && (
            save.phase === 'invalid' || save.phase === 'failed' || save.phase === 'unresolved' ||
            save.phase === 'conflict' || save.phase === 'paused'
          );
        })) return finish(false);
        for (const section of sections()) section?.flush();
      };
      const timer = setTimeout(cancel, saveDrainTimeoutMs);
      if (signal.aborted) return cancel();
      signal.addEventListener('abort', cancel, { once: true });
      for (const section of sections()) section?.flush();
      if (signal.aborted) return;
      listeners.add(evaluate);
      evaluate();
    });
  }

  async function prepareLeave(_reason: WorkReportEditorLeaveReason): Promise<WorkReportEditorLeaveResult> {
    if (disposed || leave !== undefined) return 'blocked';
    const attempt = { ready: false, abort: new AbortController() };
    leave = attempt;
    // Leave takes the edit lock before cancelling PDF preparation. Saves keep their own lifetime.
    cancelPdf();
    publish();
    const ready = await waitForSaves(attempt.abort.signal);
    if (leave !== attempt) return 'blocked';
    if (ready) attempt.ready = true;
    else leave = undefined;
    publish();
    return ready ? 'ready' : 'blocked';
  }

  function cancelPrepareLeave() {
    const attempt = leave;
    if (attempt === undefined) return;
    leave = undefined;
    attempt.abort.abort();
    publish();
  }

  function cancelPdf() {
    const attempt = pdfAttempt;
    pdfAttempt = undefined;
    if (attempt !== undefined) {
      pdfResult = undefined;
      attempt.abort();
    }
  }

  function canOpenPdf() {
    return openWorkReportPdf !== undefined && canUsePdf() &&
      pdfResult !== 'revisionConflict' && pdfResult !== 'forbidden' && pdfResult !== 'notFound';
  }

  function canUsePdf() {
    return workspaceConfirmed && !stale && !disposed && leave === undefined && pdfAttempt === undefined &&
      !pdfRequestInFlight && !pdfExportInFlight;
  }

  function canSavePdf() {
    return saveWorkReportPdf !== undefined && pdfHandle !== undefined && canUsePdf();
  }

  function clearPdfHandle() {
    pdfHandle = undefined;
    pdfExportResult = undefined;
    if (pdfResult === 'opened') pdfResult = undefined;
  }

  function pdfExpected(): WorkReportPdfTarget['expected'] | undefined {
    const { confirmed: notes, revision: officeNotesRevision } = officeNotes.snapshot();
    const { revision: handlingStateRevision } = handlingState.snapshot();
    if (handlingStateRevision === null || !readWorkReportViewContext(handlingStateRevision) ||
      (officeNotesRevision === null ? notes !== '' : !readWorkReportViewContext(officeNotesRevision)) ||
      (workingCopy !== undefined && workingCopy.snapshot().revision !== content.revision)) return undefined;
    if (content.source === 'workingCopy' && !readWorkReportViewContext(content.revision)) return undefined;
    return { content: content.source === 'original'
      ? { source: 'original', revision: content.revision }
      : { source: 'workingCopy', revision: content.revision },
      officeNotesRevision, handlingStateRevision };
  }

  async function openPdf() {
    // A successfully loaded detail confirms view permission, not edit permission.
    if (openWorkReportPdf === undefined || !canOpenPdf()) return;
    const attempt = new AbortController();
    pdfAttempt = attempt;
    clearPdfHandle();
    pdfResult = undefined;
    publish();
    try {
      const ready = await waitForSaves(attempt.signal);
      if (pdfAttempt !== attempt) return;
      const expected = ready && savesSettled() ? pdfExpected() : undefined;
      if (expected === undefined) {
        pdfResult = 'saveBlocked';
        return;
      }
      pdfRequestInFlight = attempt;
      const result = await openWorkReportPdf({ viewContext: context, reportId: report.reportId, expected });
      if (pdfAttempt !== attempt) return;
      if (result === 'contextChanged') contextChanged();
      else if (typeof result === 'string') pdfResult = result;
      else {
        pdfHandle = result.status === 'opened' ? readWorkReportViewContext(result.pdfHandle) : undefined;
        pdfResult = pdfHandle === undefined ? 'failed' : 'opened';
      }
    } catch {
      if (pdfAttempt === attempt) pdfResult = 'failed';
    } finally {
      if (pdfRequestInFlight === attempt) pdfRequestInFlight = undefined;
      if (pdfAttempt === attempt) pdfAttempt = undefined;
      publish();
    }
  }

  async function savePdf() {
    if (saveWorkReportPdf === undefined || pdfHandle === undefined || !canSavePdf()) return;
    const handle = pdfHandle;
    pdfExportInFlight = true;
    pdfExportResult = undefined;
    publish();
    try {
      if (pdfHandle !== handle || leave !== undefined) return;
      let result: WorkReportPdfExportResult;
      try {
        result = await saveWorkReportPdf({ viewContext: context, pdfHandle: handle });
      } catch {
        result = 'outcomeUnknown';
      }
      if (pdfHandle !== handle) return;
      if (result === 'contextChanged') contextChanged();
      else {
        if (result === 'invalidHandle' || result === 'invalidRequest' || result === 'forbidden') clearPdfHandle();
        pdfExportResult = result;
      }
    } finally {
      pdfExportInFlight = false;
      publish();
    }
  }

  function inputLocked() { return leave !== undefined || pdfAttempt !== undefined; }
  function canEdit() { return workspaceConfirmed && canManage && !inputLocked() && !stale && !disposed; }
  return {
    context,
    openPdf,
    savePdf,
    prepareLeave,
    cancelPrepareLeave,
    cancelPendingLeave() { if (leave !== undefined && !leave.ready) cancelPrepareLeave(); },
    setWorkspaceConfirmed(confirmed: boolean) {
      if (workspaceConfirmed === confirmed || disposed) return;
      workspaceConfirmed = confirmed;
      if (!confirmed) {
        cancelPdf();
        clearPdfHandle();
      }
      for (const section of sections()) section?.refreshWriteAvailability();
      publish();
    },
    getSnapshot: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    openEditor() {
      if (!canEdit()) return;
      workingCopy ??= makeWorkingCopy(content);
      editing = true;
      publish();
    },
    closeEditor() { if (pdfAttempt === undefined) { editing = false; publish(); } },
    changeWorking(update: (previous: WorkingDraft) => WorkingDraft) {
      if (canEdit() && workingCopy) workingCopy.change(update(workingCopy.snapshot().value));
    },
    changeNotes(text: string) { if (canEdit()) officeNotes.change(text); },
    changeHandling(value: WorkReportHandlingState) {
      if (canEdit() && handlingState.snapshot().phase === 'clean') handlingState.change(value, true);
    },
    check(section: WorkReportSaveSection) { if (canEdit()) getSection(section)?.check(); },
    close(section: WorkReportSaveSection) { if (canEdit()) getSection(section)?.close(); },
    retry(section: WorkReportSaveSection) { if (canEdit()) getSection(section)?.retry(); },
    loadCurrent(section: WorkReportSaveSection) { if (canEdit()) getSection(section)?.loadCurrent(); },
    acceptCurrent(section: WorkReportSaveSection) { if (canEdit()) getSection(section)?.acceptCurrent(); },
    discard(section: WorkReportSaveSection) { if (workspaceConfirmed && !inputLocked()) getSection(section)?.discard(stale); },
    contextChanged,
    dispose() {
      disposed = true;
      cancelPdf();
      clearPdfHandle();
      cancelPrepareLeave();
      listeners.clear();
      for (const section of sections()) section?.dispose();
    },
  };
}

export type WorkReportEditor = ReturnType<typeof createWorkReportEditor>;
