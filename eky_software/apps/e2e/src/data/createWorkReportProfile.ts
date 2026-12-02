import { randomUUID } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createDatabaseConnection } from '../../../backend/src/database/connection/createDatabaseConnection.js';
import { withReadOnlyDatabaseConnection } from '../../../backend/src/database/connection/openReadOnlyDatabaseConnection.js';
import { readLocalRuntimeIdentity } from '../../../backend/src/database/localRuntimeIdentityReader.js';
import { runMigrations } from '../../../backend/src/database/migration/runMigrations.js';
import { receiveWorkReportPage } from '../../../backend/src/modules/workReports/application/receiveWorkReportPage.js';
import { workReportReceiptRetentionMilliseconds } from '../../../backend/src/modules/workReports/application/workReportReceiptRetention.js';
import { readSaveRequest } from '../../../backend/src/modules/workReports/application/workReportSave.js';
import { validateWorkReportV1 } from '../../../backend/src/modules/workReports/domain/workReportV1.js';
import { SqliteWorkReportOriginals } from '../../../backend/src/modules/workReports/infrastructure/sqliteWorkReportOriginals.js';
import { SqliteWorkReportMutations } from '../../../backend/src/modules/workReports/infrastructure/sqliteWorkReportMutations.js';
import { createSqliteWorkReportReceiptElapsedClock } from '../../../backend/src/modules/workReports/infrastructure/sqliteWorkReportReceiptElapsedClock.js';
import { parseBoundedWorkReportJson } from '../../../backend/src/modules/workReports/infrastructure/workReportJson.js';
import { createProfileBackupIdentity } from '../../../backend/src/runtime/profileSnapshot/inspectSqliteProfileDatabase.js';
import { createWorkReportReceiptRetentionClock } from '../../../backend/src/runtime/workReportReceiptRetentionSchedule.js';
import { readE2eBackendConfig } from '../../../backend/e2e/e2eBackendConfig.js';
import { isE2eWorkReportRecipientScenario, writeE2eWorkReportRecipient } from '../../../backend/e2e/e2eWorkReportRecipient.js';
import { prepareElectronWorkReportWorkspaceA } from '../../../desktop/e2e/electronWorkReportWorkspaceFixture.js';
import { assertPathUnderRoot } from '../environment/assertE2eSafetyBoundary.js';

const cloudSource = { environmentId: 'synthetic', cloudCompanyId: 'office-test' };
const sourceReceivedAt = '2026-11-25T08:00:00.123456Z';
const migrationsDirectory = fileURLToPath(new URL('../../../backend/src/database/migrations', import.meta.url));

export function readSyntheticWorkReports() {
  return ['bathroom.json', 'message.json'].map(name => {
    const fixture = readFileSync(new URL(`../../../work-report-relay/test/fixtures/${name}`, import.meta.url));
    return validateWorkReportV1(parseBoundedWorkReportJson(fixture, 256 * 1_024));
  });
}

export async function createWorkReportProfile(input: {
  runRoot: string;
  userDataPath: string;
  prepareOfficeEdits?: boolean;
}): Promise<string> {
  if (process.env.EKY_E2E !== '1') throw new Error('WORK_REPORT_PROFILE_E2E_REQUIRED');
  const base = realpathSync.native(join(tmpdir(), 'eky-e2e'));
  const runRoot = realpathSync.native(input.runRoot);
  const child = relative(base, runRoot);
  if (dirname(child) !== '.' || !basename(child).startsWith('run-') ||
    lstatSync(input.runRoot).isSymbolicLink() || lstatSync(input.userDataPath).isSymbolicLink() ||
    realpathSync.native(input.userDataPath) === runRoot) throw new Error('WORK_REPORT_PROFILE_INVALID_ROOT');
  assertPathUnderRoot(input.runRoot, base);
  assertPathUnderRoot(input.userDataPath, runRoot);
  const runtime = join(input.userDataPath, 'runtime');
  if (existsSync(runtime)) throw new Error('WORK_REPORT_PROFILE_ALREADY_EXISTS');
  mkdirSync(runtime, { mode: 0o700 });
  mkdirSync(join(runtime, 'data'), { mode: 0o700 });
  mkdirSync(join(runtime, 'storage/invoices'), { mode: 0o700, recursive: true });
  const databaseFilePath = join(runtime, 'data/eky.sqlite');
  await initializeWorkReportDatabase(databaseFilePath, false, input.prepareOfficeEdits === true);
  return databaseFilePath;
}

