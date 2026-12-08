import type { MessageBoxOptions } from 'electron';
import { execFile } from 'node:child_process';
import { createHash, createPublicKey } from 'node:crypto';
import { isAbsolute } from 'node:path';
import { promisify } from 'node:util';

const executeFile = promisify(execFile);

// Called only by main with the verified installation path and its own window.
export async function showOfficeDeviceFingerprint({ signerPath, window, showMessage, signal, isCurrent }: {
  signerPath: string; window: { isDestroyed(): boolean }; signal: AbortSignal; isCurrent(): boolean;
  showMessage(options: MessageBoxOptions): Promise<unknown>;
}, run = executeFile) {
  if (!isAbsolute(signerPath) || signal.aborted || !isCurrent() || window.isDestroyed()) return false;
  const { stdout } = await run(signerPath, ['read-public'], {
    signal, timeout: 5000, maxBuffer: 256, encoding: 'buffer', windowsHide: true,
    env: { SystemRoot: process.env.SystemRoot },
  });
  if (!Buffer.isBuffer(stdout) || stdout.length !== 91) throw new Error('office_device_fingerprint_invalid');
  const key = createPublicKey({ key: stdout, format: 'der', type: 'spki' });
  if (key.asymmetricKeyType !== 'ec' || key.asymmetricKeyDetails?.namedCurve !== 'prime256v1' ||
      !key.export({ format: 'der', type: 'spki' }).equals(stdout)) throw new Error('office_device_fingerprint_invalid');
  const fingerprint = createHash('sha256').update(stdout).digest('hex').toUpperCase().match(/../g)!.join(':');
  if (signal.aborted || !isCurrent() || window.isDestroyed()) return false;
  await showMessage({ signal,
    type: 'info', title: 'EKY · Toimistokoneen käyttöönotto',
    message: 'Tämän Windows-käyttäjän toimistoavain',
    detail: 'Vertaa kaikkia neljää riviä hyväksyttävän avaimen SHA-256-sormenjälkeen.\n\n' +
      [0, 24, 48, 72].map(start => fingerprint.slice(start, start + 23)).join('\n'),
    buttons: ['Sulje'], defaultId: 0, cancelId: 0, noLink: true,
  });
  return true;
}
