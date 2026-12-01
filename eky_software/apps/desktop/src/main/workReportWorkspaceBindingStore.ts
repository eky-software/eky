import { randomUUID } from 'node:crypto';
import { join } from 'node:path';

import { createDesktopProfilePaths } from '../runtime/desktopProfilePaths.js';
import { CrashSafeByteSlotStore, type CrashSafeByteSlotSelection } from '../workspaces/persistence/crashSafeByteSlotStore.js';
import { createNodeCrashSafeFileSlotFileSystem } from '../workspaces/persistence/crashSafeFileSlot.js';
import { readOnlyJournalSlots } from '../workspaces/persistence/readOnlyJournalSlots.js';
import { deriveWorkspaceRoot } from '../workspaces/registry/deriveWorkspaceRoot.js';
import type { WorkspaceId } from '../workspaces/registry/workspaceRegistryTypes.js';
import {
  captureWorkReportWorkspaceBindingCheck,
  parseWorkReportWorkspaceBinding,
  sameWorkReportWorkspace,
  type ReadyWorkReportWorkspaceRuntime,
  type WorkReportWorkspaceBindingV1,
} from './workReportWorkspaceBinding.js';

const maximumBindingBytes = 4_096;
const bindingFileName = 'work-report-workspace-binding-v1.json';

interface WorkReportWorkspaceBindingStoreOptions {
  readonly userDataPath: string;
  readonly workspaceId: WorkspaceId;
  readReadyRuntime(): ReadyWorkReportWorkspaceRuntime | undefined;
  awaitWriteDrain?(): Promise<void>;
  publishConfirmedView?(binding?: WorkReportWorkspaceBindingV1): Promise<void>;
}

function bindingUnavailable(): never {
  throw new Error('WORK_REPORT_WORKSPACE_BINDING_UNAVAILABLE');
}

function requireBinding(value: unknown): WorkReportWorkspaceBindingV1 {
  return parseWorkReportWorkspaceBinding(value) ?? bindingUnavailable();
}

function encodeBinding(binding: WorkReportWorkspaceBindingV1): Buffer {
  return Buffer.from(`${JSON.stringify(binding)}\n`);
}

