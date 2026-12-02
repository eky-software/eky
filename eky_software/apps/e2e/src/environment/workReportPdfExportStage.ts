import { createHash } from 'node:crypto';
import { constants, copyFileSync, lstatSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

export const workReportPdfExportScenario = 'DESK-WORK-REPORT-PDF-EXPORT-001';
const writerName = 'EkyWorkReportPdfExport.exe';
const maximumWriterBytes = 262_144n;
const stagePath = resolve(
  import.meta.dirname, '../../../desktop/e2e-work-report-pdf-export-stage',
);

export function copyStagedWorkReportPdfExportWriter(scenarioId: string, desktopRuntimePath: string): void {
  if (scenarioId !== workReportPdfExportScenario) return;
  if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('WR_PDF_E2E_STAGE_PLATFORM');
  if (process.env.EKY_E2E !== '1') throw new Error('WR_PDF_E2E_STAGE_MARKER');

  const stage = lstatSync(stagePath, { throwIfNoEntry: false });
  if (!stage?.isDirectory() || relative(stagePath, realpathSync.native(stagePath)) !== '') {
    throw new Error('WR_PDF_E2E_STAGE_REQUIRED');
  }
  const source = join(stagePath, writerName);
  const staged = readWriterIdentity(source);
  const destination = join(desktopRuntimePath, 'workReportPdfExport');
  mkdirSync(destination, { mode: 0o700 });
  const copy = join(destination, writerName);
  copyFileSync(source, copy, constants.COPYFILE_EXCL);
  const copied = readWriterIdentity(copy);
  const sourceAfterCopy = readWriterIdentity(source);
  if (staged.digest !== copied.digest || staged.digest !== sourceAfterCopy.digest ||
      staged.device !== sourceAfterCopy.device || staged.inode !== sourceAfterCopy.inode ||
      (staged.device === copied.device && staged.inode === copied.inode)) {
    throw new Error('WR_PDF_E2E_WRITER_COPY_IDENTITY');
  }
}

function readWriterIdentity(path: string) {
  const before = lstatSync(path, { throwIfNoEntry: false, bigint: true });
  if (!before?.isFile() || before.nlink !== 1n || before.size < 256n || before.size > maximumWriterBytes ||
      relative(path, realpathSync.native(path)) !== '') {
    throw new Error('WR_PDF_E2E_WRITER_FILE');
  }
  const bytes = readFileSync(path);
  const after = lstatSync(path, { bigint: true });
  if (!after.isFile() || after.nlink !== 1n || BigInt(bytes.length) !== before.size ||
      after.dev !== before.dev || after.ino !== before.ino || after.size !== before.size ||
      after.ctimeNs !== before.ctimeNs || after.mtimeNs !== before.mtimeNs) {
    throw new Error('WR_PDF_E2E_WRITER_FILE_CHANGED');
  }
  return { device: before.dev, inode: before.ino, digest: createHash('sha256').update(bytes).digest('hex') };
}
