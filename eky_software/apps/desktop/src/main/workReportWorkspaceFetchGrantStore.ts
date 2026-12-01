import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

import { createDesktopProfilePaths } from '../runtime/desktopProfilePaths.js';
import { CrashSafeByteSlotStore, type CrashSafeByteSlotSelection } from '../workspaces/persistence/crashSafeByteSlotStore.js';
import { createNodeCrashSafeFileSlotFileSystem } from '../workspaces/persistence/crashSafeFileSlot.js';
import { readOnlyJournalSlots } from '../workspaces/persistence/readOnlyJournalSlots.js';
import { deriveWorkspaceRoot } from '../workspaces/registry/deriveWorkspaceRoot.js';
import { validateWorkspaceId } from '../workspaces/registry/workspaceIdValidation.js';
import type { WorkspaceId } from '../workspaces/registry/workspaceRegistryTypes.js';
import { hasExactDataKeys, isPlainDataRecord } from '../workspaces/registry/workspaceRegistryValueShape.js';
import { isCanonicalWorkReportUuid } from './protocolPolicy.js';
import type { createWorkReportWorkspaceBindingStore } from './workReportWorkspaceBindingStore.js';

type CaptureBinding = ReturnType<typeof createWorkReportWorkspaceBindingStore>['capture'];
type CurrentBinding = NonNullable<ReturnType<CaptureBinding>>;

interface VerifiedLocalOfficeActor {
  readonly actorId: string;
  readonly companyId: string;
}

interface WorkspaceFetchGrant {
  readonly formatVersion: 1;
  readonly workspaceId: WorkspaceId;
  readonly bindingRevision: string;
  readonly officeActorId: 'local-owner';
  readonly revision: string;
}

const grantKeys = ['formatVersion', 'workspaceId', 'bindingRevision', 'officeActorId', 'revision'];
const maximumGrantBytes = 1_024;

function unavailable(): never {
  throw new Error('WORK_REPORT_WORKSPACE_FETCH_GRANT_UNAVAILABLE');
}

function parseGrant(value: unknown): WorkspaceFetchGrant {
  if (!isPlainDataRecord(value) || !hasExactDataKeys(value, grantKeys) || value.formatVersion !== 1 ||
      value.officeActorId !== 'local-owner' || typeof value.bindingRevision !== 'string' ||
      !isCanonicalWorkReportUuid(value.bindingRevision) || typeof value.revision !== 'string' ||
      !isCanonicalWorkReportUuid(value.revision)) return unavailable();
  return Object.freeze({
    formatVersion: 1, workspaceId: validateWorkspaceId(value.workspaceId),
    bindingRevision: value.bindingRevision, officeActorId: value.officeActorId, revision: value.revision,
  });
}

function encodeGrant(grant: WorkspaceFetchGrant): Buffer {
  return Buffer.from(`${JSON.stringify(grant)}\n`);
}

/** Main-owned local approval. The backend still owns view, session and office authorization. */
export function createWorkReportWorkspaceFetchGrantStore(options: {
  readonly userDataPath: string;
  readonly workspaceId: WorkspaceId;
  readonly captureBinding: CaptureBinding;
  awaitWriteDrain?(): Promise<void>;
}) {
  const { workspaceRoot } = deriveWorkspaceRoot(options.userDataPath, options.workspaceId, 1);
  const directoryPath = join(createDesktopProfilePaths(workspaceRoot).runtimeRoot, 'settings');
  const currentPath = join(directoryPath, 'work-report-workspace-fetch-grant-v1.json');
  const paths = { directoryPath, currentPath, nextPath: `${currentPath}.next`, backupPath: `${currentPath}.backup` };
  const byteStore = new CrashSafeByteSlotStore(createNodeCrashSafeFileSlotFileSystem(paths, maximumGrantBytes));
  let operationActive = false;
  let published: { grant: WorkspaceFetchGrant; binding: CurrentBinding } | undefined;

  async function withSelectedGrant<T>(
    assertOwnerCurrent: (() => void) | undefined,
    update: (binding: CurrentBinding, slots: Awaited<ReturnType<typeof readOnlyJournalSlots<WorkspaceFetchGrant>>>,
      assertCurrent: () => void) => Promise<T> | T,
  ): Promise<T> {
    if (operationActive) return unavailable();
    operationActive = true;
    try {
      const binding = options.captureBinding();
      const assertCurrent = () => {
        assertOwnerCurrent?.();
        if (binding === undefined || binding.binding.workspaceId !== options.workspaceId || !binding.isCurrent()) {
          return unavailable();
        }
      };
      assertCurrent();
      published = undefined;
      if (binding === undefined) return unavailable();
      const slots = await readOnlyJournalSlots(paths, maximumGrantBytes, parseGrant, { includeIdentity: true });
      assertCurrent();
      const current = slots.current;
      if (slots.next !== undefined || slots.backup !== undefined ||
          (current !== undefined && (current.value.workspaceId !== options.workspaceId ||
            !encodeGrant(current.value).equals(current.bytes)))) return unavailable();
      return await update(binding, slots, assertCurrent);
    } catch {
      published = undefined;
      return unavailable();
    } finally {
      operationActive = false;
    }
  }

  async function publish(actor: VerifiedLocalOfficeActor | undefined, assertOwnerCurrent: () => void): Promise<void> {
    // Copy the trusted backend identity before awaiting filesystem work.
    const officeActor = actor === undefined ? undefined : { actorId: actor.actorId, companyId: actor.companyId };
    await withSelectedGrant(assertOwnerCurrent, async (binding, { current }, assertCurrent) => {
      const grant = officeActor === undefined ? undefined : parseGrant({
        formatVersion: 1, workspaceId: options.workspaceId, revision: randomUUID(),
        bindingRevision: binding.binding.revision, officeActorId: officeActor.actorId,
      });
      if (officeActor !== undefined && officeActor.companyId !== binding.binding.localCompanyId) return unavailable();
      await options.awaitWriteDrain?.();
      assertCurrent();
      const selection: CrashSafeByteSlotSelection = {
        expectedSlots: { current: current?.bytes, next: undefined, backup: undefined },
        expectedIdentities: { current: current?.identity, next: undefined, backup: undefined },
        assertAuthority: assertCurrent,
        async assertExternalSelection() { assertCurrent(); },
      };
      if (grant !== undefined) {
        await byteStore.replaceSelected(encodeGrant(grant), selection);
      } else if (current !== undefined) {
        await byteStore.clearSelected(selection);
      }
      assertCurrent();
      published = grant && { grant, binding };
    });
  }

  return {
    load: () => withSelectedGrant(undefined, (binding, { current }) => {
      const grant = current?.value;
      if (grant?.bindingRevision !== binding.binding.revision) return false;
      published = { grant, binding };
      return true;
    }),
    confirm: (actor: VerifiedLocalOfficeActor, assertOwnerCurrent: () => void) => publish(actor, assertOwnerCurrent),
    revoke: (assertOwnerCurrent: () => void) => publish(undefined, assertOwnerCurrent),
    capture(actor: VerifiedLocalOfficeActor) {
      const selected = published;
      if (selected === undefined || actor.actorId !== selected.grant.officeActorId ||
          actor.companyId !== selected.binding.binding.localCompanyId) return undefined;
      const isCurrent = () => published === selected && selected.binding.isCurrent();
      return isCurrent() ? Object.freeze({
        revision: selected.grant.revision, bindingRevision: selected.grant.bindingRevision, isCurrent,
      }) : undefined;
    },
  };
}
