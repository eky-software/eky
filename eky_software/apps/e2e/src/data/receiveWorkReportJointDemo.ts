import { isDeepStrictEqual } from 'node:util';

import { workReportJointDemoEnvironment, type WorkReportJointHandoff } from '../../../backend/e2e/workReportJointOfficeInput.js';
import { createDatabaseConnection } from '../../../backend/src/database/connection/createDatabaseConnection.js';
import { readLocalRuntimeIdentity } from '../../../backend/src/database/localRuntimeIdentityReader.js';
import { receiveWorkReportPage } from '../../../backend/src/modules/workReports/application/receiveWorkReportPage.js';
import type { OriginalWorkReportView } from '../../../backend/src/modules/workReports/application/readWorkReportOriginal.js';
import { validateWorkReportPage } from '../../../backend/src/modules/workReports/domain/workReportSource.js';
import { SqliteWorkReportOriginals } from '../../../backend/src/modules/workReports/infrastructure/sqliteWorkReportOriginals.js';
import { parseBoundedWorkReportJson } from '../../../backend/src/modules/workReports/infrastructure/workReportJson.js';
import { readWorkReportRecoverySnapshot } from './createWorkReportProfile.js';

export async function receiveWorkReportJointDemo(
  input: {
    runRoot: string;
    recipient: { databaseFilePath: string; companyId: string };
    handoff: WorkReportJointHandoff;
    readPage(signal?: AbortSignal): Promise<Uint8Array>;
    signal?: AbortSignal;
  },
): Promise<readonly OriginalWorkReportView[]> {
  if (process.env.EKY_E2E !== '1') throw new Error('WR_JOINT_E2E_REQUIRED');

  const { databaseFilePath, companyId } = input.recipient;
  const source = { environmentId: workReportJointDemoEnvironment, cloudCompanyId: input.handoff.cloudCompanyId };
  const snapshot = () => readWorkReportRecoverySnapshot(databaseFilePath, input.runRoot);
  let stage = 'empty';
  let closeUnverified = false;
  try {
    const empty = snapshot();
    if (empty.companyId !== companyId || empty.originals.length !== 0 ||
        empty.states.length !== 0 || empty.audits.length !== 0) throw new Error();

    const database = createDatabaseConnection({ databaseFilePath, fileMustExist: true });
    const originals = new SqliteWorkReportOriginals(database);
    try {
      const identity = readLocalRuntimeIdentity(database);
      if (identity.companyId !== companyId || identity.actorId !== empty.actorId) throw new Error();
      const receive = () => receiveWorkReportPage({ ...identity, permissions: [], authenticationMode: 'local' }, {
        originals,
        readPage: () => input.readPage(input.signal),
        parseJson(bytes, maximumBytes) {
          const value = parseBoundedWorkReportJson(bytes, maximumBytes);
          assertJointPageMatchesHandoff(value, input.handoff);
          return value;
        },
        authorizeReception: () => ({
          companyId, source, writeScope: originals.writeScope,
          isCurrent: () => input.signal?.aborted !== true &&
            isDeepStrictEqual(readLocalRuntimeIdentity(database), identity),
        }),
      });

      stage = 'firstRead';
      const first = await receive();
      if (first.status !== 'acceptedPage' || first.nextCursor !== null ||
          first.imported !== 2 || first.alreadyReceived !== 0) throw new Error();

      stage = 'firstSnapshot';
      const stored = snapshot();
      if (stored.companyId !== companyId || stored.actorId !== identity.actorId ||
          stored.originals.length !== 2 || stored.states.length !== 2 || stored.audits.length !== 2) throw new Error();
      const expected = input.handoff.reports.map(({ report, cloudReceivedAt }): OriginalWorkReportView => {
        const row = stored.originals.find(value => typeof value === 'object' && value !== null &&
          'report_id' in value && value.report_id === report.reportId) as {
            company_id?: unknown; cloud_received_at?: unknown; local_imported_at?: unknown;
          } | undefined;
        if (row?.company_id !== companyId || row.cloud_received_at !== cloudReceivedAt ||
            typeof row.local_imported_at !== 'string' || row.local_imported_at.length !== 24 ||
            new Date(row.local_imported_at).toISOString() !== row.local_imported_at) throw new Error();
        return { report, received: { cloudReceivedAt, localImportedAt: row.local_imported_at } };
      });

      stage = 'replay';
      const replay = await receive();
      if (replay.status !== 'acceptedPage' || replay.nextCursor !== null ||
          replay.imported !== 0 || replay.alreadyReceived !== 2) throw new Error();

      stage = 'replaySnapshot';
      if (!isDeepStrictEqual(snapshot(), stored)) throw new Error();
      return expected;
    } finally {
      try {
        database.close();
      } catch {
        closeUnverified = true;
        throw new Error();
      }
    }
  } catch {
    throw new Error('WR_JOINT_RECEPTION_FAILED: ' + stage + (closeUnverified ? '; closeUnverified' : ''));
  }
}

function assertJointPageMatchesHandoff(value: unknown, handoff: WorkReportJointHandoff): void {
  const page = validateWorkReportPage(value);
  if (page.nextCursor !== null || page.items.length !== handoff.reports.length ||
      !handoff.reports.every(expected => page.items.some(item =>
        typeof item === 'object' && item !== null && 'report' in item && 'receipt' in item &&
        isDeepStrictEqual(item.report, expected.report) &&
        typeof item.receipt === 'object' && item.receipt !== null && 'cloudReceivedAt' in item.receipt &&
        item.receipt.cloudReceivedAt === expected.cloudReceivedAt))) throw new Error();
}
