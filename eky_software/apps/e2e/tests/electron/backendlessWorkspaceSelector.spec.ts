import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { request as requestFactory } from '@playwright/test';

import { inspectSupportBundle } from '../../../desktop/scripts/inspect-support-bundle.mjs';
import { uiText } from '../../../web/src/i18n/fi.js';
import { WORKSPACE_REGISTRY_FILE_NAME } from '../../../desktop/src/workspaces/registry/workspaceRegistryPaths.js';
import { acceptedBuildMetadataFileName } from '../../../desktop/src/update/acceptedBuildMetadataStore.js';
import { readElectronOperationalEvents } from '../../src/assertions/readElectronOperationalEvents.js';
import { createSyntheticCustomerInput } from '../../src/data/syntheticBusinessInputs.js';
import { readElectronNativeAdapterSnapshot } from '../../src/electron/electronMainCapabilities.js';
import { readElectronMainState, readSelectorTestBackendPort } from '../../src/electron/readElectronMainState.js';
import { readElectronE2eActiveWorkspace } from '../../src/environment/readElectronE2eActiveWorkspace.js';
import { expect, test, type IsolatedElectronHarness } from '../../src/fixtures/isolatedElectronTest.js';
import { readWorkspaceBackupInvoiceDocument, resolveWorkspaceBackupStoragePath, sha256File } from '../../src/workspaces/workspaceBackupSystemTestSupport.js';

for (const state of ['empty', 'ready', 'recoveryRequired'] as const) {
  test.describe(`backendless ${state} selector`, () => {
    test.use({ e2eSelectorProfile: state });

    test(`DESK-SELECTOR-${state === 'recoveryRequired' ? 'RECOVERY' : state.toUpperCase()}-001 @critical @security preserves selection without creating a business runtime`, async ({ e2eElectron }) => {
      await expect(e2eElectron.page.getByRole('heading', { name: 'Yritykset', exact: true })).toBeVisible();
      await expect(e2eElectron.page.getByRole('button', { name: 'Lisää yritys Ekyyn' })).toBeVisible();
      await expect(e2eElectron.page.getByRole('button', { name: 'Tuo yritys varmuuskopiosta' })).toBeVisible();
      await expect(e2eElectron.page.getByRole('button', { name: 'Korvaa tiedot varmuuskopiosta' })).toHaveCount(0);
      await expect(e2eElectron.page.getByRole('button', { name: 'Työraportit', exact: true })).toHaveCount(0);
      await assertNoBusinessRuntime(e2eElectron);
      const originalRegistry = readRegistry(e2eElectron);
      expect(JSON.parse(originalRegistry)).toMatchObject({ formatVersion: 2, activeWorkspaceId: null });
      const denied = await e2eElectron.page.evaluate(async () => {
        const response = await fetch('/health');
        return { status: response.status, body: await response.text(), node: typeof (globalThis as { process?: unknown }).process };
      });
      expect(denied.status).toBe(503);
      expect(denied.body).toContain('Avaa yritys');
      expect(denied.node).toBe('undefined');

      if (state === 'empty') {
        await expect(e2eElectron.page.getByText('Ekyssä ei ole vielä paikallisia yrityksiä.')).toBeVisible();
        await expect(e2eElectron.page.getByRole('button', { name: 'Avaa yritys', exact: true })).toHaveCount(0);
      } else {
        await expect(e2eElectron.page.getByText('Synthetic selector company', { exact: true })).toBeVisible();
        const open = e2eElectron.page.getByRole('button', { name: 'Avaa yritys', exact: true });
        if (state === 'recoveryRequired') await expect(open).toBeDisabled();
        else {
          await expect(open).toBeEnabled();
          await e2eElectron.page.getByRole('button', { name: 'Nimeä uudelleen' }).click();
          await e2eElectron.page.getByRole('textbox', { name: 'Yrityksen nimi' }).fill('Renamed synthetic company');
          await e2eElectron.page.getByRole('button', { name: 'Tallenna nimi' }).click();
          await expect(e2eElectron.page.getByText('Renamed synthetic company', { exact: true })).toBeVisible();
        }
      }
      const registryBeforeRestart = readRegistry(e2eElectron);
      if (state !== 'ready') expect(registryBeforeRestart).toBe(originalRegistry);
      await e2eElectron.restart();
      await expect(e2eElectron.page.getByRole('heading', { name: 'Yritykset', exact: true })).toBeVisible();
      await assertNoBusinessRuntime(e2eElectron);
      expect(readRegistry(e2eElectron)).toBe(registryBeforeRestart);
      expect(JSON.parse(registryBeforeRestart).activeWorkspaceId).toBeNull();
    });
  });
}

