import { describe, expect, it, vi } from 'vitest';

import {
  getDesktopInvoicePdfArchive,
  getDesktopInvoicePdfPreview,
  getDesktopLocalUpdate,
  getDesktopOperationalLogFailure,
  getDesktopOperationalLogFolder,
  getDesktopProfileProtection,
  getDesktopSupportBundleCreator,
  type EkyDesktopApi,
} from './desktopBridge.js';

describe('desktop bridge', () => {
  it('forwards the exact historical event target without dropping it', async () => {
    const openInvoicePdf = vi.fn(async () => undefined);
    const preview = getDesktopInvoicePdfPreview({ ekyDesktop: createDesktopApi({ openInvoicePdf }) });
    await preview?.('invoice-1', { kind: 'deliveryEvent', eventId: 'event-old' });
    expect(openInvoicePdf).toHaveBeenCalledExactlyOnceWith('invoice-1', {
      kind: 'deliveryEvent', eventId: 'event-old',
    });
  });
  it('returns only the narrow invoice PDF preview callback when available', async () => {
    const openInvoicePdf = vi.fn(async () => undefined);
    const preview = getDesktopInvoicePdfPreview({
      ekyDesktop: createDesktopApi({ openInvoicePdf }),
    });

    await preview?.('invoice-1');

    expect(openInvoicePdf).toHaveBeenCalledWith('invoice-1');
  });

  it('does not invent a desktop bridge in the browser runtime', () => {
    expect(
      getDesktopInvoicePdfPreview({} as Pick<Window, 'ekyDesktop'>),
    ).toBeUndefined();
  });

  it('forwards the exact preserved document target without dropping it', async () => {
    const openInvoicePdf = vi.fn(async () => undefined);
    const preview = getDesktopInvoicePdfPreview({ ekyDesktop: createDesktopApi({ openInvoicePdf }) });
    await preview?.('invoice-1', { kind: 'preservedLegacy', documentId: 'copy-2' });
    expect(openInvoicePdf).toHaveBeenCalledExactlyOnceWith('invoice-1', {
      kind: 'preservedLegacy', documentId: 'copy-2',
    });
  });

  it('does not expose desktop-only capabilities through a malformed bridge', () => {
    expect(
      getDesktopInvoicePdfPreview({
        ekyDesktop: {} as EkyDesktopApi,
      } as Pick<Window, 'ekyDesktop'>),
    ).toBeUndefined();
  });

  it('exposes only the named local update commands and safe status', async () => {
    const getLocalUpdateStatus = vi.fn(async () => localUpdateStatus);
    const selectLocalUpdate = vi.fn(async () => ({
      package: {
        appVersion: '0.1.0-alpha.1',
        buildRevision: '123456789abc',
        msiProductVersion: '0.1.1',
        releaseChannel: 'pilot',
        role: 'current',
        signingStatus: 'unsigned-prototype',
      },
      status: 'currentRegistered',
    }));
    const capability = getDesktopLocalUpdate({
      ekyDesktop: createDesktopApi({
        getLocalUpdateStatus,
        selectLocalUpdate,
      }),
    });

    await expect(capability?.getStatus()).resolves.toEqual(localUpdateStatus);
    await expect(capability?.select()).resolves.toBe('currentRegistered');
    await expect(capability?.cancel()).resolves.toBe('cancelled');
    expect(getLocalUpdateStatus).toHaveBeenCalledWith();
    expect(selectLocalUpdate).toHaveBeenCalledWith();
  });

  it('does not expose local updates in browser or through an incomplete bridge', () => {
    expect(
      getDesktopLocalUpdate({} as Pick<Window, 'ekyDesktop'>),
    ).toBeUndefined();
    const desktop = createDesktopApi();
    desktop.confirmLocalUpdate = undefined as never;
    expect(getDesktopLocalUpdate({ ekyDesktop: desktop })).toBeUndefined();
  });

  it.each([
    { ...localUpdateStatus, rawPath: 'C:\\Private\\update' },
    {
      ...localUpdateStatus,
      candidate: {
        ...localUpdateStatus.candidate,
        packageFingerprint: 'b'.repeat(64),
      },
    },
    { ...localUpdateStatus, phase: 'unknown' },
  ])('rejects unsafe local update status data', async (unsafeStatus) => {
    const capability = getDesktopLocalUpdate({
      ekyDesktop: createDesktopApi({
        getLocalUpdateStatus: vi.fn(async () => unsafeStatus),
      }),
    });

    await expect(capability?.getStatus()).rejects.toThrow(
      'Invalid local update status.',
    );
  });

  it('exposes the fixed desktop log folder capability when available', async () => {
    const openOperationalLogFolder = vi.fn(async () => undefined);
    const openLogFolder = getDesktopOperationalLogFolder({
      ekyDesktop: createDesktopApi({ openOperationalLogFolder }),
    });

    await openLogFolder?.();

    expect(openOperationalLogFolder).toHaveBeenCalledOnce();
  });

  it.each([false, true])(
    'copies only the exact operational log failure snapshot (%s)',
    async (failureObserved) => {
      const snapshot = { failureObserved };
      const getOperationalLogFailureStatus = vi.fn(async () => snapshot);
      const capability = getDesktopOperationalLogFailure({
        ekyDesktop: createDesktopApi({
          getOperationalLogFailureStatus,
          onOperationalLogFailure: vi.fn(() => () => undefined),
        }),
      });

      const status = await capability?.getStatus();

      expect(status).toEqual({ failureObserved });
      expect(status).not.toBe(snapshot);
      expect(getOperationalLogFailureStatus).toHaveBeenCalledExactlyOnceWith();
    },
  );

  it('forwards failure notifications without arguments and exposes unsubscribe', () => {
    let listener: ((...args: unknown[]) => void) | undefined;
    const unsubscribe = vi.fn();
    const onOperationalLogFailure = vi.fn((callback: () => void) => {
      listener = callback;
      return unsubscribe;
    });
    const capability = getDesktopOperationalLogFailure({
      ekyDesktop: createDesktopApi({
        getOperationalLogFailureStatus: vi.fn(async () => ({
          failureObserved: false,
        })),
        onOperationalLogFailure,
      }),
    });
    const callback = vi.fn();

    const stop = capability?.subscribe(callback);
    listener?.({ rawDetail: 'synthetic-private-detail' });
    stop?.();

    expect(onOperationalLogFailure).toHaveBeenCalledOnce();
    expect(callback).toHaveBeenCalledExactlyOnceWith();
    expect(unsubscribe).toHaveBeenCalledExactlyOnceWith();
  });

  it('does not invent an operational log failure capability in the browser', () => {
    expect(getDesktopOperationalLogFailure({})).toBeUndefined();
  });

  it.each([
    {},
    { getOperationalLogFailureStatus: async () => ({ failureObserved: false }) },
    { onOperationalLogFailure: () => () => undefined },
    {
      getOperationalLogFailureStatus: undefined,
      onOperationalLogFailure: () => () => undefined,
    },
    {
      getOperationalLogFailureStatus: async () => ({ failureObserved: false }),
      onOperationalLogFailure: undefined,
    },
    {
      getOperationalLogFailureStatus: false,
      onOperationalLogFailure: () => () => undefined,
    },
    {
      getOperationalLogFailureStatus: async () => ({ failureObserved: false }),
      onOperationalLogFailure: true,
    },
  ])('does not expose an incomplete operational log failure bridge', (desktop) => {
    expect(getDesktopOperationalLogFailure({
      ekyDesktop: desktop as unknown as EkyDesktopApi,
    })).toBeUndefined();
  });

  it.each([
    undefined,
    null,
    true,
    'true',
    [],
    [{ failureObserved: true }],
    {},
    { failureObserved: undefined },
    { failureObserved: null },
    { failureObserved: 1 },
    { failureObserved: 'true' },
    { failureObserved: [] },
    { failureObserved: true, reason: 'synthetic-private-detail' },
    { failureObserved: false, status: 'healthy' },
    Object.create({ failureObserved: true }) as unknown,
    Object.defineProperty({ failureObserved: true }, 'rawDetail', {
      value: 'synthetic-private-detail',
    }),
    { failureObserved: true, [Symbol('extra')]: 'synthetic-private-detail' },
  ].map((status) => ({ status })))(
    'rejects malformed operational log failure status without exposing it',
    async ({ status }) => {
      const capability = getDesktopOperationalLogFailure({
        ekyDesktop: createDesktopApi({
          getOperationalLogFailureStatus: vi.fn(async () => status),
          onOperationalLogFailure: vi.fn(() => () => undefined),
        }),
      });

      await expect(capability?.getStatus()).rejects.toThrow(
        'Invalid operational log failure status.',
      );
    },
  );

  it('exposes support bundle creation without returning a file path', async () => {
    const createSupportBundle = vi.fn(async () => 'created' as const);
    const createBundle = getDesktopSupportBundleCreator({
      ekyDesktop: createDesktopApi({ createSupportBundle }),
    });

    await expect(createBundle?.()).resolves.toBe('created');
    expect(createSupportBundle).toHaveBeenCalledWith();
  });

  it('preserves explicit support export cancellation', async () => {
    const createBundle = getDesktopSupportBundleCreator({ ekyDesktop: createDesktopApi() });
    await expect(createBundle?.()).resolves.toBe('cancelled');
  });

  it.each([undefined, null, true, 1, 'prepared', '/private/support.json.gz', { status: 'created' }])(
    'rejects an invalid support export result %#', async (result) => {
      const createBundle = getDesktopSupportBundleCreator({
        ekyDesktop: createDesktopApi({
          createSupportBundle: vi.fn(async () => result) as unknown as EkyDesktopApi['createSupportBundle'],
        }),
      });
      await expect(createBundle?.()).rejects.toThrow('Invalid support bundle result.');
    },
  );

  it('preserves the original support export rejection', async () => {
    const cause = new Error('SYNTHETIC_SUPPORT_EXPORT_FAILURE');
    const createBundle = getDesktopSupportBundleCreator({
      ekyDesktop: createDesktopApi({ createSupportBundle: async () => { throw cause; } }),
    });
    await expect(createBundle?.()).rejects.toBe(cause);
  });

  it('exposes the narrow invoice PDF archive capability', async () => {
    const chooseInvoicePdfArchiveDirectory = vi.fn(async () => enabledStatus);
    const disableInvoicePdfArchive = vi.fn(async () => disabledStatus);
    const getInvoicePdfArchiveStatus = vi.fn(async () => enabledStatus);
    const openInvoicePdfArchiveDirectory = vi.fn(async () => undefined);
    const retryPendingInvoicePdfArchiveTasks = vi.fn(
      async () => enabledStatus,
    );
    const capability = getDesktopInvoicePdfArchive({
      ekyDesktop: createDesktopApi({
        chooseInvoicePdfArchiveDirectory,
        disableInvoicePdfArchive,
        getInvoicePdfArchiveStatus,
        openInvoicePdfArchiveDirectory,
        retryPendingInvoicePdfArchiveTasks,
      }),
    });

    await expect(capability?.getStatus()).resolves.toEqual(enabledStatus);
    await expect(capability?.chooseDirectory()).resolves.toEqual(enabledStatus);
    await expect(capability?.retryPending()).resolves.toEqual(enabledStatus);
    await expect(capability?.disable()).resolves.toEqual(disabledStatus);
    await expect(capability?.openDirectory()).resolves.toBeUndefined();

    expect(chooseInvoicePdfArchiveDirectory).toHaveBeenCalledWith();
    expect(disableInvoicePdfArchive).toHaveBeenCalledWith();
    expect(getInvoicePdfArchiveStatus).toHaveBeenCalledWith();
    expect(openInvoicePdfArchiveDirectory).toHaveBeenCalledWith();
    expect(retryPendingInvoicePdfArchiveTasks).toHaveBeenCalledWith();
  });

  it('does not expose an incomplete invoice PDF archive bridge', () => {
    const desktop = createDesktopApi();
    desktop.retryPendingInvoicePdfArchiveTasks = undefined as never;

    expect(
      getDesktopInvoicePdfArchive({ ekyDesktop: desktop }),
    ).toBeUndefined();
  });

  it.each([
    {
      ...enabledStatus,
      displayName: 'C:\\Renderer\\Path',
    },
    {
      ...enabledStatus,
      lastSafeErrorCode: 'INTERNAL_ERROR',
    },
    {
      ...enabledStatus,
      pendingCount: -1,
    },
    {
      ...enabledStatus,
      rawDirectoryPath: 'C:\\Secret',
    },
  ])('rejects an unsafe invoice PDF archive status', async (status) => {
    const capability = getDesktopInvoicePdfArchive({
      ekyDesktop: createDesktopApi({
        getInvoicePdfArchiveStatus: vi.fn(async () => status),
      }),
    });

    await expect(capability?.getStatus()).rejects.toThrow(
      'Invalid invoice PDF archive status.',
    );
  });

  it('exposes the narrow profile protection capability', async () => {
    const createEncryptedProfileBackup = vi.fn(
      async () => 'created' as const,
    );
    const createManualRecoveryPoint = vi.fn(async () => protectionStatus);
    const getProfileBackupStatus = vi.fn(async () => protectionStatus);
    const inspectEncryptedProfileBackup = vi.fn(
      async () => inspectedBackup,
    );
    const capability = getDesktopProfileProtection({
      ekyDesktop: createDesktopApi({
        createEncryptedProfileBackup,
        createManualRecoveryPoint,
        getProfileBackupStatus,
        inspectEncryptedProfileBackup,
      }),
    });

    await expect(capability?.getStatus()).resolves.toEqual(protectionStatus);
    await expect(capability?.createBackup()).resolves.toBe('created');
    await expect(capability?.inspectBackup()).resolves.toEqual(
      inspectedBackup,
    );
    await expect(capability?.createRecoveryPoint()).resolves.toEqual(
      protectionStatus,
    );
  });

  it('rejects unsafe profile protection data from desktop main', async () => {
    const capability = getDesktopProfileProtection({
      ekyDesktop: createDesktopApi({
        getProfileBackupStatus: vi.fn(async () => ({
          ...protectionStatus,
          rawPath: 'C:\\Private\\profile',
        })),
      }),
    });

    await expect(capability?.getStatus()).rejects.toThrow(
      'Invalid profile protection status.',
    );
  });

  it('rejects backup summaries that expose internal fields', async () => {
    const capability = getDesktopProfileProtection({
      ekyDesktop: createDesktopApi({
        inspectEncryptedProfileBackup: vi.fn(async () => ({
          ...inspectedBackup,
          summary: {
            ...inspectedBackup.summary,
            companyId: 'private-company',
          },
        })),
      }),
    });

    await expect(capability?.inspectBackup()).rejects.toThrow(
      'Invalid profile backup inspection result.',
    );
  });
});

