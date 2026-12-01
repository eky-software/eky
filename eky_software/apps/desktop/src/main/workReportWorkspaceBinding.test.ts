import { describe, expect, it } from 'vitest';

import { validateWorkspaceId } from '../workspaces/registry/workspaceIdValidation.js';
import {
  captureWorkReportWorkspaceBindingCheck,
  parseWorkReportWorkspaceBinding,
  type ReadyWorkReportWorkspaceRuntime,
} from './workReportWorkspaceBinding.js';

const workspaceA = validateWorkspaceId('11111111-1111-4111-8111-111111111111');
const workspaceB = validateWorkspaceId('22222222-2222-4222-8222-222222222222');
const runtimeA = {
  workspaceId: workspaceA,
  localCompanyId: 'synthetic-local-company-a',
  lineageIdentity: { formatVersion: 1, profileId: 'a'.repeat(64) },
  generationId: 'synthetic-a-first-boot',
} satisfies ReadyWorkReportWorkspaceRuntime;
const runtimeB = {
  workspaceId: workspaceB,
  localCompanyId: 'synthetic-local-company-b',
  lineageIdentity: { formatVersion: 1, profileId: 'b'.repeat(64) },
  generationId: 'synthetic-b-first-boot',
} satisfies ReadyWorkReportWorkspaceRuntime;
const bindingInput = {
  formatVersion: 1,
  revision: '33333333-3333-4333-8333-333333333333',
  workspaceId: workspaceA,
  localCompanyId: runtimeA.localCompanyId,
  lineageIdentity: runtimeA.lineageIdentity,
  cloud: {
    environmentId: 'synthetic-pilot',
    firebaseProjectId: 'synthetic-pilot-project',
    cloudCompanyId: 'synthetic-pilot-company',
  },
};

describe('parseWorkReportWorkspaceBinding', () => {
  it('takes an immutable snapshot of the local and cloud identities', () => {
    const input = { ...bindingInput, cloud: { ...bindingInput.cloud } };
    const binding = parseWorkReportWorkspaceBinding(input);

    expect(binding).toEqual(bindingInput);
    expect(Object.isFrozen(binding)).toBe(true);
    expect(Object.isFrozen(binding?.lineageIdentity)).toBe(true);
    expect(Object.isFrozen(binding?.cloud)).toBe(true);
    input.cloud.cloudCompanyId = 'other-synthetic-company';
    expect(binding?.cloud.cloudCompanyId).toBe(bindingInput.cloud.cloudCompanyId);
  });

  it.each([
    null,
    { ...bindingInput, formatVersion: 2 },
    { ...bindingInput, revision: 'synthetic-invalid-revision' },
    { ...bindingInput, workspaceId: '../synthetic-workspace' },
    { ...bindingInput, localCompanyId: ' ' },
    { ...bindingInput, localCompanyId: 'synthetic\u0000company' },
    { ...bindingInput, lineageIdentity: { formatVersion: 1, profileId: 'a'.repeat(63) } },
    { ...bindingInput, cloud: { ...bindingInput.cloud, environmentId: '/' } },
    { ...bindingInput, cloud: { ...bindingInput.cloud, firebaseProjectId: 'Invalid' } },
    { ...bindingInput, cloud: { ...bindingInput.cloud, cloudCompanyId: 'a'.repeat(129) } },
    { ...bindingInput, cloud: { ...bindingInput.cloud, uid: 'synthetic-uid' } },
    { ...bindingInput, generationId: 'synthetic-stale-generation' },
  ])('rejects a malformed or extra identity field %#', value => {
    expect(parseWorkReportWorkspaceBinding(value)).toBeUndefined();
  });
});

describe('captureWorkReportWorkspaceBindingCheck', () => {
  const binding = parseWorkReportWorkspaceBinding(bindingInput);

  const readCurrent = (runtime: ReadyWorkReportWorkspaceRuntime | undefined, currentBinding = binding) =>
    runtime && currentBinding ? { runtime, binding: currentBinding } : undefined;

  it('requires an explicit binding and ready runtime', () => {
    expect(captureWorkReportWorkspaceBindingCheck(() => undefined)).toBeUndefined();
  });

  it.each([
    ['no active workspace', undefined],
    ['workspace B', runtimeB],
    ['the same company in another workspace', { ...runtimeA, workspaceId: workspaceB }],
    ['another company in the same workspace', { ...runtimeA, localCompanyId: runtimeB.localCompanyId }],
    ['the same company with a different lineage', { ...runtimeA, lineageIdentity: runtimeB.lineageIdentity }],
    ['an incomplete runtime', { ...runtimeA, generationId: '' }],
  ] as const)('denies %s', (_label, runtime) => {
    expect(captureWorkReportWorkspaceBindingCheck(() => readCurrent(runtime))).toBeUndefined();
  });

  it('keeps an old check invalid across A to B to A', () => {
    let active: ReadyWorkReportWorkspaceRuntime = runtimeA;
    const readActive = () => readCurrent(active);
    const captured = captureWorkReportWorkspaceBindingCheck(readActive);
    expect(captured?.()).toBe(true);

    active = runtimeB;
    expect(captured?.()).toBe(false);
    active = { ...runtimeA, generationId: 'synthetic-a-second-boot' };
    expect(captured?.()).toBe(false);
    expect(captureWorkReportWorkspaceBindingCheck(readActive)?.()).toBe(true);
  });

  it('rejects a response from before a restart even when the same workspace is already ready again', () => {
    let active: ReadyWorkReportWorkspaceRuntime = runtimeA;
    const captured = captureWorkReportWorkspaceBindingCheck(() => readCurrent(active));

    active = { ...runtimeA, generationId: 'synthetic-a-restarted' };
    expect(captured?.()).toBe(false);
  });

  it('requires a fresh check after a restore made the active runtime unavailable', () => {
    let active: ReadyWorkReportWorkspaceRuntime | undefined = runtimeA;
    const captured = captureWorkReportWorkspaceBindingCheck(() => readCurrent(active));
    expect(captured?.()).toBe(true);

    active = undefined;
    expect(captured?.()).toBe(false);
    active = runtimeA;
    expect(captured?.()).toBe(false);
  });

  it('rejects a changed cloud company in the same local runtime even with an unchanged revision', () => {
    let currentBinding = binding;
    const captured = captureWorkReportWorkspaceBindingCheck(() => readCurrent(runtimeA, currentBinding));
    expect(captured?.()).toBe(true);

    currentBinding = parseWorkReportWorkspaceBinding({
      ...bindingInput,
      cloud: { ...bindingInput.cloud, cloudCompanyId: 'another-synthetic-pilot-company' },
    });
    expect(captured?.()).toBe(false);
  });

  it('rejects a late result after revocation and reconfirmation of the same pair in the same runtime', () => {
    let current = readCurrent(runtimeA);
    const captured = captureWorkReportWorkspaceBindingCheck(() => current);
    expect(captured?.()).toBe(true);

    current = undefined;
    const confirmedAgain = parseWorkReportWorkspaceBinding({
      ...bindingInput, revision: '44444444-4444-4444-8444-444444444444',
    });
    current = readCurrent(runtimeA, confirmedAgain);
    expect(captured?.()).toBe(false);
    expect(captureWorkReportWorkspaceBindingCheck(() => current)?.()).toBe(true);
  });
});
