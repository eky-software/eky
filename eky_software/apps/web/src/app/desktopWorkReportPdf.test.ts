import { readWorkReportViewContext } from '@eky/api-client';
import { describe, expect, it, vi } from 'vitest';

import type { WorkReportPdfTarget } from '../features/workReports/WorkReportsPage.js';
import type { EkyDesktopApi } from './desktopBridge.js';
import { desktopBusinessUrl } from './desktopWorkReportContext.js';
import { getDesktopSaveWorkReportPdf, getDesktopWorkReportPdf } from './desktopWorkReportPdf.js';

const pdfHandle = '11111111-1111-4111-8111-111111111111';
const request: WorkReportPdfTarget = {
  viewContext: readWorkReportViewContext('22222222-2222-4222-8222-222222222222')!,
  reportId: '33333333-3333-4333-8333-333333333333',
  expected: {
    content: { source: 'original', revision: null },
    officeNotesRevision: null,
    handlingStateRevision: '44444444-4444-4444-8444-444444444444',
  },
};
const opened = { formatVersion: 1, status: 'opened', pdfHandle };

function target(openWorkReportPdf: EkyDesktopApi['openWorkReportPdf'], href = desktopBusinessUrl) {
  return { location: { href } as Location, ekyDesktop: { openWorkReportPdf } as EkyDesktopApi };
}

describe('desktop Work Reports PDF adapter', () => {
  it('has no browser, selector or missing-bridge fallback', () => {
    const open = vi.fn(async () => opened);
    for (const href of ['http://127.0.0.1:5173/', `${desktopBusinessUrl}#workspace-selector`, `${desktopBusinessUrl}?other`]) {
      expect(getDesktopWorkReportPdf(target(open, href))).toBeUndefined();
    }
    expect(getDesktopWorkReportPdf(target(undefined))).toBeUndefined();
    expect(open).not.toHaveBeenCalled();
  });

  it('explicitly opens via the v1 DTO and returns only the validated handle to the report controller', async () => {
    const open = vi.fn(async () => opened);
    const capability = getDesktopWorkReportPdf(target(open))!;
    expect(open).not.toHaveBeenCalled();
    await expect(capability(request)).resolves.toEqual({ status: 'opened', pdfHandle });
    expect(open).toHaveBeenCalledExactlyOnceWith({ formatVersion: 1, ...request });
  });

  it.each([
    null,
    { ...opened, formatVersion: 2 },
    { ...opened, pdfHandle: 'not-a-handle' },
    { ...opened, path: 'private' },
    { formatVersion: 1, status: 'failed', code: 'WR_FORBIDDEN', path: 'private' },
    { formatVersion: 1, status: 'failed', code: 'untrusted error text' },
  ])('does not use malformed or unrecognized replies', async reply => {
    const capability = getDesktopWorkReportPdf(target(async () => reply))!;
    await expect(capability(request)).resolves.toBe('failed');
  });

  it.each([
    ['WR_CONTEXT_CHANGED', 'contextChanged'],
    ['WR_REVISION_CONFLICT', 'revisionConflict'],
    ['WR_FORBIDDEN', 'forbidden'],
    ['WR_NOT_FOUND', 'notFound'],
    ['WR_PDF_UNAVAILABLE', 'unavailable'],
    ['WR_PDF_FAILED', 'failed'],
  ])('maps only safe failure code %s', async (code, result) => {
    const capability = getDesktopWorkReportPdf(target(async () => ({ formatVersion: 1, status: 'failed', code })))!;
    await expect(capability(request)).resolves.toBe(result);
  });

  it('rejects a reply if the business document is no longer current', async () => {
    const open = vi.fn(async () => opened);
    const desktop = target(open);
    const capability = getDesktopWorkReportPdf(desktop)!;
    const pending = capability(request);
    desktop.location.href = `${desktopBusinessUrl}#workspace-selector`;
    await expect(pending).resolves.toBe('contextChanged');
    await expect(capability(request)).resolves.toBe('contextChanged');
    expect(open).toHaveBeenCalledTimes(1);
  });
});

const saveRequest = { viewContext: request.viewContext, pdfHandle };
const saved = { formatVersion: 1, status: 'saved' };
const cancelled = { formatVersion: 1, status: 'cancelled' };
function exportTarget(saveWorkReportPdf: EkyDesktopApi['saveWorkReportPdf'], href = desktopBusinessUrl) {
  return { location: { href } as Location, ekyDesktop: { saveWorkReportPdf } as EkyDesktopApi };
}