const enabledStatus = {
  displayName: 'Laskuarkisto',
  enabled: true,
  lastArchivedAt: '2026-08-03T20:00:00.000Z',
  lastSafeErrorCode: null,
  pendingCount: 2,
};

const disabledStatus = {
  displayName: null,
  enabled: false,
  lastArchivedAt: null,
  lastSafeErrorCode: null,
  pendingCount: 0,
};

const localUpdateStatus = {
  architecture: 'x64' as const,
  candidate: {
    appVersion: '0.1.0-alpha.2',
    buildRevision: 'abcdef012345',
    msiProductVersion: '0.1.2',
    packageFingerprint: 'abcdef012345',
    releaseChannel: 'pilot' as const,
    role: 'candidate' as const,
    signingStatus: 'unsigned-prototype' as const,
  },
  current: {
    appVersion: '0.1.0-alpha.1',
    buildRevision: '123456789abc',
    msiProductVersion: '0.1.1',
    releaseChannel: 'pilot' as const,
  },
  currentRollbackPackage: 'ready' as const,
  phase: 'idle' as const,
  recoveryPointState: 'notStarted' as const,
  signingStatus: 'unsigned-prototype' as const,
};

const protectionStatus = {
  portableBackup: {
    latestSuccessfulPortableBackupAt: '2026-08-04T18:00:00.000Z',
    operationState: 'idle' as const,
  },
  recoveryPoints: {
    availability: 'available' as const,
    budgetState: 'withinBudget' as const,
    latestValidatedGoodAt: '2026-08-04T17:00:00.000Z',
    nextAutomaticCheckAt: '2026-08-05T17:00:00.000Z',
    operationState: 'idle' as const,
    pointCount: 3,
  },
};