// Each main-owned workspace runtime has one store. Mutation requires the
// owner-confirmation operation's current authority, checked at every write boundary.
export function createWorkReportWorkspaceBindingStore(options: WorkReportWorkspaceBindingStoreOptions) {
  const { workspaceRoot } = deriveWorkspaceRoot(options.userDataPath, options.workspaceId, 1);
  const directoryPath = join(createDesktopProfilePaths(workspaceRoot).runtimeRoot, 'settings');
  const currentPath = join(directoryPath, bindingFileName);
  const paths = { directoryPath, currentPath, nextPath: `${currentPath}.next`, backupPath: `${currentPath}.backup` };
  const byteStore = new CrashSafeByteSlotStore(createNodeCrashSafeFileSlotFileSystem(paths, maximumBindingBytes));
  let operationActive = false;
  let publicationEpoch = Symbol();
  let published: { binding: WorkReportWorkspaceBindingV1; generationId: string } | undefined;

  async function runWhileReady<T>(
    work: (runtime: ReadyWorkReportWorkspaceRuntime, assertCurrent: () => void) => Promise<T>,
  ): Promise<T> {
    if (operationActive) return bindingUnavailable();
    operationActive = true;
    try {
      const ready = options.readReadyRuntime();
      if (ready === undefined || ready.workspaceId !== options.workspaceId || ready.generationId.length === 0) {
        return bindingUnavailable();
      }
      const runtime = { ...ready, lineageIdentity: { ...ready.lineageIdentity } };
      return await work(runtime, () => {
        const current = options.readReadyRuntime();
        if (current === undefined || current.generationId !== runtime.generationId ||
            !sameWorkReportWorkspace(current, runtime)) return bindingUnavailable();
      });
    } catch {
      published = undefined;
      try { await options.publishConfirmedView?.(); } catch { /* The private channel remains closed. */ }
      return bindingUnavailable();
    } finally {
      operationActive = false;
    }
  }

  async function readSelected(assertCurrent: () => void) {
    assertCurrent();
    const slots = await readOnlyJournalSlots(paths, maximumBindingBytes, requireBinding, { includeIdentity: true });
    assertCurrent();
    // An interrupted publication may include an older pair. Only settled current bytes can be used.
    if (slots.next !== undefined || slots.backup !== undefined) return bindingUnavailable();
    const current = slots.current;
    if (current !== undefined && !encodeBinding(current.value).equals(current.bytes)) return bindingUnavailable();
    return current;
  }

  async function publish(
    cloud: WorkReportWorkspaceBindingV1['cloud'] | undefined,
    assertOwnerCurrent: () => void,
    expectedRevision?: string | null,
  ): Promise<void> {
    await runWhileReady(async (runtime, assertRuntimeCurrent) => {
      function assertCurrent() {
        assertOwnerCurrent();
        assertRuntimeCurrent();
      }
      assertCurrent();
      publicationEpoch = Symbol();
      published = undefined;
      await options.publishConfirmedView?.();
      assertCurrent();
      await options.awaitWriteDrain?.();
      assertCurrent();
      const binding = cloud === undefined ? undefined : requireBinding({
        formatVersion: 1, revision: randomUUID(), workspaceId: runtime.workspaceId,
        localCompanyId: runtime.localCompanyId, lineageIdentity: runtime.lineageIdentity, cloud,
      });
      const current = await readSelected(assertCurrent);
      if (expectedRevision !== undefined && (current?.value.revision ?? null) !== expectedRevision) {
        return bindingUnavailable();
      }
      if (current !== undefined && !sameWorkReportWorkspace(current.value, runtime)) return bindingUnavailable();
      const selected: CrashSafeByteSlotSelection = {
        expectedSlots: { current: current?.bytes, next: undefined, backup: undefined },
        expectedIdentities: { current: current?.identity, next: undefined, backup: undefined },
        assertAuthority: assertCurrent,
        async assertExternalSelection() { assertCurrent(); },
      };
      if (binding !== undefined) {
        await byteStore.replaceSelected(encodeBinding(binding), selected);
      } else if (current !== undefined) {
        await byteStore.clearSelected(selected);
      }
      assertCurrent();
      if (binding !== undefined) await options.publishConfirmedView?.(binding);
      assertCurrent();
      published = binding && { binding, generationId: runtime.generationId };
    });
  }

  return {
    load: () => runWhileReady(async (runtime, assertCurrent) => {
      published = undefined;
      await options.publishConfirmedView?.();
      const current = await readSelected(assertCurrent);
      if (current === undefined) return false;
      if (!sameWorkReportWorkspace(current.value, runtime)) return bindingUnavailable();
      await options.publishConfirmedView?.(current.value);
      assertCurrent();
      published = { binding: current.value, generationId: runtime.generationId };
      return true;
    }),
    confirm: (cloud: WorkReportWorkspaceBindingV1['cloud'], assertOwnerCurrent: () => void, expectedRevision?: string | null) =>
      publish(cloud, assertOwnerCurrent, expectedRevision),
    revoke: (assertOwnerCurrent: () => void) => publish(undefined, assertOwnerCurrent),
    capture: () => {
      const binding = published?.binding;
      if (binding === undefined) return undefined;
      const epoch = publicationEpoch;
      const isCurrent = captureWorkReportWorkspaceBindingCheck(() => {
        if (publicationEpoch !== epoch || published === undefined) return undefined;
        const runtime = options.readReadyRuntime();
        if (runtime === undefined || runtime.generationId !== published.generationId) return undefined;
        return { binding: published.binding, runtime };
      });
      return isCurrent === undefined ? undefined : Object.freeze({ binding, isCurrent });
    },
    captureOwnerSetupCheckpoint() {
      const ready = options.readReadyRuntime();
      if (operationActive || ready === undefined || ready.workspaceId !== options.workspaceId) return undefined;
      const runtime = Object.freeze({ ...ready, lineageIdentity: Object.freeze({ ...ready.lineageIdentity }) });
      const epoch = publicationEpoch;
      const revision = published?.binding.revision ?? null;
      const isCurrent = () => {
        const active = options.readReadyRuntime();
        return !operationActive && publicationEpoch === epoch && (published?.binding.revision ?? null) === revision &&
          active !== undefined && active.generationId === runtime.generationId && sameWorkReportWorkspace(active, runtime);
      };
      return Object.freeze({ runtime, revision, isCurrent });
    },
  };
}