test.describe('selector desktop-only support export', () => {
  test.use({ e2eSelectorProfile: 'empty' });

  test.beforeEach(async ({ e2eElectron }) => {
    await expect(e2eElectron.page.getByText('Ekyssä ei ole vielä paikallisia yrityksiä.', { exact: true })).toBeVisible();
    await expect(e2eElectron.page.getByRole('button', { name: 'Lisää yritys Ekyyn', exact: true })).toBeEnabled();
  });

  for (const observation of ['unavailable', 'available'] as const) {
    test(`DESK-SUPPORT-DESKTOPONLY-${observation === 'unavailable' ? '001' : '002'} @critical @security exports the real selector ${observation} observation through its support button`, async ({ e2eElectron }) => {
      const registryBefore = readRegistry(e2eElectron);
      await assertNoBusinessRuntime(e2eElectron);
      const stateBefore = await readElectronMainState(e2eElectron.electronApp);
      if (observation === 'available') {
        await expect(e2eElectron.page.evaluate(async () => {
          const bridge = (window as typeof window & { ekyDesktop?: {
            renameWorkspace(input: { workspaceId: string; workspaceLabel: string }): Promise<unknown>;
          } }).ekyDesktop;
          if (bridge === undefined) throw new Error('Desktop bridge is unavailable.');
          return bridge.renameWorkspace({ workspaceId: '11111111-1111-4111-8111-111111111111',
            workspaceLabel: 'Synthetic absent support target' });
        })).rejects.toThrow('WORKSPACE_MANAGEMENT_INVALID');
      }

      const exportButton = e2eElectron.page.getByRole('button', { name: uiText.diagnostics.createSupportBundle, exact: true });
      await expect(exportButton).toBeEnabled();
      await exportButton.click();
      await expect(e2eElectron.page.getByText(uiText.diagnostics.supportBundleCreated, { exact: true })).toBeVisible();
      await expect(exportButton).toBeEnabled();
      await expect(e2eElectron.page.getByRole('alert')).toHaveCount(0);
      const inspected = inspectSupportBundle(e2eElectron.runtime.supportBundlePath);
      expect(inspected.summary).toMatchObject({ formatVersion: 3, kind: 'desktopOnly',
        backend: 'exitUnconfirmed', database: 'notInspected', diagnosticHistory: 'notCollected',
        incidentHistory: 'notCollected', observationStatus: observation });
      expect(Object.keys(inspected.document as object).sort()).toEqual(['availability', 'manifest', 'observation', 'system']);
      const events = readElectronOperationalEvents(join(e2eElectron.runtime.userDataPath, 'runtime', 'logs', 'desktop'));
      if (observation === 'available') {
        const failures = events.filter(event => event.eventName === 'workspaceManagement.operationFailed');
        expect(failures).toHaveLength(1);
        expect(failures[0]).toMatchObject({ operationId: 'workspace.rename', stage: 'operation',
          errorCode: 'WORKSPACE_MANAGEMENT_INVALID', sideEffectState: 'none' });
        expect(inspected.document).toMatchObject({ observation: {
          scope: 'currentOperation', status: 'available', firstError: failures[0], cleanupError: null,
        } });
      } else {
        expect(inspected.document).toMatchObject({ observation: { scope: 'currentOperation', status: 'unavailable' } });
      }
      expect(events.filter(event => event.eventName?.startsWith('supportBundle.')).map(event => event.eventName))
        .toEqual(['supportBundle.creationStarted', 'supportBundle.creationCompleted']);
      const serialized = JSON.stringify(inspected.document);
      for (const value of [e2eElectron.runtime.sessionSecret, e2eElectron.runtime.userDataPath,
        'Synthetic absent support target']) {
        expect(serialized.includes(value)).toBe(false);
      }
      expect(serialized).not.toMatch(/databasePath|companyId|workspaceId|profileId|sessionSecret|journal|stack/);
      expect(await readElectronNativeAdapterSnapshot(e2eElectron.electronApp)).toMatchObject({
        errorBoxCount: 0, messageBoxCount: 1, saveDialogCount: 1, openDialogCount: 0, openedPaths: [],
      });
      await assertNoBusinessRuntime(e2eElectron);
      expect(await readElectronMainState(e2eElectron.electronApp)).toEqual(stateBefore);
      expect(readRegistry(e2eElectron)).toBe(registryBefore);
      await expect(e2eElectron.page.getByRole('heading', { name: 'Yritykset', exact: true })).toBeVisible();
    });
  }

  test.describe('confirmation cancellation', () => {
    test.use({ e2eDialogMode: 'cancel' });

    test('DESK-SUPPORT-DESKTOPONLY-CANCEL-001 @critical @security cancels without saving or opening a company', async ({ e2eElectron }) => {
      const registryBefore = readRegistry(e2eElectron);
      const stateBefore = await readElectronMainState(e2eElectron.electronApp);
      const exportButton = e2eElectron.page.getByRole('button', { name: uiText.diagnostics.createSupportBundle, exact: true });
      await expect(exportButton).toBeEnabled();
      await exportButton.click();
      await expect.poll(() => readElectronNativeAdapterSnapshot(e2eElectron.electronApp)).toMatchObject({ messageBoxCount: 1 });
      await expect(exportButton).toBeEnabled();
      await expect(e2eElectron.page.getByText(uiText.diagnostics.supportBundleCreated, { exact: true })).toHaveCount(0);
      await expect(e2eElectron.page.getByRole('alert')).toHaveCount(0);
      expect(existsSync(e2eElectron.runtime.supportBundlePath)).toBe(false);
      expect(await readElectronNativeAdapterSnapshot(e2eElectron.electronApp)).toMatchObject({
        errorBoxCount: 0, messageBoxCount: 1, saveDialogCount: 0, openDialogCount: 0, openedPaths: [],
      });
      expect(readElectronOperationalEvents(join(e2eElectron.runtime.userDataPath, 'runtime', 'logs', 'desktop'))
        .filter(event => event.eventName?.startsWith('supportBundle.'))).toEqual([]);
      await assertNoBusinessRuntime(e2eElectron);
      expect(await readElectronMainState(e2eElectron.electronApp)).toEqual(stateBefore);
      expect(readRegistry(e2eElectron)).toBe(registryBefore);
    });
  });
});

