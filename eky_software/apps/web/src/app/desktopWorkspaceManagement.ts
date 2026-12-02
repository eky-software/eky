import type { EkyDesktopApi } from './desktopBridge.js';

export const WORKSPACE_LABEL_MAX_CODE_POINTS = 80;
const WORKSPACE_STATUS_MAX_BYTES = 32 * 1024;
const WORKSPACE_MAX_ENTRIES = 64;
const workspaceOperationStatuses = ['cancelled', 'completed', 'relaunching'] as const;
export const workspaceDeletionProtocolVersion = 1 as const;
const workspaceDeletionFailureCodes = Object.freeze([
  'WORKSPACE_MANAGEMENT_BUSY',
  'WORKSPACE_MANAGEMENT_INVALID',
  'WORKSPACE_DELETE_STALE_CONFIRMATION',
  'WORKSPACE_DELETE_BACKUP_UNAVAILABLE',
  'WORKSPACE_DELETE_OWNERSHIP_UNCERTAIN',
  'WORKSPACE_DELETE_INVENTORY_INVALID',
  'WORKSPACE_DELETE_JOURNAL_CONFLICT',
  'WORKSPACE_DELETE_IO_FAILED',
  'WORKSPACE_DELETE_CLEANUP_FAILED',
  'WORKSPACE_DELETE_FAILED',
] as const);
const workspaceIdPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const forbiddenWorkspaceLabelCodePoint =
  /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/u;

export type WorkspaceManagementOperationState =
  | 'busy'
  | 'idle'
  | 'recoveryRequired';
export type WorkspaceOperationStatus = (typeof workspaceOperationStatuses)[number];
export type WorkspaceManagementAvailability = 'ready' | 'recoveryRequired';

export interface WorkspaceManagementEntry {
  readonly availability: WorkspaceManagementAvailability;
  readonly isActive: boolean;
  readonly workspaceId: string;
  readonly workspaceLabel: string;
}

export interface WorkspaceManagementStatus {
  readonly activeWorkspaceId: string | null;
  readonly formatVersion: 1;
  readonly operationState: WorkspaceManagementOperationState;
  readonly workspaces: readonly WorkspaceManagementEntry[];
  readonly duplicateWorkspaceLabelIds?: readonly string[];
}

export type WorkspaceRecoveryManagementStatus = Readonly<{
  readonly formatVersion: 2;
  readonly mode: 'recoveryManagement';
  readonly runtimeState: 'absent';
}> & (
  | Readonly<{
      readonly maintenanceState: 'idle';
      readonly operationState: 'idle';
      readonly persistedActiveWorkspaceId: string | null;
      readonly target: Readonly<{ workspaceId: string; workspaceLabel: string }>;
    }>
  | Readonly<{
      readonly maintenanceState: 'idle' | 'busy';
      readonly operationState: 'busy' | 'recoveryRequired';
    }>
);

export type WorkspaceDeletionFailureCode =
  (typeof workspaceDeletionFailureCodes)[number];

export interface WorkspaceDeletionRequest {
  readonly formatVersion: 1;
  readonly workspaceId: string;
  readonly typedLabel: string;
  readonly backupChoice: 'createBackup' | 'explicitDataLoss';
}

export type WorkspaceDeletionResult = Readonly<
  | {
      formatVersion: 1;
      status: 'cancelled';
      nextAction: 'continue' | 'relaunching' | 'restartRequired';
    }
  | {
      formatVersion: 1;
      status: 'completed';
      navigation: 'selector' | 'reopenPrevious';
    }
  | {
      formatVersion: 1;
      status: 'failed';
      errorCode: WorkspaceDeletionFailureCode;
      sideEffectState: 'none';
      nextAction: 'continue' | 'restartRequired';
    }
  | {
      formatVersion: 1;
      status: 'recoveryRequired';
      errorCode: WorkspaceDeletionFailureCode;
      sideEffectState: 'unknown';
      nextAction: 'restartRequired';
    }
>;

export interface WorkspaceManagementCapability {
  // Older desktop bridges and the browser do not offer this command.
  deleteWorkspace?(request: Readonly<WorkspaceDeletionRequest>): Promise<WorkspaceDeletionResult>;
  createEmpty(workspaceLabel: string): Promise<WorkspaceOperationStatus>;
  getStatus(): Promise<WorkspaceManagementStatus>;
  importBackupAsNew(workspaceLabel: string): Promise<WorkspaceOperationStatus>;
  replaceActiveFromBackup?(): Promise<'cancelled' | 'relaunching'>;
  rename(workspaceId: string, workspaceLabel: string): Promise<'completed'>;
  switchTo(workspaceId: string): Promise<WorkspaceOperationStatus>;
}

