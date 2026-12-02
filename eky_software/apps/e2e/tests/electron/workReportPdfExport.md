# Work Report PDF Export E2E

From the application root on native Windows x64, with the repository's
approved Electron E2E and C++ build prerequisites available:

```powershell
$env:EKY_E2E = '1'
pnpm --filter @eky/e2e e2e:electron:prepare
if ($LASTEXITCODE -ne 0) { throw 'Electron E2E preparation failed' }
$stage = Join-Path $PWD.Path 'apps/desktop/e2e-work-report-pdf-export-stage'
node apps/desktop/scripts/prepareWorkReportPdfExportNative.mjs --output $stage
if ($LASTEXITCODE -ne 0) { throw 'PDF writer preparation failed' }
$env:EKY_WR_PDF_EXPORT_E2E = '1'
try {
  pnpm --filter @eky/e2e exec playwright test --project=electron-development --grep '\bDESK-WORK-REPORT-PDF-EXPORT-001\b' --retries=0
  if ($LASTEXITCODE -ne 0) { throw 'PDF export E2E failed' }
} finally {
  Remove-Item Env:EKY_WR_PDF_EXPORT_E2E
}
```

Stop if preparation or the native build fails. Start with an absent or empty
stage, and do not reuse it after interrupted preparation. Only this scenario
copies the staged EXE into `desktop-resources/desktop-runtime/workReportPdfExport`
and checks the copy's independent file identity and SHA-256. The test never
removes or changes the supplied stage. Without `EKY_WR_PDF_EXPORT_E2E=1`
the test skips before fixture setup; with it, the wrong platform or a missing
or invalid stage fails the run.

Main stubs only the save-dialog response for this case: both calls select
`work-report-export.pdf` next to the configured support bundle, in a directory
that is a sibling of `desktop-resources` and outside `userData`. The first
save must match the exact PDF response read through the preview's dedicated
nonpersistent Electron session. A different report's PDF must then get the
collision alert for the same name and preserve the first file. Both saves
check the export-directory contents. Before each native call the test-only
main observer checks the actual protected-root set against the existing
user-data, active workspace, resources and application directories. The
scenario asserts one verified set for each writer attempt; it does not log
or return the paths. Closing each preview revokes its URL,
which the test requests again without bypassing the cache. No preview file
is read or written by the test. The standard fixture owns process, port and
test-root cleanup.

The command has no retries. Record the source revision and outcome for this
one case. On failure retain the first private report and its lifecycle
evidence. This case does not cover native print, the real save dialog, a
packaged build or production font acceptance.