test.describe('selector business opening', () => {
  test.use({ e2eSelectorProfile: 'empty' });

  test('DESK-SELECTOR-CREATE-001 @critical @recovery @security creates without selecting and preserves explicit business opening across process restart', async ({ e2eElectron }) => {
    const label = 'Synthetic selector business';
    await expect(e2eElectron.page.getByRole('heading', { name: 'Yritykset', exact: true })).toBeVisible();
    await assertNoBusinessRuntime(e2eElectron);
    const metadataPath = join(e2eElectron.runtime.userDataPath, 'update-state', acceptedBuildMetadataFileName);
    const metadataBefore = readFileSync(metadataPath);
    await e2eElectron.page.getByRole('button', { name: 'Lisää yritys Ekyyn' }).click();
    await e2eElectron.page.getByRole('textbox', { name: 'Yrityksen nimi' }).fill(label);
    await e2eElectron.performRelaunchingOperation(async () => {
      await e2eElectron.page.getByRole('button', { name: 'Luo yritys', exact: true }).click();
    });
    await expect(e2eElectron.page.getByRole('heading', { name: 'Yritykset', exact: true })).toBeVisible();
    await expect(e2eElectron.page.getByText(label, { exact: true })).toBeVisible();
    await expectBusinessRuntime(e2eElectron, false);
    const createdRegistry = JSON.parse(readRegistry(e2eElectron));
    expect(createdRegistry).toMatchObject({ formatVersion: 2, activeWorkspaceId: null });
    expect(createdRegistry.workspaces).toHaveLength(1);
    expect(createdRegistry.workspaces[0]).toMatchObject({ workspaceLabel: label, lifecycleState: 'ready' });
    expect(readFileSync(metadataPath).equals(metadataBefore)).toBe(true);
    expect(await e2eElectron.page.evaluate(async () => (await fetch('/health')).status)).toBe(503);
    const selectorPid = await e2eElectron.electronApp.evaluate(() => process.pid);

    await e2eElectron.page.getByRole('button', { name: 'Avaa yritys', exact: true }).click();
    const selector = await e2eElectron.performRelaunchingOperation(async () => {
      await e2eElectron.page.getByRole('button', { name: 'Vaihda yritys', exact: true }).click();
    });
    const brand = () => e2eElectron.page.getByRole('button', {
      name: `Vaihda yritystä. Aktiivinen yritys: ${label}`, exact: true,
    });
    await expect(brand()).toBeVisible();
    await expectBusinessRuntime(e2eElectron, true);
    expect(await e2eElectron.page.evaluate(async () => (await fetch('/health')).status)).toBe(200);
    const businessPid = await e2eElectron.electronApp.evaluate(() => process.pid);
    expect(businessPid).not.toBe(selectorPid);
    expect(e2eElectron.runtime.runtimeInstanceId).not.toBe(selector.previousRuntimeInstanceId);
    expect(e2eElectron.runtime.sessionSecret !== selector.previousSessionSecret).toBe(true);
    const active = readElectronE2eActiveWorkspace(e2eElectron.runtime.userDataPath);
    expect(active.workspaceId).toBe(createdRegistry.workspaces[0].workspaceId);
    const selectedRegistry = readRegistry(e2eElectron);
    expect(JSON.parse(selectedRegistry)).toEqual({ ...createdRegistry, activeWorkspaceId: active.workspaceId });
    expect(readFileSync(metadataPath).equals(metadataBefore)).toBe(true);
    const customerNumber = 'SELECTOR-RESTART-1';
    expect(await e2eElectron.page.evaluate(async data => (await fetch('/customers', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
    })).status, createSyntheticCustomerInput({ customerNumber }))).toBe(201);

    const business = await e2eElectron.restart();
    await expect(brand()).toBeVisible();
    await expectBusinessRuntime(e2eElectron, true);
    expect(await e2eElectron.electronApp.evaluate(() => process.pid)).not.toBe(businessPid);
    expect(e2eElectron.runtime.runtimeInstanceId).not.toBe(business.previousRuntimeInstanceId);
    expect(e2eElectron.runtime.sessionSecret !== business.previousSessionSecret).toBe(true);
    expect(readRegistry(e2eElectron)).toBe(selectedRegistry);
    expect(readFileSync(metadataPath).equals(metadataBefore)).toBe(true);
    expect(readElectronE2eActiveWorkspace(e2eElectron.runtime.userDataPath)).toEqual(active);
    const customers = await e2eElectron.page.evaluate(async () => {
      const response = await fetch('/customers');
      return { status: response.status, text: await response.text() };
    });
    expect(customers.status).toBe(200);
    expect(customers.text).toContain(customerNumber);
    const backendPort = await readSelectorTestBackendPort(e2eElectron.electronApp);
    expect(backendPort !== undefined).toBe(true);
    for (const staleSecret of [selector.previousSessionSecret, business.previousSessionSecret]) {
      const stale = await requestFactory.newContext({
        baseURL: `http://127.0.0.1:${String(backendPort)}`,
        extraHTTPHeaders: { Accept: 'application/json', 'x-eky-local-session': staleSecret },
      });
      try { expect((await stale.get('/company-settings')).status()).toBe(401); }
      finally { await stale.dispose(); }
    }
  });
});

