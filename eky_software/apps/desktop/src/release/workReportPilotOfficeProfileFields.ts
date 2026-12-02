export type WorkReportPilotOfficeProfile = Readonly<{
  clientId: string; uid: string; firebaseProjectId: string; firebaseProjectNumber: string;
  cloudCompanyId: string; environmentId: string; displayName: string; firebaseApiKey: string;
  ownerConfirmationServiceReady: boolean; officeReadServiceReady: boolean;
}>;

export const workReportPilotOfficeFields = ['version', 'clientId', 'uid', 'firebaseProjectId',
    'firebaseProjectNumber', 'cloudCompanyId', 'environmentId', 'displayName', 'firebaseApiKey', 'windowsFirebaseKeyApproved',
    'ownerConfirmationServiceReady', 'officeReadServiceReady'] as const;

export function parseWorkReportPilotOfficeFields(raw: Record<string, unknown>, clientId: string): WorkReportPilotOfficeProfile | undefined {
  const { uid, firebaseProjectId, firebaseProjectNumber, cloudCompanyId, environmentId, displayName,
    firebaseApiKey, ownerConfirmationServiceReady, officeReadServiceReady } = raw;
  if (raw.version !== 1 || raw.clientId !== clientId || raw.windowsFirebaseKeyApproved !== true ||
      typeof uid !== 'string' || !uid.length || uid.length > 128 || uid.trim() !== uid || /[\u0000-\u001f\u007f]/u.test(uid) ||
      typeof firebaseProjectId !== 'string' || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/u.test(firebaseProjectId) ||
      environmentId !== firebaseProjectId || typeof firebaseProjectNumber !== 'string' || !/^[1-9]\d{0,19}$/u.test(firebaseProjectNumber) ||
      typeof cloudCompanyId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/u.test(cloudCompanyId) ||
      typeof displayName !== 'string' || !displayName || displayName.length > 200 || displayName.trim() !== displayName ||
      /[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/u.test(displayName) ||
      typeof firebaseApiKey !== 'string' || !/^AIza[A-Za-z0-9_-]{35}$/u.test(firebaseApiKey) ||
      typeof ownerConfirmationServiceReady !== 'boolean' || typeof officeReadServiceReady !== 'boolean' ||
      (!ownerConfirmationServiceReady && !officeReadServiceReady)) return undefined;
  return Object.freeze({ clientId, uid, firebaseProjectId, firebaseProjectNumber, cloudCompanyId, environmentId,
    displayName, firebaseApiKey, ownerConfirmationServiceReady, officeReadServiceReady });
}
