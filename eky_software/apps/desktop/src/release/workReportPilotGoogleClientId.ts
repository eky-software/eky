import { isAbsolute, join, normalize } from 'node:path';

import { assertWorkReportGoogleClientId } from '../main/workReportGoogleBrowserLogin.js';
import { readDesktopPackageMode } from './desktopPackageModeReader.js';
import { workReportPilotGoogleBuildPin } from './workReportPilotGoogleBuildPin.js';

export function readWorkReportPilotGoogleClientId(input: {
  applicationPath: string;
  resourcesPath: string;
  isPackaged: boolean;
}): string | undefined {
  if (!input.isPackaged || workReportPilotGoogleBuildPin === undefined ||
      !isAbsolute(input.resourcesPath) ||
      normalize(input.applicationPath) !== join(input.resourcesPath, 'app.asar')) return undefined;
  try {
    if (readDesktopPackageMode(input) !== 'pilot') return undefined;
    assertWorkReportGoogleClientId(workReportPilotGoogleBuildPin);
    return workReportPilotGoogleBuildPin;
  } catch {
    return undefined;
  }
}
