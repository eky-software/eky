import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';

import { createWorkReportPdfExport } from './workReportPdfExport.js';
import { encodeWorkReportPdfExport, readWorkReportPdfExportOutcome, type WorkReportPdfExportOutcome } from './workReportPdfExportProcess.js';
import { readSaveWorkReportPdfRequest } from './workReportPdfProtocol.js';

const id = '11111111-1111-4111-8111-111111111111';
const bytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]);
const destination = 'C:\\synthetic\\report.pdf';
const protectedRoots = ['C:\\eky', 'C:\\Program Files\\Eky'];
const defaultName = 'Tyoraportti.pdf';

function pending<T>() {
  let resolve!: (value: T) => void;
  const task = new Promise<T>(accept => { resolve = accept; });
  return { resolve, task };
}

afterEach(() => vi.useRealTimers());

it('accepts only a bounded context and handle from the renderer, not target or overwrite options', () => {
  const request = { formatVersion: 1, viewContext: id, pdfHandle: id };
  expect(readSaveWorkReportPdfRequest(request)).toEqual(request);
  expect(readSaveWorkReportPdfRequest({ ...request, destination })).toBeUndefined();
  expect(readSaveWorkReportPdfRequest({ ...request, replace: false })).toBeUndefined();
});

it('encodes explicit UTF-8 lengths and exact PDF bytes with a mandatory local protected-root list', () => {
  const chunks = encodeWorkReportPdfExport({ bytes, destination, protectedRoots });
  expect(chunks).toHaveLength(10);
  const frame = Buffer.concat(chunks!);
  expect(frame.subarray(0, 8).toString('ascii')).toBe('EKYPDF1\n');
  expect(frame.readUInt32LE(8)).toBe(2);
  let offset = 12;
  for (const value of [destination, ...protectedRoots]) {
    const size = frame.readUInt32LE(offset);
    expect(size).toBe(Buffer.byteLength(value));
    expect(frame.subarray(offset + 4, offset + 4 + size).toString()).toBe(value);
    offset += 4 + size;
  }
  expect(frame.readUInt32LE(offset)).toBe(bytes.length);
  expect(frame.subarray(offset + 4)).toEqual(Buffer.from(bytes));
  expect(encodeWorkReportPdfExport({ bytes, destination, protectedRoots: [] })).toBeUndefined();
  expect(encodeWorkReportPdfExport({ bytes, destination, protectedRoots: ['../unknown'] })).toBeUndefined();
  expect(encodeWorkReportPdfExport({ bytes, destination: 'relative.pdf', protectedRoots })).toBeUndefined();
  expect(encodeWorkReportPdfExport({ bytes, destination: 'C:\\test\\\udc00.pdf', protectedRoots })).toBeUndefined();
});

it.each([
  ['saved\n', 0, null, true, 'saved'], ['savedCleanupPending\n', 0, null, true, 'savedCleanupPending'],
  ['exists\n', 0, null, false, 'exists'], ['failed\n', 0, null, false, 'failed'],
  ['saved\r\n', 0, null, true, 'unknown'], ['saved\nfailed\n', 0, null, true, 'unknown'],
  ['saved\n', 1, null, true, 'unknown'], ['saved\n', null, 'SIGTERM', true, 'unknown'],
  ['saved\n', 0, null, false, 'unknown'], ['output not part of the protocol\n', 0, null, true, 'unknown'],
] as const)('maps a native result from exactly one line and actual exit (%j, %j, %j, %j)', (line, code, signal, delivered, expected) => {
  expect(readWorkReportPdfExportOutcome(Buffer.from(line), code, signal, delivered)).toBe(expected);
});

it('reads the current archive for each dialog and publishes only to the chosen destination', async () => {
  const directory = join('archive', id);
  const readDefaultDirectory = vi.fn<() => Promise<string | null>>()
    .mockResolvedValueOnce(directory).mockResolvedValueOnce(null).mockRejectedValueOnce(new Error('archive unavailable'));
  const selectTarget = vi.fn<() => Promise<string | undefined>>()
    .mockResolvedValueOnce(destination).mockResolvedValue(undefined);
  const publish = vi.fn(async () => 'saved' as const);
  const exporter = createWorkReportPdfExport({ readDefaultDirectory, selectTarget, publish });
  const current = () => ({ bytes, defaultFileName: defaultName, isCurrent: () => true });

  expect(await exporter.save(current, defaultName)).toMatchObject({ status: 'saved' });
  expect(await exporter.save(current, defaultName)).toMatchObject({ status: 'cancelled' });
  expect(await exporter.save(current, defaultName)).toMatchObject({ status: 'cancelled' });
  expect(selectTarget).toHaveBeenNthCalledWith(3, defaultName);
  expect(selectTarget).toHaveBeenNthCalledWith(1, join(directory, defaultName));
  expect(selectTarget).toHaveBeenNthCalledWith(2, defaultName);
  expect(publish).toHaveBeenCalledExactlyOnceWith(destination, bytes);
});

