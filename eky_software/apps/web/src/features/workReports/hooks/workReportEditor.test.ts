import {
  readWorkReportViewContext, WorkReportSaveRejected,
  type WorkReportDetail, type WorkReportSaveApi, type WorkReportSaveCommand, type WorkReportSaveReceipt, type WorkReportsApi,
} from '@eky/api-client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OpenWorkReportPdf, SaveWorkReportPdf, WorkReportPdfExportResult, WorkReportPdfResult } from '../workReportPdf.js';
import { createWorkReportEditor } from './workReportEditor.js';
import { createWorkReportWorkspaceLeave } from './workReportWorkspaceLeave.js';

const context = readWorkReportViewContext('11111111-1111-4111-8111-111111111111')!;
const report: WorkReportDetail = {
  reportId: '22222222-2222-4222-8222-222222222222',
  canManageWorkReports: true,
  authorName: 'Test Worker',
  content: {
    source: 'original', revision: null,
    value: { title: 'Bathroom repair', site: { address: 'Test Street' }, entries: [
      { workDate: '2026-01-13', workHoursHundredths: 800, materials: [{ name: 'Sealant', unit: 'l', quantityHundredths: 450 }] },
    ] },
  },
  officeMessage: 'Original note',
  officeNotes: { text: '', revision: null },
  handlingState: { value: 'unhandled', revision: '33333333-3333-4333-8333-333333333333' },
  received: { cloudReceivedAt: '2026-01-13T10:00:00.000000Z', localImportedAt: '2026-01-13T10:00:00.000Z' },
};
const revision = '44444444-4444-4444-8444-444444444444';
const otherRevision = '55555555-5555-4555-8555-555555555555';
const opened = { status: 'opened', pdfHandle: '77777777-7777-4777-8777-777777777777' } as const;

function receipt(command: WorkReportSaveCommand): WorkReportSaveReceipt {
  return { reportId: report.reportId, mutationId: command.mutationId, section: command.section, outcome: 'changed', revision };
}

function setup(openedReport = report, openWorkReportPdf?: OpenWorkReportPdf, saveWorkReportPdf?: SaveWorkReportPdf) {
  const save = vi.fn<WorkReportSaveApi['saveWorkReportSection']>(async (_report, command) => receipt(command));
  const read = vi.fn<WorkReportsApi['getWorkReport']>(async () => report);
  const lookup = vi.fn<WorkReportSaveApi['getWorkReportSaveResult']>(async (reportId, mutationId) => ({
    reportId, mutationId, status: 'unknown',
  }));
  const close = vi.fn<WorkReportSaveApi['closeWorkReportSave']>(async (reportId, mutationId) => ({
    reportId, mutationId, closed: true,
  }));
  let count = 0;
  const createId = vi.fn(() => `aaaaaaaa-aaaa-4aaa-aaaa-${String(++count).padStart(12, '0')}`);
  const editor = createWorkReportEditor({ context, report: openedReport, createId, openWorkReportPdf, saveWorkReportPdf, api: {
    saveWorkReportSection: save, getWorkReport: read, getWorkReportSaveResult: lookup, closeWorkReportSave: close,
    getOriginalWorkReport: vi.fn(), listWorkReports: vi.fn(),
  } });
  return { editor, save, read, lookup, close, createId };
}