export type WorkspaceManagementViewStatus = WorkspaceManagementStatus | WorkspaceRecoveryManagementStatus;
export type WorkspaceManagementViewCapability = Omit<WorkspaceManagementCapability, 'getStatus'> & {
  getStatus(): Promise<WorkspaceManagementViewStatus>;
};

export type WorkspaceSelectorCapability = Pick<
  WorkspaceManagementViewCapability,
  'createEmpty' | 'deleteWorkspace' | 'getStatus' | 'importBackupAsNew' | 'rename' | 'switchTo'
>;

export function getDesktopWorkspaceManagement(
  target?: Pick<Window, 'ekyDesktop'>,
): WorkspaceManagementCapability | undefined;
export function getDesktopWorkspaceManagement(
  target: Pick<Window, 'ekyDesktop'>,
  presentation: 'selector',
): WorkspaceSelectorCapability | undefined;
export function getDesktopWorkspaceManagement(
  target: Pick<Window, 'ekyDesktop'> = window,
  presentation?: 'selector',
): WorkspaceManagementViewCapability | undefined {
  const desktop = target.ekyDesktop;
  if (
    typeof desktop?.getWorkspaceManagementStatus !== 'function' ||
    typeof desktop.createEmptyWorkspace !== 'function' ||
    typeof desktop.importWorkspaceBackupAsNew !== 'function' ||
    typeof desktop.switchWorkspace !== 'function' ||
    typeof desktop.renameWorkspace !== 'function'
  ) {
    return undefined;
  }

  const replaceActiveWorkspaceFromBackup =
    presentation === 'selector' ? undefined : desktop.replaceActiveWorkspaceFromBackup;
  const replaceActiveFromBackup =
    typeof replaceActiveWorkspaceFromBackup === 'function'
      ? async (): Promise<'cancelled' | 'relaunching'> =>
          readOperationResult(
            await replaceActiveWorkspaceFromBackup(),
            ['cancelled', 'relaunching'],
            'replace',
          )
      : undefined;
  const nativeDeleteWorkspace = desktop.deleteWorkspace;
  const deleteWorkspace = typeof nativeDeleteWorkspace === 'function'
    ? async (request: Readonly<WorkspaceDeletionRequest>): Promise<WorkspaceDeletionResult> =>
        readWorkspaceDeletionResult(await nativeDeleteWorkspace(readWorkspaceDeletionRequest(request)))
    : undefined;

  return Object.freeze({
    ...(deleteWorkspace === undefined ? {} : { deleteWorkspace }),
    async createEmpty(workspaceLabel: string) {
      const input = readWorkspaceLabel(workspaceLabel);
      const result = await desktop.createEmptyWorkspace({
        workspaceLabel: input,
      });
      return readOperationResult(
        result,
        workspaceOperationStatuses,
        'create',
      );
    },
    async getStatus() {
      const status = await desktop.getWorkspaceManagementStatus();
      return presentation === 'selector' ? readWorkspaceSelectorStatus(status) : readWorkspaceStatus(status);
    },
    async importBackupAsNew(workspaceLabel: string) {
      const input = readWorkspaceLabel(workspaceLabel);
      const result = await desktop.importWorkspaceBackupAsNew({
        workspaceLabel: input,
      });
      return readOperationResult(
        result,
        workspaceOperationStatuses,
        'import',
      );
    },
    async rename(workspaceId: string, workspaceLabel: string) {
      const result = await desktop.renameWorkspace({
        workspaceId: readWorkspaceId(workspaceId),
        workspaceLabel: readWorkspaceLabel(workspaceLabel),
      });
      return readOperationResult(result, ['completed'], 'rename');
    },
    ...(replaceActiveFromBackup === undefined
      ? {}
      : { replaceActiveFromBackup }),
    async switchTo(workspaceId: string) {
      const result = await desktop.switchWorkspace({
        workspaceId: readWorkspaceId(workspaceId),
      });
      return readOperationResult(
        result,
        workspaceOperationStatuses,
        'switch',
      );
    },
  });
}

