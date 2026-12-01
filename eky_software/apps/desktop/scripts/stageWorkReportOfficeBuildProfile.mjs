import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseWorkReportPilotOfficeFields, workReportPilotOfficeFields } from '../src/release/workReportPilotOfficeProfileFields.ts';
import { hasExactDataKeys, isPlainDataRecord } from '../src/workspaces/registry/workspaceRegistryValueShape.ts';
import { approvedPilotClientIdSha256 } from './stageWorkReportGoogleBuildPin.mjs';

// Set only after an explicit Windows API key and service availability review.
// The digest covers the complete UTF-8 input, including whitespace and the readiness fields.
const approvedOfficeProfileSha256 = 'f6f18592bc910df2377676f61b05e20efd6c5b47e16e3329b67ea0a727e1c3c3';
const modulePrefix = 'export const workReportPilotOfficeBuildProfile = ';
const disabledModule = modulePrefix + 'undefined;\n';
const invalid = () => new Error('WORK_REPORT_PILOT_OFFICE_PROFILE_INVALID');
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

export async function readApprovedWorkReportOfficeModule({
  repositoryRoot, pilotBuild, workReportPilot, officeDigest = approvedOfficeProfileSha256, clientDigest = approvedPilotClientIdSha256,
}) {
  if (!workReportPilot) return disabledModule;
  if (!pilotBuild) throw invalid();
  const path = join(repositoryRoot, '.eky-local', 'work-reports', 'pilot-office-profile.json');
  try {
    if (officeDigest === undefined) {
      try { await lstat(path); } catch (error) { if (error?.code === 'ENOENT') return disabledModule; throw error; }
      throw invalid();
    }
    if (!/^[a-f0-9]{64}$/u.test(officeDigest)) throw invalid();
    const selected = await lstat(path);
    if (!selected.isFile() || selected.nlink !== 1) throw invalid();
    const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK | (constants.O_NOFOLLOW ?? 0));
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.dev !== selected.dev || stat.ino !== selected.ino || stat.nlink !== 1 || stat.size < 1 || stat.size > 4096) throw invalid();
      const buffer = Buffer.alloc(4097);
      const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
      const bytes = buffer.subarray(0, bytesRead);
      if (bytesRead !== stat.size || sha256(bytes) !== officeDigest) throw invalid();
      const raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
      if (!isPlainDataRecord(raw) || !hasExactDataKeys(raw, workReportPilotOfficeFields) ||
          typeof raw.clientId !== 'string' || sha256(raw.clientId) !== clientDigest ||
          !parseWorkReportPilotOfficeFields(raw, raw.clientId)) throw invalid();
      return modulePrefix + JSON.stringify(raw) + ';\n';
    } finally { await file.close(); }
  } catch { throw invalid(); }
}

export function stageWorkReportOfficeModule(applicationStage, moduleSource) {
  return writeFile(join(applicationStage, 'dist', 'release', 'workReportPilotOfficeBuildProfile.js'), moduleSource);
}
