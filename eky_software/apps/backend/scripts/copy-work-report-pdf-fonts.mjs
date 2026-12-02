import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  workReportPdfFontAssets,
  workReportPdfFontDirectory,
} from '../src/modules/workReports/infrastructure/pdf/workReportPdfFontAssets.ts';

const outputRoot = process.argv[2];
if (outputRoot !== 'dist' && outputRoot !== 'e2e-dist/src') {
  throw new Error('WORK_REPORT_PDF_FONT_COPY_OUTPUT');
}

const sourceDirectory = join(import.meta.dirname, '..', 'src', workReportPdfFontDirectory);
const targetDirectory = join(import.meta.dirname, '..', outputRoot, workReportPdfFontDirectory);
const fontFiles = [];
for (const asset of workReportPdfFontAssets) {
  const sourcePath = join(sourceDirectory, asset.name);
  const metadata = await lstat(sourcePath);
  if (!metadata.isFile() || metadata.size !== asset.bytes) throw new Error('WORK_REPORT_PDF_FONT_COPY_SOURCE');
  const bytes = await readFile(sourcePath);
  if (createHash('sha256').update(bytes).digest('hex') !== asset.sha256) {
    throw new Error('WORK_REPORT_PDF_FONT_COPY_HASH');
  }
  fontFiles.push({ name: asset.name, bytes });
}

await mkdir(targetDirectory, { recursive: true });
for (const { name, bytes } of fontFiles) {
  await writeFile(join(targetDirectory, name), bytes, { flag: 'wx' });
}
