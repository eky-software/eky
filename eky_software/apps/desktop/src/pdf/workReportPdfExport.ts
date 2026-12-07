import { join } from 'node:path';

import type { WorkReportPdfExportOutcome } from './workReportPdfExportProcess.js';
import type { SaveWorkReportPdfReply, WorkReportPdfExportFailure } from './workReportPdfProtocol.js';

const publicationMilliseconds = 30_000;
const lifecycleMilliseconds = 120_000;
const cancelled = { formatVersion: 1, status: 'cancelled' } as const;
export const workReportPdfSaveFailed = (code: WorkReportPdfExportFailure): SaveWorkReportPdfReply =>
  ({ formatVersion: 1, status: 'failed', code });

interface ActivePdfExport {
  readonly bytes: Uint8Array;
  readonly defaultFileName: string;
  isCurrent(): boolean;
}

export interface WorkReportPdfExportPorts {
  readDefaultDirectory?(): Promise<string | null>;
  selectTarget(defaultPath: string): Promise<string | undefined>;
  publish(destination: string, bytes: Uint8Array): Promise<WorkReportPdfExportOutcome>;
  observeUncertain?(reason: 'savedCleanupPending' | 'unknown'): void;
}

function bounded<T>(task: Promise<T>, timeoutMs: number, elapsed: () => T): Promise<T> {
  const due = performance.now() + timeoutMs;
  let timer: ReturnType<typeof setTimeout>;
  const deadline = new Promise<T>(resolve => { timer = setTimeout(() => resolve(elapsed()), timeoutMs); });
  return Promise.race([task.then(value => performance.now() >= due ? elapsed() : value), deadline])
    .finally(() => clearTimeout(timer));
}

export function createWorkReportPdfExport(ports: WorkReportPdfExportPorts) {
  let dialog: { cancel(): void } | undefined;
  let writer: Promise<WorkReportPdfExportOutcome> | undefined;
  let stopTask: Promise<void> | undefined;
  let closed = false;

  function observe(reason: 'savedCleanupPending' | 'unknown') {
    try { ports.observeUncertain?.(reason); }
    catch { /* Never change a writer's publication outcome. */ }
  }

  async function save(getCurrent: () => ActivePdfExport | undefined, fileName: string): Promise<SaveWorkReportPdfReply> {
    if (closed || dialog || writer) return workReportPdfSaveFailed('WR_PDF_UNAVAILABLE');
    if (!getCurrent()?.isCurrent()) return workReportPdfSaveFailed('WR_PDF_HANDLE_INVALID');
    let cancel!: () => void;
    const invalidated = new Promise<typeof cancelled>(resolve => { cancel = () => resolve(cancelled); });
    let cancelledBeforeSelection = false;
    const slot = { cancel() { cancelledBeforeSelection = true; cancel(); } };
    dialog = slot;
    // A dialog does not own the bytes or a publication lease.
    const canSelect = () => !closed && !cancelledBeforeSelection && getCurrent()?.isCurrent();
    const answer = Promise.resolve().then(async () => {
      if (!canSelect()) return undefined;
      const directory = ports.readDefaultDirectory ? await ports.readDefaultDirectory().catch(() => null) : null;
      if (!canSelect()) return undefined;
      return ports.selectTarget(directory === null ? fileName : join(directory, fileName));
    })
      .then(destination => ({ destination }), () => ({ error: true } as const))
      .finally(() => { if (dialog === slot) dialog = undefined; });
    const selected = await Promise.race([answer, invalidated]);
    if ('status' in selected) return selected;
    const resource = getCurrent();
    if (closed || !resource?.isCurrent()) return cancelled;
    if ('error' in selected) return workReportPdfSaveFailed('WR_PDF_EXPORT_FAILED');
    if (selected.destination === undefined) return cancelled;
    // Final authority check, lock and spawn all happen in one main-process turn.
    if (dialog || writer) return workReportPdfSaveFailed('WR_PDF_UNAVAILABLE');
    let outcome: Promise<WorkReportPdfExportOutcome>;
    try { outcome = ports.publish(selected.destination, resource.bytes); }
    catch { outcome = Promise.resolve('unknown'); }
    let timedOut = false;
    const task = outcome.catch(() => 'unknown' as const).then(result => {
      if (result === 'savedCleanupPending' || (result === 'unknown' && !timedOut)) observe(result);
      return result;
    }).finally(() => { if (writer === task) writer = undefined; });
    writer = task;
    const result = await bounded<WorkReportPdfExportOutcome>(task, publicationMilliseconds, () => {
      timedOut = true;
      observe('unknown');
      return 'unknown';
    });
    switch (result) {
      case 'saved': return { formatVersion: 1, status: 'saved' };
      case 'savedCleanupPending': return { formatVersion: 1, status: 'saved', cleanupPending: true };
      case 'exists': return workReportPdfSaveFailed('WR_PDF_EXPORT_EXISTS');
      case 'unsupportedDestination': return workReportPdfSaveFailed('WR_PDF_EXPORT_UNSUPPORTED_DESTINATION');
      case 'failed': return workReportPdfSaveFailed('WR_PDF_EXPORT_FAILED');
      case 'unknown': return workReportPdfSaveFailed('WR_PDF_EXPORT_OUTCOME_UNKNOWN');
    }
  }

  return {
    save,
    busy: () => writer !== undefined,
    settlement: () => writer,
    cancelDialog() { dialog?.cancel(); },
    stop() {
      closed = true;
      dialog?.cancel();
      if (stopTask) return stopTask;
      if (!writer) return Promise.resolve();
      stopTask ??= bounded(writer.then(() => true), lifecycleMilliseconds, () => false).then(settled => {
        if (!settled) throw new Error('WORK_REPORT_PDF_EXPORT_DRAIN_UNVERIFIED');
      });
      return stopTask;
    },
  };
}
