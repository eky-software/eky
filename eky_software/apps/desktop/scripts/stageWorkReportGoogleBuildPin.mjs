import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { open, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { assertWorkReportGoogleClientId } from '../src/main/workReportGoogleBrowserLogin.ts';

// The owner-approved SHA-256 of the UTF-8 public client ID belongs in the reviewed build source.
export const approvedPilotClientIdSha256 = '58a198fe7163749e7cefbac141c7cb22a0facb8155677fa34163ef451a1dcbde';

export async function stageWorkReportGoogleBuildPin({
  applicationStage, repositoryRoot, pilotBuild, workReportPilot = false, approvedDigest = approvedPilotClientIdSha256,
}) {
  const modulePath = join(applicationStage, 'dist', 'release', 'workReportPilotGoogleBuildPin.js');
  const declaration = 'export const workReportPilotGoogleBuildPin = ';
  // Clear the staged value even if a later read fails or the directory is reused.
  await writeFile(modulePath, declaration + 'undefined;\n');
  if (!workReportPilot) return;
  if (!pilotBuild) throw Error('WORK_REPORT_PILOT_GOOGLE_PROFILE_INVALID');

  let clientId;
  try {
    if (!/^[a-f0-9]{64}$/u.test(approvedDigest)) throw Error();
    const profile = await open(join(repositoryRoot, '.eky-local', 'work-reports', 'pilot-desktop-client-id.txt'),
      constants.O_RDONLY | constants.O_NONBLOCK);
    try {
      const info = await profile.stat();
      if (!info.isFile() || info.size < 1 || info.size > 256) throw Error();
      const buffer = Buffer.alloc(257);
      const { bytesRead } = await profile.read(buffer, 0, buffer.length, 0);
      if (bytesRead !== info.size) throw Error();
      clientId = buffer.toString('utf8', 0, bytesRead).replace(/\r?\n$/u, '');
      assertWorkReportGoogleClientId(clientId);
      if (createHash('sha256').update(clientId).digest('hex') !== approvedDigest) throw Error();
    } finally {
      await profile.close();
    }
  } catch {
    throw Error('WORK_REPORT_PILOT_GOOGLE_PROFILE_INVALID');
  }
  await writeFile(modulePath, declaration + JSON.stringify(clientId) + ';\n');
}