function readWorkspaceStatus(value: unknown): WorkspaceManagementStatus {
  try {
    return parseWorkspaceStatus(value);
  } catch {
    return invalidWorkspaceStatus();
  }
}

function readWorkspaceSelectorStatus(value: unknown): WorkspaceManagementViewStatus {
  if (isRecord(value)) {
    const version = Object.getOwnPropertyDescriptor(value, 'formatVersion');
    if (version !== undefined && 'value' in version && version.value === 2) {
      return readWorkspaceRecoveryManagementStatus(value);
    }
  }
  return readWorkspaceStatus(value);
}

export function readWorkspaceRecoveryManagementStatus(value: unknown): WorkspaceRecoveryManagementStatus {
  try {
    if (!isRecord(value)) return invalidWorkspaceStatus();
    const operation = Object.getOwnPropertyDescriptor(value, 'operationState');
    if (operation === undefined || !('value' in operation)) return invalidWorkspaceStatus();
    const idle = operation.value === 'idle';
    const keys = ['formatVersion', 'mode', 'runtimeState', 'maintenanceState', 'operationState'];
    if (!hasExactKeys(value, idle ? [...keys, 'persistedActiveWorkspaceId', 'target'] : keys) ||
        value.formatVersion !== 2 || value.mode !== 'recoveryManagement' || value.runtimeState !== 'absent' ||
        (value.maintenanceState !== 'idle' && value.maintenanceState !== 'busy')) {
      return invalidWorkspaceStatus();
    }
    const common = { formatVersion: 2 as const, mode: 'recoveryManagement' as const,
      runtimeState: 'absent' as const };
    let result: WorkspaceRecoveryManagementStatus;
    if (idle) {
      if (value.maintenanceState !== 'idle' || !isRecord(value.target) ||
          !hasExactKeys(value.target, ['workspaceId', 'workspaceLabel'])) {
        return invalidWorkspaceStatus();
      }
      result = Object.freeze({ ...common, maintenanceState: 'idle' as const,
        operationState: 'idle' as const,
        persistedActiveWorkspaceId: value.persistedActiveWorkspaceId === null
          ? null : readWorkspaceId(value.persistedActiveWorkspaceId),
        target: Object.freeze({ workspaceId: readWorkspaceId(value.target.workspaceId),
          workspaceLabel: readWorkspaceLabel(value.target.workspaceLabel) }) });
    } else {
      if (value.operationState !== 'busy' && value.operationState !== 'recoveryRequired') {
        return invalidWorkspaceStatus();
      }
      result = Object.freeze({ ...common, maintenanceState: value.maintenanceState,
        operationState: value.operationState });
    }
    if (encodedByteLength(result) > WORKSPACE_STATUS_MAX_BYTES) return invalidWorkspaceStatus();
    return result;
  } catch {
    return invalidWorkspaceStatus();
  }
}

export function readWorkspaceDeletionResult(value: unknown): WorkspaceDeletionResult {
  try {
    return parseWorkspaceDeletionResult(value);
  } catch {
    throw new Error('Invalid workspace deletion result.');
  }
}

export function readWorkspaceDeletionRequest(value: unknown): Readonly<WorkspaceDeletionRequest> {
  try {
    if (!isRecord(value) || !hasExactKeys(value, [
      'formatVersion', 'workspaceId', 'typedLabel', 'backupChoice',
    ]) || value.formatVersion !== workspaceDeletionProtocolVersion ||
        (value.backupChoice !== 'createBackup' && value.backupChoice !== 'explicitDataLoss')) {
      throw new Error('Invalid workspace deletion request.');
    }
    return Object.freeze({ formatVersion: workspaceDeletionProtocolVersion,
      workspaceId: readWorkspaceId(value.workspaceId),
      typedLabel: readWorkspaceLabel(value.typedLabel), backupChoice: value.backupChoice });
  } catch {
    throw new Error('Invalid workspace deletion request.');
  }
}

// Presentation validation only. Main always rechecks the current target.
export function matchesWorkspaceDeletionLabel(typedLabel: unknown, workspaceLabel: unknown): boolean {
  try {
    return readWorkspaceLabel(typedLabel).normalize('NFC') ===
      readWorkspaceLabel(workspaceLabel).normalize('NFC');
  } catch {
    return false;
  }
}