const inspectedBackup = {
  status: 'inspected' as const,
  summary: {
    appVersion: '0.1.0',
    compatibilityStatus: 'compatible' as const,
    createdAt: '2026-08-04T18:00:00.000Z',
    databaseHealth: 'healthy' as const,
    documentCount: 4,
    formatVersion: 1 as const,
    profileMatchStatus: 'same' as const,
    totalBusinessByteSize: 1024,
  },
};

function createDesktopApi(
  overrides: Partial<EkyDesktopApi> = {},
): EkyDesktopApi {
  return {
    chooseInvoicePdfArchiveDirectory: vi.fn(async () => disabledStatus),
    createEncryptedProfileBackup: vi.fn(async () => 'cancelled'),
    createManualRecoveryPoint: vi.fn(async () => protectionStatus),
    createSupportBundle: vi.fn(async () => 'cancelled' as const),
    createEmptyWorkspace: vi.fn(async () => ({
      formatVersion: 1,
      status: 'relaunching',
    })),
    cancelLocalUpdate: vi.fn(async () => ({ status: 'cancelled' })),
    confirmLocalUpdate: vi.fn(async () => ({ status: 'cancelled' })),
    disableInvoicePdfArchive: vi.fn(async () => disabledStatus),
    discardSelectedLocalUpdate: vi.fn(async () => ({
      status: localUpdateStatus,
    })),
    getLocalUpdateStatus: vi.fn(async () => localUpdateStatus),
    getInvoicePdfArchiveStatus: vi.fn(async () => disabledStatus),
    getProfileBackupStatus: vi.fn(async () => ({
      operationState: 'idle',
    })),
    getWorkspaceManagementStatus: vi.fn(async () => ({
      activeWorkspaceId: null,
      formatVersion: 1,
      operationState: 'idle',
      workspaces: [],
    })),
    importWorkspaceBackupAsNew: vi.fn(async () => ({
      formatVersion: 1,
      status: 'cancelled',
    })),
    inspectEncryptedProfileBackup: vi.fn(async () => ({
      status: 'cancelled',
    })),
    openInvoicePdf: vi.fn(async () => undefined),
    openInvoicePdfArchiveDirectory: vi.fn(async () => undefined),
    openOperationalLogFolder: vi.fn(async () => undefined),
    renameWorkspace: vi.fn(async () => ({
      formatVersion: 1,
      status: 'completed',
    })),
    retryPendingInvoicePdfArchiveTasks: vi.fn(async () => disabledStatus),
    selectLocalUpdate: vi.fn(async () => ({ status: 'cancelled' })),
    switchWorkspace: vi.fn(async () => ({
      formatVersion: 1,
      status: 'completed',
    })),
    ...overrides,
  };
}