test.describe('selector backup import', () => {
  test.use({ e2eSelectorProfile: 'empty', e2eWorkspaceBackupFixture: 'synthetic',
    e2eNativeOpenDialogPurpose: 'workspaceBackupImport' });

  test('DESK-SELECTOR-IMPORT-001 @critical @recovery @security imports without selecting and preserves the imported data across business restart', async ({ e2eElectron }) => {
    const fixture = e2eElectron.workspaceBackupFixture;
    if (fixture === undefined) throw new Error('Synthetic workspace backup is unavailable.');
    const label = 'Synthetic selector import';
    const observationPaths = [e2eElectron.runtime.observationsPath];
    const sessions = [e2eElectron.runtime.sessionSecret];
    await expect(e2eElectron.page.getByRole('heading', { name: 'Yritykset', exact: true })).toBeVisible();
    await assertNoBusinessRuntime(e2eElectron);
    const metadataPath = join(e2eElectron.runtime.userDataPath, 'update-state', acceptedBuildMetadataFileName);
    const metadataBefore = readFileSync(metadataPath);
    expect(await sha256File(fixture.backupPath)).toBe(fixture.backupSha256);
    expect(await sha256File(fixture.sourceDatabaseFilePath)).toBe(fixture.sourceDatabaseSha256);

    await e2eElectron.page.getByRole('button', { name: 'Tuo yritys varmuuskopiosta' }).click();
    await e2eElectron.page.getByRole('textbox', { name: 'Yrityksen nimi' }).fill(label);
    const imported = await e2eElectron.performRelaunchingOperation(async () => {
      const passwordWindowPromise = e2eElectron.electronApp.waitForEvent('window');
      await e2eElectron.page.getByRole('button', { name: 'Valitse varmuuskopio' }).click();
      const passwordWindow = await passwordWindowPromise;
      await passwordWindow.locator('#password').fill(fixture.password);
      const closed = passwordWindow.waitForEvent('close');
      await passwordWindow.locator('#submit').click();
      await closed;
    });
    expect(e2eElectron.runtime.sessionSecret !== imported.previousSessionSecret).toBe(true);
    observationPaths.push(e2eElectron.runtime.observationsPath);
    sessions.push(e2eElectron.runtime.sessionSecret);
    await expect(e2eElectron.page.getByRole('heading', { name: 'Yritykset', exact: true })).toBeVisible();
    await expect(e2eElectron.page.getByText(label, { exact: true })).toBeVisible();
    await expectBusinessRuntime(e2eElectron, false);
    const importedRegistry = JSON.parse(readRegistry(e2eElectron));
    expect(importedRegistry).toMatchObject({ formatVersion: 2, activeWorkspaceId: null });
    expect(importedRegistry.workspaces).toHaveLength(1);
    expect(importedRegistry.workspaces[0]).toMatchObject({ workspaceLabel: label, lifecycleState: 'ready' });
    expect(readFileSync(metadataPath).equals(metadataBefore)).toBe(true);
    expect(await e2eElectron.page.evaluate(async () => (await fetch('/health')).status)).toBe(503);
    await assertSelectorImportSecrecy(e2eElectron, fixture, sessions, observationPaths);

    await e2eElectron.page.getByRole('button', { name: 'Avaa yritys', exact: true }).click();
    const opened = await e2eElectron.performRelaunchingOperation(async () => {
      await e2eElectron.page.getByRole('button', { name: 'Vaihda yritys', exact: true }).click();
    });
    expect(e2eElectron.runtime.sessionSecret !== opened.previousSessionSecret).toBe(true);
    observationPaths.push(e2eElectron.runtime.observationsPath);
    sessions.push(e2eElectron.runtime.sessionSecret);
    const brand = () => e2eElectron.page.getByRole('button', {
      name: `Vaihda yritystä. Aktiivinen yritys: ${label}`, exact: true,
    });
    await expect(brand()).toBeVisible();
    await expectBusinessRuntime(e2eElectron, true);
    const active = readElectronE2eActiveWorkspace(e2eElectron.runtime.userDataPath);
    expect(active.workspaceId).toBe(importedRegistry.workspaces[0].workspaceId);
    await assertSelectorImportSecrecy(e2eElectron, fixture, sessions, observationPaths);
    const selectedRegistry = readRegistry(e2eElectron);
    expect(JSON.parse(selectedRegistry)).toEqual({ ...importedRegistry, activeWorkspaceId: active.workspaceId });
    const beforeRestart = await e2eElectron.restart();
    expect(e2eElectron.runtime.sessionSecret !== beforeRestart.previousSessionSecret).toBe(true);
    observationPaths.push(e2eElectron.runtime.observationsPath);
    sessions.push(e2eElectron.runtime.sessionSecret);
    await expect(brand()).toBeVisible();
    await expectBusinessRuntime(e2eElectron, true);
    expect(readRegistry(e2eElectron)).toBe(selectedRegistry);
    expect(readFileSync(metadataPath).equals(metadataBefore)).toBe(true);
    expect(readElectronE2eActiveWorkspace(e2eElectron.runtime.userDataPath)).toEqual(active);
    const content = await e2eElectron.page.evaluate(async invoiceId => ({
      customers: await (await fetch('/customers')).text(),
      invoiceStatus: (await fetch(`/invoices/${invoiceId}`)).status,
    }), fixture.invoiceId);
    expect(content.customers).toContain(fixture.customerName);
    expect(content.invoiceStatus).toBe(200);
    const invoiceDocument = readWorkspaceBackupInvoiceDocument(active.databaseFilePath, fixture.invoiceId);
    const pdfHash = await sha256File(resolveWorkspaceBackupStoragePath(active.documentsRoot, invoiceDocument.storagePath));
    expect(pdfHash).toBe(invoiceDocument.sha256);
    expect(pdfHash).toBe(fixture.pdfSha256);
    expect(await sha256File(fixture.backupPath)).toBe(fixture.backupSha256);
    expect(await sha256File(fixture.sourceDatabaseFilePath)).toBe(fixture.sourceDatabaseSha256);
    await assertSelectorImportSecrecy(e2eElectron, fixture, sessions, observationPaths);
  });
});