function hours(editor: ReturnType<typeof createWorkReportEditor>, value: string) {
  editor.changeWorking(draft => ({ ...draft, entries: draft.entries.map(entry => ({ ...entry, hours: value })) }));
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

describe('Work Reports PDF preparation', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }));
  afterEach(() => vi.useRealTimers());

  it('requires a confirmed workspace and optional capability, but permits a successfully read read-only report', async () => {
    const openPdf = vi.fn<OpenWorkReportPdf>(async () => opened);
    const clearedNotes = { text: '', revision };
    const { editor, save } = setup({ ...report, canManageWorkReports: false, officeNotes: clearedNotes }, openPdf);
    expect(editor.getSnapshot().pdf).toMatchObject({ enabled: true });
    expect(openPdf).not.toHaveBeenCalled();
    editor.setWorkspaceConfirmed(false);
    await editor.openPdf();
    expect(openPdf).not.toHaveBeenCalled();
    editor.setWorkspaceConfirmed(true);
    await editor.openPdf();
    expect(openPdf).toHaveBeenCalledExactlyOnceWith({
      viewContext: context, reportId: report.reportId, expected: {
        content: { source: 'original', revision: null },
        officeNotesRevision: clearedNotes.revision, handlingStateRevision: report.handlingState.revision,
      },
    });
    expect(save).not.toHaveBeenCalled();
    expect(editor.getSnapshot()).toMatchObject({ locked: false, pdf: { result: 'opened' } });
    editor.dispose();
    const noCapability = setup().editor;
    expect(noCapability.getSnapshot().pdf).toBeUndefined();
    await noCapability.openPdf();
    noCapability.dispose();
  });

  it('flushes three sections, locks edits, and uses the newest receipt per section', async () => {
    const opening = deferred<WorkReportPdfResult>();
    const openPdf = vi.fn<OpenWorkReportPdf>(() => opening.promise);
    const { editor, save } = setup(report, openPdf);
    const firstNotes = deferred<WorkReportSaveReceipt>();
    const handling = deferred<WorkReportSaveReceipt>();
    const currentNotes = deferred<WorkReportSaveReceipt>();
    const content = deferred<WorkReportSaveReceipt>();
    save.mockImplementation((_reportId, command) => command.section === 'handlingState' ? handling.promise :
      command.section === 'workingCopy' ? content.promise :
      command.officeNotes === 'First' ? firstNotes.promise : currentNotes.promise);

    editor.changeNotes('First');
    await vi.advanceTimersByTimeAsync(1_800);
    editor.changeNotes('Newer note');
    editor.changeHandling('handled');
    editor.openEditor();
    hours(editor, '7,25');
    const preparing = editor.openPdf();
    expect(save.mock.calls.map(([, command]) => command.section)).toEqual(['officeNotes', 'handlingState', 'workingCopy']);
    expect(editor.getSnapshot()).toMatchObject({ locked: true, pdf: { preparing: true, enabled: false } });
    editor.changeNotes('Not allowed');
    hours(editor, '9');
    editor.discard('officeNotes');
    editor.closeEditor();
    expect(editor.getSnapshot()).toMatchObject({ editing: true, officeNotes: { value: 'Newer note' } });
    expect(save.mock.calls[2]![1]).toMatchObject({ content: { entries: [{ workHoursHundredths: 725 }] } });
    await editor.openPdf();
    expect(openPdf).not.toHaveBeenCalled();

    firstNotes.resolve(receipt(save.mock.calls[0]![1]));
    handling.resolve(receipt(save.mock.calls[1]![1]));
    content.resolve({ ...receipt(save.mock.calls[2]![1]), revision: otherRevision });
    await vi.advanceTimersByTimeAsync(0);
    expect(save).toHaveBeenCalledTimes(4);
    const latest = save.mock.calls[3]![1];
    expect(latest).toMatchObject({ section: 'officeNotes', officeNotes: 'Newer note', expectedRevision: revision });
    expect(openPdf).not.toHaveBeenCalled();
    const latestRevision = '66666666-6666-4666-8666-666666666666';
    currentNotes.resolve({ ...receipt(latest), revision: latestRevision });
    await vi.advanceTimersByTimeAsync(0);
    expect(openPdf).toHaveBeenCalledExactlyOnceWith({
      viewContext: context, reportId: report.reportId, expected: {
        content: { source: 'workingCopy', revision: otherRevision },
        officeNotesRevision: latestRevision, handlingStateRevision: revision,
      },
    });
    editor.changeNotes('Still locked');
    await editor.openPdf();
    expect(openPdf).toHaveBeenCalledTimes(1);
    expect(editor.getSnapshot()).toMatchObject({ locked: true, officeNotes: { value: 'Newer note' } });
    opening.resolve(opened);
    await preparing;
    expect(editor.getSnapshot()).toMatchObject({ locked: false, pdf: { preparing: false, result: 'opened' } });
    editor.dispose();
  });

  it.each(['committed', 'unknown'] as const)('waits for the existing lost-response lifecycle (%s)', async status => {
    const openPdf = vi.fn<OpenWorkReportPdf>(async () => opened);
    const { editor, save, lookup, read, close } = setup(report, openPdf);
    save.mockRejectedValueOnce(new Error('Lost save response'));
    editor.changeNotes('Note');
    const preparing = editor.openPdf();
    const command = save.mock.calls[0]![1];
    lookup.mockResolvedValueOnce(status === 'committed'
      ? { reportId: report.reportId, mutationId: command.mutationId, status, receipt: receipt(command) }
      : { reportId: report.reportId, mutationId: command.mutationId, status });
    const fresh = deferred<WorkReportDetail>();
    read.mockReturnValueOnce(fresh.promise);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(lookup.mock.calls[0]?.slice(0, 4)).toEqual([report.reportId, command.mutationId, 'officeNotes', context]);
    expect(read).toHaveBeenCalledTimes(1);
    expect(openPdf).not.toHaveBeenCalled();
    fresh.resolve({ ...report, officeNotes: { text: 'Note', revision } });
    await vi.advanceTimersByTimeAsync(0);
    if (status === 'unknown') {
      expect(openPdf).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(119_000);
      expect(openPdf).not.toHaveBeenCalled();
      expect(editor.getSnapshot()).toMatchObject({ pdf: { result: 'saveBlocked' },
        officeNotes: { phase: 'unresolved', pending: true, value: 'Note', revision: null } });
    } else {
      expect(openPdf).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        expected: expect.objectContaining({ officeNotesRevision: revision }),
      }));
    }
    await preparing;
    expect(save).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
    editor.dispose();
  });

  it.each(['invalid', 'failed', 'conflict'] as const)('keeps the draft and blocks preparation when save is %s', async phase => {
    const openPdf = vi.fn<OpenWorkReportPdf>();
    const { editor, save } = setup(report, openPdf);
    const value = phase === 'invalid' ? 'x'.repeat(10_001) : 'Unconfirmed note';
    save.mockRejectedValueOnce(new WorkReportSaveRejected(phase === 'conflict' ? 'WR_REVISION_CONFLICT' : 'WR_SAVE_FAILED'));
    editor.changeNotes(value);
    await editor.openPdf();
    expect(openPdf).not.toHaveBeenCalled();
    expect(editor.getSnapshot()).toMatchObject({ locked: false, pdf: { result: 'saveBlocked' },
      officeNotes: { value, confirmed: '', phase, revision: null } });
    editor.dispose();
  });

  it('transfers the lock to close without cancelling a write or starting PDF after the save', async () => {
    const openPdf = vi.fn<OpenWorkReportPdf>();
    const { editor, save } = setup(report, openPdf);
    const workspace = createWorkReportWorkspaceLeave(context);
    workspace.setEditor(editor);
    const pending = deferred<WorkReportSaveReceipt>();
    save.mockReturnValueOnce(pending.promise);
    editor.changeNotes('Keep this note');
    const preparing = editor.openPdf();
    const leaving = workspace.guard.prepareLeave('close');
    expect(editor.getSnapshot()).toMatchObject({ locked: true, leaving: true, pdf: { preparing: false, enabled: false } });
    expect(save.mock.calls[0]![3]?.aborted).toBe(false);
    pending.resolve(receipt(save.mock.calls[0]![1]));
    await expect(leaving).resolves.toBe('ready');
    await preparing;
    expect(openPdf).not.toHaveBeenCalled();
    expect(editor.getSnapshot().officeNotes.confirmed).toBe('Keep this note');
    workspace.guard.cancelPrepareLeave();
    expect(editor.getSnapshot()).toMatchObject({ locked: false, pdf: { enabled: true, result: undefined } });
    editor.dispose();
  });

  it.each(['close', 'unconfirmed', 'disposed', 'stale'] as const)('ignores an already sent PDF reply after %s', async reason => {
    const opening = deferred<WorkReportPdfResult>();
    const openPdf = vi.fn<OpenWorkReportPdf>(() => opening.promise);
    const { editor } = setup(report, openPdf);
    const preparing = editor.openPdf();
    await vi.advanceTimersByTimeAsync(0);
    expect(openPdf).toHaveBeenCalledTimes(1);
    if (reason === 'close') {
      await expect(editor.prepareLeave('close')).resolves.toBe('ready');
      editor.cancelPrepareLeave(); // A veto does not allow the old UI result to reappear.
    } else if (reason === 'unconfirmed') {
      editor.setWorkspaceConfirmed(false);
      editor.setWorkspaceConfirmed(true);
    } else if (reason === 'disposed') editor.dispose();
    else editor.contextChanged();
    await editor.openPdf();
    expect(openPdf).toHaveBeenCalledTimes(1);
    opening.resolve(opened);
    await preparing;
    expect(editor.getSnapshot().pdf?.result).toBeUndefined();
    editor.dispose();
  });

  it.each(['revisionConflict', 'forbidden', 'contextChanged'] as const)('requires a fresh view after PDF %s', async result => {
    const openPdf = vi.fn<OpenWorkReportPdf>(async () => result);
    const { editor, read, lookup, save } = setup(report, openPdf);
    await editor.openPdf();
    expect(editor.getSnapshot()).toMatchObject({ locked: false, pdf: { enabled: false } });
    await editor.openPdf();
    expect(openPdf).toHaveBeenCalledTimes(1);
    expect(read).not.toHaveBeenCalled();
    expect(lookup).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    editor.dispose();
  });
});

