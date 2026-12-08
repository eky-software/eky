import { createHash, randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';

import type { MessageBoxOptions, MessageBoxReturnValue } from 'electron';

import { hasExactDataKeys, isPlainDataRecord } from '../workspaces/registry/workspaceRegistryValueShape.js';
import {
  parseWorkReportWorkspaceBinding,
  sameWorkReportWorkspace,
  type ReadyWorkReportWorkspaceRuntime,
  type WorkReportWorkspaceBindingV1,
} from './workReportWorkspaceBinding.js';
import type { createWorkReportRuntimeOfficeAccess } from './workReportRuntimeOfficeAccess.js';
import type { createWorkReportWorkspaceBindingStore } from './workReportWorkspaceBindingStore.js';
import type { createWorkReportWorkspaceFetchGrantStore } from './workReportWorkspaceFetchGrantStore.js';

type CloudCompany = WorkReportWorkspaceBindingV1['cloud'] & { readonly displayName: string };

/** Main-only input from the separate pilot owner verifier. */
export interface WorkReportOwnerSetupPort {
  readCloudCompany(): CloudCompany | undefined;
  verifyApproval(
    request: Readonly<{ attemptId: string; intentVersion: 2; intentContextDigest: string; intentDigest: string }>,
    signal: AbortSignal,
    isCurrent: () => boolean,
    onApprovedCredentials?: (credentials: { idToken: string; refreshToken: string }) => void,
  ): Promise<unknown>;
}

export type WorkReportOwnerSetupResult =
  | { readonly status: 'confirmed'; readonly fetchGranted: boolean }
  | { readonly status: 'cancelled' | 'unavailable' | 'bindingConfirmedFetchUnavailable' };

interface OwnerSetupOptions {
  readonly port: WorkReportOwnerSetupPort;
  showFingerprint?(signal: AbortSignal, isCurrent: () => boolean): Promise<boolean>;
  readonly office?: Pick<ReturnType<typeof createWorkReportRuntimeOfficeAccess>,
    'restoreForOwner' | 'beginOwnerSetup' | 'endOwnerSetup' | 'admitAfterConfirmation'>;
  readonly binding: ReturnType<typeof createWorkReportWorkspaceBindingStore>;
  readonly fetchGrant: ReturnType<typeof createWorkReportWorkspaceFetchGrantStore>;
  readReadyRuntime(): ReadyWorkReportWorkspaceRuntime | undefined;
  readLocalCompanyName(signal: AbortSignal): Promise<string | undefined>;
  showConfirmation(options: MessageBoxOptions): Promise<MessageBoxReturnValue>;
}

const ownerConfirmationDurationMilliseconds = 5 * 60_000;
const officeActor = 'local-owner';

function companyName(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() === value && value.length > 0 && value.length <= 200 &&
    !/[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/u.test(value) ? value : undefined;
}

function confirmationText(localName: string, cloudName: string, environmentId: string): MessageBoxOptions {
  return {
    type: 'question',
    title: 'Työraporttien käyttöönotto',
    message: 'Vahvista Työraporttien yrityspari',
    detail: `Paikallinen yritys\n${localName}\n\nPilviyritys\n${cloudName}\n\nYmpäristö\n${environmentId}\n\nVahvistus edellyttää omistajan tuoretta Google-kirjautumista.`,
    checkboxLabel: 'Salli paikallisen toimistokäyttäjän hakea raportteja tähän työtilaan',
    checkboxChecked: false,
    buttons: ['Peruuta', 'Vahvista yrityspari'],
    cancelId: 0,
    defaultId: 0,
    noLink: true,
  };
}

function matchesApproval(value: unknown, digest: string): boolean {
  return isPlainDataRecord(value) && hasExactDataKeys(value, ['action', 'intentVersion', 'intentDigest']) &&
    value.action === 'confirmWorkspacePair' && value.intentVersion === 2 && value.intentDigest === digest;
}

export function createWorkReportOwnerSetup(options: OwnerSetupOptions) {
  let operation: AbortController | undefined;

  async function open(documentCurrent: () => boolean = () => true, documentSignal?: AbortSignal): Promise<WorkReportOwnerSetupResult> {
    if (operation !== undefined || documentSignal?.aborted || !documentCurrent()) return { status: 'unavailable' };
    const attempt = new AbortController();
    const signal = documentSignal ? AbortSignal.any([attempt.signal, documentSignal]) : attempt.signal;
    operation = attempt;
    let bindingConfirmed = false;
    try {
      const checkpoint = options.binding.captureOwnerSetupCheckpoint();
      const cloudCompany = options.port.readCloudCompany();
      const cloudName = companyName(cloudCompany?.displayName);
      if (checkpoint === undefined || cloudCompany === undefined || cloudName === undefined) return { status: 'unavailable' };
      const { runtime } = checkpoint;
      const approvalCurrent = () => !signal.aborted && documentCurrent() && checkpoint.isCurrent();
      const { environmentId, firebaseProjectId, cloudCompanyId } = cloudCompany;
      const parsed = parseWorkReportWorkspaceBinding({
        formatVersion: 1, workspaceId: runtime.workspaceId, localCompanyId: runtime.localCompanyId,
        lineageIdentity: runtime.lineageIdentity, revision: randomUUID(),
        cloud: { environmentId, firebaseProjectId, cloudCompanyId },
      });
      if (parsed === undefined) return { status: 'unavailable' };
      const localName = companyName(await options.readLocalCompanyName(signal));
      if (localName === undefined || !approvalCurrent()) return { status: 'unavailable' };
      if (options.showFingerprint) {
        const action = await options.showConfirmation({
          type: 'question', title: 'Työraporttien käyttöönotto', message: 'Toimistokoneen käyttöönotto',
          detail: localName, buttons: ['Peruuta', 'Näytä laiteavaimen sormenjälki', 'Jatka yritysparin vahvistukseen'],
          defaultId: 0, cancelId: 0, noLink: true, signal,
        });
        if (!approvalCurrent()) return { status: 'unavailable' };
        if (action.response === 1) {
          const shown = await options.showFingerprint(signal, approvalCurrent);
          return { status: shown ? 'cancelled' : 'unavailable' };
        }
        if (action.response !== 2) return { status: 'cancelled' };
      }
      if (options.office && !await options.office.restoreForOwner()) {
        if (!approvalCurrent()) return { status: 'unavailable' };
        const login = await options.showConfirmation({ type: 'question', title: 'Työraporttien käyttöönotto',
          message: 'Kirjaudu toimistoon Google-tilillä',
          detail: `Paikallinen yritys\n${localName}\n\nPilviyritys\n${cloudName}\n\nToimistoon kirjautumisen jälkeen vahvistat yritysparin ja valitset hakuluvan erikseen. Omistaja vahvistaa valinnan uudella Google-kirjautumisella.`,
          buttons: ['Peruuta', 'Kirjaudu toimistoon'], defaultId: 0, cancelId: 0, noLink: true, signal });
        if (login.response !== 1) return { status: 'cancelled' };
        if (!approvalCurrent()) return { status: 'unavailable' };
        await options.office.beginOwnerSetup(checkpoint, { signal, isCurrent: approvalCurrent });
      }
      if (!approvalCurrent()) return { status: 'unavailable' };
      const decision = await options.showConfirmation({ ...confirmationText(localName, cloudName, environmentId), signal });
      if (decision.response !== 1) return { status: 'cancelled' };
      if (!approvalCurrent() || typeof decision.checkboxChecked !== 'boolean') {
        return { status: 'unavailable' };
      }
      const grantFetch = decision.checkboxChecked;
      const attemptId = randomUUID();
      const deadline = performance.now() + ownerConfirmationDurationMilliseconds;
      const verificationSignal = AbortSignal.any([signal, AbortSignal.timeout(ownerConfirmationDurationMilliseconds)]);
      // The verifier binds its configured cloud source to this opaque context.
      const intentContextDigest = createHash('sha256').update(JSON.stringify([
        'confirmWorkspacePair/context/v2', attemptId, cloudName,
        runtime.workspaceId, runtime.lineageIdentity.profileId, runtime.localCompanyId, localName,
        runtime.generationId, checkpoint.revision ?? 'unbound', officeActor, grantFetch,
      ])).digest('hex');
      const intentDigest = createHash('sha256').update(JSON.stringify([
        'confirmWorkspacePair/v2', environmentId, firebaseProjectId, cloudCompanyId, intentContextDigest,
      ])).digest('hex');
      const intent = { attemptId, intentVersion: 2 as const, intentContextDigest, intentDigest };
      let fresh: { idToken: string; refreshToken: string } | undefined;
      const approved = options.office && grantFetch ?
        await options.port.verifyApproval(intent, verificationSignal, approvalCurrent, candidate => {
          if (approvalCurrent() && !verificationSignal.aborted) fresh = candidate;
        }) : await options.port.verifyApproval(intent, verificationSignal, approvalCurrent);
      if (!matchesApproval(approved, intentDigest) || !approvalCurrent() || verificationSignal.aborted) {
        return { status: 'unavailable' };
      }
      const currentLocalName = companyName(await options.readLocalCompanyName(verificationSignal));
      if (currentLocalName !== localName || !approvalCurrent()) return { status: 'unavailable' };

      function assertOwnerCurrent(): void {
        const current = options.readReadyRuntime();
        const target = options.port.readCloudCompany();
        if (!documentCurrent() || operation !== attempt || verificationSignal.aborted || performance.now() >= deadline ||
          current === undefined || current.generationId !== runtime.generationId || !sameWorkReportWorkspace(current, runtime) ||
          target === undefined || target.environmentId !== environmentId || target.firebaseProjectId !== firebaseProjectId ||
          target.cloudCompanyId !== cloudCompanyId || target.displayName !== cloudName) {
          throw new Error('WORK_REPORT_OWNER_SETUP_UNAVAILABLE');
        }
      }
      await options.binding.confirm(parsed.cloud, assertOwnerCurrent, checkpoint.revision);
      const applied = options.binding.capture();
      if (applied === undefined || !applied.isCurrent() || !sameWorkReportWorkspace(applied.binding, runtime) ||
          applied.binding.cloud.environmentId !== environmentId || applied.binding.cloud.firebaseProjectId !== firebaseProjectId ||
          applied.binding.cloud.cloudCompanyId !== cloudCompanyId) return { status: 'unavailable' };
      bindingConfirmed = true;
      if (grantFetch) {
        if (options.office) {
          if (!fresh) return { status: 'bindingConfirmedFetchUnavailable' };
          const isCurrent = () => {
            try { assertOwnerCurrent(); return applied.isCurrent(); } catch { return false; }
          };
          await options.office.admitAfterConfirmation(fresh, applied, { signal: verificationSignal, isCurrent });
          fresh = undefined;
          assertOwnerCurrent();
        }
        await options.fetchGrant.confirm({ actorId: officeActor, companyId: runtime.localCompanyId }, () => {
          assertOwnerCurrent();
          if (!applied.isCurrent()) throw new Error('WORK_REPORT_OWNER_SETUP_UNAVAILABLE');
        });
      }
      return { status: 'confirmed', fetchGranted: grantFetch };
    } catch {
      return { status: bindingConfirmed ? 'bindingConfirmedFetchUnavailable' : 'unavailable' };
    } finally {
      options.office?.endOwnerSetup();
      if (operation === attempt) operation = undefined;
    }
  }

  return { open, cancel: () => operation?.abort() };
}
