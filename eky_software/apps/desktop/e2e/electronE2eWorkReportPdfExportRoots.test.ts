import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createElectronE2eWorkReportPdfExportRoots } from './electronE2eWorkReportPdfExportRoots.js';

describe('work report PDF export E2E root evidence', () => {
  let directory: string;

  beforeEach(() => {
    directory = realpathSync.native(mkdtempSync(join(tmpdir(), 'eky-export-roots-')));
  });
  afterEach(() => rmSync(directory, { recursive: true, force: true }));

  function setup() {
    const paths = {
      userDataPath: join(directory, 'user-data'),
      resourcesPath: join(directory, 'resources'),
      applicationPath: join(directory, 'application'),
    };
    const workspace = join(paths.userDataPath, 'workspace');
    const other = join(directory, 'other');
    const roots = [...Object.values(paths), workspace];
    for (const path of [...roots, other]) mkdirSync(path, { recursive: true });
    return { proof: createElectronE2eWorkReportPdfExportRoots(paths), roots, workspace, other };
  }

  const unverified = 'ELECTRON_E2E_WORK_REPORT_PDF_EXPORT_ROOTS_UNVERIFIED';

  it('counts each exact, existing root set only after binding the selected workspace', () => {
    const { proof, roots, workspace } = setup();
    expect(() => proof.observe(roots)).toThrow(unverified);
    expect(proof.verifiedAttempts()).toBe(0);
    proof.bindWorkspace(workspace);
    proof.observe(roots);
    proof.observe([...roots].reverse());
    expect(proof.verifiedAttempts()).toBe(2);
  });

  it('rejects incomplete, extra, substituted, duplicate and relative roots', () => {
    const { proof, roots, workspace, other } = setup();
    proof.bindWorkspace(workspace);
    for (const invalid of [
      roots.slice(0, -1),
      [...roots, other],
      [...roots.slice(0, -1), other],
      [...roots.slice(0, -1), roots[0]!],
      [...roots.slice(0, -1), relative(process.cwd(), workspace)],
    ]) expect(() => proof.observe(invalid)).toThrow(unverified);
    expect(proof.verifiedAttempts()).toBe(0);
  });

  it('rejects a missing directory or a file in its place without counting either attempt', () => {
    const { proof, roots, workspace } = setup();
    proof.bindWorkspace(workspace);
    rmSync(workspace, { recursive: true });
    expect(() => proof.observe(roots)).toThrow(unverified);
    writeFileSync(workspace, 'not a directory');
    expect(() => proof.observe(roots)).toThrow(unverified);
    expect(proof.verifiedAttempts()).toBe(0);
  });
});