// Renderer validation accepts only the wire projection, never deletion authority.
function parseWorkspaceDeletionResult(value: unknown): WorkspaceDeletionResult {
  if (isRecord(value)) {
    if (hasExactKeys(value, ['formatVersion', 'status', 'navigation']) &&
        value.formatVersion === workspaceDeletionProtocolVersion &&
        value.status === 'completed' &&
        (value.navigation === 'selector' || value.navigation === 'reopenPrevious')) {
      return Object.freeze({
        formatVersion: workspaceDeletionProtocolVersion,
        status: 'completed',
        navigation: value.navigation,
      });
    }
    if (hasExactKeys(value, ['formatVersion', 'status', 'nextAction']) &&
        value.formatVersion === workspaceDeletionProtocolVersion &&
        value.status === 'cancelled' &&
        (value.nextAction === 'continue' || value.nextAction === 'relaunching' ||
          value.nextAction === 'restartRequired')) {
      return Object.freeze({
        formatVersion: workspaceDeletionProtocolVersion,
        status: 'cancelled',
        nextAction: value.nextAction,
      });
    }
    if (hasExactKeys(value, [
      'formatVersion', 'status', 'errorCode', 'sideEffectState', 'nextAction',
    ]) && value.formatVersion === workspaceDeletionProtocolVersion &&
        isWorkspaceDeletionFailureCode(value.errorCode)) {
      if (value.status === 'failed' && value.sideEffectState === 'none' &&
          (value.nextAction === 'continue' || value.nextAction === 'restartRequired')) {
        return Object.freeze({
          formatVersion: workspaceDeletionProtocolVersion,
          status: 'failed',
          errorCode: value.errorCode,
          sideEffectState: 'none',
          nextAction: value.nextAction,
        });
      }
      if (value.status === 'recoveryRequired' && value.sideEffectState === 'unknown' &&
          value.nextAction === 'restartRequired') {
        return Object.freeze({
          formatVersion: workspaceDeletionProtocolVersion,
          status: 'recoveryRequired',
          errorCode: value.errorCode,
          sideEffectState: 'unknown',
          nextAction: 'restartRequired',
        });
      }
    }
  }
  throw new Error('Invalid workspace deletion result.');
}

function isWorkspaceDeletionFailureCode(value: unknown): value is WorkspaceDeletionFailureCode {
  return workspaceDeletionFailureCodes.some((code) => value === code);
}

function parseWorkspaceStatus(value: unknown): WorkspaceManagementStatus {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, [
      'activeWorkspaceId',
      'formatVersion',
      'operationState',
      'workspaces',
      ...(Object.hasOwn(value, 'duplicateWorkspaceLabelIds')
        ? ['duplicateWorkspaceLabelIds']
        : []),
    ]) ||
    value.formatVersion !== 1 ||
    !isOperationState(value.operationState) ||
    !Array.isArray(value.workspaces) ||
    value.workspaces.length > WORKSPACE_MAX_ENTRIES
  ) {
    return invalidWorkspaceStatus();
  }

  const activeWorkspaceId =
    value.activeWorkspaceId === null
      ? null
      : readWorkspaceId(value.activeWorkspaceId);
  const seenIds = new Set<string>();
  const workspaces = Array.from(value.workspaces, (entry) => {
    if (
      !isRecord(entry) ||
      !hasExactKeys(entry, [
        'availability',
        'isActive',
        'workspaceId',
        'workspaceLabel',
      ]) ||
      !isAvailability(entry.availability) ||
      typeof entry.isActive !== 'boolean'
    ) {
      return invalidWorkspaceStatus();
    }
    const workspaceId = readWorkspaceId(entry.workspaceId);
    if (seenIds.has(workspaceId)) return invalidWorkspaceStatus();
    seenIds.add(workspaceId);
    return Object.freeze({
      availability: entry.availability,
      isActive: entry.isActive,
      workspaceId,
      workspaceLabel: readWorkspaceLabel(entry.workspaceLabel),
    });
  });
  const activeEntries = workspaces.filter((entry) => entry.isActive);
  const duplicateWorkspaceLabelIds = Object.hasOwn(value, 'duplicateWorkspaceLabelIds')
    ? readDuplicateWorkspaceLabelIds(value.duplicateWorkspaceLabelIds, seenIds)
    : undefined;
  if (
    (activeWorkspaceId === null && activeEntries.length !== 0) ||
    (activeWorkspaceId !== null &&
      (activeEntries.length !== 1 ||
        activeEntries[0]?.workspaceId !== activeWorkspaceId ||
        activeEntries[0]?.availability !== 'ready'))
  ) {
    return invalidWorkspaceStatus();
  }

  const result = Object.freeze({
    activeWorkspaceId,
    formatVersion: 1,
    operationState: value.operationState,
    workspaces: Object.freeze(workspaces),
    ...(duplicateWorkspaceLabelIds === undefined
      ? {}
      : { duplicateWorkspaceLabelIds }),
  });
  if (encodedByteLength(result) > WORKSPACE_STATUS_MAX_BYTES) {
    return invalidWorkspaceStatus();
  }
  return result;
}

