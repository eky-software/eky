import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { mapWorkspaceManagementError, WorkspaceManagementError } from './workspaceManagementError.js';
import { WorkspaceManagementRecoveryRequiredError } from './workspaceManagementOperationGuard.js';
import { createWorkspaceManagementCapability } from './workspaceManagementCapability.js';
import type { CaptureWorkReportPrepareLeave, WorkReportPreparedLeave } from '../../main/workReportPrepareLeave.js';
import {
  createEmptyWorkspaceIpcChannel,
  getWorkspaceManagementStatusIpcChannel,
  importWorkspaceBackupAsNewIpcChannel,
  replaceActiveWorkspaceFromBackupIpcChannel,
  renameWorkspaceIpcChannel,
  switchWorkspaceIpcChannel,
  workspaceManagementIpcChannels,
} from './workspaceManagementCapabilityProtocol.js';

const activeWorkspaceId = '11111111-1111-4111-8111-111111111111';
const otherWorkspaceId = '22222222-2222-4222-8222-222222222222';
const capabilities: ReturnType<typeof createWorkspaceManagementCapability>[] = [];
afterEach(() => { for (const capability of capabilities.splice(0)) capability.dispose(); });
const status = Object.freeze({
  activeWorkspaceId,
  formatVersion: 1 as const,
  operationState: 'idle' as const,
  workspaces: Object.freeze([
    Object.freeze({
      availability: 'ready' as const,
      isActive: true,
      workspaceId: activeWorkspaceId,
      workspaceLabel: 'Oma yritys Oy',
    }),
    Object.freeze({
      availability: 'ready' as const,
      isActive: false,
      workspaceId: otherWorkspaceId,
      workspaceLabel: 'Toinen yritys',
    }),
  ]),
});