describe('desktop Work Reports PDF export adapter', () => {
  it('has no browser, selector or missing-bridge fallback', () => {
    const save = vi.fn(async () => saved);
    for (const href of ['http://127.0.0.1:5173/', `${desktopBusinessUrl}#workspace-selector`, `${desktopBusinessUrl}?other`]) {
      expect(getDesktopSaveWorkReportPdf(exportTarget(save, href))).toBeUndefined();
    }
    expect(getDesktopSaveWorkReportPdf(exportTarget(undefined))).toBeUndefined();
    expect(save).not.toHaveBeenCalled();
  });

  it.each([
    [saved, 'saved'], [{ ...saved, cleanupPending: true }, 'savedCleanupPending'], [cancelled, 'cancelled'],
  ])('sends only the v1 save DTO and maps %j', async (reply, result) => {
    const save = vi.fn(async () => reply);
    const capability = getDesktopSaveWorkReportPdf(exportTarget(save))!;
    expect(save).not.toHaveBeenCalled();
    await expect(capability({ ...saveRequest, ...{ path: 'private', bytes: [1] } })).resolves.toBe(result);
    expect(save).toHaveBeenCalledExactlyOnceWith({ formatVersion: 1, ...saveRequest });
  });

  it('does not call the bridge with an invalid handle', async () => {
    const save = vi.fn(async () => saved);
    const capability = getDesktopSaveWorkReportPdf(exportTarget(save))!;
    await expect(capability({ ...saveRequest, pdfHandle: 'not-a-handle' })).resolves.toBe('invalidRequest');
    expect(save).not.toHaveBeenCalled();
  });

  it.each([
    ['WR_CONTEXT_CHANGED', 'contextChanged'], ['WR_FORBIDDEN', 'forbidden'], ['WR_INVALID_REQUEST', 'invalidRequest'],
    ['WR_PDF_HANDLE_INVALID', 'invalidHandle'], ['WR_PDF_UNAVAILABLE', 'unavailable'], ['WR_PDF_EXPORT_EXISTS', 'exists'],
    ['WR_PDF_EXPORT_UNSUPPORTED_DESTINATION', 'unsupportedDestination'], ['WR_PDF_EXPORT_FAILED', 'failed'],
    ['WR_PDF_EXPORT_OUTCOME_UNKNOWN', 'outcomeUnknown'],
  ])('maps only safe export failure code %s', async (code, result) => {
    const capability = getDesktopSaveWorkReportPdf(exportTarget(async () => ({ formatVersion: 1, status: 'failed', code })))!;
    await expect(capability(saveRequest)).resolves.toBe(result);
  });

  it.each([
    null, { ...saved, formatVersion: 2 }, { ...saved, path: 'private' }, { ...saved, cleanupPending: false },
    { ...saved, cleanupPending: true, bytes: [1] }, { ...cancelled, cleanupPending: true },
    { formatVersion: 1, status: 'failed', code: 'WR_PDF_EXPORT_FAILED', path: 'private' },
    { formatVersion: 1, status: 'failed', code: 'untrusted error text' },
  ])('cannot confirm a malformed or unrecognized export reply', async reply => {
    const capability = getDesktopSaveWorkReportPdf(exportTarget(async () => reply))!;
    await expect(capability(saveRequest)).resolves.toBe('outcomeUnknown');
  });

  it('treats a lost reply as unknown and does not retry the write', async () => {
    const save = vi.fn().mockRejectedValue(new Error('private'));
    const capability = getDesktopSaveWorkReportPdf(exportTarget(save))!;
    await expect(capability(saveRequest)).resolves.toBe('outcomeUnknown');
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('does not deliver a late result or submit again outside the business document', async () => {
    const save = vi.fn(async () => saved);
    const desktop = exportTarget(save);
    const capability = getDesktopSaveWorkReportPdf(desktop)!;
    const pending = capability(saveRequest);
    desktop.location.href = `${desktopBusinessUrl}#workspace-selector`;
    await expect(pending).resolves.toBe('contextChanged');
    await expect(capability(saveRequest)).resolves.toBe('contextChanged');
    expect(save).toHaveBeenCalledTimes(1);
  });
});
