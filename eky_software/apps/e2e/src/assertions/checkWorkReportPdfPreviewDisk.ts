import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import { assertPathUnderRoot } from '../environment/assertE2eSafetyBoundary.js';

const pdfSignature = Buffer.from('%PDF-');
const maxEntries = 2_048;
const maxBytes = 128 * 1024 * 1024;

// Run only between owned Electron processes, including the previous backend's port release.
export function hasNoWorkReportPreviewOnDisk(runRoot: string, roots: readonly string[]): boolean {
  let entries = 0;
  let bytes = 0;
  function visit(path: string): boolean {
    assertPathUnderRoot(path, runRoot);
    if (++entries > maxEntries) throw new Error('WR_PDF_E2E_DISK_LIMIT');
    const info = lstatSync(path);
    if (info.isSymbolicLink()) throw new Error('WR_PDF_E2E_DISK_LINK');
    if (/^(?:persist:)?eky-work-report-pdf$/iu.test(basename(path)) || /\.pdf$/iu.test(path)) return false;
    if (info.isDirectory()) return readdirSync(path).every(name => visit(join(path, name)));
    if (!info.isFile() || info.size > maxBytes - bytes) throw new Error('WR_PDF_E2E_DISK_LIMIT');
    const contents = readFileSync(path);
    if (contents.length !== info.size) throw new Error('WR_PDF_E2E_DISK_CHANGED');
    bytes += contents.length;
    return !contents.includes(pdfSignature);
  }

  try { return roots.every(visit); }
  catch { throw new Error('WR_PDF_E2E_DISK_CHECK_INCOMPLETE'); }
}