export async function createWorkReportWorkspaceA(input: {
  backendConfigPath: string;
  runRoot: string;
  userDataPath: string;
  startEmpty?: boolean;
}) {
  const config = readE2eBackendConfig(input.backendConfigPath);
  const fetchScenario = config.scenarioId === 'DESK-WORK-REPORT-FETCH-001' && input.startEmpty === true;
  if ((!fetchScenario && !isE2eWorkReportRecipientScenario(config.scenarioId)) ||
      relative(input.runRoot, config.runtimeRoot) !== config.scenarioId) {
    throw new Error('WORK_REPORT_PROFILE_INVALID_ROOT');
  }
  const recipient = await prepareElectronWorkReportWorkspaceA({
    runRoot: input.runRoot,
    runtimeRoot: config.runtimeRoot,
    userDataPath: input.userDataPath,
    async prepareProfile(databaseFilePath) {
      const companyId = await initializeWorkReportDatabase(databaseFilePath, input.startEmpty === true);
      return { companyId, profileId: createProfileBackupIdentity(companyId) };
    },
  });
  // The fetch scenario obtains its binding through the main-owned setup dialog.
  if (!fetchScenario) writeE2eWorkReportRecipient(config, recipient);
  return recipient;
}

async function initializeWorkReportDatabase(
  databaseFilePath: string,
  startEmpty = false,
  prepareOfficeEdits = false,
): Promise<string> {
  const database = createDatabaseConnection({ databaseFilePath });
  try {
    await runMigrations(database, { migrationsDirectory });
    const { actorId, companyId } = readLocalRuntimeIdentity(database);
    if (startEmpty) return companyId;
    const adapter = new SqliteWorkReportOriginals(database);
    const bytes = Buffer.from(JSON.stringify({
      source: cloudSource,
      responseVersion: 1,
      nextCursor: null,
      items: readSyntheticWorkReports().sort((a, b) => a.reportId < b.reportId ? -1 : 1).map(report => ({
        report, receipt: { submittedByUid: 'synthetic-worker', cloudReceivedAt: sourceReceivedAt },
      })),
    }));
    const receive = () => receiveWorkReportPage({ actorId, companyId, permissions: [], authenticationMode: 'local' }, {
      originals: adapter,
      readPage: async () => bytes,
      parseJson: parseBoundedWorkReportJson,
      authorizeReception: () => ({ companyId, source: cloudSource, writeScope: adapter.writeScope, isCurrent: () => true }),
    });
    const first = await receive();
    const replay = await receive();
    if (first.status !== 'acceptedPage' || first.imported !== 2 || first.alreadyReceived !== 0 ||
      replay.status !== 'acceptedPage' || replay.alreadyReceived !== 2 || replay.imported !== 0) {
      throw new Error('WORK_REPORT_PROFILE_IMPORT_FAILED');
    }
    if (prepareOfficeEdits) saveSyntheticOfficeEdits(database);
    return companyId;
  } finally {
    database.close();
  }
}

export const syntheticOfficeNote = 'Toimiston synteettinen huomio.';
export const syntheticReceiptElapsedMs = 1_234;
export const syntheticReceiptGuardMs = syntheticReceiptElapsedMs + workReportReceiptRetentionMilliseconds;

