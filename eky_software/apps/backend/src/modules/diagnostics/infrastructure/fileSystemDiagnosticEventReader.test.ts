import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createBackendOperationalEvent } from '../../../observability/createOperationalEvent.js';
import { IncidentIndexingOperationalLogger } from '../../../observability/infrastructure/incidentIndexingOperationalLogger.js';
import { JsonLineOperationalLogger } from '../../../observability/infrastructure/jsonLineOperationalLogger.js';
import { OperationalEventValidationError, validateBackendOperationalEvent } from '../../../observability/operationalEventValidator.js';
import { FileSystemDiagnosticEventReader } from './diagnosticEventRead.fixture.js';
import { FileSystemSupportBundleDiagnosticEventReader } from './fileSystemSupportBundleDiagnosticEventReader.js';
import { FileSystemSupportBundleIncidentSummaryReader } from './fileSystemSupportBundleIncidentSummaryReader.js';

const roots: string[] = [];

describe('FileSystemDiagnosticEventReader', () => {
  afterEach(() => {
    for (const root of roots.splice(0)) {
      rmSync(root, { force: true, recursive: true });
    }
  });

  it('writes opening failures to the detailed log and projects only the allowed context', async () => {
    const logsRoot = createLogsRoot();
    const writeIncident = vi.fn();
    const logger = new IncidentIndexingOperationalLogger(new JsonLineOperationalLogger({ logsRoot }), {
      write: writeIncident,
    });
    const runtimeInstanceId = '12345678-9abc-4def-8123-456789abcdef';
    const correlationId = '11111111-1111-4111-8111-111111111111';
    const shared = { correlationId, durationMs: 42, sideEffectState: 'none', stage: 'cloudSession' } as const;
    const occurredAt = '2026-07-27T10:00:00.000Z';
    const identity = { appVersion: '0.4.0', buildRevision: 'abcdef1', runtimeInstanceId, timestamp: occurredAt };
    const interrupted = createBackendOperationalEvent({
      ...shared, eventName: 'workReportFetch.interrupted', errorCode: 'WR_FETCH_SERVICE_UNAVAILABLE',
      primaryReasonCode: 'WR_FETCH_SERVICE_UNAVAILABLE',
    } as const, { ...identity, eventId: '22222222-2222-4222-8222-222222222222' });
    const failed = createBackendOperationalEvent({
      ...shared, eventName: 'workReportFetch.failed', errorCode: 'WR_FETCH_RESPONSE_INVALID',
      primaryReasonCode: 'WR_FETCH_RESPONSE_INVALID', completionErrorCode: null,
    } as const, { ...identity, eventId: '33333333-3333-4333-8333-333333333333' });
    logger.write(interrupted);
    logger.write(failed);
    expect(writeIncident).not.toHaveBeenCalled();

    for (const change of [
      { stage: 'fetchPage' }, { sideEffectState: 'committed' }, { durationMs: -1 },
      { durationMs: 1.5 }, { durationMs: undefined }, { correlationId: undefined },
      { correlationId: 'private-report' }, { eventId: 'private-fetch' },
      { primaryReasonCode: 'WR_FETCH_SOURCE_MISMATCH' }, { completionErrorCode: undefined },
      { completionErrorCode: 'WR_FETCH_LOCAL_SAVE_FAILED' },
      { errorCode: 'WR_FETCH_STORAGE_FULL', primaryReasonCode: 'WR_FETCH_STORAGE_FULL' },
      { imported: 0 }, { operationId: 'private-fetch' }, { companyId: 'private-company' },
      { message: 'synthetic secret' }, { actorUserId: 'private-actor' },
    ]) {
      expect(() => validateBackendOperationalEvent({ ...failed, ...change })).toThrow(OperationalEventValidationError);
    }
    expect(() => validateBackendOperationalEvent({ ...interrupted, completionErrorCode: null }))
      .toThrow(OperationalEventValidationError);

    const diagnostic = await new FileSystemDiagnosticEventReader(logsRoot).listRecentDiagnosticEvents(10);
    const support = await new FileSystemSupportBundleDiagnosticEventReader(logsRoot).readSupportBundleDiagnosticEvents({
      earliestTimestamp: '2026-07-01T00:00:00.000Z', latestTimestamp: '2026-07-28T00:00:00.000Z',
    });
    const expected = [failed, interrupted].map(event => ({
      appVersion: identity.appVersion, buildRevision: identity.buildRevision, category: 'workReportFetch',
      component: 'backend', durationMs: 42, errorCode: event.errorCode, eventName: event.eventName,
      id: `backend:${event.eventId}`, level: event.level, occurredAt, outcome: 'failure',
      primaryReasonCode: event.primaryReasonCode, sideEffectState: 'none', stage: 'cloudSession',
      ...(event.eventName === 'workReportFetch.failed' ? { completionErrorCode: null } : {}),
    }));
    expect(diagnostic.readState).toEqual({ status: 'complete', reasons: [] });
    expect(diagnostic.diagnosticEvents).toEqual(expected.map(event => ({ ...event, correlationId, runtimeInstanceId })));
    expect(support).toEqual({ diagnosticEvents: expected, sourceTruncated: false });
  });

  it.each(['workspace.delete', 'workspace.deleteResume'].flatMap(operationId =>
    ['admission', 'deletePreparation', 'deleteAuthorization', 'deletePurge', 'deleteRegistry', 'deleteCleanup'].flatMap(stage =>
      ['WORKSPACE_MANAGEMENT_BUSY', 'WORKSPACE_MANAGEMENT_INVALID',
        'WORKSPACE_DELETE_STALE_CONFIRMATION', 'WORKSPACE_DELETE_BACKUP_UNAVAILABLE',
        'WORKSPACE_DELETE_OWNERSHIP_UNCERTAIN', 'WORKSPACE_DELETE_INVENTORY_INVALID',
        'WORKSPACE_DELETE_JOURNAL_CONFLICT', 'WORKSPACE_DELETE_IO_FAILED',
        'WORKSPACE_DELETE_CLEANUP_FAILED', 'WORKSPACE_DELETE_FAILED'].flatMap(errorCode => {
      const retryable = errorCode === 'WORKSPACE_MANAGEMENT_BUSY';
      return (operationId === 'workspace.delete' &&
        (stage === 'admission' || (stage === 'deletePreparation' && retryable))
        ? ['none', 'unknown'] : ['unknown'])
        .map(sideEffectState => ({ operationId, stage, errorCode, retryable, sideEffectState }));
    })),
  ))('reads $operationId $errorCode at $stage/$sideEffectState through diagnostics and support', async entry => {
    const logsRoot = createLogsRoot();
    const event: Record<string, unknown> = {
      ...createDesktopOperationalEventFixture({
        category: 'workspaceManagement', errorCode: entry.errorCode, eventId: 'synthetic-delete-failure',
        eventName: 'workspaceManagement.operationFailed', level: 'error', outcome: 'failure',
        timestamp: '2026-07-27T10:04:00.000Z',
      }),
      ...entry, correlationId: '22222222-2222-4222-8222-222222222222',
    };
    const invalidChanges = [
      { operationId: 'workspace.deleteAll' }, { stage: 'operation' }, { stage: 'deleteUnknown' },
      { errorCode: 'WORKSPACE_DELETE_UNKNOWN' }, { errorCode: 'WORKSPACE_MANAGEMENT_RECOVERY_REQUIRED' },
      { retryable: !entry.retryable }, { sideEffectState: 'completed' },
      { eventName: 'workspaceManagement.operationCompleted' },
      { workspaceId: 'synthetic-private-workspace' }, { workspaceLabel: 'synthetic-private-label' },
      { inventory: [] }, { lineageIdentity: 'synthetic-private-lineage' },
      { rawError: 'synthetic-private' }, { stack: 'synthetic-private' }, { cause: {} },
      ...(entry.operationId === 'workspace.deleteResume' ||
        (entry.stage !== 'admission' && !(entry.stage === 'deletePreparation' && entry.retryable))
        ? [{ sideEffectState: 'none' }] : []),
    ];
    writeLines(logsRoot, 'desktop', 'desktop-warning-error-2026-07-001.jsonl', [
      event,
      ...invalidChanges.map((change, index) => ({ ...event, ...change, eventId: `synthetic-invalid-${index}` })),
    ]);
    const diagnostic = await new FileSystemDiagnosticEventReader(logsRoot).listRecentDiagnosticEvents(10);
    const support = await new FileSystemSupportBundleDiagnosticEventReader(logsRoot).readSupportBundleDiagnosticEvents({
      earliestTimestamp: '2026-07-01T00:00:00.000Z', latestTimestamp: '2026-07-28T00:00:00.000Z',
    });
    const expected = {
      appVersion: event.appVersion, buildRevision: event.buildRevision,
      category: 'workspaceManagement', component: 'desktop',
      correlationId: event.correlationId, durationMs: event.durationMs,
      eventName: event.eventName, id: `desktop:${event.eventId}`,
      level: 'error', occurredAt: event.timestamp, outcome: 'failure',
      runtimeInstanceId: event.runtimeInstanceId, ...entry,
    };
    for (const events of [diagnostic.diagnosticEvents, support.diagnosticEvents]) {
      expect(events).toEqual([expected]);
      expect(JSON.stringify(events)).not.toContain(logsRoot);
      expect(JSON.stringify(events)).not.toMatch(/workspaceLabel|workspaceId|companyId|synthetic-private|rawError|stack|cause|inventory|lineageIdentity|path/);
    }
    expect(diagnostic.readState).toEqual({ status: 'partial', reasons: ['invalidEntries'] });
    expect(support.sourceTruncated).toBe(true);
  });

  it.each([
    ['workspace.create', 'WORKSPACE_CREATION_LABEL_EXISTS'],
    ['workspace.import', 'WORKSPACE_IMPORT_LABEL_EXISTS'],
    ['workspace.create', 'WORKSPACE_MANAGEMENT_LABEL_EXISTS'],
    ['workspace.import', 'WORKSPACE_MANAGEMENT_LABEL_EXISTS'],
    ['workspace.rename', 'WORKSPACE_MANAGEMENT_LABEL_EXISTS'],
  ])('reads %s label conflict %s without accepting private or unknown source fields', async (operationId, errorCode) => {
    const logsRoot = createLogsRoot();
    const event: Record<string, unknown> = {
      ...createDesktopOperationalEventFixture({
        category: 'workspaceManagement', errorCode, eventId: 'synthetic-workspace-failure',
        eventName: 'workspaceManagement.operationFailed', level: 'error', outcome: 'failure',
        timestamp: '2026-07-27T10:04:00.000Z',
      }),
      operationId, correlationId: '22222222-2222-4222-8222-222222222222',
      stage: 'operation', retryable: false, sideEffectState: 'unknown',
    };
    writeLines(logsRoot, 'desktop', 'desktop-warning-error-2026-07-001.jsonl', [
      event,
      { ...event, eventId: 'synthetic-unknown-code', errorCode: 'WORKSPACE_LABEL_EXISTS' },
      { ...event, eventId: 'synthetic-wrong-operation', operationId: 'workspace.replace' },
      { ...event, eventId: 'synthetic-wrong-stage', stage: 'admission' },
      { ...event, eventId: 'synthetic-private-label', workspaceLabel: 'Synthetic' },
      { ...event, eventId: 'synthetic-private-id', workspaceId: 'synthetic-workspace-id' },
      { ...event, eventId: 'synthetic-private-message', message: 'synthetic-private' },
    ]);
    const diagnostic = await new FileSystemDiagnosticEventReader(logsRoot).listRecentDiagnosticEvents(10);
    const support = await new FileSystemSupportBundleDiagnosticEventReader(logsRoot).readSupportBundleDiagnosticEvents({
      earliestTimestamp: '2026-07-01T00:00:00.000Z', latestTimestamp: '2026-07-28T00:00:00.000Z',
    });
    for (const events of [diagnostic.diagnosticEvents, support.diagnosticEvents]) {
      expect(events).toEqual([expect.objectContaining({
        eventName: event.eventName, operationId, errorCode, stage: 'operation',
        correlationId: event.correlationId, durationMs: event.durationMs,
        retryable: false, sideEffectState: 'unknown',
      })]);
      expect(JSON.stringify(events)).not.toContain(logsRoot);
      expect(JSON.stringify(events)).not.toMatch(/workspaceLabel|workspaceId|companyId|synthetic-private|message|stack|path/);
    }
    expect(diagnostic.readState).toEqual({ status: 'partial', reasons: ['invalidEntries'] });
    expect(support.sourceTruncated).toBe(true);
  });

  it.each([
    'WORKSPACE_PROCESS_RESERVATION_FAILED',
    'BACKEND_PROCESS_RESERVATION_FAILED',
    'WORKSPACE_MANAGEMENT_RECOVERY_REQUIRED',
    'WORKSPACE_CREATION_RECOVERY_REQUIRED',
    'WORKSPACE_IMPORT_RECOVERY_REQUIRED',
  ])('preserves %s in diagnostics and the minimized support projections', async errorCode => {
    const logsRoot = createLogsRoot();
    const timestamp = '2026-07-27T10:04:00.000Z';
    const event = {
      ...createDesktopOperationalEventFixture({
        category: 'runtime', errorCode, eventId: 'workspace-startup-failed',
        eventName: 'desktop.bootstrapFailed', level: 'error', outcome: 'failure', timestamp,
      }),
      stage: 'startup', sideEffectState: 'unknown', retryable: false,
    };
    writeLines(logsRoot, 'desktop', 'desktop-warning-error-2026-07-001.jsonl', [event]);
    mkdirSync(join(logsRoot, 'incident-index'), { recursive: true });
    writeFileSync(join(logsRoot, 'incident-index', 'desktop-incident-index-2026.jsonl'), `${JSON.stringify({
      schemaVersion: 1, component: 'desktop', appVersion: '1.0.0', buildRevision: '123456789abc',
      timestamp, errorCode, eventName: 'desktop.bootstrapFailed', outcome: 'failure',
      fingerprint: `desktop.bootstrapFailed:${errorCode}`,
    })}\n`);
    const range = { earliestTimestamp: '2026-07-01T00:00:00.000Z', latestTimestamp: '2026-07-28T00:00:00.000Z' };
    const { diagnosticEvents: diagnostic } = await new FileSystemDiagnosticEventReader(logsRoot).listRecentDiagnosticEvents(10);
    const support = await new FileSystemSupportBundleDiagnosticEventReader(logsRoot).readSupportBundleDiagnosticEvents(range);
    for (const events of [diagnostic, support.diagnosticEvents]) {
      expect(events).toEqual([expect.objectContaining({
        eventName: 'desktop.bootstrapFailed', errorCode, stage: 'startup',
        sideEffectState: 'unknown', retryable: false,
      })]);
      expect(JSON.stringify(events)).not.toContain(logsRoot);
      expect(JSON.stringify(events)).not.toMatch(/companyId|actorId|runtimeSession|stack/u);
    }
    expect(support.sourceTruncated).toBe(false);
    const incidents = await new FileSystemSupportBundleIncidentSummaryReader(logsRoot).readSupportBundleIncidentSummaries(range);
    expect(incidents.sourceTruncated).toBe(false);
    expect(incidents.incidentSummaries).toEqual([expect.objectContaining({
      eventName: 'desktop.bootstrapFailed', errorCode, count: 1,
    })]);
    expect(JSON.stringify(incidents)).not.toMatch(/runtimeInstanceId|correlationId|operationId/u);
  });

  it('combines revalidated backend and desktop events as a safe projection', async () => {
    const logsRoot = createLogsRoot();
    writeLines(
      logsRoot,
      'backend',
      'backend-warning-error-2026-07-001.jsonl',
      [
        createBackendOperationalEvent(
          {
            correlationId: '22222222-2222-4222-8222-222222222222',
            companyId: 'must-not-be-returned',
            durationMs: 42,
            entityId: 'must-not-be-returned',
            entityType: 'invoice',
            errorCode: 'PDF_FAILED',
            eventName: 'invoicePdf.generationFailed',
            fingerprint: 'invoicePdf.generationFailed:PDF_FAILED',
            operationId: 'operation-1',
            retryable: true,
            sideEffectState: 'none',
            stage: 'render',
          },
          {
            appVersion: '1.0.0',
            buildRevision: '123456789abc',
            eventId: 'backend-event-1',
            runtimeInstanceId: '11111111-1111-4111-8111-111111111111',
            timestamp: '2026-07-27T10:00:00.000Z',
          },
        ),
      ],
    );
    writeLines(
      logsRoot,
      'security',
      'desktop-security-2026-07-001.jsonl',
      [
        createDesktopEvent({
          eventId: 'desktop-event-1',
          eventName: 'electron.permissionDenied',
          timestamp: '2026-07-27T11:00:00.000Z',
        }),
      ],
    );

    const reader = new FileSystemDiagnosticEventReader(logsRoot);

    await expect(reader.listRecentDiagnosticEvents(10).then(result => result.diagnosticEvents)).resolves.toEqual([
      {
        appVersion: '1.0.0',
        buildRevision: '123456789abc',
        category: 'security',
        component: 'desktop',
        errorCode: null,
        eventName: 'electron.permissionDenied',
        id: 'desktop:desktop-event-1',
        level: 'warn',
        occurredAt: '2026-07-27T11:00:00.000Z',
        outcome: 'blocked',
        runtimeInstanceId: '11111111-1111-4111-8111-111111111111',
        stage: 'request',
      },
      {
        appVersion: '1.0.0',
        buildRevision: '123456789abc',
        category: 'invoicePdf',
        component: 'backend',
        correlationId: '22222222-2222-4222-8222-222222222222',
        durationMs: 42,
        errorCode: 'PDF_FAILED',
        eventName: 'invoicePdf.generationFailed',
        fingerprint: 'invoicePdf.generationFailed:PDF_FAILED',
        id: 'backend:backend-event-1',
        level: 'error',
        occurredAt: '2026-07-27T10:00:00.000Z',
        operationId: 'operation-1',
        outcome: 'failure',
        retryable: true,
        runtimeInstanceId: '11111111-1111-4111-8111-111111111111',
        sideEffectState: 'none',
        stage: 'render',
      },
    ]);
    expect(JSON.stringify(await reader.listRecentDiagnosticEvents(10))).not.toContain(
      'must-not-be-returned',
    );
  });

  it('exposes safe SMTP TLS metadata without the peer address or attempt id', async () => {
    const logsRoot = createLogsRoot();
    writeLines(
      logsRoot,
      'backend',
      'backend-info-2026-07-001.jsonl',
      [
        createBackendOperationalEvent(
          {
            cipherName: 'TLS_AES_256_GCM_SHA384',
            durationMs: 25,
            eventName: 'smtp.connectionSecured',
            operationId: 'attempt-must-not-be-returned',
            peerCertificateFingerprint256: Array.from(
              { length: 32 },
              (_, index) =>
                index.toString(16).padStart(2, '0').toUpperCase(),
            ).join(':'),
            remoteAddress: '192.0.2.10',
            remoteFamily: 'IPv4',
            smtpProfile: 'dnaSmtp',
            stage: 'connect',
            targetPort: 465,
            tlsVersion: 'TLSv1.3',
          },
          eventOptions(
            'smtp-secured',
            '2026-07-27T12:00:00.000Z',
          ),
        ),
      ],
    );

    const { diagnosticEvents: events } =
      await new FileSystemDiagnosticEventReader(
        logsRoot,
      ).listRecentDiagnosticEvents(10);

    expect(events).toEqual([
      expect.objectContaining({
        cipherName: 'TLS_AES_256_GCM_SHA384',
        eventName: 'smtp.connectionSecured',
        peerCertificateFingerprint256: expect.stringMatching(
          /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/,
        ),
        smtpProfile: 'dnaSmtp',
        tlsVersion: 'TLSv1.3',
      }),
    ]);
    expect(JSON.stringify(events)).not.toContain('192.0.2.10');
    expect(JSON.stringify(events)).not.toContain(
      'attempt-must-not-be-returned',
    );
    expect(events[0]).not.toHaveProperty('targetPort');
  });

  it('ignores malformed, sensitive and unknown files without exposing raw data', async () => {
    const logsRoot = createLogsRoot();
    writeLines(
      logsRoot,
      'desktop',
      'desktop-warning-error-2026-07-001.jsonl',
      [
        '{"component":"desktop","password":"plain-text"}',
        '{"component":"desktop","eventName":"unknown.event"}',
        '{"component":',
      ],
    );
    writeFileSync(
      join(logsRoot, 'desktop', 'arbitrary-user-file.jsonl'),
      JSON.stringify({ email: 'person@example.test' }),
      'utf8',
    );
    const reader = new FileSystemDiagnosticEventReader(logsRoot);

    await expect(reader.listRecentDiagnosticEvents(10)).resolves.toEqual({
      diagnosticEvents: [], readState: { status: 'partial', reasons: ['invalidEntries'] },
    });
  });

  it('projects the packaged startup and retention event contract while ignoring an old unknown line', async () => {
    const logsRoot = createLogsRoot();
    const backendEvents = [
      createBackendOperationalEvent(
        { eventName: 'backend.starting' },
        eventOptions('backend-starting', '2026-07-27T09:00:00.000Z'),
      ),
      createBackendOperationalEvent(
        { eventName: 'backend.started' },
        eventOptions('backend-started', '2026-07-27T09:00:01.000Z'),
      ),
      createBackendOperationalEvent(
        { eventName: 'database.opened' },
        eventOptions('database-opened', '2026-07-27T09:00:02.000Z'),
      ),
      createBackendOperationalEvent(
        { eventName: 'migration.completed', stage: '036_observability.sql' },
        eventOptions('migration-completed', '2026-07-27T09:00:03.000Z'),
      ),
      createBackendOperationalEvent(
        {
          deletedByteCount: 0,
          deletedFileCount: 0,
          eventName: 'operationalLog.retentionCompleted',
        },
        eventOptions(
          'operational-retention-completed',
          '2026-07-27T09:00:04.000Z',
        ),
      ),
      createBackendOperationalEvent(
        {
          deletedEventCount: 0,
          eventName: 'businessAudit.retentionCompleted',
        },
        eventOptions(
          'business-retention-completed',
          '2026-07-27T09:00:05.000Z',
        ),
      ),
      createBackendOperationalEvent(
        {
          errorCode: 'BUSINESS_AUDIT_RETENTION_FAILED',
          eventName: 'businessAudit.retentionFailed',
        },
        eventOptions(
          'business-retention-failed',
          '2026-07-27T09:00:06.000Z',
        ),
      ),
    ];
    writeLines(
      logsRoot,
      'backend',
      'backend-info-2026-07-001.jsonl',
      backendEvents,
    );
    writeLines(
      logsRoot,
      'backend',
      'backend-warning-error-2026-07-001.jsonl',
      [
        {
          ...backendEvents[0],
          eventId: 'old-unknown-event',
          eventName: 'backend.legacyUnknown',
        },
      ],
    );
    writeLines(
      logsRoot,
      'desktop',
      'desktop-info-2026-07-001.jsonl',
      [
        createDesktopEvent({
          eventId: 'desktop-started',
          eventName: 'desktop.started',
          timestamp: '2026-07-27T09:00:07.000Z',
        }),
      ],
    );

    const { diagnosticEvents: events } =
      await new FileSystemDiagnosticEventReader(
        logsRoot,
      ).listRecentDiagnosticEvents(20);

    expect(events.map((event) => event.eventName)).toEqual([
      'desktop.started',
      'businessAudit.retentionFailed',
      'businessAudit.retentionCompleted',
      'operationalLog.retentionCompleted',
      'migration.completed',
      'database.opened',
      'backend.started',
      'backend.starting',
    ]);
    expect(events).not.toContainEqual(
      expect.objectContaining({ eventName: 'backend.legacyUnknown' }),
    );
  });

  it('projects the operational log folder capability events without their internal metadata', async () => {
    const logsRoot = createLogsRoot();
    writeLines(
      logsRoot,
      'desktop',
      'desktop-warning-error-2026-07-001.jsonl',
      [
        createDesktopOperationalEventFixture({
          category: 'runtime',
          errorCode: 'DESKTOP_START_FAILED',
          eventId: 'desktop-bootstrap-failed',
          eventName: 'desktop.bootstrapFailed',
          level: 'error',
          outcome: 'failure',
          timestamp: '2026-07-27T10:04:00.000Z',
        }),
        createDesktopOperationalEventFixture({
          category: 'operationalLogFolder',
          errorCode: 'OPERATIONAL_LOG_FOLDER_OPEN_FAILED',
          eventId: 'log-folder-failed',
          eventName: 'operationalLogFolder.openFailed',
          level: 'error',
          outcome: 'failure',
          timestamp: '2026-07-27T10:00:00.000Z',
        }),
      ],
    );
    writeLines(
      logsRoot,
      'security',
      'desktop-security-2026-07-001.jsonl',
      [
        createDesktopOperationalEventFixture({
          category: 'security',
          errorCode: 'OPERATIONAL_LOG_FOLDER_FORBIDDEN',
          eventId: 'log-folder-blocked',
          eventName: 'operationalLogFolder.requestBlocked',
          level: 'warn',
          outcome: 'blocked',
          timestamp: '2026-07-27T10:01:00.000Z',
        }),
        {
          ...createDesktopOperationalEventFixture({
            category: 'security',
            eventId: 'permission-request-blocked',
            eventName: 'electron.permissionRequestBlocked',
            level: 'warn',
            outcome: 'blocked',
            timestamp: '2026-07-27T10:03:00.000Z',
          }),
          frameClass: 'mainFrame',
          originClass: 'eky',
          permissionType: 'notifications',
          stage: 'request',
        },
      ],
    );
    writeLines(
      logsRoot,
      'desktop',
      'desktop-info-2026-07-001.jsonl',
      [
        createDesktopOperationalEventFixture({
          category: 'operationalLogFolder',
          eventId: 'log-folder-opened',
          eventName: 'operationalLogFolder.opened',
          level: 'info',
          outcome: 'success',
          timestamp: '2026-07-27T10:02:00.000Z',
        }),
      ],
    );

    const { diagnosticEvents: events } =
      await new FileSystemDiagnosticEventReader(
        logsRoot,
      ).listRecentDiagnosticEvents(10);

    expect(events.map((event) => event.eventName)).toEqual([
      'desktop.bootstrapFailed',
      'electron.permissionRequestBlocked',
      'operationalLogFolder.opened',
      'operationalLogFolder.requestBlocked',
      'operationalLogFolder.openFailed',
    ]);
    expect(JSON.stringify(events)).not.toContain('frameClass');
    expect(JSON.stringify(events)).not.toContain('originClass');
    expect(JSON.stringify(events)).not.toContain('permissionType');
    expect(events).toContainEqual(
      expect.objectContaining({
        eventName: 'operationalLogFolder.opened',
        stage: 'shellOpen',
      }),
    );
  });

  it('projects completed and failed portable backup lifecycle events', async () => {
    const logsRoot = createLogsRoot();
    writeLines(
      logsRoot,
      'desktop',
      'desktop-info-2026-08-001.jsonl',
      [
        createDesktopBackupEvent({
          eventId: 'backup-completed',
          eventName: 'backup.completed',
          timestamp: '2026-08-09T10:00:00.000Z',
        }),
      ],
    );
    writeLines(
      logsRoot,
      'desktop',
      'desktop-warning-error-2026-08-001.jsonl',
      [
        createDesktopBackupEvent({
          eventId: 'backup-failed',
          eventName: 'backup.failed',
          timestamp: '2026-08-09T10:01:00.000Z',
        }),
      ],
    );

    const { diagnosticEvents: events } =
      await new FileSystemDiagnosticEventReader(
        logsRoot,
      ).listRecentDiagnosticEvents(10);

    expect(events).toEqual([
      expect.objectContaining({
        category: 'backup',
        errorCode: 'PROFILE_BACKUP_CREATE_FAILED',
        eventName: 'backup.failed',
        level: 'error',
        stage: 'portable',
      }),
      expect.objectContaining({
        category: 'backup',
        errorCode: null,
        eventName: 'backup.completed',
        level: 'info',
        stage: 'portable',
      }),
    ]);
  });

  it('requires composition to supply an absolute logs root', () => {
    expect(() => new FileSystemDiagnosticEventReader('relative/logs')).toThrow(
      'Diagnostic logs root must be absolute.',
    );
  });
});

function createLogsRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'eky-diagnostics-'));
  const logsRoot = join(root, 'logs');
  roots.push(root);
  for (const directory of ['backend', 'desktop', 'security']) {
    mkdirSync(join(logsRoot, directory), { recursive: true });
  }
  return logsRoot;
}

function writeLines(
  logsRoot: string,
  directory: string,
  fileName: string,
  values: unknown[],
): void {
  writeFileSync(
    join(logsRoot, directory, fileName),
    `${values.map((value) => JSON.stringify(value)).join('\n')}\n`,
    'utf8',
  );
}

function createDesktopEvent(input: {
  eventId: string;
  eventName: 'desktop.started' | 'electron.permissionDenied';
  timestamp: string;
}): Record<string, unknown> {
  const isPermissionEvent = input.eventName === 'electron.permissionDenied';

  return {
    appVersion: '1.0.0',
    buildRevision: '123456789abc',
    category: isPermissionEvent ? 'security' : 'runtime',
    component: 'desktop',
    eventId: input.eventId,
    eventName: input.eventName,
    level: isPermissionEvent ? 'warn' : 'info',
    outcome: isPermissionEvent ? 'blocked' : 'success',
    runtimeInstanceId: '11111111-1111-4111-8111-111111111111',
    schemaVersion: 1,
    ...(isPermissionEvent ? { stage: 'request' } : {}),
    timestamp: input.timestamp,
  };
}

