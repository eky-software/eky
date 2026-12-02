import { validateWorkspaceId } from '../workspaces/registry/workspaceIdValidation.js';
import { validateWorkspaceLineage } from '../workspaces/registry/workspaceLineageValidation.js';
import type { WorkspaceId, WorkspaceLineageIdentityV1 } from '../workspaces/registry/workspaceRegistryTypes.js';
import { hasExactDataKeys, isPlainDataRecord } from '../workspaces/registry/workspaceRegistryValueShape.js';
import { isCanonicalWorkReportUuid } from './protocolPolicy.js';

interface WorkReportWorkspaceIdentity {
  readonly workspaceId: WorkspaceId;
  readonly localCompanyId: string;
  readonly lineageIdentity: WorkspaceLineageIdentityV1;
}

export interface WorkReportWorkspaceBindingV1 extends WorkReportWorkspaceIdentity {
  readonly formatVersion: 1;
  readonly revision: string;
  readonly cloud: {
    readonly environmentId: string;
    readonly firebaseProjectId: string;
    readonly cloudCompanyId: string;
  };
}

export interface ReadyWorkReportWorkspaceRuntime extends WorkReportWorkspaceIdentity {
  readonly generationId: string;
}

interface WorkReportWorkspaceBindingContext {
  readonly binding: WorkReportWorkspaceBindingV1;
  readonly runtime: ReadyWorkReportWorkspaceRuntime;
}

const bindingKeys = ['formatVersion', 'revision', 'workspaceId', 'localCompanyId', 'lineageIdentity', 'cloud'];
const cloudKeys = ['environmentId', 'firebaseProjectId', 'cloudCompanyId'];
const environmentIdPattern = /^[A-Za-z0-9_-]{1,64}$/u;
const firebaseProjectIdPattern = /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/u;
const cloudCompanyIdPattern = /^[A-Za-z0-9_-]{1,128}$/u;

// The owner confirmation and the private settings reader will supply this value.
// Parsing establishes its shape only.
export function parseWorkReportWorkspaceBinding(value: unknown): WorkReportWorkspaceBindingV1 | undefined {
  if (!isPlainDataRecord(value) || !hasExactDataKeys(value, bindingKeys) || value.formatVersion !== 1) {
    return undefined;
  }
  const { revision, localCompanyId, cloud } = value;
  // Existing local companies may have retained an identifier from before workspace creation.
  if (typeof revision !== 'string' || !isCanonicalWorkReportUuid(revision) ||
      typeof localCompanyId !== 'string' || localCompanyId.length === 0 || localCompanyId.length > 200 ||
      localCompanyId.trim() !== localCompanyId || /[\u0000-\u001f\u007f]/u.test(localCompanyId) ||
      !isPlainDataRecord(cloud) || !hasExactDataKeys(cloud, cloudKeys)) {
    return undefined;
  }
  const { environmentId, firebaseProjectId, cloudCompanyId } = cloud;
  if (typeof environmentId !== 'string' || !environmentIdPattern.test(environmentId) ||
      typeof firebaseProjectId !== 'string' || !firebaseProjectIdPattern.test(firebaseProjectId) ||
      typeof cloudCompanyId !== 'string' || !cloudCompanyIdPattern.test(cloudCompanyId)) {
    return undefined;
  }

  try {
    return Object.freeze({
      formatVersion: 1,
      revision,
      workspaceId: validateWorkspaceId(value.workspaceId),
      localCompanyId,
      lineageIdentity: validateWorkspaceLineage(value.lineageIdentity),
      cloud: Object.freeze({ environmentId, firebaseProjectId, cloudCompanyId }),
    });
  } catch {
    return undefined;
  }
}

export function sameWorkReportWorkspace(
  left: WorkReportWorkspaceIdentity,
  right: WorkReportWorkspaceIdentity,
): boolean {
  return left.workspaceId === right.workspaceId && left.localCompanyId === right.localCompanyId &&
    left.lineageIdentity.formatVersion === right.lineageIdentity.formatVersion &&
    left.lineageIdentity.profileId === right.lineageIdentity.profileId;
}

// Main supplies the currently published binding and the verified, ready runtime.
// Owner confirmation always creates a fresh revision, and each runtime restart or replacement creates a fresh generation.
export function captureWorkReportWorkspaceBindingCheck(
  readCurrent: () => WorkReportWorkspaceBindingContext | undefined,
): (() => boolean) | undefined {
  const selected = readCurrent();
  if (selected === undefined) return undefined;

  const { binding, runtime } = selected;
  if (runtime.generationId.length === 0 || !sameWorkReportWorkspace(binding, runtime)) return undefined;

  const generationId = runtime.generationId;
  let current = true;
  return () => {
    if (!current) return false;
    const ready = readCurrent();
    current = ready !== undefined && ready.runtime.generationId === generationId &&
      sameWorkReportWorkspace(binding, ready.runtime) && sameWorkReportWorkspace(ready.binding, ready.runtime) &&
      binding.revision === ready.binding.revision &&
      binding.cloud.environmentId === ready.binding.cloud.environmentId &&
      binding.cloud.firebaseProjectId === ready.binding.cloud.firebaseProjectId &&
      binding.cloud.cloudCompanyId === ready.binding.cloud.cloudCompanyId;
    return current;
  };
}