it('exposes Google setup only to the desktop business page and closes unexpected replies', async () => {
  const { getDesktopWorkReportOAuthSetup } = await import('./desktopBridge.js');
  const choose = vi.fn().mockResolvedValueOnce('cancelled').mockResolvedValueOnce({ file: 'private' }).mockRejectedValueOnce(Error('private'));
  const target = { location: { href: 'eky://app/index.html' } as Location, ekyDesktop: createDesktopApi({ configureWorkReportDesktopOAuth: choose }) };
  expect(getDesktopWorkReportOAuthSetup({ location: target.location })).toBeUndefined();
  expect(getDesktopWorkReportOAuthSetup({ ...target, location: { href: 'eky://app/index.html#workspace-selector' } as Location })).toBeUndefined();
  const configure = getDesktopWorkReportOAuthSetup(target)!;
  expect(await configure()).toBe('cancelled');
  expect(await configure()).toBe('setupUnavailable');
  expect(await configure()).toBe('setupUnavailable');
  expect(choose.mock.calls).toEqual([[], [], []]);
});

it('exposes only the fixed owner setup statuses to the desktop business page', async () => {
  const { getDesktopWorkReportOwnerSetup } = await import('./desktopBridge.js');
  const open = vi.fn<() => Promise<unknown>>();
  const target = { location: { href: 'eky://app/index.html' } as Location, ekyDesktop: createDesktopApi({ openWorkReportOwnerSetup: open }) };
  expect(getDesktopWorkReportOwnerSetup({ location: target.location })).toBeUndefined();
  expect(getDesktopWorkReportOwnerSetup({ ...target, location: { href: 'eky://app/index.html#workspace-selector' } as Location })).toBeUndefined();
  const run = getDesktopWorkReportOwnerSetup(target)!;
  for (const result of ['confirmed', 'confirmedWithFetch', 'cancelled', 'bindingConfirmedFetchUnavailable']) {
    open.mockResolvedValueOnce(result);
    expect(await run()).toBe(result);
  }
  open.mockResolvedValueOnce({ status: 'confirmed', secret: 'synthetic' }).mockRejectedValueOnce(new Error('synthetic'));
  expect(await run()).toBe('unavailable');
  expect(await run()).toBe('unavailable');
  expect(open.mock.calls.every(args => args.length === 0)).toBe(true);
});
