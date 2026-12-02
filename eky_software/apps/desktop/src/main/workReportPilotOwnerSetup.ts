import { shell } from 'electron';

import type { readWorkReportPilotGoogleClientId } from '../release/workReportPilotGoogleClientId.js';
import type { WorkReportOfficeSession } from './workReportFirebaseSession.js';
import type { createWorkReportOfficeSetupSession } from './workReportOfficeSetupSession.js';
import { createWorkReportOwnerApprovalClient } from './workReportOwnerApprovalClient.js';
import type { createWorkReportGoogleSignIn } from './workReportGoogleSignIn.js';
import type { WorkReportOwnerSetupPort } from './workReportOwnerSetup.js';
import { readWorkReportPilotOfficeProfile, type WorkReportPilotOfficeProfile } from './workReportPilotOfficeAccess.js';

type SetupSession = ReturnType<ReturnType<typeof createWorkReportOfficeSetupSession>['readOfficeSession']>;
type ReadWorkReportOwnerOfficeSession = () => SetupSession | WorkReportOfficeSession;

type PilotOptions = {
  workReportPilotOfficeProfile?: WorkReportPilotOfficeProfile;
  workReportOfficeSignIn?: ReturnType<typeof createWorkReportGoogleSignIn>;
  workReportOwnerSetup?: WorkReportOwnerSetupPort;
};

export async function createWorkReportPilotMainOptions(
  application: Parameters<typeof readWorkReportPilotGoogleClientId>[0],
  clientId: string | undefined,
  readRuntimeSession: ReadWorkReportOwnerOfficeSession,
): Promise<PilotOptions> {
  if (process.platform !== 'win32' || !application.isPackaged || !clientId) return {};
  try {
    const profile = readWorkReportPilotOfficeProfile(application);
    if (!profile || profile.clientId !== clientId ||
        (profile.ownerConfirmationServiceReady !== true && profile.officeReadServiceReady !== true)) return {};
    const { environmentId, firebaseProjectId, cloudCompanyId, displayName, firebaseApiKey, uid } = profile;
    const cloud = Object.freeze({ environmentId, firebaseProjectId, cloudCompanyId, displayName });
    function readOfficeSession() {
      const session = readRuntimeSession();
      if (session && (session.purpose === 'ownerSetup' || session.purpose === 'confirmedOffice') &&
          session.uid === uid && session.firebaseProjectId === firebaseProjectId && session.cloudCompanyId === cloudCompanyId &&
          !session.signal.aborted && session.isCurrent()) return session;
      return undefined;
    }
    const { createWorkReportGoogleSignIn } = await import('./workReportGoogleSignIn.js');
    const { createWorkReportDesktopOAuthSetup } = await import('./workReportDesktopOAuthSetup.js');
    const { readDesktopClientSecret } = createWorkReportDesktopOAuthSetup(clientId);
    const signIn = createWorkReportGoogleSignIn({
      clientId, firebaseProjectId, firebaseApiKey, readDesktopClientSecret,
      openSystemBrowser: url => shell.openExternal(url),
    });
    const office = { workReportPilotOfficeProfile: profile, workReportOfficeSignIn: signIn };
    if (profile.ownerConfirmationServiceReady !== true) return office;
    return {
      ...office,
      workReportOwnerSetup: {
        readCloudCompany: () => cloud,
        verifyApproval: createWorkReportOwnerApprovalClient({
          firebaseProjectId, cloudCompanyId, readOfficeSession, freshGoogleSignIn: signIn,
        }),
      },
    };
  } catch {
    // Other desktop features remain usable if the pilot dependencies are unavailable.
    return {};
  }
}
