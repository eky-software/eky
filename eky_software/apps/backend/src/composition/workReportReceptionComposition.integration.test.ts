import { constants, copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ActorContext } from '@eky/auth';
import type { Permission } from '@eky/permissions';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createDatabaseConnection, type DatabaseConnection } from '../database/connection/createDatabaseConnection.js';
import { readLocalRuntimeIdentity } from '../database/localRuntimeIdentityReader.js';
import { runMigrations } from '../database/migration/runMigrations.js';
import { SqliteWorkReportOriginals } from '../modules/workReports/infrastructure/sqliteWorkReportOriginals.js';
import { ProfileMaintenanceState } from '../runtime/profileMaintenance/profileMaintenanceState.js';
import { createProfileBackupIdentity } from '../runtime/profileSnapshot/inspectSqliteProfileDatabase.js';
import {
  createWorkReportReceptionComposition, type ReadDesktopWorkReportFetchGrant, type WorkReportReceptionScope,
} from './workReportReceptionComposition.js';
import { createConfirmedWorkReportViewReader, type ReadConfirmedWorkReportRecipient } from './workReportsComposition.js';

const workspaceA = { workspaceId: '11111111-1111-4111-8111-111111111111', generationId: 'synthetic-runtime-a' };
const workspaceB = { workspaceId: '22222222-2222-4222-8222-222222222222', generationId: 'synthetic-runtime-b' };
const cloud = { environmentId: 'synthetic-office', firebaseProjectId: 'synthetic-project', cloudCompanyId: 'synthetic-company' };
const cloudReceivedAt = '2026-11-25T09:00:00.123456Z';
const report = JSON.parse(readFileSync(new URL('../../../work-report-relay/test/fixtures/bathroom.json', import.meta.url), 'utf8'));
const page = Buffer.from(JSON.stringify({
  responseVersion: 1,
  source: { environmentId: cloud.environmentId, cloudCompanyId: cloud.cloudCompanyId },
  items: [{ report, receipt: { submittedByUid: 'synthetic-worker', cloudReceivedAt } }],
  nextCursor: null,
}), 'utf8');

