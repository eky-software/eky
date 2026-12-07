import { parseElectronE2eStartupPhaseTimings } from '../../desktop/e2e/electronE2eStartupPhaseTimings.ts';

const annotationType = 'electron-startup-timing';
const maximumDescriptionLength = 4096;
const maximumElapsedMs = 600_000;
const captureStatuses = new Set(['notRequested', 'unavailable', 'captured']);
const windowStatuses = new Set(['completed', 'failed']);
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const keysAre = (value, names) => isRecord(value) && Object.keys(value).sort().join(',') === names;
const elapsed = value => Number.isSafeInteger(value) && value >= 0 && value <= maximumElapsedMs;
const nullableElapsed = value => value === null || elapsed(value);
const retry = value => Number.isSafeInteger(value) && value >= 0;

function isLaunchTiming(value) {
  if (!keysAre(value, 'backendReadyElapsedMs,firstWindow,firstWindowCreatedElapsedMs,phaseTimings,sampledElapsedMs,startupCapture,startupGeneration') ||
      !Number.isSafeInteger(value.startupGeneration) || value.startupGeneration < 1 ||
      !captureStatuses.has(value.startupCapture) || !isRecord(value.phaseTimings) ||
      !nullableElapsed(value.sampledElapsedMs) || !nullableElapsed(value.backendReadyElapsedMs) ||
      !nullableElapsed(value.firstWindowCreatedElapsedMs)) return false;
  const firstWindow = value.firstWindow;
  if (firstWindow !== null && (!keysAre(firstWindow, 'elapsedMs,status') ||
      !windowStatuses.has(firstWindow.status) || !elapsed(firstWindow.elapsedMs))) return false;
  if (value.startupCapture !== 'captured') {
    return Object.keys(value.phaseTimings).length === 0 && value.sampledElapsedMs === null &&
      value.backendReadyElapsedMs === null && value.firstWindowCreatedElapsedMs === null;
  }
  const stages = parseElectronE2eStartupPhaseTimings(value.phaseTimings, value.sampledElapsedMs);
  return stages !== undefined && Object.values(stages).every(timing =>
    nullableElapsed(timing.enteredElapsedMs) && nullableElapsed(timing.returnedElapsedMs)) &&
    (value.sampledElapsedMs === null ||
      ((value.backendReadyElapsedMs ?? 0) <= value.sampledElapsedMs &&
       (value.firstWindowCreatedElapsedMs ?? 0) <= value.sampledElapsedMs));
}

function parseTiming(value, attempt) {
  if (!retry(attempt) || !keysAre(value, 'attempt,launches,schemaVersion') ||
      value.schemaVersion !== 1 || value.attempt !== attempt ||
      !Array.isArray(value.launches) || value.launches.length < 1 || value.launches.length > 2 ||
      !value.launches.every(isLaunchTiming) || value.launches[0].startupGeneration !== 1 ||
      (value.launches.length === 2 && value.launches[1].startupGeneration <= value.launches[0].startupGeneration)) {
    return undefined;
  }
  return value;
}

// Use the attempt channel the reporter already owns. There is no I/O or result override.
export function recordElectronStartupTiming(testInfo, launches) {
  try {
    const value = parseTiming({ schemaVersion: 1, attempt: testInfo.retry, launches }, testInfo.retry);
    if (value === undefined || testInfo.annotations.some(x => x.type === annotationType)) return;
    const description = JSON.stringify(value);
    if (description.length <= maximumDescriptionLength) {
      testInfo.annotations.push({ type: annotationType, description });
    }
  } catch { /* Optional timing cannot change the test result. */ }
}

export function projectElectronStartupTiming(result) {
  try {
    const records = result.annotations?.filter(value => value.type === annotationType);
    if (records?.length !== 1) return undefined;
    const { description } = records[0];
    if (typeof description !== 'string' || description.length > maximumDescriptionLength) return undefined;
    return parseTiming(JSON.parse(description), result.retry);
  } catch { return undefined; }
}
