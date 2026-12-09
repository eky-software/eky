import { app, utilityProcess } from 'electron';
import { dirname } from 'node:path';
import { createDesktopBackendEnvironment } from '../runtime/backendEnvironment.js';
import { assertPackedOfficeDeviceEntry } from './officeDeviceArchive.js';
import {
  officeDeviceCleanupUnverified, officeDeviceSignatureLength, officeDeviceSpkiLength, officeDeviceUnavailable,
  officeDeviceUtilityEntry, parseOfficeDeviceOperation, type OfficeDeviceOperation,
} from './officeDeviceNativeContract.js';
import { createOfficeDeviceTemp } from './officeDeviceTemp.js';

const officeDeviceTimeoutMs = 5_000;
const officeDeviceCleanupMs = 1_500;
const maxOfficeDeviceOperations = 2;

export function createOfficeDeviceProcess(archivePath: string) {
  let active = 0;
  return async (input: OfficeDeviceOperation, signal: AbortSignal): Promise<Buffer> => {
    if (signal.aborted || active >= maxOfficeDeviceOperations) throw officeDeviceUnavailable();
    const command = parseOfficeDeviceOperation(input);
    active++;
    return new Promise<Buffer>((resolve, reject) => {
      let child: ReturnType<typeof utilityProcess.fork> | undefined;
      let scratch: Awaited<ReturnType<typeof createOfficeDeviceTemp>> | undefined;
      let result: Buffer | undefined;
      let cleanupTimer: ReturnType<typeof setTimeout> | undefined;
      let settled = false;
      let stopping = false;
      let closing = false;
      const expectedLength = command.op === 'sign' ? officeDeviceSignatureLength : officeDeviceSpkiLength;

      function settle(value?: Buffer, error?: Error) {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        clearTimeout(cleanupTimer);
        signal.removeEventListener('abort', stop);
        if (value && !signal.aborted) resolve(value);
        else reject(error ?? officeDeviceUnavailable());
      }

      function startCleanupDeadline() {
        clearTimeout(timeout);
        if (!settled && !cleanupTimer) {
          cleanupTimer = setTimeout(() => settle(undefined, officeDeviceCleanupUnverified()), officeDeviceCleanupMs);
        }
      }

      function finish(value?: Buffer) {
        if (closing) return;
        closing = true;
        startCleanupDeadline();
        // Keep the slot until the child exits and its scratch has actually
        // been removed. Even a late exit after the public deadline cleans it.
        void (scratch?.remove() ?? Promise.resolve()).then(() => {
          active--;
          settle(stopping ? undefined : value);
        }, () => settle(undefined, officeDeviceCleanupUnverified()));
      }

      function killChild() {
        try { child?.kill(); } catch { /* Wait for observed exit. */ }
      }

      function stop() {
        if (settled || stopping) return;
        stopping = true;
        startCleanupDeadline();
        if (!closing) killChild();
      }

      async function launch() {
        const { path } = await assertPackedOfficeDeviceEntry(archivePath, officeDeviceUtilityEntry);
        if (stopping) { finish(); return; }
        scratch = await createOfficeDeviceTemp(app.getPath('temp'));
        if (stopping) { finish(); return; }

        const env = createDesktopBackendEnvironment();
        delete env.PATH;
        env.TEMP = scratch.path;
        env.TMP = scratch.path;
        child = utilityProcess.fork(path, [], {
          cwd: dirname(archivePath), env, execArgv: [], stdio: 'ignore', serviceName: 'Eky Office Device',
        });
        child.once('exit', code => finish(code === 0 ? result : undefined));
        child.on('error', stop);
        child.once('spawn', () => {
          if (stopping) { killChild(); return; }
          try { child?.postMessage(command); } catch { stop(); }
        });
        child.on('message', (message: unknown) => {
          if (stopping || closing) return;
          if (result || !(message instanceof Uint8Array) || message.byteLength !== expectedLength) {
            stop();
            return;
          }
          result = Buffer.from(message);
          // The one-shot utility exits only after the parent acknowledges
          // the complete reply. This avoids dropping a reply on process exit.
          try { child?.postMessage('received'); } catch { stop(); }
        });
      }

      const timeout = setTimeout(stop, officeDeviceTimeoutMs);
      signal.addEventListener('abort', stop, { once: true });
      void launch().catch(error => {
        if (child) stop();
        else if (error instanceof Error && error.message === 'office_device_cleanup_unverified') {
          settle(undefined, officeDeviceCleanupUnverified());
        } else finish();
      });
      if (signal.aborted) stop();
    });
  };
}
