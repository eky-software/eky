import type { TestInfo } from '@playwright/test';

import {
  recordElectronStartupTiming,
  type ElectronFirstWindowTiming,
  type ElectronStartupTimingLaunch,
} from '../../scripts/electronStartupTimingProjection.mjs';
import type { ElectronFirstLaunchFailure } from './captureElectronLaunchFailure.js';
import type { ElectronStartupCapture } from './launchElectronRuntime.js';
import type { ElectronE2eStartupObservation } from '../../../desktop/e2e/electronE2eStartupObservation.js';

export interface ElectronFixtureLaunchTiming {
  readonly startupGeneration: number;
  firstWindow: ElectronFirstWindowTiming | null;
  finishStartup?: () => ElectronStartupCapture;
}

function checkpointTimings(observation: ElectronE2eStartupObservation | undefined) {
  let backendReadyElapsedMs: number | null = null;
  let firstWindowCreatedElapsedMs: number | null = null;
  // The recorder resets phase timing on these boundaries. A truncated
  // checkpoint list cannot attest which timings belong to the same segment.
  if (observation?.truncated === false) {
    for (const { checkpoint, elapsedMs } of observation.checkpoints) {
      if (checkpoint === 'backendStartRequested' || checkpoint === 'backendForkRequested') {
        backendReadyElapsedMs = null;
        firstWindowCreatedElapsedMs = null;
      } else if (checkpoint === 'backendReady') {
        backendReadyElapsedMs = elapsedMs;
      } else if (checkpoint === 'firstWindowCreated') {
        firstWindowCreatedElapsedMs = elapsedMs;
      }
    }
  }
  return { backendReadyElapsedMs, firstWindowCreatedElapsedMs };
}

export function recordElectronFixtureStartupTiming(
  testInfo: TestInfo,
  initial: ElectronFixtureLaunchTiming | undefined,
  failed: ElectronFixtureLaunchTiming | undefined,
  failureEvidence: { firstLaunchFailure: ElectronFirstLaunchFailure | null; startupCapture: ElectronStartupCapture },
): void {
  if (initial === undefined) return;
  try {
    // Keep the initial launch and the first failed restart when distinct.
    // A later successful restart cannot replace either observation.
    const launches = failed === undefined || failed === initial ? [initial] : [initial, failed];
    recordElectronStartupTiming(testInfo, launches.map((timing): ElectronStartupTimingLaunch => {
      const capture = failureEvidence.firstLaunchFailure?.startupGeneration === timing.startupGeneration
        ? failureEvidence.startupCapture : timing.finishStartup?.();
      const observation = capture?.status === 'captured' ? capture.observation : undefined;
      return {
        startupGeneration: timing.startupGeneration,
        firstWindow: timing.firstWindow,
        startupCapture: capture?.status ?? 'notRequested',
        sampledElapsedMs: observation?.schemaVersion === 5 ? observation.sampledElapsedMs : null,
        ...checkpointTimings(observation),
        phaseTimings: observation?.schemaVersion === 5 ? observation.phaseTimings : {},
      };
    }));
  } catch { /* Optional timing cannot change the test result or cleanup. */ }
}
