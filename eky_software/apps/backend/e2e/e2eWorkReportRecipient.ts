import {
  closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync, writeFileSync,
} from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

import type { E2eBackendConfig } from './e2eBackendConfig.js';

type RecipientConfig = Pick<E2eBackendConfig, 'runtimeRoot' | 'scenarioId'>;
type Recipient = Readonly<{ databaseFilePath: string; companyId: string }>;

const confirmationName = 'work-report-recipient.json';
const maxConfirmationBytes = 4_096;
const syntheticCompanyId = /^local-company-[a-f0-9]{32}$/u;
const invalidConfirmation = 'E2E_WORK_REPORT_RECIPIENT_INVALID';

export const e2eWorkReportJointDemoScenario = 'DESK-WORK-REPORT-JOINT-001';
export const e2eWorkReportPdfCacheScenario = 'DESK-WORK-REPORT-PDF-CACHE-001';

export function isE2eWorkReportRecipientScenario(scenarioId: string): boolean {
  return scenarioId === 'DESK-WORK-REPORT-001' || scenarioId === 'DESK-WORK-REPORT-ISOLATION-001' ||
    scenarioId === 'DESK-WORK-REPORT-OFFICE-001' ||
    scenarioId === 'DESK-WORK-REPORT-PDF-001' ||
    scenarioId === 'DESK-WORK-REPORT-PDF-EXPORT-001' ||
    scenarioId === e2eWorkReportPdfCacheScenario ||
    scenarioId === e2eWorkReportJointDemoScenario;
}

export function writeE2eWorkReportRecipient(config: RecipientConfig, recipient: Recipient): void {
  if (!isE2eWorkReportRecipientScenario(config.scenarioId)) throw new Error(invalidConfirmation);
  try {
    const validated = validateRecipient(config.runtimeRoot, recipient.databaseFilePath, recipient.companyId);
    const bytes = Buffer.from(JSON.stringify({ formatVersion: 1, scenarioId: config.scenarioId, ...validated }));
    if (bytes.length > maxConfirmationBytes) throw new Error(invalidConfirmation);
    writeFileSync(join(config.runtimeRoot, confirmationName), bytes, { flag: 'wx', mode: 0o600 });
  } catch {
    throw new Error(invalidConfirmation);
  }
}

export function readE2eWorkReportRecipient(config: RecipientConfig): Recipient | undefined {
  if (!isE2eWorkReportRecipientScenario(config.scenarioId)) return undefined;
  const path = join(config.runtimeRoot, confirmationName);
  try {
    const metadata = lstatSync(path, { bigint: true, throwIfNoEntry: false });
    if (metadata === undefined) return undefined;
    if (!metadata.isFile() || metadata.nlink !== 1n || metadata.size > BigInt(maxConfirmationBytes)) {
      throw new Error(invalidConfirmation);
    }
    const file = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    let value: unknown;
    try {
      const opened = fstatSync(file, { bigint: true });
      if (!opened.isFile() || opened.nlink !== 1n || opened.size !== metadata.size ||
          opened.ino !== metadata.ino || opened.dev !== metadata.dev) {
        throw new Error(invalidConfirmation);
      }
      const bytes = Buffer.alloc(maxConfirmationBytes + 1);
      const length = readSync(file, bytes, 0, bytes.length, 0);
      const current = lstatSync(path, { bigint: true });
      if (length !== Number(metadata.size) || !current.isFile() || current.nlink !== 1n ||
          current.dev !== opened.dev || current.ino !== opened.ino || current.size !== opened.size ||
          current.mtimeNs !== opened.mtimeNs || current.ctimeNs !== opened.ctimeNs) {
        throw new Error(invalidConfirmation);
      }
      value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length)));
    } finally {
      closeSync(file);
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error(invalidConfirmation);
    const record = value as Record<string, unknown>;
    if (Object.keys(record).length !== 4 || record.formatVersion !== 1 || record.scenarioId !== config.scenarioId) {
      throw new Error(invalidConfirmation);
    }
    return validateRecipient(config.runtimeRoot, record.databaseFilePath, record.companyId);
  } catch {
    throw new Error(invalidConfirmation);
  }
}

function validateRecipient(runtimeRoot: string, databaseFilePath: unknown, companyId: unknown): Recipient {
  if (typeof companyId !== 'string' || !syntheticCompanyId.test(companyId) ||
      typeof databaseFilePath !== 'string' || !isAbsolute(databaseFilePath) ||
      resolve(databaseFilePath) !== databaseFilePath) throw new Error(invalidConfirmation);
  const child = relative(runtimeRoot, databaseFilePath);
  if (child === '' || child === '..' || child.startsWith(`..${sep}`) || isAbsolute(child)) {
    throw new Error(invalidConfirmation);
  }
  const metadata = lstatSync(databaseFilePath);
  if (!metadata.isFile() || metadata.nlink !== 1 ||
      relative(databaseFilePath, realpathSync.native(databaseFilePath)) !== '') {
    throw new Error(invalidConfirmation);
  }
  return Object.freeze({ databaseFilePath, companyId });
}