describe('Work Reports PDF export', () => {
  it('offers export only with the separate capability and a validated handle from the current preview', async () => {
    const open = vi.fn<OpenWorkReportPdf>().mockResolvedValue(opened);
    const save = vi.fn<SaveWorkReportPdf>(async () => 'saved');
    const previewOnly = setup(report, open).editor;
    await previewOnly.openPdf();
    expect(previewOnly.getSnapshot().pdf?.export).toBeUndefined();
    previewOnly.dispose();
    const exportOnly = setup(report, undefined, save).editor;
    expect(exportOnly.getSnapshot().pdf).toBeUndefined();
    await exportOnly.savePdf();
    exportOnly.dispose();

    const { editor } = setup({ ...report, canManageWorkReports: false }, open, save);
    await editor.savePdf();
    open.mockResolvedValueOnce({ ...opened, pdfHandle: 'invalid' });
    await editor.openPdf();
    await editor.savePdf();
    expect(editor.getSnapshot().pdf).toMatchObject({ result: 'failed', export: { available: false } });
    await editor.openPdf();
    expect(editor.getSnapshot().pdf?.export).toMatchObject({ available: true, enabled: true });
    expect(editor.getSnapshot().pdf).not.toHaveProperty('pdfHandle');
    expect(save).not.toHaveBeenCalled();
    await editor.savePdf();
    expect(save).toHaveBeenCalledExactlyOnceWith({ viewContext: context, pdfHandle: opened.pdfHandle });
    expect(editor.getSnapshot().pdf?.export?.result).toBe('saved');
    editor.dispose();
  });

  it('exports the frozen preview only once while the writer is pending, without flushing edits or opening a PDF', async () => {
    const open = vi.fn<OpenWorkReportPdf>(async () => opened);
    const pending = deferred<WorkReportPdfExportResult>();
    const exportPdf = vi.fn<SaveWorkReportPdf>(() => pending.promise);
    const { editor, save, lookup } = setup(report, open, exportPdf);
    await editor.openPdf();
    editor.changeNotes('Unconfirmed changes are not in this preview');
    const exporting = editor.savePdf();
    expect(editor.getSnapshot().pdf).toMatchObject({ enabled: false, export: { enabled: false, saving: true } });
    await editor.savePdf();
    await editor.openPdf();
    pending.resolve('savedCleanupPending');
    await exporting;
    expect(editor.getSnapshot().pdf?.export).toMatchObject({ enabled: true, saving: false, result: 'savedCleanupPending' });
    expect(open).toHaveBeenCalledOnce();
    expect(exportPdf).toHaveBeenCalledExactlyOnceWith({ viewContext: context, pdfHandle: opened.pdfHandle });
    expect(save).not.toHaveBeenCalled();
    expect(lookup).not.toHaveBeenCalled();
    editor.dispose();
  });

  it('does not reuse a handle when a replacement preview fails or uses a different handle', async () => {
    const open = vi.fn<OpenWorkReportPdf>(async () => opened);
    const save = vi.fn<SaveWorkReportPdf>(async () => 'cancelled');
    const { editor } = setup(report, open, save);
    await editor.openPdf();
    open.mockResolvedValueOnce('failed');
    await editor.openPdf();
    await editor.savePdf();
    expect(save).not.toHaveBeenCalled();
    const replacement = '88888888-8888-4888-8888-888888888888';
    open.mockResolvedValueOnce({ ...opened, pdfHandle: replacement });
    await editor.openPdf();
    await editor.savePdf();
    expect(save).toHaveBeenCalledExactlyOnceWith({ viewContext: context, pdfHandle: replacement });
    expect(editor.getSnapshot().pdf?.export).toMatchObject({ enabled: true, result: 'cancelled' });
    editor.dispose();
  });

  it.each(['invalidHandle', 'invalidRequest', 'forbidden', 'contextChanged'] as const)('retires the handle after %s', async result => {
    const open = vi.fn<OpenWorkReportPdf>(async () => opened);
    const save = vi.fn<SaveWorkReportPdf>(async () => result);
    const { editor } = setup(report, open, save);
    await editor.openPdf();
    await editor.savePdf();
    expect(editor.getSnapshot().stale).toBe(result === 'contextChanged');
    expect(editor.getSnapshot().pdf?.export).toMatchObject({ available: false, enabled: false,
      result: result === 'contextChanged' ? undefined : result });
    await editor.savePdf();
    expect(save).toHaveBeenCalledOnce();
    editor.dispose();
  });

  it.each(['unknown result', 'lost reply'] as const)('warns without retry for an %s', async mode => {
    const open = vi.fn<OpenWorkReportPdf>(async () => opened);
    const save = vi.fn<SaveWorkReportPdf>(async () => {
      if (mode === 'lost reply') throw new Error('private');
      return 'outcomeUnknown';
    });
    const { editor, lookup } = setup(report, open, save);
    await editor.openPdf();
    await editor.savePdf();
    expect(editor.getSnapshot().pdf?.export?.result).toBe('outcomeUnknown');
    expect(save).toHaveBeenCalledOnce();
    expect(open).toHaveBeenCalledOnce();
    expect(lookup).not.toHaveBeenCalled();
    editor.dispose();
  });

  it.each(['unconfirmed', 'stale', 'disposed'] as const)('does not carry a late export into a different report scope (%s)', async reason => {
    const open = vi.fn<OpenWorkReportPdf>(async () => opened);
    const pending = deferred<WorkReportPdfExportResult>();
    const save = vi.fn<SaveWorkReportPdf>(() => pending.promise);
    const { editor } = setup(report, open, save);
    await editor.openPdf();
    const exporting = editor.savePdf();
    if (reason === 'unconfirmed') {
      editor.setWorkspaceConfirmed(false);
      editor.setWorkspaceConfirmed(true);
    } else if (reason === 'stale') editor.contextChanged();
    else editor.dispose();
    pending.resolve('saved');
    await exporting;
    expect(editor.getSnapshot().pdf?.export?.result).toBeUndefined();
    await editor.savePdf();
    const nextReport = setup({ ...report, reportId: otherRevision }, open, save).editor;
    await nextReport.savePdf();
    expect(nextReport.getSnapshot().pdf?.export?.available).toBe(false);
    expect(save).toHaveBeenCalledOnce();
    nextReport.dispose();
    editor.dispose();
  });

  it('blocks starting a save during tentative leave without discarding the open preview on veto', async () => {
    const open = vi.fn<OpenWorkReportPdf>(async () => opened);
    const save = vi.fn<SaveWorkReportPdf>(async () => 'cancelled');
    const { editor } = setup(report, open, save);
    await editor.openPdf();
    await expect(editor.prepareLeave('close')).resolves.toBe('ready');
    await editor.savePdf();
    expect(save).not.toHaveBeenCalled();
    editor.cancelPrepareLeave();
    await editor.savePdf();
    expect(save).toHaveBeenCalledExactlyOnceWith({ viewContext: context, pdfHandle: opened.pdfHandle });
    editor.dispose();
  });
});