describe('workspace management capability', () => {
  it.each([
    ['workspace-switch', switchWorkspaceIpcChannel, [{ workspaceId: otherWorkspaceId }], 'switchTo'],
    ['restore', replaceActiveWorkspaceFromBackupIpcChannel, [], 'replaceActiveFromBackup'],
    ['runtime-restart', createEmptyWorkspaceIpcChannel, [{ workspaceLabel: 'Uusi yritys' }], 'createEmpty'],
    ['runtime-restart', importWorkspaceBackupAsNewIpcChannel, [{ workspaceLabel: 'Tuotu yritys' }], 'importBackupAsNew'],
  ] as const)('reserves %s before %s can take maintenance ownership', async (reason, channel, args, effect) => {
    const started = createDeferred<void>();
    const verdict = createDeferred<WorkReportPreparedLeave>();
    const cancel = vi.fn();
    const prepare = vi.fn(() => { started.resolve(); return verdict.promise; });
    const capture = vi.fn<CaptureWorkReportPrepareLeave>(() => prepare);
    const fixture = createFixture({ captureWorkReportPrepareLeave: capture });
    const pending = fixture.invoke(channel, fixture.trustedEvent, ...args);
    await started.promise;
    expect(capture).toHaveBeenCalledExactlyOnceWith(reason);
    expect(fixture[effect]).not.toHaveBeenCalled();
    verdict.resolve({ result: 'blocked' });
    await expect(pending).resolves.toEqual({ formatVersion: 1, status: 'cancelled' });
    expect(fixture[effect]).not.toHaveBeenCalled();
    expect(fixture.showSafeError).not.toHaveBeenCalled();
    await expect(fixture.invoke(getWorkspaceManagementStatusIpcChannel, fixture.trustedEvent)).resolves.toEqual(status);

    prepare.mockResolvedValueOnce({ result: 'ready', isCurrent: () => true, cancel });
    await expect(fixture.invoke(channel, fixture.trustedEvent, ...args)).resolves.toEqual({ formatVersion: 1, status: 'relaunching' });
    expect(fixture[effect]).toHaveBeenCalledOnce();
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('does not prepare a no-op switch and does not revoke a live capability on a prevented close', async () => {
    const statusRead = createDeferred<unknown>();
    const capture = vi.fn<CaptureWorkReportPrepareLeave>();
    const fixture = createFixture({ captureWorkReportPrepareLeave: capture });
    await expect(fixture.invoke(switchWorkspaceIpcChannel, fixture.trustedEvent, { workspaceId: activeWorkspaceId }))
      .resolves.toEqual({ formatVersion: 1, status: 'completed' });
    expect(fixture.switchTo).not.toHaveBeenCalled();
    fixture.getStatus.mockImplementationOnce(() => statusRead.promise);
    const pending = fixture.invoke(switchWorkspaceIpcChannel, fixture.trustedEvent, { workspaceId: otherWorkspaceId });
    fixture.mainWindow.emit('close', { defaultPrevented: true });
    statusRead.resolve(status);
    await expect(pending).resolves.toEqual({ formatVersion: 1, status: 'relaunching' });
    expect(fixture.switchTo).toHaveBeenCalledExactlyOnceWith(otherWorkspaceId);
  });

  it('refuses a ready from a revoked document before invoking switch', async () => {
    const verdict = createDeferred<WorkReportPreparedLeave>();
    const started = createDeferred<void>();
    const cancel = vi.fn();
    const fixture = createFixture({ captureWorkReportPrepareLeave: () => () => { started.resolve(); return verdict.promise; } });
    const pending = fixture.invoke(switchWorkspaceIpcChannel, fixture.trustedEvent, { workspaceId: otherWorkspaceId });
    await started.promise;
    fixture.webContents.emit('did-start-navigation', { isMainFrame: true });
    verdict.resolve({ result: 'ready', isCurrent: () => true, cancel });
    await expect(pending).rejects.toThrow('WORKSPACE_MANAGEMENT_CAPABILITY_FORBIDDEN');
    expect(cancel).toHaveBeenCalledOnce();
    expect(fixture.switchTo).not.toHaveBeenCalled();
  });

  it('returns only the validated safe status to the trusted main frame', async () => {
    const fixture = createFixture();

    await expect(
      fixture.invoke(
        getWorkspaceManagementStatusIpcChannel,
        fixture.trustedEvent,
      ),
    ).resolves.toEqual(status);
    expect(JSON.stringify(status)).not.toMatch(
      /path|companyId|profileId|lineage|session|journal|operationId/i,
    );

    await expect(
      fixture.invoke(getWorkspaceManagementStatusIpcChannel, {
        sender: {},
        senderFrame: fixture.mainFrame,
      }),
    ).rejects.toThrow('WORKSPACE_MANAGEMENT_CAPABILITY_FORBIDDEN');
    await expect(
      fixture.invoke(getWorkspaceManagementStatusIpcChannel, {
        sender: fixture.webContents,
        senderFrame: {},
      }),
    ).rejects.toThrow('WORKSPACE_MANAGEMENT_CAPABILITY_FORBIDDEN');
  });

  it('accepts only exact create and rename payloads', async () => {
    const fixture = createFixture();

    await expect(
      fixture.invoke(createEmptyWorkspaceIpcChannel, fixture.trustedEvent, {
        workspaceLabel: 'Uusi yritys',
      }),
    ).resolves.toEqual({ formatVersion: 1, status: 'relaunching' });
    expect(fixture.createEmpty).toHaveBeenCalledWith('Uusi yritys');

    await expect(
      fixture.invoke(renameWorkspaceIpcChannel, fixture.trustedEvent, {
        workspaceId: otherWorkspaceId,
        workspaceLabel: 'Uusi nimi',
      }),
    ).resolves.toEqual({ formatVersion: 1, status: 'completed' });
    expect(fixture.rename).toHaveBeenCalledWith(
      otherWorkspaceId,
      'Uusi nimi',
    );

    await expect(
      fixture.invoke(createEmptyWorkspaceIpcChannel, fixture.trustedEvent, {
        workspaceLabel: 'Uusi yritys',
        path: 'C:\\renderer-controlled',
      }),
    ).rejects.toThrow('WORKSPACE_MANAGEMENT_CAPABILITY_INVALID');
    await expect(
      fixture.invoke(createEmptyWorkspaceIpcChannel, fixture.trustedEvent, {
        workspaceLabel: '  virheellinen  ',
      }),
    ).rejects.toThrow('WORKSPACE_MANAGEMENT_CAPABILITY_INVALID');
    await expect(
      fixture.invoke(
        renameWorkspaceIpcChannel,
        fixture.trustedEvent,
        { workspaceId: otherWorkspaceId, workspaceLabel: 'Nimi' },
        'extra',
      ),
    ).rejects.toThrow('WORKSPACE_MANAGEMENT_CAPABILITY_FORBIDDEN');
  });

  it('keeps backup path and password main-owned across cancel and success', async () => {
    const fixture = createFixture();

    await expect(
      fixture.invoke(
        importWorkspaceBackupAsNewIpcChannel,
        fixture.trustedEvent,
        { workspaceLabel: 'Tuotu yritys' },
      ),
    ).resolves.toEqual({ formatVersion: 1, status: 'relaunching' });
    expect(fixture.selectBackupSource).toHaveBeenCalledWith();
    expect(fixture.requestPassword).toHaveBeenCalledWith('enter');
    expect(fixture.importBackupAsNew).toHaveBeenCalledWith({
      containerPath: 'C:\\Backups\\company.ekybackup',
      password: 'private-password',
      workspaceLabel: 'Tuotu yritys',
    });

    const pickerCancelled = createFixture({ backupPath: null });
    await expect(
      pickerCancelled.invoke(
        importWorkspaceBackupAsNewIpcChannel,
        pickerCancelled.trustedEvent,
        { workspaceLabel: 'Tuotu yritys' },
      ),
    ).resolves.toEqual({ formatVersion: 1, status: 'cancelled' });
    expect(pickerCancelled.requestPassword).not.toHaveBeenCalled();
    expect(pickerCancelled.importBackupAsNew).not.toHaveBeenCalled();
    await expect(
      pickerCancelled.invoke(
        createEmptyWorkspaceIpcChannel,
        pickerCancelled.trustedEvent,
        { workspaceLabel: 'Peruutuksen jälkeen' },
      ),
    ).resolves.toEqual({ formatVersion: 1, status: 'relaunching' });

    const passwordCancelled = createFixture({ password: null });
    await expect(
      passwordCancelled.invoke(
        importWorkspaceBackupAsNewIpcChannel,
        passwordCancelled.trustedEvent,
        { workspaceLabel: 'Tuotu yritys' },
      ),
    ).resolves.toEqual({ formatVersion: 1, status: 'cancelled' });
    expect(passwordCancelled.importBackupAsNew).not.toHaveBeenCalled();
    await expect(
      passwordCancelled.invoke(
        renameWorkspaceIpcChannel,
        passwordCancelled.trustedEvent,
        {
          workspaceId: otherWorkspaceId,
          workspaceLabel: 'Peruutuksen jälkeen',
        },
      ),
    ).resolves.toEqual({ formatVersion: 1, status: 'completed' });
  });

  it('replaces only the main-derived active ready workspace after every native gate', async () => {
    const fixture = createFixture();

    const result = await fixture.invoke(
      replaceActiveWorkspaceFromBackupIpcChannel,
      fixture.trustedEvent,
    );

    expect(result).toEqual({ formatVersion: 1, status: 'relaunching' });
    expect(fixture.selectReplacementBackupSource).toHaveBeenCalledWith();
    expect(fixture.requestPassword).toHaveBeenCalledWith('enter');
    expect(fixture.confirmActiveWorkspaceReplacement).toHaveBeenCalledWith(
      'Oma yritys Oy',
    );
    expect(fixture.replaceActiveFromBackup).toHaveBeenCalledWith({
      containerPath: 'C:\\Backups\\replacement.ekybackup',
      password: 'private-password',
      targetWorkspaceId: activeWorkspaceId,
    });
    expect(JSON.stringify(result)).not.toMatch(
      /path|password|companyId|profileId|lineage|session|journal|operationId/i,
    );

    await expect(
      fixture.invoke(
        replaceActiveWorkspaceFromBackupIpcChannel,
        fixture.trustedEvent,
        { workspaceId: activeWorkspaceId },
      ),
    ).rejects.toThrow('WORKSPACE_MANAGEMENT_CAPABILITY_FORBIDDEN');
    await expect(
      fixture.invoke(replaceActiveWorkspaceFromBackupIpcChannel, {
        sender: {},
        senderFrame: fixture.mainFrame,
      }),
    ).rejects.toThrow('WORKSPACE_MANAGEMENT_CAPABILITY_FORBIDDEN');
    await expect(
      fixture.invoke(replaceActiveWorkspaceFromBackupIpcChannel, {
        sender: fixture.webContents,
        senderFrame: {},
      }),
    ).rejects.toThrow('WORKSPACE_MANAGEMENT_CAPABILITY_FORBIDDEN');
  });

  it.each([
    ['file picker', { replacementBackupPath: null }],
    ['password window', { password: null }],
    ['native confirmation', { replacementConfirmed: false }],
  ] as const)(
    'cancels replacement at the %s without calling the service',
    async (_stage, options) => {
      const fixture = createFixture(options);

      await expect(
        fixture.invoke(
          replaceActiveWorkspaceFromBackupIpcChannel,
          fixture.trustedEvent,
        ),
      ).resolves.toEqual({ formatVersion: 1, status: 'cancelled' });
      expect(fixture.replaceActiveFromBackup).not.toHaveBeenCalled();
      await expect(
        fixture.invoke(createEmptyWorkspaceIpcChannel, fixture.trustedEvent, {
          workspaceLabel: 'Peruutuksen jälkeen',
        }),
      ).resolves.toEqual({ formatVersion: 1, status: 'relaunching' });
    },
  );

  it('blocks replacement before file selection when status is busy or unresolved', async () => {
    for (const [operationState, expectedCode] of [
      ['busy', 'WORKSPACE_MANAGEMENT_BUSY'],
      ['recoveryRequired', 'WORKSPACE_MANAGEMENT_RECOVERY_REQUIRED'],
    ] as const) {
      const fixture = createFixture({
        getStatus: async () => ({ ...status, operationState }),
      });
      await expect(
        fixture.invoke(
          replaceActiveWorkspaceFromBackupIpcChannel,
          fixture.trustedEvent,
        ),
      ).rejects.toThrow(expectedCode);
      expect(fixture.selectReplacementBackupSource).not.toHaveBeenCalled();
      expect(fixture.replaceActiveFromBackup).not.toHaveBeenCalled();
    }

    const withoutActiveWorkspace = createFixture({
      getStatus: async () => ({
        activeWorkspaceId: null,
        formatVersion: 1,
        operationState: 'idle',
        workspaces: [],
      }),
    });
    await expect(
      withoutActiveWorkspace.invoke(
        replaceActiveWorkspaceFromBackupIpcChannel,
        withoutActiveWorkspace.trustedEvent,
      ),
    ).rejects.toThrow('WORKSPACE_MANAGEMENT_INVALID');
    expect(
      withoutActiveWorkspace.selectReplacementBackupSource,
    ).not.toHaveBeenCalled();
  });

  it('rejects a parallel mutation before opening another native dialog', async () => {
    const backupSelection = createDeferred<string | null>();
    const fixture = createFixture({
      selectBackupSource: () => backupSelection.promise,
    });

    const firstImport = fixture.invoke(
      importWorkspaceBackupAsNewIpcChannel,
      fixture.trustedEvent,
      { workspaceLabel: 'Ensimmäinen tuonti' },
    );
    await Promise.resolve();

    await expect(
      fixture.invoke(
        importWorkspaceBackupAsNewIpcChannel,
        fixture.trustedEvent,
        { workspaceLabel: 'Toinen tuonti' },
      ),
    ).rejects.toThrow('WORKSPACE_MANAGEMENT_BUSY');
    expect(fixture.selectBackupSource).toHaveBeenCalledTimes(1);
    expect(fixture.requestPassword).not.toHaveBeenCalled();
    await expect(
      fixture.invoke(
        getWorkspaceManagementStatusIpcChannel,
        fixture.trustedEvent,
      ),
    ).resolves.toEqual(status);

    backupSelection.resolve('C:\\Backups\\company.ekybackup');
    await expect(firstImport).resolves.toEqual({
      formatVersion: 1,
      status: 'relaunching',
    });
  });

  it.each(['importFailure', 'recoveryFailure'] as const)('strips the internal %s first-cause and cleanup chain at the IPC boundary', async kind => {
    const fixture = createFixture();
    const cause = new AggregateError([
      new Error('synthetic private path/password detail'),
      new Error('synthetic cleanup detail'),
    ], 'synthetic internal failure');
    const internal = kind === 'recoveryFailure'
      ? mapWorkspaceManagementError(new WorkspaceManagementRecoveryRequiredError({ cause }), 'import')
      : new WorkspaceManagementError(
      'WORKSPACE_MANAGEMENT_IMPORT_FAILED',
      'import',
      { cause },
    );
    fixture.importBackupAsNew.mockRejectedValueOnce(internal);

    const result = await fixture.invoke(
      importWorkspaceBackupAsNewIpcChannel,
      fixture.trustedEvent,
      { workspaceLabel: 'Synthetic import' },
    ).catch((error: unknown) => error);
    expect(result).toBeInstanceOf(Error);
    if (!(result instanceof Error)) throw new Error('Expected an IPC error');
    expect(result).not.toBe(internal);
    expect(result.message).toBe(internal.code);
    expect(result.cause).toBeUndefined();
    expect(JSON.stringify(result)).not.toMatch(/path|password|detail|cause/);
    expect(fixture.showSafeError).not.toHaveBeenCalled();
  });

  it.each(['create', 'import', 'rename'] as const)(
    'preserves only the safe %s name-conflict code and releases the command guard',
    async (operation) => {
      const fixture = createFixture();
      const internal = new WorkspaceManagementError(
        'WORKSPACE_MANAGEMENT_LABEL_EXISTS', operation,
        { cause: new Error('synthetic private label/path/password') },
      );
      const command = operation === 'create' ? fixture.createEmpty
        : operation === 'import' ? fixture.importBackupAsNew : fixture.rename;
      command.mockRejectedValueOnce(internal);
      const channel = operation === 'create' ? createEmptyWorkspaceIpcChannel
        : operation === 'import' ? importWorkspaceBackupAsNewIpcChannel
          : renameWorkspaceIpcChannel;
      const input = {
        workspaceLabel: 'Synthetic name',
        ...(operation === 'rename' ? { workspaceId: otherWorkspaceId } : {}),
      };
      const failure: unknown = await fixture.invoke(
        channel, fixture.trustedEvent, input,
      ).catch((error: unknown) => error);

      expect(failure).toBeInstanceOf(Error);
      if (!(failure instanceof Error)) throw new Error('Expected an IPC error');
      expect(failure).not.toBe(internal);
      expect(failure.message).toBe('WORKSPACE_MANAGEMENT_LABEL_EXISTS');
      expect(failure.cause).toBeUndefined();
      expect(JSON.stringify(failure)).not.toMatch(/label|path|password|cause/i);
      expect(fixture.showSafeError).not.toHaveBeenCalled();
      await expect(fixture.invoke(channel, fixture.trustedEvent, input)).resolves.toEqual({
        formatVersion: 1,
        status: operation === 'rename' ? 'completed' : 'relaunching',
      });
      expect(command).toHaveBeenCalledTimes(2);
    },
  );

  it('releases the mutation guard after a service failure', async () => {
    let callCount = 0;
    const fixture = createFixture({
      async createEmpty() {
        callCount += 1;
        if (callCount === 1) throw new Error('private failure');
        return undefined;
      },
    });

    await expect(
      fixture.invoke(
        createEmptyWorkspaceIpcChannel,
        fixture.trustedEvent,
        { workspaceLabel: 'Epäonnistuva yritys' },
      ),
    ).rejects.toThrow('WORKSPACE_MANAGEMENT_CAPABILITY_FAILED');
    await expect(
      fixture.invoke(
        createEmptyWorkspaceIpcChannel,
        fixture.trustedEvent,
        { workspaceLabel: 'Seuraava yritys' },
      ),
    ).resolves.toEqual({ formatVersion: 1, status: 'relaunching' });
  });

  it('switches only by validated workspace id and treats active as a no-op', async () => {
    const fixture = createFixture();

    await expect(
      fixture.invoke(switchWorkspaceIpcChannel, fixture.trustedEvent, {
        workspaceId: otherWorkspaceId,
      }),
    ).resolves.toEqual({ formatVersion: 1, status: 'relaunching' });
    expect(fixture.switchTo).toHaveBeenCalledWith(otherWorkspaceId);

    await expect(
      fixture.invoke(switchWorkspaceIpcChannel, fixture.trustedEvent, {
        workspaceId: activeWorkspaceId,
      }),
    ).resolves.toEqual({ formatVersion: 1, status: 'completed' });
    expect(fixture.switchTo).toHaveBeenCalledOnce();

    await expect(
      fixture.invoke(switchWorkspaceIpcChannel, fixture.trustedEvent, {
        workspaceId: 'not-an-id',
      }),
    ).rejects.toThrow('WORKSPACE_MANAGEMENT_CAPABILITY_INVALID');

    await expect(
      fixture.invoke(getWorkspaceManagementStatusIpcChannel, fixture.trustedEvent, {}),
    ).rejects.toThrow('WORKSPACE_MANAGEMENT_CAPABILITY_FORBIDDEN');
  });

  it('rejects invalid output, maps failures safely and removes every handler', async () => {
    const invalidOutput = createFixture({
      getStatus: async () => ({ ...status, databasePath: 'C:\\private' }),
    });
    await expect(
      invalidOutput.invoke(
        getWorkspaceManagementStatusIpcChannel,
        invalidOutput.trustedEvent,
      ),
    ).rejects.toThrow('WORKSPACE_MANAGEMENT_CAPABILITY_INVALID');

    const safeFailure = createFixture({
      createEmpty: async () => {
        throw new WorkspaceManagementError(
          'WORKSPACE_MANAGEMENT_CREATE_FAILED',
          'create',
        );
      },
    });
    await expect(
      safeFailure.invoke(
        createEmptyWorkspaceIpcChannel,
        safeFailure.trustedEvent,
        { workspaceLabel: 'Uusi yritys' },
      ),
    ).rejects.toThrow('WORKSPACE_MANAGEMENT_CREATE_FAILED');

    const rawFailure = createFixture({
      createEmpty: async () => {
        throw new Error('C:\\private\\workspace.sqlite');
      },
    });
    await expect(
      rawFailure.invoke(
        createEmptyWorkspaceIpcChannel,
        rawFailure.trustedEvent,
        { workspaceLabel: 'Uusi yritys' },
      ),
    ).rejects.toThrow('WORKSPACE_MANAGEMENT_CAPABILITY_FAILED');
    expect(rawFailure.showSafeError).toHaveBeenCalledOnce();

    const safeImport = createFixture();
    const importResult = await safeImport.invoke(
      importWorkspaceBackupAsNewIpcChannel,
      safeImport.trustedEvent,
      { workspaceLabel: 'Tuotu yritys' },
    );
    expect(JSON.stringify(importResult)).not.toMatch(
      /path|password|companyId|profileId|lineage|session|journal|operationId/i,
    );

    rawFailure.capability.dispose();
    for (const channel of workspaceManagementIpcChannels) {
      expect(rawFailure.removeHandler).toHaveBeenCalledWith(channel);
    }
  });

  it('keeps the renderer failure safe even when its native error dialog throws', async () => {
    const fixture = createFixture({ createEmpty: async () => { throw new Error('Synthetic private failure'); } });
    fixture.showSafeError.mockImplementationOnce(() => { throw new Error('Synthetic dialog failure'); });
    const result = fixture.invoke(createEmptyWorkspaceIpcChannel, fixture.trustedEvent,
      { workspaceLabel: 'Synthetic company' });
    await expect(result).rejects.toThrow('WORKSPACE_MANAGEMENT_CAPABILITY_FAILED');
    await expect(result).rejects.not.toHaveProperty('cause');
    expect(fixture.showSafeError).toHaveBeenCalledOnce();
  });

  it('disposes terminally while allowing the current mutation to settle', async () => {
    const creation = createDeferred<unknown>();
    const fixture = createFixture({
      createEmpty: async () => creation.promise,
    });
    const cachedStatusHandler = fixture.getHandler(
      getWorkspaceManagementStatusIpcChannel,
    );
    const currentMutation = fixture.invoke(
      createEmptyWorkspaceIpcChannel,
      fixture.trustedEvent,
      { workspaceLabel: 'Käynnissä oleva yritys' },
    );
    await Promise.resolve();

    fixture.capability.dispose();
    fixture.capability.dispose();
    creation.resolve(undefined);

    await expect(currentMutation).resolves.toEqual({
      formatVersion: 1,
      status: 'relaunching',
    });
    await expect(cachedStatusHandler(fixture.trustedEvent)).rejects.toThrow(
      'WORKSPACE_MANAGEMENT_CAPABILITY_FORBIDDEN',
    );
    for (const channel of workspaceManagementIpcChannels) {
      expect(fixture.removeHandler).toHaveBeenCalledWith(channel);
    }
  });

  it.each(['file', 'password'] as const)('blocks a late import %s result after disposal', async stage => {
    const result = createDeferred<string | null>();
    const entered = createDeferred<void>();
    const fixture = createFixture();
    const read = stage === 'file' ? fixture.selectBackupSource : fixture.requestPassword;
    read.mockImplementationOnce(() => { entered.resolve(); return result.promise; });
    const operation = fixture.invoke(importWorkspaceBackupAsNewIpcChannel,
      fixture.trustedEvent, { workspaceLabel: 'Synthetic' });
    const rejected = expect(operation).rejects.toThrow('WORKSPACE_MANAGEMENT_CAPABILITY_FORBIDDEN');
    await entered.promise;
    const closing = fixture.capability.shutdown();
    expect(fixture.capability.shutdown()).toBe(closing);
    let closed = false;
    void closing.then(() => { closed = true; });
    await Promise.resolve();
    expect(closed).toBe(false);
    result.resolve('synthetic-private-value');
    await rejected;
    await closing;
    expect(fixture.importBackupAsNew).not.toHaveBeenCalled();
    if (stage === 'file') expect(fixture.requestPassword).not.toHaveBeenCalled();
    expect(fixture.showSafeError).not.toHaveBeenCalled();
  });

  it.each(['status', 'file', 'password', 'confirmation'] as const)(
    'blocks a late replacement %s result before the next native step', async stage => {
      const entered = createDeferred<void>();
      const finish = createDeferred<void>();
      const fixture = createFixture();
      const pause = async <T,>(value: T): Promise<T> => {
        entered.resolve(); await finish.promise; return value;
      };
      if (stage === 'status') fixture.getStatus.mockImplementationOnce(() => pause(status));
      if (stage === 'file') fixture.selectReplacementBackupSource.mockImplementationOnce(() => pause('synthetic-private-path'));
      if (stage === 'password') fixture.requestPassword.mockImplementationOnce(() => pause('synthetic-private-password'));
      if (stage === 'confirmation') fixture.confirmActiveWorkspaceReplacement.mockImplementationOnce(() => pause(true));
      const operation = fixture.invoke(replaceActiveWorkspaceFromBackupIpcChannel, fixture.trustedEvent);
      const rejected = expect(operation).rejects.toThrow('WORKSPACE_MANAGEMENT_CAPABILITY_FORBIDDEN');
      await entered.promise;
      const closing = fixture.capability.shutdown();
      finish.resolve();
      await rejected;
      await closing;
      expect(fixture.replaceActiveFromBackup).not.toHaveBeenCalled();
      if (stage === 'status') expect(fixture.selectReplacementBackupSource).not.toHaveBeenCalled();
      if (stage === 'file') expect(fixture.requestPassword).not.toHaveBeenCalled();
      if (stage === 'password') expect(fixture.confirmActiveWorkspaceReplacement).not.toHaveBeenCalled();
      expect(fixture.showSafeError).not.toHaveBeenCalled();
    },
  );

  it.each(['status', 'switch'] as const)('does not use a late %s read after shutdown', async kind => {
    const read = createDeferred<unknown>();
    const fixture = createFixture({ getStatus: () => read.promise });
    const operation = kind === 'status'
      ? fixture.invoke(getWorkspaceManagementStatusIpcChannel, fixture.trustedEvent)
      : fixture.invoke(switchWorkspaceIpcChannel, fixture.trustedEvent, { workspaceId: otherWorkspaceId });
    const rejected = expect(operation).rejects.toThrow('WORKSPACE_MANAGEMENT_CAPABILITY_FORBIDDEN');
    const closing = fixture.capability.shutdown();
    read.resolve(status);
    await rejected;
    await closing;
    expect(fixture.switchTo).not.toHaveBeenCalled();
    expect(fixture.showSafeError).not.toHaveBeenCalled();
  });

  it('revalidates the originating main frame after a native dialog', async () => {
    const selected = createDeferred<string | null>();
    const fixture = createFixture({ selectBackupSource: () => selected.promise });
    const operation = fixture.invoke(importWorkspaceBackupAsNewIpcChannel,
      fixture.trustedEvent, { workspaceLabel: 'Synthetic' });
    const rejected = expect(operation).rejects.toThrow('WORKSPACE_MANAGEMENT_CAPABILITY_FORBIDDEN');
    fixture.webContents.mainFrame = {};
    selected.resolve('synthetic-private-path');
    await rejected;
    expect(fixture.requestPassword).not.toHaveBeenCalled();
    expect(fixture.importBackupAsNew).not.toHaveBeenCalled();
    await fixture.capability.shutdown();
  });

  it.each(['success', 'failure'] as const)('settles an already started mutation with its %s during shutdown', async outcome => {
    const work = createDeferred<unknown>();
    const fixture = createFixture({ createEmpty: () => work.promise });
    const cached = fixture.getHandler(createEmptyWorkspaceIpcChannel);
    const operation = fixture.invoke(createEmptyWorkspaceIpcChannel,
      fixture.trustedEvent, { workspaceLabel: 'Synthetic' });
    const assertion = outcome === 'success'
      ? expect(operation).resolves.toEqual({ formatVersion: 1, status: 'relaunching' })
      : expect(operation).rejects.toThrow('WORKSPACE_MANAGEMENT_CREATE_FAILED');
    const closing = fixture.capability.shutdown();
    let closed = false;
    void closing.then(() => { closed = true; });
    await Promise.resolve();
    expect(closed).toBe(false);
    await expect(cached(fixture.trustedEvent, { workspaceLabel: 'Later' }))
      .rejects.toThrow('WORKSPACE_MANAGEMENT_CAPABILITY_FORBIDDEN');
    if (outcome === 'success') work.resolve(undefined);
    else work.reject(new WorkspaceManagementError('WORKSPACE_MANAGEMENT_CREATE_FAILED', 'create'));
    await assertion;
    await closing;
    expect(fixture.createEmpty).toHaveBeenCalledOnce();
    expect(fixture.showSafeError).not.toHaveBeenCalled();
  });

  it.each(['navigation', 'loading', 'rendererGone', 'windowClose'] as const)(
    'invalidates a pending native request after %s with unchanged frame identity', async invalidation => {
      const entered = createDeferred<void>();
      const finish = createDeferred<string | null>();
      const fixture = createFixture({ selectBackupSource: async () => {
        entered.resolve();
        return finish.promise;
      } });
      const frame = fixture.webContents.mainFrame;
      const result = fixture.invoke(importWorkspaceBackupAsNewIpcChannel, fixture.trustedEvent,
        { workspaceLabel: 'Synthetic import' }).catch(error => error);
      try {
        await entered.promise;
        if (invalidation === 'navigation') fixture.webContents.emit('did-start-navigation', { isMainFrame: true });
        if (invalidation === 'loading') fixture.webContents.emit('did-start-loading');
        if (invalidation === 'rendererGone') fixture.webContents.emit('render-process-gone');
        if (invalidation === 'windowClose') fixture.mainWindow.emit('close');
        expect(fixture.webContents.mainFrame).toBe(frame);
        finish.resolve('synthetic-native-choice');
        expect(await result).toMatchObject({ message: 'WORKSPACE_MANAGEMENT_CAPABILITY_FORBIDDEN' });
        expect(fixture.requestPassword).not.toHaveBeenCalled();
        expect(fixture.importBackupAsNew).not.toHaveBeenCalled();
        expect(fixture.showSafeError).not.toHaveBeenCalled();
      } finally { finish.resolve(null); await result; await fixture.capability.shutdown(); }
    },
  );

  it('closes admission without losing the settlement of an admitted mutation', async () => {
    const entered = createDeferred<void>();
    const finish = createDeferred<unknown>();
    const fixture = createFixture({ createEmpty: async () => { entered.resolve(); return finish.promise; } });
    const cached = fixture.getHandler(createEmptyWorkspaceIpcChannel);
    const operation = fixture.invoke(createEmptyWorkspaceIpcChannel, fixture.trustedEvent,
      { workspaceLabel: 'Synthetic company' });
    try {
      await entered.promise;
      fixture.capability.closeAdmission();
      fixture.capability.closeAdmission();
      await expect(cached(fixture.trustedEvent, { workspaceLabel: 'Another company' }))
        .rejects.toThrow('WORKSPACE_MANAGEMENT_CAPABILITY_FORBIDDEN');
      let settled = false;
      const closing = fixture.capability.shutdown().then(() => { settled = true; });
      await Promise.resolve();
      expect(settled).toBe(false);
      finish.resolve(undefined);
      await expect(operation).resolves.toEqual({ formatVersion: 1, status: 'relaunching' });
      await closing;
      expect(fixture.createEmpty).toHaveBeenCalledOnce();
      expect(fixture.showSafeError).not.toHaveBeenCalled();
    } finally { finish.resolve(undefined); await operation; await fixture.capability.shutdown(); }
  });

  it('releases document listeners only on terminal disposal', async () => {
    const fixture = createFixture();
    fixture.capability.closeAdmission();
    expect(fixture.webContents.listenerCount('did-start-navigation')).toBe(1);
    fixture.capability.dispose();
    fixture.capability.dispose();
    for (const event of ['did-start-navigation', 'did-start-loading', 'render-process-gone', 'destroyed']) {
      expect(fixture.webContents.listenerCount(event)).toBe(0);
    }
    expect(fixture.mainWindow.listenerCount('close')).toBe(0);
  });

  it('drains admitted work after window destruction without rereading its native contents', async () => {
    const entered = createDeferred<void>();
    const finish = createDeferred<unknown>();
    const fixture = createFixture({ getStatus: async () => {
      entered.resolve();
      return finish.promise;
    } });
    const cached = fixture.getHandler(getWorkspaceManagementStatusIpcChannel);
    const operation = fixture.invoke(getWorkspaceManagementStatusIpcChannel,
      fixture.trustedEvent).catch((error: unknown) => error);
    let closing: Promise<void> | undefined;
    try {
      await entered.promise;
      fixture.mainWindow.emit('close');
      fixture.webContents.emit('destroyed');
      fixture.mainWindow.isDestroyed = () => true;
      fixture.webContents.isDestroyed = () => true;
      const readDestroyedContents = vi.fn(() => { throw new Error('Object has been destroyed'); });
      Object.defineProperty(fixture.mainWindow, 'webContents', { get: readDestroyedContents });

      closing = fixture.capability.shutdown();
      let settled = false;
      void closing.then(() => { settled = true; }, () => { settled = true; });
      await expect(cached(fixture.trustedEvent))
        .rejects.toThrow('WORKSPACE_MANAGEMENT_CAPABILITY_FORBIDDEN');
      expect(settled).toBe(false);
      expect(readDestroyedContents).not.toHaveBeenCalled();
      for (const event of ['did-start-navigation', 'did-start-loading', 'render-process-gone', 'destroyed']) {
        expect(fixture.webContents.listenerCount(event)).toBe(0);
      }
      expect(fixture.mainWindow.listenerCount('close')).toBe(0);
      finish.resolve(status);
      expect(await operation).toMatchObject({ message: 'WORKSPACE_MANAGEMENT_CAPABILITY_FORBIDDEN' });
      await closing;
      expect(settled).toBe(true);
      expect(fixture.showSafeError).not.toHaveBeenCalled();
    } finally {
      finish.resolve(status);
      await operation;
      await closing;
    }
  });

  it('tracks a native callback before reentrant shutdown', async () => {
    const result = createDeferred<string | null>();
    const fixture = createFixture();
    let closing: Promise<void> | undefined;
    fixture.selectBackupSource.mockImplementationOnce(() => {
      closing = fixture.capability.shutdown();
      return result.promise;
    });
    const operation = fixture.invoke(importWorkspaceBackupAsNewIpcChannel,
      fixture.trustedEvent, { workspaceLabel: 'Synthetic' });
    const rejected = expect(operation).rejects.toThrow('WORKSPACE_MANAGEMENT_CAPABILITY_FORBIDDEN');
    expect(closing).toBeDefined();
    let closed = false;
    void closing!.then(() => { closed = true; });
    await Promise.resolve();
    expect(closed).toBe(false);
    result.resolve(null);
    await rejected;
    await closing;
    expect(fixture.requestPassword).not.toHaveBeenCalled();
  });
});

function createFixture(
  options: {
    captureWorkReportPrepareLeave?: CaptureWorkReportPrepareLeave;
    backupPath?: string | null;
    replacementBackupPath?: string | null;
    replacementConfirmed?: boolean;
    createEmpty?: (label: unknown) => Promise<unknown>;
    getStatus?: () => Promise<unknown>;
    password?: string | null;
    selectBackupSource?: () => Promise<string | null>;
  } = {},
) {
  const handlers = new Map<
    string,
    (event: unknown, ...args: unknown[]) => Promise<unknown>
  >();
  const handle = vi.fn(
    (
      channel: string,
      handler: (event: unknown, ...args: unknown[]) => Promise<unknown>,
    ) => handlers.set(channel, handler),
  );
  const removeHandler = vi.fn((channel: string) => handlers.delete(channel));
  const mainFrame = {};
  const webContents = Object.assign(new EventEmitter(), { mainFrame, isDestroyed: (): boolean => false });
  const mainWindow = Object.assign(new EventEmitter(), { isDestroyed: (): boolean => false, webContents });
  const createEmpty = vi.fn(
    options.createEmpty ??
      (async (workspaceLabel) => ({ workspaceId: otherWorkspaceId, workspaceLabel })),
  );
  const getStatus = vi.fn(options.getStatus ?? (async () => status));
  const importBackupAsNew = vi.fn(async (input) => ({
    workspaceId: otherWorkspaceId,
    workspaceLabel: (input as { workspaceLabel: string }).workspaceLabel,
  }));
  const rename = vi.fn(async (_workspaceId, workspaceLabel) => ({
    changed: true,
    workspaceId: otherWorkspaceId,
    workspaceLabel,
  }));
  const switchTo = vi.fn(async () => undefined);
  const replaceActiveFromBackup = vi.fn(async () => undefined);
  const requestPassword = vi.fn(async () =>
    options.password === undefined ? 'private-password' : options.password,
  );
  const selectBackupSource = vi.fn(
    options.selectBackupSource ??
      (async () =>
        options.backupPath === undefined
          ? 'C:\\Backups\\company.ekybackup'
          : options.backupPath),
  );
  const selectReplacementBackupSource = vi.fn(async () =>
    options.replacementBackupPath === undefined
      ? 'C:\\Backups\\replacement.ekybackup'
      : options.replacementBackupPath,
  );
  const confirmActiveWorkspaceReplacement = vi.fn(async () =>
    options.replacementConfirmed === undefined
      ? true
      : options.replacementConfirmed,
  );
  const showSafeError = vi.fn();
  const capability = createWorkspaceManagementCapability({
    ...(options.captureWorkReportPrepareLeave === undefined ? {} : { captureWorkReportPrepareLeave: options.captureWorkReportPrepareLeave }),
    ipcMain: { handle, removeHandler } as never,
    mainWindow: mainWindow as never,
    passwordWindow: { requestPassword },
    confirmActiveWorkspaceReplacement,
    selectBackupSource,
    selectReplacementBackupSource,
    service: {
      createEmpty,
      getStatus,
      importBackupAsNew,
      rename,
      replaceActiveFromBackup,
      switchTo,
    } as never,
    showSafeError,
  });
  capabilities.push(capability);

  return {
    capability,
    confirmActiveWorkspaceReplacement,
    createEmpty,
    getStatus,
    getHandler(channel: string) {
      const handler = handlers.get(channel);
      if (handler === undefined) throw new Error('Handler missing.');
      return handler;
    },
    importBackupAsNew,
    invoke(channel: string, event: unknown, ...args: unknown[]) {
      const handler = handlers.get(channel);
      if (handler === undefined) throw new Error('Handler missing.');
      return handler(event, ...args);
    },
    mainFrame,
    mainWindow,
    removeHandler,
    rename,
    replaceActiveFromBackup,
    requestPassword,
    selectBackupSource,
    selectReplacementBackupSource,
    showSafeError,
    switchTo,
    trustedEvent: { sender: webContents, senderFrame: mainFrame },
    webContents,
  };
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, reject, resolve };
}