describe('office work report reception on the active SQLite runtime', () => {
  let templateRoot: string | undefined;
  let templatePreparation: Promise<void> | undefined;
  let fixture: { root: string; connections: DatabaseConnection[] } | undefined;
  let databaseA: DatabaseConnection;
  let databaseB: DatabaseConnection;
  let actorA: ActorContext;
  let actorB: ActorContext;
  let maintenance: ProfileMaintenanceState;
  let scope: WorkReportReceptionScope | undefined;
  let allowed: WorkReportReceptionScope;
  let localAuthority: { revision: string; permissions: readonly Permission[] } | undefined;
  let receiveA: ReturnType<typeof createWorkReportReceptionComposition>;
  const readPage = vi.fn(async (): Promise<Uint8Array> => page);
  const bothPermissions = ['viewWorkReports', 'fetchWorkReports'] as const;

  async function createWorkspaceTemplate(databaseFilePath: string) {
    const database = createDatabaseConnection({ databaseFilePath });
    try {
      await runMigrations(database);
      return readLocalRuntimeIdentity(database);
    } finally {
      database.close();
    }
  }

  function openFixtureDatabase(fileName: string) {
    if (fixture === undefined) throw new Error('Work report reception fixture is unavailable.');
    const database = createDatabaseConnection({ databaseFilePath: join(fixture.root, fileName), fileMustExist: true });
    fixture.connections.push(database);
    return database;
  }

  function readActor(database: DatabaseConnection): ActorContext {
    const { actorId, companyId } = readLocalRuntimeIdentity(database);
    return { authenticationMode: 'local', actorId, companyId, permissions: [] };
  }

  function rows(database: DatabaseConnection) {
    return {
      originals: database.prepare('SELECT * FROM work_reports').all(),
      states: database.prepare('SELECT * FROM work_report_local_state').all(),
      audit: database.prepare('SELECT * FROM work_report_audit_events').all(),
    };
  }

  const requestA = () => ({ actor: actorA, verifiedLocalSession: true });
  const currentScope = vi.fn(() => scope);
  const currentLocalAuthority = () => localAuthority;

  beforeAll(() => {
    const root = mkdtempSync(join(tmpdir(), 'eky-bound-reception-templates-'));
    templateRoot = root;
    // Each template gets the installation and company identity from its own migrations.
    templatePreparation = (async () => {
      const a = await createWorkspaceTemplate(join(root, 'a.sqlite'));
      const b = await createWorkspaceTemplate(join(root, 'b.sqlite'));
      expect(a.installationId).not.toBe(b.installationId);
      expect(a.companyId).not.toBe(b.companyId);
    })();
    return templatePreparation;
  });

  afterAll(async () => {
    // Join any in-flight preparation before deleting its files. The beforeAll hook reports its failure.
    await templatePreparation?.catch(() => undefined);
    if (templateRoot !== undefined) rmSync(templateRoot, { force: true, recursive: true });
  });

  beforeEach(() => {
    if (templateRoot === undefined) throw new Error('Work report reception templates are unavailable.');
    const root = mkdtempSync(join(tmpdir(), 'eky-bound-reception-'));
    fixture = { root, connections: [] };
    for (const fileName of ['a.sqlite', 'b.sqlite']) {
      copyFileSync(join(templateRoot, fileName), join(root, fileName), constants.COPYFILE_EXCL);
    }
    databaseA = openFixtureDatabase('a.sqlite');
    databaseB = openFixtureDatabase('b.sqlite');
    actorA = readActor(databaseA);
    actorB = readActor(databaseB);
    readPage.mockReset().mockResolvedValue(page);
    currentScope.mockClear();
    maintenance = new ProfileMaintenanceState();
    localAuthority = { revision: 'synthetic-local-grant', permissions: bothPermissions };
    allowed = {
      runtime: workspaceA,
      binding: {
        workspaceId: workspaceA.workspaceId, revision: 'synthetic-revision',
        localCompanyId: actorA.companyId, profileId: createProfileBackupIdentity(actorA.companyId), cloud,
      },
      session: { uid: 'synthetic-office-user', generationId: 'synthetic-office-session' },
      officeAccess: { uid: 'synthetic-office-user', source: cloud, actions: ['readCompany'] },
      readPage,
    };
    scope = allowed;
    receiveA = createWorkReportReceptionComposition(databaseA, {
      runtime: workspaceA, maintenance,
      readCurrentLocalFetchAuthority: currentLocalAuthority, readCurrentOfficeScope: currentScope,
    });
  });

  afterEach(() => {
    const owned = fixture;
    fixture = undefined;
    if (owned === undefined) return;
    const failures: unknown[] = [];
    for (const database of owned.connections) {
      try {
        if (database.open) database.close();
      } catch (error) {
        failures.push(error);
      }
    }
    if (failures.length > 0) throw new AggregateError(failures, 'Work report reception fixture cleanup failed.');
    rmSync(owned.root, { force: true, recursive: true });
  });

  it('requires live local view permission independently of an available private fetch grant', async () => {
    const confirmed = vi.fn<ReadConfirmedWorkReportRecipient>();
    const releaseWrite = vi.fn();
    const readDesktopGrant = vi.fn<ReadDesktopWorkReportFetchGrant>(async (_scope, expected) => ({
      revision: 'synthetic-desktop-grant', bindingRevision: allowed.binding.revision,
      ...(expected === undefined ? {} : { releaseWrite }),
    }));
    const receive = createWorkReportReceptionComposition(databaseA, {
      runtime: workspaceA, maintenance,
      readDesktopViewRevision: createConfirmedWorkReportViewReader(databaseA, confirmed),
      readDesktopWorkReportFetchGrant: readDesktopGrant,
      readCurrentOfficeScope: currentScope,
    });
    const exec = vi.spyOn(databaseA, 'exec');

    for (const recipient of [
      undefined,
      { databaseFilePath: databaseB.name, companyId: actorA.companyId, revision: 'synthetic-foreign-view' },
    ]) {
      confirmed.mockReturnValue(recipient);
      await expect(receive(requestA())).resolves.toMatchObject({
        status: 'rejectedPage', imported: 0, failure: { reasonCode: 'WR_FETCH_ACCESS_DENIED' },
      });
    }
    expect(readDesktopGrant).not.toHaveBeenCalled();
    expect(currentScope).not.toHaveBeenCalled();
    expect(readPage).not.toHaveBeenCalled();
    expect(exec).not.toHaveBeenCalledWith('BEGIN IMMEDIATE');

    const view = { databaseFilePath: databaseA.name, companyId: actorA.companyId, revision: 'synthetic-view-a' };
    confirmed.mockReturnValue(view);
    await expect(receive(requestA())).resolves.toMatchObject({ status: 'acceptedPage', imported: 1 });
    expect(readPage).toHaveBeenCalledOnce();
    expect(exec).toHaveBeenCalledWith('BEGIN IMMEDIATE');
    expect(releaseWrite).toHaveBeenCalledOnce();

    for (const restore of [false, true]) {
      confirmed.mockReturnValue(view);
      readPage.mockClear();
      let finishPage!: (value: Uint8Array) => void;
      readPage.mockImplementationOnce(() => new Promise(resolve => { finishPage = resolve; }));
      const pending = receive(requestA());
      await vi.waitFor(() => expect(readPage).toHaveBeenCalledOnce());
      exec.mockClear();
      confirmed.mockReturnValue(undefined);
      if (restore) confirmed.mockReturnValue({ ...view, revision: 'synthetic-view-reopened' });
      finishPage(page);
      await expect(pending).resolves.toMatchObject({
        status: 'rejectedPage', imported: 0, failure: { reasonCode: 'WR_FETCH_CONTEXT_ENDED' },
      });
      expect(exec).not.toHaveBeenCalledWith('BEGIN IMMEDIATE');
    }
    expect(rows(databaseA).originals).toHaveLength(1);
  });

  it('releases a reserved write and leaves SQLite untouched if grant verification becomes unavailable', async () => {
    const releaseWrite = vi.fn();
    let calls = 0;
    let unavailableAt = 1;
    const receive = createWorkReportReceptionComposition(databaseA, {
      runtime: workspaceA, maintenance, readDesktopViewRevision: () => 'view1',
      readCurrentOfficeScope: currentScope,
      async readDesktopWorkReportFetchGrant(_scope, expectedWrite) {
        if (++calls === unavailableAt) {
          throw Object.assign(new Error('synthetic channel unavailable'), { code: 'WORK_REPORT_GRANT_UNAVAILABLE' });
        }
        return {
          revision: 'grant1', bindingRevision: allowed.binding.revision,
          ...(expectedWrite === undefined ? {} : { releaseWrite }),
        };
      },
    });
    const rejected = { status: 'rejectedPage', imported: 0, failure: { reasonCode: 'WR_FETCH_INTERNAL_ERROR' } };
    await expect(receive(requestA())).resolves.toMatchObject(rejected);
    expect(readPage).not.toHaveBeenCalled();
    calls = 0;
    unavailableAt = 4;
    await expect(receive(requestA())).resolves.toMatchObject(rejected);
    expect(releaseWrite).toHaveBeenCalledOnce();
    expect(rows(databaseA)).toEqual({ originals: [], states: [], audit: [] });
  });

  it('pins the consumed permit snapshot before cloud reads and through the final SQLite grant check', async () => {
    const expected = { ...workspaceA, viewRevision: 'view1', grantRevision: 'grant1', bindingRevision: allowed.binding.revision };
    let view = expected.viewRevision;
    let grant = expected.grantRevision;
    let binding = expected.bindingRevision;
    const release = vi.fn();
    let alterOnWrite = false;
    const receive = createWorkReportReceptionComposition(databaseA, { runtime: workspaceA, expectedSnapshot: expected, maintenance,
      readCurrentOfficeScope: currentScope, readDesktopViewRevision: () => view,
      readDesktopWorkReportFetchGrant: async (_scope, write) => {
        const result = { revision: grant, bindingRevision: binding, ...(write ? { releaseWrite: release } : {}) };
        if (write && alterOnWrite) grant = 'new grant';
        return result;
      },
    });
    view = 'new view';
    await expect(receive(requestA())).resolves.toMatchObject({status:'rejectedPage'});
    view = expected.viewRevision; grant = 'new grant';
    await expect(receive(requestA())).resolves.toMatchObject({status:'rejectedPage'});
    grant = expected.grantRevision; binding = 'new binding';
    await expect(receive(requestA())).resolves.toMatchObject({status:'rejectedPage'});
    expect(readPage).not.toHaveBeenCalled();
    binding = expected.bindingRevision; alterOnWrite = true;
    await expect(receive(requestA())).resolves.toMatchObject({status:'rejectedPage',imported:0});
    expect(release).toHaveBeenCalledOnce();
    expect(rows(databaseA)).toEqual({originals:[],states:[],audit:[]});
  });

  it('imports one original on two identical office reads and preserves every row on SQLite restart', async () => {
    await expect(receiveA(requestA())).resolves.toEqual({
      status: 'acceptedPage', nextCursor: null, imported: 1, alreadyReceived: 0,
    });
    const first = rows(databaseA);
    expect(first.originals).toHaveLength(1);
    expect(first.states).toHaveLength(1);
    expect(first.audit).toHaveLength(1);
    await expect(receiveA(requestA())).resolves.toEqual({
      status: 'acceptedPage', nextCursor: null, imported: 0, alreadyReceived: 1,
    });
    expect(readPage).toHaveBeenCalledTimes(2);
    expect(rows(databaseA)).toEqual(first);

    databaseA.close();
    databaseA = openFixtureDatabase('a.sqlite');
    const original = new SqliteWorkReportOriginals(databaseA).readOriginal(actorA, report.reportId);
    expect(original?.report).toEqual(report);
    expect(original?.received.cloudReceivedAt).toBe(cloudReceivedAt);
    expect(rows(databaseA)).toEqual(first);
    expect(rows(databaseB)).toEqual({ originals: [], states: [], audit: [] });
  });

  it('does not use an absent binding or apply A’s binding to active workspace B', async () => {
    const receiveB = createWorkReportReceptionComposition(databaseB, {
      runtime: workspaceB, maintenance,
      readCurrentLocalFetchAuthority: currentLocalAuthority, readCurrentOfficeScope: currentScope,
    });
    scope = undefined;
    await expect(receiveA(requestA())).resolves.toMatchObject({ status: 'rejectedPage', imported: 0 });
    scope = { ...allowed, runtime: workspaceB };
    await expect(receiveB({ actor: actorB, verifiedLocalSession: true })).resolves.toMatchObject({
      status: 'rejectedPage', imported: 0, failure: { reasonCode: 'WR_FETCH_ACCESS_DENIED' },
    });
    expect(readPage).not.toHaveBeenCalled();
    expect(rows(databaseA)).toEqual({ originals: [], states: [], audit: [] });
    expect(rows(databaseB)).toEqual({ originals: [], states: [], audit: [] });
  });

  it('requires the local session and the office right in the same trusted Firebase source', async () => {
    await expect(receiveA({ ...requestA(), verifiedLocalSession: false })).resolves.toMatchObject({ status: 'rejectedPage' });
    for (const officeAccess of [
      { ...allowed.officeAccess, actions: ['submitOwn'] },
      { ...allowed.officeAccess, uid: 'different-synthetic-office-account' },
      { ...allowed.officeAccess, source: { ...cloud, firebaseProjectId: 'different-project' } },
    ]) {
      scope = { ...allowed, officeAccess };
      await expect(receiveA(requestA())).resolves.toMatchObject({
        status: 'rejectedPage', failure: { reasonCode: 'WR_FETCH_ACCESS_DENIED' },
      });
    }
    expect(readPage).not.toHaveBeenCalled();
    expect(rows(databaseA)).toEqual({ originals: [], states: [], audit: [] });
  });

  it.each(bothPermissions)('blocks before office admission when local %s is missing', async permission => {
    localAuthority = { revision: 'synthetic-partial-grant', permissions: bothPermissions.filter(value => value !== permission) };
    const exec = vi.spyOn(databaseA, 'exec');
    // Even a historical actor that carried both rights cannot bypass the current local authority.
    await expect(receiveA({ ...requestA(), actor: { ...actorA, permissions: bothPermissions } })).resolves.toMatchObject({
      status: 'rejectedPage', imported: 0, failure: { reasonCode: 'WR_FETCH_ACCESS_DENIED' },
    });
    expect(currentScope).not.toHaveBeenCalled();
    expect(readPage).not.toHaveBeenCalled();
    expect(exec).not.toHaveBeenCalledWith('BEGIN IMMEDIATE');
    expect(rows(databaseA)).toEqual({ originals: [], states: [], audit: [] });
  });

  it.each([
    { permission: 'viewWorkReports', regrant: false },
    { permission: 'fetchWorkReports', regrant: false },
    { permission: 'fetchWorkReports', regrant: true },
  ] as const)('blocks the late page after local $permission is withdrawn, regrant $regrant', async ({ permission, regrant }) => {
    const exec = vi.spyOn(databaseA, 'exec');
    let finishPage!: (bytes: Uint8Array) => void;
    readPage.mockImplementationOnce(() => new Promise(resolve => { finishPage = resolve; }));
    const pending = receiveA(requestA());
    expect(readPage).toHaveBeenCalledOnce();
    localAuthority = { revision: 'synthetic-revoked-grant', permissions: bothPermissions.filter(value => value !== permission) };
    if (regrant) localAuthority = { revision: 'synthetic-new-grant', permissions: bothPermissions };
    finishPage(page);

    await expect(pending).resolves.toMatchObject({
      status: 'rejectedPage', imported: 0, failure: { reasonCode: 'WR_FETCH_CONTEXT_ENDED' },
    });
    expect(readPage).toHaveBeenCalledOnce();
    expect(exec).not.toHaveBeenCalledWith('BEGIN IMMEDIATE');
    expect(rows(databaseA)).toEqual({ originals: [], states: [], audit: [] });
  });

  it.each([
    'binding removed', 'workspace change', 'workspace change and return',
    're-confirmation', 'office logout and sign-in', 'maintenance',
  ] as const)(
    'rejects a delayed page after %s without starting a SQLite write',
    async changed => {
      let finishPage!: (bytes: Uint8Array) => void;
      const exec = vi.spyOn(databaseA, 'exec');
      readPage.mockImplementationOnce(() => new Promise(resolve => { finishPage = resolve; }));
      const pending = receiveA(requestA());
      expect(readPage).toHaveBeenCalledOnce();
      if (changed === 'binding removed') {
        scope = undefined;
      } else if (changed === 'workspace change') {
        scope = { ...allowed, runtime: workspaceB };
      } else if (changed === 'workspace change and return') {
        scope = { ...allowed, runtime: workspaceB };
        scope = { ...allowed, runtime: { ...workspaceA, generationId: 'synthetic-restarted-a' } };
      } else if (changed === 're-confirmation') {
        scope = { ...allowed, binding: { ...allowed.binding, revision: 'synthetic-new-revision' } };
      } else if (changed === 'office logout and sign-in') {
        scope = { ...allowed, session: { ...allowed.session, generationId: 'synthetic-new-office-session' } };
      } else {
        await maintenance.begin('synthetic-maintenance', 1_000);
        maintenance.end('synthetic-maintenance');
      }
      finishPage(page);
      await expect(pending).resolves.toMatchObject({
        status: 'rejectedPage', imported: 0, failure: { reasonCode: 'WR_FETCH_CONTEXT_ENDED' },
      });
      expect(exec).not.toHaveBeenCalledWith('BEGIN IMMEDIATE');
      expect(rows(databaseA)).toEqual({ originals: [], states: [], audit: [] });
      expect(rows(databaseB)).toEqual({ originals: [], states: [], audit: [] });
    },
  );
});
