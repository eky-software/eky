import type { MessageBoxOptions } from 'electron';
import { createHash, randomBytes, verify } from 'node:crypto';
import type { InstalledOfficeDevice } from './installedOfficeDevice.js';
import { officeDeviceSignatureLength, officeDeviceUnavailable, parseOfficeDeviceSpki } from './officeDeviceNativeContract.js';

const possessionDomain = Buffer.from('eky.work-report-office-device-local-possession.v1\0', 'ascii');

// Owner setup supplies a current, main-owned window and the installed device capability.
export async function showOfficeDeviceFingerprint({ device, window, showMessage, signal, isCurrent }: {
  device: InstalledOfficeDevice; window: { isDestroyed(): boolean }; signal: AbortSignal; isCurrent(): boolean;
  showMessage(options: MessageBoxOptions): Promise<unknown>;
}) {
  const current = () => !signal.aborted && isCurrent() && !window.isDestroyed();
  if (!current()) return false;
  const pinned = parseOfficeDeviceSpki(device.policy.publicSpki);
  const spki = await device.readPublic(signal);
  if (!current()) return false;
  if (!spki.equals(pinned.bytes)) throw officeDeviceUnavailable();

  const challenge = Buffer.concat([possessionDomain, randomBytes(32)]);
  const signature = await device.sign(createHash('sha256').update(challenge).digest(), signal);
  if (!current()) return false;
  if (!Buffer.isBuffer(signature) || signature.length !== officeDeviceSignatureLength ||
      !verify('sha256', challenge, { key: pinned.key, dsaEncoding: 'ieee-p1363' }, signature)) throw officeDeviceUnavailable();

  const fingerprint = createHash('sha256').update(spki).digest('hex').toUpperCase().match(/../g)!.join(':');
  await showMessage({ signal,
    type: 'info', title: 'EKY · Toimistokoneen käyttöönotto',
    message: 'Tämän Windows-käyttäjän toimistoavain',
    detail: 'Vertaa kaikkia neljää riviä hyväksyttävän avaimen SHA-256-sormenjälkeen.\n\n' +
      [0, 24, 48, 72].map(start => fingerprint.slice(start, start + 23)).join('\n'),
    buttons: ['Sulje'], defaultId: 0, cancelId: 0, noLink: true,
  });
  return current();
}