function readDuplicateWorkspaceLabelIds(
  value: unknown,
  workspaceIds: ReadonlySet<string>,
): readonly string[] {
  if (
    !Array.isArray(value) ||
    value.length < 2 ||
    value.length > WORKSPACE_MAX_ENTRIES
  ) return invalidWorkspaceStatus();
  const seen = new Set<string>();
  return Object.freeze(Array.from(value, (item) => {
    const id = readWorkspaceId(item);
    if (!workspaceIds.has(id) || seen.has(id)) return invalidWorkspaceStatus();
    seen.add(id);
    return id;
  }));
}

export function isWorkspaceLabelExistsError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const code = 'WORKSPACE_MANAGEMENT_LABEL_EXISTS';
  if (error.message === code) return true;
  return ['create-empty', 'import-backup-as-new', 'rename'].some(
    (operation) => error.message ===
      `Error invoking remote method 'eky:workspace-management:v1:${operation}': Error: ${code}`,
  );
}

function readOperationResult<const Status extends string>(
  value: unknown,
  allowedStatuses: readonly Status[],
  operation: string,
): Status {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ['formatVersion', 'status']) ||
    value.formatVersion !== 1 ||
    typeof value.status !== 'string' ||
    !allowedStatuses.includes(value.status as Status)
  ) {
    throw new Error(`Invalid workspace ${operation} result.`);
  }
  return value.status as Status;
}

function readWorkspaceId(value: unknown): string {
  if (typeof value !== 'string' || !workspaceIdPattern.test(value)) {
    throw new Error('Invalid workspace identifier.');
  }
  return value;
}

function readWorkspaceLabel(value: unknown): string {
  if (
    typeof value !== 'string' ||
    value !== value.trim() ||
    value.length === 0 ||
    [...value].length > WORKSPACE_LABEL_MAX_CODE_POINTS ||
    forbiddenWorkspaceLabelCodePoint.test(value) ||
    containsUnpairedSurrogate(value)
  ) {
    throw new Error('Invalid workspace label.');
  }
  return value;
}

function containsUnpairedSurrogate(value: string): boolean {
  for (let offset = 0; offset < value.length; offset += 1) {
    const codeUnit = value.charCodeAt(offset);
    if (codeUnit >= 0xd800 && codeUnit <= 0xdbff) {
      const nextCodeUnit = value.charCodeAt(offset + 1);
      if (!(nextCodeUnit >= 0xdc00 && nextCodeUnit <= 0xdfff)) return true;
      offset += 1;
    } else if (codeUnit >= 0xdc00 && codeUnit <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function encodedByteLength(value: unknown): number {
  try {
    return new TextEncoder().encode(JSON.stringify(value)).byteLength;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

function isOperationState(
  value: unknown,
): value is WorkspaceManagementOperationState {
  return value === 'idle' || value === 'busy' || value === 'recoveryRequired';
}

function isAvailability(
  value: unknown,
): value is WorkspaceManagementAvailability {
  return value === 'ready' || value === 'recoveryRequired';
}

function hasExactKeys(
  value: Record<string, unknown>,
  expectedKeys: readonly string[],
): boolean {
  const ownKeys = Reflect.ownKeys(value);
  if (
    ownKeys.length !== expectedKeys.length ||
    ownKeys.some(
      (key) => typeof key !== 'string' || !expectedKeys.includes(key),
    )
  ) {
    return false;
  }
  return ownKeys.every((key) => {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return descriptor !== undefined && 'value' in descriptor;
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value) as unknown;
  return prototype === Object.prototype || prototype === null;
}

function invalidWorkspaceStatus(): never {
  throw new Error('Invalid workspace management status.');
}
