import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import https from 'node:https';
import { syncBuiltinESMExports } from 'node:module';
import { Readable } from 'node:stream';
import { mock } from 'node:test';

import type { WorkReportOwnerSetupPort } from '../src/main/workReportOwnerSetup.js';
import type { ElectronE2eConfig } from './electronE2eConfig.js';

const cloud = {
  environmentId: 'synthetic-project', firebaseProjectId: 'synthetic-project', cloudCompanyId: 'synthetic-company',
};
const uid = 'synthetic-office';
const officeRoot = 'https://europe-north1-synthetic-project.cloudfunctions.net/officeReportRead/v1/office/';

function credentials() {
  const iat = Math.floor(Date.now() / 1000);
  const claims = { sub: uid, aud: cloud.firebaseProjectId, iss: 'https://securetoken.google.com/' + cloud.firebaseProjectId,
    firebase: { sign_in_provider: 'google.com' }, iat, exp: iat + 3600 };
  return { idToken: 'synthetic.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.fixture',
    refreshToken: 'synthetic-refresh' };
}

// This Electron development entrypoint owns a separate process for each test generation.
export function createWorkReportFetchCloudFixture(config: ElectronE2eConfig) {
  if (process.env.EKY_E2E !== '1' || config.marker !== 'EKY_E2E' || config.scenarioId !== 'DESK-WORK-REPORT-FETCH-001') {
    throw Error('WORK_REPORT_FETCH_FIXTURE_UNAVAILABLE');
  }
  const report: unknown = JSON.parse(readFileSync(
    new URL('../../../work-report-relay/test/fixtures/bathroom.json', import.meta.url), 'utf8',
  ));
  const page = { responseVersion: 1, source: { environmentId: cloud.environmentId, cloudCompanyId: cloud.cloudCompanyId },
    items: [{ report, receipt: { submittedByUid: 'synthetic-worker', cloudReceivedAt: '2026-11-25T08:00:00.123456Z' } }], nextCursor: null };
  // The production office reader receives a bounded stream. No HTTPS request in this main process reaches a socket.
  mock.method(https, 'request', (url: string, options: { method: string; headers: Record<string, string> },
    receive: (response: Readable) => void) => {
    if (options.method !== 'GET' || !options.headers.Authorization?.startsWith('Bearer synthetic.') ||
        (url !== officeRoot + 'report-access' && url !== officeRoot + 'work-reports')) throw Error('UNEXPECTED_SYNTHETIC_REQUEST');
    const readingPage = url === officeRoot + 'work-reports';
    if (readingPage && (options.headers['X-Eky-Expected-Company'] !== cloud.cloudCompanyId ||
        options.headers['X-Eky-Work-Report-Cursor'] !== undefined)) throw Error('UNEXPECTED_SYNTHETIC_SCOPE');
    const body = readingPage ? page : { responseVersion: 1, source: cloud, uid, actions: ['readCompany'] };
    return Object.assign(new EventEmitter(), { end() {
      receive(Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]), {
        statusCode: 200, complete: true, headersDistinct: { 'content-type': ['application/json'], 'cache-control': ['no-store'] },
      }));
    } });
  });
  syncBuiltinESMExports();
  const profile = { ...cloud, uid, displayName: 'Synteettinen pilviyritys', clientId: '123-synthetic.apps.googleusercontent.com',
    firebaseProjectNumber: '123456', firebaseApiKey: 'synthetic-key', ownerConfirmationServiceReady: true, officeReadServiceReady: true };
  const owner: WorkReportOwnerSetupPort = {
    readCloudCompany: () => profile,
    async verifyApproval(intent, signal, isCurrent, approved) {
      if (signal.aborted || !isCurrent()) throw Error('SYNTHETIC_CONTEXT_ENDED');
      approved?.(credentials());
      return { action: 'confirmWorkspacePair', intentVersion: 2, intentDigest: intent.intentDigest };
    },
  };
  return { workReportPilotOfficeProfile: profile, workReportDesktopOAuthClientId: profile.clientId, workReportOwnerSetup: owner,
    workReportOfficeSignIn: async () => ({ status: 'firebaseCredentialsReceived' as const, ...credentials() }) };
}