describe('Work Reports editor autosave and leave', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }));
  afterEach(() => vi.useRealTimers());

  it.each(['read-only', 'legacy response'] as const)('keeps a %s in read mode without issuing writes', async (mode) => {
    const { canManageWorkReports: _capability, ...legacyReport } = report;
    const { editor, save, createId } = setup(mode === 'read-only'
      ? { ...legacyReport, canManageWorkReports: false }
      : legacyReport);
    editor.openEditor();
    editor.changeNotes('Must not autosave');
    editor.changeHandling('handled');
    hours(editor, '7,25');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(editor.getSnapshot()).toMatchObject({
      canManage: false, editing: false, officeNotes: { value: '' }, handlingState: { confirmed: 'unhandled' },
    });
    expect(save).not.toHaveBeenCalled();
    expect(createId).not.toHaveBeenCalled();
    editor.dispose();
  });

  it('does not write on hydration and saves notes and handling independently of invalid content', async () => {
    const { editor, save, createId } = setup();
    expect(editor.getSnapshot().canManage).toBe(true);
    expect(createId).not.toHaveBeenCalled();
    editor.openEditor();
    await vi.advanceTimersByTimeAsync(2_000);
    expect(save).not.toHaveBeenCalled();
    const entry = editor.getSnapshot().workingCopy!.value.entries[0]!;
    hours(editor, '7,');
    editor.changeNotes('Office note');
    editor.changeHandling('handled');
    expect(save).toHaveBeenCalledTimes(1);
    expect(editor.getSnapshot().handlingState.confirmed).toBe('unhandled');
    await vi.advanceTimersByTimeAsync(1_799);
    expect(save).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(save.mock.calls.map(([, command]) => command.section)).toEqual(['handlingState', 'officeNotes']);
    expect(editor.getSnapshot()).toMatchObject({
      handlingState: { confirmed: 'handled' }, officeNotes: { confirmed: 'Office note' }, workingCopy: { phase: 'invalid' },
    });
    hours(editor, '7,25');
    await vi.advanceTimersByTimeAsync(1_800);
    expect(save.mock.calls[2]?.[1]).toMatchObject({
      section: 'workingCopy', expectedRevision: null, content: { entries: [{
        entryId: entry.entryId, workHoursHundredths: 725, materials: [{ materialId: entry.materials?.[0]?.materialId }],
      }] },
    });
    expect(report.content.value.entries[0]?.workHoursHundredths).toBe(800);
    editor.dispose();
  });

  it('flushes on leave and holds a ready lock against late typing and a second transition', async () => {
    const { editor, save } = setup();
    let resolveReceipt!: (result: WorkReportSaveReceipt) => void;
    save.mockReturnValueOnce(new Promise(resolve => { resolveReceipt = resolve; }));
    editor.changeNotes('Pending note');
    const leaving = editor.prepareLeave('workspace-switch');
    await expect(editor.prepareLeave('navigation')).resolves.toBe('blocked');
    expect(save).toHaveBeenCalledTimes(1);
    editor.changeNotes('Late edit');
    resolveReceipt(receipt(save.mock.calls[0]![1]));
    await expect(leaving).resolves.toBe('ready');
    editor.cancelPendingLeave();
    editor.changeNotes('Still locked');
    expect(editor.getSnapshot()).toMatchObject({ locked: true, preparing: false, officeNotes: { value: 'Pending note', phase: 'clean' } });
    editor.cancelPrepareLeave();
    expect(editor.getSnapshot().locked).toBe(false);
    editor.dispose();
  });

  it('keeps the running save, newer draft and leave guard while the same workspace is unconfirmed', async () => {
    const { editor, save, close, createId } = setup();
    let resolveReceipt!: (result: WorkReportSaveReceipt) => void;
    save.mockReturnValueOnce(new Promise(resolve => { resolveReceipt = resolve; }));
    editor.openEditor();
    editor.changeNotes('Already saving');
    await vi.advanceTimersByTimeAsync(1_800);
    const allocatedIds = createId.mock.calls.length;
    editor.changeNotes('Keep this draft');
    editor.setWorkspaceConfirmed(false);
    editor.changeNotes('Not authorized');
    await expect(editor.prepareLeave('workspace-switch')).resolves.toBe('blocked');
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]![3]?.aborted).toBe(false);

    resolveReceipt(receipt(save.mock.calls[0]![1]));
    await vi.advanceTimersByTimeAsync(5_000);
    editor.close('officeNotes');
    await expect(editor.prepareLeave('workspace-switch')).resolves.toBe('blocked');
    expect(editor.getSnapshot()).toMatchObject({ editing: true, officeNotes: {
      value: 'Keep this draft', confirmed: 'Already saving', phase: 'waiting',
    } });
    expect(save).toHaveBeenCalledTimes(1);
    expect(createId).toHaveBeenCalledTimes(allocatedIds);
    expect(close).not.toHaveBeenCalled();

    editor.setWorkspaceConfirmed(true);
    await vi.advanceTimersByTimeAsync(1);
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[1]![1]).toMatchObject({ section: 'officeNotes', expectedRevision: revision, officeNotes: 'Keep this draft' });
    await expect(editor.prepareLeave('workspace-switch')).resolves.toBe('ready');
    editor.dispose();
  });

  it('retains a failed save when a retry read finishes while the same workspace is unconfirmed', async () => {
    const openedReport = { ...report, officeNotes: { text: 'Saved note', revision: otherRevision } };
    const { editor, save, read, lookup, close, createId } = setup(openedReport);
    save.mockRejectedValueOnce(new WorkReportSaveRejected('WR_STORAGE_FULL'));
    editor.changeNotes('Keep this draft');
    await vi.advanceTimersByTimeAsync(1_800);
    const failed = {
      value: 'Keep this draft', confirmed: 'Saved note', revision: otherRevision,
      phase: 'failed', error: 'WR_STORAGE_FULL', pending: false, busy: false,
    };
    expect(editor.getSnapshot().officeNotes).toMatchObject(failed);

    let resolveDetail!: (detail: WorkReportDetail) => void;
    read.mockReturnValueOnce(new Promise(resolve => { resolveDetail = resolve; }));
    editor.retry('officeNotes');
    expect(read).toHaveBeenCalledExactlyOnceWith(report.reportId, context, expect.any(AbortSignal));
    expect(editor.getSnapshot().officeNotes).toMatchObject({ ...failed, busy: true });

    editor.setWorkspaceConfirmed(false);
    resolveDetail(openedReport);
    await vi.advanceTimersByTimeAsync(0);
    expect.soft(editor.getSnapshot().officeNotes).toMatchObject(failed);
    editor.close('officeNotes');
    await expect(editor.prepareLeave('workspace-switch')).resolves.toBe('blocked');
    expect(save).toHaveBeenCalledTimes(1);
    expect(createId).toHaveBeenCalledTimes(1);
    expect(lookup).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();

    editor.setWorkspaceConfirmed(true);
    await vi.advanceTimersByTimeAsync(5_000);
    expect.soft(editor.getSnapshot().officeNotes).toMatchObject(failed);
    expect(read).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledTimes(1);

    let resolveReceipt!: (result: WorkReportSaveReceipt) => void;
    read.mockResolvedValueOnce(openedReport);
    save.mockReturnValueOnce(new Promise(resolve => { resolveReceipt = resolve; }));
    editor.retry('officeNotes');
    await vi.advanceTimersByTimeAsync(0);
    expect(read).toHaveBeenCalledTimes(2);
    expect(read).toHaveBeenLastCalledWith(report.reportId, context, expect.any(AbortSignal));
    expect(save).toHaveBeenCalledTimes(2);
    const [reportId, command, writeContext] = save.mock.calls[1]!;
    expect(reportId).toBe(report.reportId);
    expect(writeContext).toBe(context);
    expect(command).toMatchObject({
      section: 'officeNotes', expectedRevision: otherRevision, officeNotes: 'Keep this draft',
    });
    expect(command.mutationId).not.toBe(save.mock.calls[0]![1].mutationId);
    expect(editor.getSnapshot().officeNotes).toMatchObject({
      ...failed, phase: 'saving', error: undefined, pending: true,
    });

    resolveReceipt(receipt(command));
    await vi.advanceTimersByTimeAsync(5_000);
    expect(editor.getSnapshot().officeNotes).toMatchObject({
      value: 'Keep this draft', confirmed: 'Keep this draft', revision, phase: 'clean',
      error: undefined, pending: false, busy: false,
    });
    expect(save).toHaveBeenCalledTimes(2);
    expect(lookup).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    editor.dispose();
  });

  it('drops a suspended draft when the old workspace editor is disposed', async () => {
    const { editor, save } = setup();
    editor.changeNotes('Workspace A only');
    editor.setWorkspaceConfirmed(false);
    editor.dispose();
    editor.setWorkspaceConfirmed(true);
    const { editor: nextEditor, save: nextSave } = setup();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(save).not.toHaveBeenCalled();
    expect(nextSave).not.toHaveBeenCalled();
    expect(nextEditor.getSnapshot().officeNotes.value).toBe('');
    nextEditor.dispose();
  });

  it('keeps a detail hydrated after workspace ready locked until the same transition releases', async () => {
    const { editor, save } = setup();
    const workspace = createWorkReportWorkspaceLeave(context);
    await expect(workspace.guard.prepareLeave('restore')).resolves.toBe('ready');
    workspace.setEditor(editor);
    editor.openEditor();
    editor.changeNotes('Too late');
    expect(editor.getSnapshot()).toMatchObject({ locked: true, editing: false, officeNotes: { value: '' } });
    expect(save).not.toHaveBeenCalled();
    workspace.guard.cancelPrepareLeave();
    expect(editor.getSnapshot().locked).toBe(false);
    editor.dispose();
  });

  it('resolves a lost response only against the current section and preserves newer live input', async () => {
    const { editor, save, lookup, read } = setup();
    save.mockRejectedValueOnce(new Error('Connection interrupted'));
    editor.changeNotes('First');
    await vi.advanceTimersByTimeAsync(1_800);
    const previous = save.mock.calls[0]![1];
    editor.changeNotes('Second');
    lookup.mockResolvedValueOnce({ reportId: report.reportId, mutationId: previous.mutationId, status: 'committed', receipt: receipt(previous) });
    read.mockResolvedValueOnce({ ...report, officeNotes: { revision, text: 'First' },
      handlingState: { revision: otherRevision, value: 'handled' } });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(lookup.mock.calls[0]?.slice(0, 4)).toEqual([report.reportId, previous.mutationId, 'officeNotes', context]);
    expect(read.mock.calls[0]?.slice(0, 2)).toEqual([report.reportId, context]);
    expect(save).toHaveBeenCalledTimes(1);
    expect(editor.getSnapshot().officeNotes).toMatchObject({ value: 'Second', confirmed: 'First', phase: 'waiting' });
    await vi.advanceTimersByTimeAsync(800);
    expect(save.mock.calls[1]?.[1]).toMatchObject({ officeNotes: 'Second', expectedRevision: revision });
    expect(save.mock.calls[1]?.[1].mutationId).not.toBe(previous.mutationId);
    editor.dispose();
  });

  it('does not PUT again when a matching receipt and fresh detail resolve a lost response', async () => {
    const { editor, save, lookup, read, close } = setup();
    save.mockRejectedValueOnce(new WorkReportSaveRejected('WR_SAVE_OUTCOME_UNKNOWN'));
    editor.changeNotes('Committed before disconnect');
    await vi.advanceTimersByTimeAsync(1_800);
    const command = save.mock.calls[0]![1];
    lookup.mockResolvedValueOnce({ reportId: report.reportId, mutationId: command.mutationId,
      status: 'committed', receipt: receipt(command) });
    let resolveDetail!: (detail: WorkReportDetail) => void;
    read.mockReturnValueOnce(new Promise(resolve => { resolveDetail = resolve; }));
    await vi.advanceTimersByTimeAsync(1_000);
    expect(read).toHaveBeenCalledExactlyOnceWith(report.reportId, context, expect.any(AbortSignal));
    expect(editor.getSnapshot().officeNotes).toMatchObject({ phase: 'checking', pending: true, revision: null });
    resolveDetail({ ...report, officeNotes: { revision, text: 'Committed before disconnect' } });
    await vi.advanceTimersByTimeAsync(125_000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
    expect(editor.getSnapshot().officeNotes).toMatchObject({ phase: 'clean', pending: false, revision });
    editor.dispose();
  });

  it.each(['none', 'field', 'entry ID', 'entry order', 'material field', 'material ID', 'material order', 'revision'] as const)(
    'reconciles a lost working-copy response against the read projection (difference: %s)', async (difference) => {
      const { editor, save, lookup, read, createId } = setup();
      save.mockRejectedValueOnce(new Error('Connection interrupted'));
      editor.openEditor();
      editor.changeWorking(draft => {
        const entry = draft.entries[0]!;
        const material = entry.materials![0]!;
        return { ...draft, entries: [{ ...entry, materials: [] }, { entryId: createId(), hours: '', materials: [
          { ...material, materialId: createId() }, { ...material, materialId: createId(), name: 'Tape' },
        ] }] };
      });
      await vi.advanceTimersByTimeAsync(1_800);
      const command = save.mock.calls[0]![1];
      if (command.section !== 'workingCopy') throw new Error('Expected a working-copy save.');
      const frozen = structuredClone(command);
      const content = structuredClone(command.content);
      const [first, second] = content.entries;
      expect(first!.materials).toEqual([]);
      delete first!.materials;
      switch (difference) {
        case 'field': first!.description = ''; break;
        case 'entry ID': first!.entryId = createId(); break;
        case 'entry order': content.entries.reverse(); break;
        case 'material field': second!.materials![0]!.quantityHundredths++; break;
        case 'material ID': second!.materials![0]!.materialId = createId(); break;
        case 'material order': second!.materials!.reverse(); break;
      }
      lookup.mockResolvedValueOnce({ reportId: report.reportId, mutationId: command.mutationId,
        status: 'committed', receipt: receipt(command) });
      read.mockResolvedValueOnce({ ...report, content: {
        source: 'workingCopy', revision: difference === 'revision' ? otherRevision : revision, value: content,
      } });
      await vi.advanceTimersByTimeAsync(120_000);
      expect(lookup.mock.calls[0]?.slice(0, 4)).toEqual([report.reportId, command.mutationId, 'workingCopy', context]);
      expect(editor.getSnapshot().workingCopy).toMatchObject(difference === 'none'
        ? { phase: 'clean', pending: false, revision }
        : { phase: 'conflict', pending: false, revision: null });
      expect(save).toHaveBeenCalledTimes(1);
      expect(command).toStrictEqual(frozen);
      editor.dispose();
    },
  );

  it('resumes the scheduled poll after an early Check Save reads running', async () => {
    const { editor, save, lookup, read, close } = setup();
    save.mockRejectedValueOnce(new Error('Connection interrupted'));
    editor.changeNotes('Draft');
    await vi.advanceTimersByTimeAsync(2_300);
    const command = save.mock.calls[0]![1];
    const result = { reportId: report.reportId, mutationId: command.mutationId };
    lookup.mockResolvedValueOnce({ ...result, status: 'running' });
    editor.check('officeNotes');
    editor.check('officeNotes');
    await vi.advanceTimersByTimeAsync(0);
    expect(editor.getSnapshot().officeNotes).toMatchObject({ phase: 'checking', pending: true, busy: false });
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(read).not.toHaveBeenCalled();
    lookup.mockResolvedValueOnce({ ...result, status: 'committed', receipt: receipt(command) });
    read.mockResolvedValueOnce({ ...report, officeNotes: { text: 'Draft', revision } });
    await vi.advanceTimersByTimeAsync(499);
    expect(lookup).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(lookup.mock.calls.map(args => args.slice(0, 4))).toEqual([
      [report.reportId, command.mutationId, 'officeNotes', context],
      [report.reportId, command.mutationId, 'officeNotes', context],
    ]);
    expect(editor.getSnapshot().officeNotes).toMatchObject({ phase: 'clean', pending: false, revision });
    expect(save).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
    editor.dispose();
  });

  it('keeps the original deadline when a manual read cannot resolve the save', async () => {
    const { editor, save, lookup, close } = setup();
    save.mockRejectedValueOnce(new Error('Connection interrupted'));
    editor.changeNotes('Draft');
    await vi.advanceTimersByTimeAsync(121_300);
    lookup.mockRejectedValueOnce(new Error('Read interrupted'));
    editor.check('officeNotes');
    await vi.advanceTimersByTimeAsync(499);
    expect(editor.getSnapshot().officeNotes).toMatchObject({ phase: 'checking', pending: true, busy: false });
    const callsBeforeDeadline = lookup.mock.calls.length;
    await vi.advanceTimersByTimeAsync(1);
    expect(editor.getSnapshot().officeNotes).toMatchObject({ phase: 'unresolved', pending: true, value: 'Draft' });
    await vi.advanceTimersByTimeAsync(120_000);
    expect(lookup).toHaveBeenCalledTimes(callsBeforeDeadline);
    expect(save).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
    editor.dispose();
  });

  it('never resends an unknown PUT and can reconcile only after an explicit close', async () => {
    const { editor, save, lookup, read, close } = setup();
    save.mockRejectedValueOnce(new Error('Connection interrupted'));
    editor.changeNotes('Draft');
    await vi.advanceTimersByTimeAsync(121_800);
    expect(editor.getSnapshot().officeNotes).toMatchObject({ value: 'Draft', pending: true, phase: 'unresolved' });
    expect(save).toHaveBeenCalledTimes(1);
    expect(close).not.toHaveBeenCalled();
    expect(lookup).toHaveBeenCalled();
    await expect(editor.prepareLeave('close')).resolves.toBe('blocked');
    editor.discard('officeNotes');
    expect(editor.getSnapshot().officeNotes.value).toBe('Draft');
    const mutationId = save.mock.calls[0]![1].mutationId;
    editor.close('officeNotes');
    await vi.advanceTimersByTimeAsync(0);
    expect(close.mock.calls[0]?.slice(0, 3)).toEqual([report.reportId, mutationId, context]);
    expect(read).toHaveBeenCalledTimes(2);
    expect(editor.getSnapshot().officeNotes).toMatchObject({ pending: false, value: 'Draft', phase: 'paused' });
    expect(save).toHaveBeenCalledTimes(1);
    editor.discard('officeNotes');
    expect(editor.getSnapshot().officeNotes).toMatchObject({ value: '', phase: 'clean' });
    await expect(editor.prepareLeave('close')).resolves.toBe('ready');
    editor.dispose();
  });

  it('does not adopt a newer revision from a historical receipt', async () => {
    const { editor, save, lookup, read } = setup();
    save.mockRejectedValueOnce(new Error('Connection interrupted'));
    editor.changeNotes('Original attempt');
    await vi.advanceTimersByTimeAsync(1_800);
    const command = save.mock.calls[0]![1];
    lookup.mockResolvedValueOnce({ reportId: report.reportId, mutationId: command.mutationId, status: 'committed', receipt: receipt(command) });
    read.mockResolvedValueOnce({ ...report, officeNotes: { revision: otherRevision, text: 'Different' } });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(editor.getSnapshot().officeNotes).toMatchObject({
      pending: false, value: 'Original attempt', revision: null, phase: 'conflict',
    });
    editor.changeNotes('Later input');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(save).toHaveBeenCalledTimes(1);
    editor.dispose();
  });

  it('blocks report reuse and keeps stale-context input when a PUT may have crossed the old runtime', async () => {
    const { editor, save, lookup } = setup();
    save.mockRejectedValueOnce(new WorkReportSaveRejected('WR_CONTEXT_CHANGED'));
    editor.changeNotes('Old workspace input');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(editor.getSnapshot()).toMatchObject({
      stale: true, officeNotes: { pending: true, value: 'Old workspace input', phase: 'unresolved' },
    });
    editor.openEditor();
    editor.changeNotes('Do not use the new context');
    await expect(editor.prepareLeave('workspace-switch')).resolves.toBe('blocked');
    expect(editor.getSnapshot().officeNotes.value).toBe('Old workspace input');
    expect(save).toHaveBeenCalledTimes(1);
    expect(lookup).not.toHaveBeenCalled();
    editor.dispose();
  });
});