test.describe('selector opening failure', () => {
  test.use({ e2eSelectorProfile: 'ready' });

  test('DESK-SELECTOR-RETURN-001 @critical @security returns to the selector in a new process after an absent workspace', async ({ e2eElectron }) => {
    await expect(e2eElectron.page.getByRole('heading', { name: 'Yritykset', exact: true })).toBeVisible();
    await assertNoBusinessRuntime(e2eElectron);
    const registryBefore = JSON.parse(readRegistry(e2eElectron));
    const metadataPath = join(e2eElectron.runtime.userDataPath, 'update-state', acceptedBuildMetadataFileName);
    const metadataBefore = readFileSync(metadataPath);
    const previousPid = await e2eElectron.electronApp.evaluate(() => process.pid);
    await e2eElectron.page.getByRole('button', { name: 'Avaa yritys', exact: true }).click();
    const previous = await e2eElectron.performRelaunchingOperation(async () => {
      await e2eElectron.page.getByRole('button', { name: 'Vaihda yritys', exact: true }).click();
    }, { expectSelectorRecovery: true });

    await expect(e2eElectron.page.getByRole('heading', { name: 'Yritykset', exact: true })).toBeVisible();
    await expect(e2eElectron.page.getByText('Synthetic selector company', { exact: true })).toBeVisible();
    await expect(e2eElectron.page.getByRole('button', { name: 'Avaa yritys', exact: true })).toBeDisabled();
    await assertNoBusinessRuntime(e2eElectron);
    expect(await e2eElectron.electronApp.evaluate(() => process.pid)).not.toBe(previousPid);
    expect(e2eElectron.runtime.runtimeInstanceId).not.toBe(previous.previousRuntimeInstanceId);
    expect(e2eElectron.runtime.sessionSecret !== previous.previousSessionSecret).toBe(true);
    expect(readFileSync(metadataPath).equals(metadataBefore)).toBe(true);
    const registryAfter = readRegistry(e2eElectron);
    expect(JSON.parse(registryAfter)).toEqual({
      ...registryBefore, activeWorkspaceId: null,
      workspaces: registryBefore.workspaces.map((entry: Record<string, unknown>) => ({ ...entry, lifecycleState: 'recoveryRequired' })),
    });
    await e2eElectron.restart();
    await expect(e2eElectron.page.getByRole('heading', { name: 'Yritykset', exact: true })).toBeVisible();
    await assertNoBusinessRuntime(e2eElectron);
    expect(readRegistry(e2eElectron)).toBe(registryAfter);
    expect(readFileSync(metadataPath).equals(metadataBefore)).toBe(true);
  });
});

