import { utilityProcess } from 'electron';
import { dirname } from 'node:path';
import { createDesktopBackendEnvironment } from '../runtime/backendEnvironment.js';
import { assertPackedOfficeDeviceEntry } from './officeDeviceArchive.js';
import {
  officeDeviceSignatureLength, officeDeviceSpkiLength, officeDeviceUnavailable, officeDeviceUtilityEntry,
  parseOfficeDeviceOperation, type OfficeDeviceOperation,
} from './officeDeviceNativeContract.js';

const officeDeviceTimeoutMs = 5_000;
const maxOfficeDeviceOperations = 2;

export function createOfficeDeviceProcess(archivePath: string) {
  let active = 0;
  return async (input: OfficeDeviceOperation, signal: AbortSignal): Promise<Buffer> => {
    if (signal.aborted || active >= maxOfficeDeviceOperations) throw officeDeviceUnavailable();
    const command = parseOfficeDeviceOperation(input);
    active++;
    return new Promise<Buffer>((resolve, reject) => {
      let child: ReturnType<typeof utilityProcess.fork> | undefined;
      let result: Buffer | undefined;
      let settled = false;
      let stopping = false;
      const expectedLength = command.op === 'sign' ? officeDeviceSignatureLength : officeDeviceSpkiLength;

      function settle(value?: Buffer) {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        signal.removeEventListener('abort', fail);
        if (value && !signal.aborted) resolve(value);
        else reject(officeDeviceUnavailable());
      }

      function fail() {
        if (settled) return;
        stopping = true;
        settle();
        // Keep the operation slot until the child actually exits even if
        // kill() fails or the caller has already returned.
        try { child?.kill(); } catch { /* Exit remains the ownership fence. */ }
      }

      signal.addEventListener('abort', fail, { once: true });
      const timeout = setTimeout(fail, officeDeviceTimeoutMs);

      void assertPackedOfficeDeviceEntry(archivePath, officeDeviceUtilityEntry).then(({ path }) => {
        if (settled || signal.aborted) {
          active--;
          fail();
          return;
        }
        try {
          const env = createDesktopBackendEnvironment();
          delete env.PATH;
          child = utilityProcess.fork(path, [], {
            cwd: dirname(archivePath), env, execArgv: [], stdio: 'ignore', serviceName: 'Eky Office Device',
          });
          child.on('error', fail);
          child.once('exit', code => {
            active--;
            settle(!stopping && code === 0 ? result : undefined);
          });
          child.once('spawn', () => {
            if (settled) return;
            try { child?.postMessage(command); } catch { fail(); }
          });
          child.on('message', (message: unknown) => {
            if (settled) return;
            if (result || !(message instanceof Uint8Array) || message.byteLength !== expectedLength) {
              fail();
              return;
            }
            result = Buffer.from(message);
            // The one-shot utility exits only after the parent acknowledges
            // the complete reply. This avoids dropping a reply on process exit.
            try { child?.postMessage('received'); } catch { fail(); }
          });
        } catch {
          if (!child) active--;
          fail();
        }
      }, () => {
        active--;
        fail();
      });
      if (signal.aborted) fail();
    });
  };
}
