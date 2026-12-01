import { platform } from 'node:os';

import { readWorkReportPilotGoogleClientId } from '../release/workReportPilotGoogleClientId.js';
import { workReportPilotOfficeBuildProfile } from '../release/workReportPilotOfficeBuildProfile.js';
import { parseWorkReportPilotOfficeFields, workReportPilotOfficeFields, type WorkReportPilotOfficeProfile } from '../release/workReportPilotOfficeProfileFields.js';
import { hasExactDataKeys, isPlainDataRecord } from '../workspaces/registry/workspaceRegistryValueShape.js';

export type { WorkReportPilotOfficeProfile } from '../release/workReportPilotOfficeProfileFields.js';

export function readWorkReportPilotOfficeProfile(input: Parameters<typeof readWorkReportPilotGoogleClientId>[0]):
WorkReportPilotOfficeProfile | undefined {
  if (platform() !== 'win32') return undefined;
  const clientId = readWorkReportPilotGoogleClientId(input);
  const raw = workReportPilotOfficeBuildProfile;
  if (!clientId || !isPlainDataRecord(raw) || !hasExactDataKeys(raw, workReportPilotOfficeFields)) return undefined;
  return parseWorkReportPilotOfficeFields(raw, clientId);
}
