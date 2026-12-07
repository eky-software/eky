import type { ElectronE2eStartupTimingStage } from '../../desktop/e2e/electronE2eStartupPhaseTimings.js';

export interface ElectronFirstWindowTiming {
  readonly status: 'completed' | 'failed';
  readonly elapsedMs: number;
}

export interface ElectronStartupTimingLaunch {
  readonly startupGeneration: number;
  readonly firstWindow: ElectronFirstWindowTiming | null;
  readonly startupCapture: 'notRequested' | 'unavailable' | 'captured';
  readonly sampledElapsedMs: number | null;
  readonly backendReadyElapsedMs: number | null;
  readonly firstWindowCreatedElapsedMs: number | null;
  readonly phaseTimings: Readonly<Partial<Record<ElectronE2eStartupTimingStage, {
    readonly enteredElapsedMs: number | null;
    readonly returnedElapsedMs: number | null;
  }>>>;
}

export function recordElectronStartupTiming(
  testInfo: { retry: number; annotations: Array<{ type: string; description?: string }> },
  launches: readonly ElectronStartupTimingLaunch[],
): void;

export function projectElectronStartupTiming(result: {
  retry: number; annotations: Array<{ type: string; description?: string }>;
}): { schemaVersion: 1; attempt: number; launches: readonly ElectronStartupTimingLaunch[] } | undefined;