function saveSyntheticOfficeEdits(database: ReturnType<typeof createDatabaseConnection>) {
  const identity = readLocalRuntimeIdentity(database);
  const [bathroom] = readSyntheticWorkReports();
  if (!bathroom || bathroom.entries[1]?.workHoursHundredths !== 800) throw new Error('WORK_REPORT_FIXTURE_UNEXPECTED');
  const { reportId, title, site, entries } = bathroom;
  const state = database.prepare<[string, string], { revision: string }>(
    'SELECT revision FROM work_report_local_state WHERE company_id = ? AND report_id = ?',
  ).get(identity.companyId, reportId);
  if (!state) throw new Error('WORK_REPORT_FIXTURE_STATE_MISSING');
  const wallTime = Date.now();
  let elapsedMs = 0;
  const elapsed = () => elapsedMs;
  const { recordCommitTime } = createWorkReportReceiptRetentionClock(() => wallTime, elapsed);
  const store = new SqliteWorkReportMutations(database, {
    receiptClock: { recordCommitTime, elapsed: createSqliteWorkReportReceiptElapsedClock(database, elapsed) },
  });
  const content = {
    title,
    site,
    entries: entries.map(({ materials, ...entry }, index) => ({
      ...entry,
      entryId: randomUUID(),
      ...(index === 1 ? { workHoursHundredths: 725 } : {}),
      ...(materials === undefined ? {} : { materials: materials.map(material => ({ ...material, materialId: randomUUID() })) }),
    })),
  };
  const writes = [
    readSaveRequest('workingCopy', { mutationId: randomUUID(), expectedRevision: null, content }),
    readSaveRequest('officeNotes', { mutationId: randomUUID(), expectedRevision: null, officeNotes: syntheticOfficeNote }),
    readSaveRequest('handlingState', { mutationId: randomUUID(), expectedRevision: state.revision, handlingState: 'handled' }),
  ];
  for (const request of writes) {
    // Advance only the monotonic clock on the last save to record a guarded receipt.
    if (request.section === 'handlingState') elapsedMs = syntheticReceiptElapsedMs;
    const result = store.save({
      actor: { ...identity, authenticationMode: 'local', permissions: ['manageWorkReports'] },
      reportId, request, allowNewWrite: true, assertCurrent: () => undefined,
    });
    if (result.outcome !== 'changed') throw new Error('WORK_REPORT_FIXTURE_OFFICE_EDIT_MISSING');
  }
}

export function readWorkReportRecoverySnapshot(databaseFilePath: string, root: string) {
  if (process.env.EKY_E2E !== '1') throw new Error('WORK_REPORT_PROFILE_E2E_REQUIRED');
  const temp = realpathSync.native(tmpdir());
  const resolvedRoot = realpathSync.native(root);
  const base = dirname(resolvedRoot);
  if ((base !== join(temp, 'eky-e2e') || !basename(resolvedRoot).startsWith('run-')) &&
    (base !== join(temp, 'eky-desktop-smoke') || !/^[a-f0-9]{32}$/u.test(basename(resolvedRoot)))) {
    throw new Error('WORK_REPORT_PROFILE_INVALID_ROOT');
  }
  assertPathUnderRoot(root, temp);
  assertPathUnderRoot(databaseFilePath, resolvedRoot);
  const info = lstatSync(databaseFilePath);
  if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1) throw new Error('WORK_REPORT_PROFILE_INVALID_DATABASE');
  return withReadOnlyDatabaseConnection(databaseFilePath, database => ({
    ...readLocalRuntimeIdentity(database),
    originals: database.prepare('SELECT * FROM work_reports ORDER BY company_id, report_id').all(),
    states: database.prepare('SELECT * FROM work_report_local_state ORDER BY company_id, report_id').all(),
    audits: database.prepare('SELECT * FROM work_report_audit_events ORDER BY company_id, report_id, event_id').all(),
    workingCopies: database.prepare('SELECT * FROM work_report_working_copies ORDER BY company_id, report_id').all(),
    workingEntries: database.prepare('SELECT * FROM work_report_working_entries ORDER BY company_id, report_id, position').all(),
    workingMaterials: database.prepare('SELECT * FROM work_report_working_materials ORDER BY company_id, report_id, entry_id, position').all(),
    officeNotes: database.prepare('SELECT * FROM work_report_office_notes ORDER BY company_id, report_id').all(),
    mutationReceipts: database.prepare('SELECT * FROM work_report_mutation_receipts ORDER BY company_id, report_id, mutation_id').all(),
    receiptElapsedClock: database.prepare('SELECT * FROM work_report_receipt_elapsed_clock ORDER BY singleton_key').all(),
  }));
}