async function assertNoBusinessRuntime(harness: IsolatedElectronHarness): Promise<void> {
  await expectBusinessRuntime(harness, false);
  // The fixture intentionally has registry entries but no business roots.
  expect(existsSync(join(harness.runtime.userDataPath, 'workspaces'))).toBe(false);
  expect(existsSync(join(harness.runtime.userDataPath, 'runtime', 'data', 'eky.sqlite'))).toBe(false);
}

async function assertSelectorImportSecrecy(
  harness: IsolatedElectronHarness,
  fixture: NonNullable<IsolatedElectronHarness['workspaceBackupFixture']>,
  sessions: readonly string[],
  observationPaths: readonly string[],
): Promise<void> {
  const renderer = await harness.page.evaluate(() => JSON.stringify({
    text: document.documentElement.textContent,
    bridge: Object.keys((window as typeof window & { ekyDesktop?: unknown }).ekyDesktop ?? {}),
  }));
  const observations = observationPaths.map(file => existsSync(file) ? readFileSync(file, 'utf8') : '').join('\n');
  for (const value of [fixture.backupPath, fixture.sourceDatabaseFilePath, fixture.password, fixture.profileId, ...sessions]) {
    expect(renderer.includes(value)).toBe(false);
    expect(observations.includes(value)).toBe(false);
  }
}

async function expectBusinessRuntime(harness: IsolatedElectronHarness, running: boolean): Promise<void> {
  const state = await harness.electronApp.evaluate(() => {
    const control = (globalThis as unknown as { __EKY_ELECTRON_E2E__: {
      backendIsRunning(): boolean; backendStartCount(): number; runtimeSessionCount(): number;
    } }).__EKY_ELECTRON_E2E__;
    return { running: control.backendIsRunning(), starts: control.backendStartCount(), sessions: control.runtimeSessionCount() };
  });
  // The accepted release performs one additional, deliberately rejected session probe.
  expect(state).toEqual({ running, starts: running ? 1 : 0, sessions: running ? 2 : 0 });
}

function readRegistry(harness: IsolatedElectronHarness): string {
  return readFileSync(join(harness.runtime.userDataPath, WORKSPACE_REGISTRY_FILE_NAME), 'utf8');
}