function createDesktopBackupEvent(input: {
  eventId: string;
  eventName: 'backup.completed' | 'backup.failed';
  timestamp: string;
}): Record<string, unknown> {
  const failed = input.eventName === 'backup.failed';

  return {
    appVersion: '1.0.0',
    buildRevision: '123456789abc',
    category: 'backup',
    component: 'desktop',
    correlationId: '33333333-3333-4333-8333-333333333333',
    durationMs: 42,
    ...(failed
      ? {
          errorCode: 'PROFILE_BACKUP_CREATE_FAILED',
          retryable: true,
          sideEffectState: 'unknown',
        }
      : {}),
    eventId: input.eventId,
    eventName: input.eventName,
    level: failed ? 'error' : 'info',
    outcome: failed ? 'failure' : 'success',
    runtimeInstanceId: '11111111-1111-4111-8111-111111111111',
    schemaVersion: 1,
    stage: 'portable',
    timestamp: input.timestamp,
  };
}

function eventOptions(eventId: string, timestamp: string) {
  return {
    appVersion: '1.0.0',
    buildRevision: '123456789abc',
    eventId,
    runtimeInstanceId: '11111111-1111-4111-8111-111111111111',
    timestamp,
  };
}

function createDesktopOperationalEventFixture(input: {
  category: string;
  errorCode?: string;
  eventId: string;
  eventName: string;
  level: string;
  outcome: string;
  timestamp: string;
}): Record<string, unknown> {
  return {
    appVersion: '1.0.0',
    buildRevision: '123456789abc',
    category: input.category,
    component: 'desktop',
    durationMs: 1,
    ...(input.errorCode === undefined
      ? {}
      : { errorCode: input.errorCode }),
    eventId: input.eventId,
    eventName: input.eventName,
    level: input.level,
    outcome: input.outcome,
    runtimeInstanceId: '11111111-1111-4111-8111-111111111111',
    schemaVersion: 1,
    sideEffectState: 'none',
    stage: 'shellOpen',
    timestamp: input.timestamp,
  };
}
