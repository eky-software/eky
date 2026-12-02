import { describe, expect, it } from 'vitest';

import { createWorkReportMutationAdmission } from './workReportMutationAdmission.js';

describe('work report mutation admission', () => {
  it('closes an unobserved command before it can begin', async () => {
    const admission = createWorkReportMutationAdmission();
    const first = admission.close('first');
    expect(admission.close('first')).toBe(first);
    expect(admission.begin('first')).toBeUndefined();
    expect(admission.isRunning('first')).toBe(false);
    await expect(first).resolves.toBe('settled');
  });

  it('waits for the registered writer and preserves an unknown result', async () => {
    const admission = createWorkReportMutationAdmission();
    const finish = admission.begin('first');
    expect(finish).toBeDefined();
    expect(admission.isRunning('first')).toBe(true);
    const closed = admission.close('first');
    let complete = false;
    void closed?.then(() => { complete = true; });
    await Promise.resolve();
    expect(complete).toBe(false);
    expect(admission.begin('first')).toBeUndefined();
    finish?.('unknown');
    await expect(closed).resolves.toBe('unknown');
    expect(admission.isRunning('first')).toBe(false);
    expect(admission.begin('first')).toBeUndefined();
    expect(admission.begin('other')).toBeTypeOf('function');
  });

  it('keeps the runtime close budget bounded without evicting prior markers', async () => {
    const admission = createWorkReportMutationAdmission();
    for (let i = 0; i < 1_000; i++) expect(admission.close(String(i))).toBeDefined();
    expect(admission.close('new')).toBeUndefined();
    await expect(admission.close('0')).resolves.toBe('settled');
    expect(admission.begin('0')).toBeUndefined();
    expect(admission.begin('new')).toBeTypeOf('function');
  });
});
