import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { packageDefaultWindowsApplication } from './packageWindowsApplication.mjs';

export function readWindowsPackageOptions(args) {
  const pilotBuild = args.includes('--pilot');
  const workReportPilot = args.includes('--work-reports');
  if (args.some(argument => argument !== '--pilot' && argument !== '--work-reports') ||
      (workReportPilot && !pilotBuild)) {
    throw new Error('Unsupported Windows package argument.');
  }
  return { pilotBuild, workReportPilot, reportPackagedPath: true };
}

if (
  process.argv[1] !== undefined &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  await packageDefaultWindowsApplication(readWindowsPackageOptions(process.argv.slice(2)));
}