it('discards the archive lookup when the workspace changes before the dialog opens', async () => {
  const lookup = pending<string | null>();
  const selectTarget = vi.fn();
  const publish = vi.fn();
  const exporter = createWorkReportPdfExport({ readDefaultDirectory: () => lookup.task, selectTarget, publish });
  const saving = exporter.save(() => ({ bytes, defaultFileName: defaultName, isCurrent: () => true }), defaultName);
  await Promise.resolve();
  exporter.cancelDialog();
  expect(await saving).toMatchObject({ status: 'cancelled' });
  lookup.resolve('old-archive');
  await lookup.task;
  expect(selectTarget).not.toHaveBeenCalled();
  expect(publish).not.toHaveBeenCalled();
});

it('releases the caller on context loss before publication but discards the late dialog until it settles', async () => {
  const selection = pending<string | undefined>();
  const selectTarget = vi.fn(async () => selection.task);
  const publish = vi.fn(async () => 'saved' as const);
  let valid = true;
  const getCurrent = () => ({ bytes, defaultFileName: defaultName, isCurrent: () => valid });
  const exporter = createWorkReportPdfExport({ selectTarget, publish });
  const saving = exporter.save(getCurrent, defaultName);
  await Promise.resolve();
  expect(selectTarget).toHaveBeenCalledWith(defaultName);
  valid = false;
  exporter.cancelDialog();
  expect(await saving).toEqual({ formatVersion: 1, status: 'cancelled' });
  expect(await exporter.save(() => ({ bytes, defaultFileName: defaultName, isCurrent: () => true }), defaultName))
    .toMatchObject({ code: 'WR_PDF_UNAVAILABLE' });
  await exporter.stop();
  selection.resolve(destination);
  await selection.task;
  expect(publish).not.toHaveBeenCalled();
});

it('returns unknown at 30 seconds without releasing the owned writer; close joins the same exact bytes', async () => {
  vi.useFakeTimers();
  const publication = pending<WorkReportPdfExportOutcome>();
  const publish = vi.fn(() => publication.task);
  const observe = vi.fn();
  const exporter = createWorkReportPdfExport({ selectTarget: async () => destination, publish, observeUncertain: observe });
  const getCurrent = () => ({ bytes, defaultFileName: defaultName, isCurrent: () => true });
  const result = exporter.save(getCurrent, defaultName);
  await vi.advanceTimersByTimeAsync(0);
  expect(publish).toHaveBeenCalledExactlyOnceWith(destination, bytes);
  await vi.advanceTimersByTimeAsync(30_000);
  expect(await result).toMatchObject({ code: 'WR_PDF_EXPORT_OUTCOME_UNKNOWN' });
  expect(observe).toHaveBeenCalledExactlyOnceWith('unknown');
  expect(exporter.busy()).toBe(true);
  expect(await exporter.save(getCurrent, defaultName)).toMatchObject({ code: 'WR_PDF_UNAVAILABLE' });
  const stopped = vi.fn();
  const stop = exporter.stop().then(stopped);
  await vi.advanceTimersByTimeAsync(100_000);
  expect(stopped).not.toHaveBeenCalled();
  publication.resolve('saved');
  await stop;
  expect(stopped).toHaveBeenCalledOnce();
  expect(exporter.busy()).toBe(false);
});

it('fails closed after the 120-second lifecycle window and does not kill or release the accepted writer', async () => {
  vi.useFakeTimers();
  const publication = pending<WorkReportPdfExportOutcome>();
  const exporter = createWorkReportPdfExport({ selectTarget: async () => destination, publish: () => publication.task });
  const opening = exporter.save(() => ({ bytes, defaultFileName: defaultName, isCurrent: () => true }), defaultName);
  await vi.advanceTimersByTimeAsync(0);
  const stop = expect(exporter.stop()).rejects.toThrow('WORK_REPORT_PDF_EXPORT_DRAIN_UNVERIFIED');
  await vi.advanceTimersByTimeAsync(120_000);
  await stop;
  expect(await opening).toMatchObject({ code: 'WR_PDF_EXPORT_OUTCOME_UNKNOWN' });
  expect(exporter.settlement()).toBeDefined();
  publication.resolve('savedCleanupPending');
  await exporter.settlement();
  expect(exporter.busy()).toBe(false);
  await expect(exporter.stop()).rejects.toThrow('WORK_REPORT_PDF_EXPORT_DRAIN_UNVERIFIED');
});
