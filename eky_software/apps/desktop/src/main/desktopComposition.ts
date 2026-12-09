import { showOfficeDeviceFingerprint } from './showOfficeDeviceFingerprint.js';
import { readInstalledOfficeDevice } from './installedOfficeDevice.js';
import { randomUUID } from 'node:crypto';
import { emitDesktopStartupObservation } from './desktopStartupObservation.js';
import { bindWorkspaceDeletionContinuation, createWorkspaceDeletionResultRuntime,
  type WorkspaceDeletionMainCommand } from './workspaceDeletionContinuation.js';
import { createWorkspaceDeletionMarkerBoundary } from './workspaceDeletionMarkerBoundary.js';
import { createWorkspaceDeletionCommand } from '../workspaces/deletion/workspaceDeletionCommand.js';
import { recoverDesktopWorkspaceDeletion } from './recoverDesktopWorkspaceDeletion.js';
import { writePackagedDiagnosticFixture } from './packagedDiagnosticFixture.js';
import type { StartupExceptionStage } from './startupExceptionEvidence.js';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as waitForReservationRelease } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';

import {
  BrowserWindow,
  dialog,
  ipcMain,
  MessageChannelMain,
  net,
  safeStorage,
  session,
  shell,
  type MessageBoxOptions,
  type MessageBoxReturnValue,
  type OpenDialogOptions,
  type OpenDialogReturnValue,
  type SaveDialogOptions,
  type SaveDialogReturnValue,
} from 'electron';

import {
  createOperationalLogFolderCapability,
  type OperationalLogFolderCapability,
} from '../diagnostics/operationalLogFolderCapability.js';
import {
  createSupportBundleCapability,
  type SupportBundleCapability,
} from '../supportBundle/supportBundleCapability.js';
import { removeExpiredSupportBundleTemporaryFiles } from '../supportBundle/supportBundleFileStore.js';
import type { DesktopSupportFailureEvent, SupportBundleDesktopAvailability, SupportBundleDesktopObservation } from '../supportBundle/supportBundleDesktopData.js';
import type { WorkspaceManagementOperationIdentity } from '../workspaces/management/workspaceManagementTypes.js';
import {
  createInvoicePdfPreviewWindowController,
  type InvoicePdfPreviewWindowController,
} from '../pdf/invoicePdfPreviewWindow.js';
import {
  DesktopBackendStartupStoppedError,
  startDesktopBackend,
  type DesktopBackendHandle,
  type DesktopBackendStartupControl,
  type StartDesktopBackendOptions,
} from '../runtime/backendProcess.js';
import { DesktopBackendStartupError } from '../runtime/backendStartupFailure.js';
import {
  acquireWorkspaceProcessReservation,
  readWorkspaceProcessReservationIdentity,
  WorkspaceProcessReservationError,
  type WorkspaceProcessReservation,
  type WorkspaceProcessReservationPreparation,
  type WorkspaceProcessReservationTransfer,
} from '../runtime/workspaceProcessReservation.js';
import { parseWorkspaceProcessReservationDescriptor } from '../runtime/workspaceProcessReservationDescriptor.js';
import { createDesktopRuntimeSession } from '../runtime/runtimeSession.js';
import { createDesktopProfilePaths } from '../runtime/desktopProfilePaths.js';
import { captureOwnedLocalDatabaseRecoverySelection } from '../runtime/ownedLocalDatabaseRecovery.js';
import { createDesktopOperationalEvent } from '../observability/createDesktopOperationalEvent.js';
import type { DesktopOperationalIdentity } from '../observability/desktopOperationalEvent.js';
import type { DesktopOperationalLogger } from '../observability/desktopOperationalLogger.js';
import { maintainDesktopIncidentIndex } from '../observability/infrastructure/desktopIncidentIndexRetention.js';
import { maintainDesktopOperationalLogs } from '../observability/infrastructure/desktopOperationalLogRetention.js';
import { DesktopIncidentIndexingOperationalLogger } from '../observability/infrastructure/jsonLineDesktopIncidentIndex.js';
import { JsonLineDesktopOperationalLogger } from '../observability/infrastructure/jsonLineDesktopOperationalLogger.js';
import { IncidentIndexDesktopLogFailureSink } from '../observability/infrastructure/incidentIndexDesktopLogFailureSink.js';
import { createOperationalLogFailureCapability } from '../diagnostics/operationalLogFailureCapability.js';
import { createMainSecretBrokerTransport } from '../secrets/electronSecretBrokerTransport.js';
import { startSecretBrokerMain } from '../secrets/secretBrokerMain.js';
import { SafeStorageStringProtector } from '../secrets/safeStorageStringProtector.js';
import { createInvoicePdfArchiveRuntimePaths } from '../invoicePdfArchive/invoicePdfArchivePaths.js';
import { InvoicePdfArchiveConfigStore } from '../invoicePdfArchive/invoicePdfArchiveConfig.js';
import { InvoicePdfArchiveJournalStore } from '../invoicePdfArchive/invoicePdfArchiveJournal.js';
import { InvoicePdfArchiveService } from '../invoicePdfArchive/invoicePdfArchiveService.js';
import { InvoicePdfArchiveError } from '../invoicePdfArchive/invoicePdfArchiveTypes.js';
import { createWorkspaceInvoicePdfArchiveDirectoryResolver } from '../invoicePdfArchive/workspaceInvoicePdfArchiveDirectory.js';
import { createInvoicePdfArchiveBackendLoader } from '../invoicePdfArchive/invoicePdfArchiveBackendLoader.js';
import { createInvoicePdfArchiveBrokerTransport } from '../invoicePdfArchive/electronInvoicePdfArchiveBrokerTransport.js';
import { startInvoicePdfArchiveBrokerMain } from '../invoicePdfArchive/invoicePdfArchiveBrokerMain.js';
import {
  createInvoicePdfArchiveCapability,
  type InvoicePdfArchiveCapability,
} from '../invoicePdfArchive/invoicePdfArchiveCapability.js';
import { registerElectronPermissionPolicy } from '../security/electronPermissionPolicy.js';
import {
  createApplicationWindow,
  loadApplicationWindow,
} from './applicationWindow.js';
import { registerApplicationProtocol } from './applicationProtocol.js';
import { createWorkReportDesktopOAuthAction } from './workReportDesktopOAuthSetup.js';
import { createWorkReportViewContext } from './workReportViewContext.js';
import type { createWorkReportGoogleSignIn } from './workReportGoogleSignIn.js';
import type { WorkReportPilotOfficeProfile } from './workReportPilotOfficeAccess.js';
import { createWorkReportRuntimeOfficeAccess } from './workReportRuntimeOfficeAccess.js';
import { createWorkReportOwnerSetup, type WorkReportOwnerSetupPort, type WorkReportOwnerSetupResult } from './workReportOwnerSetup.js';
import type { ReadyWorkReportWorkspaceRuntime } from './workReportWorkspaceBinding.js';
import { createWorkReportWorkspaceBindingStore } from './workReportWorkspaceBindingStore.js';
import { createWorkReportWorkspaceFetchGrantStore } from './workReportWorkspaceFetchGrantStore.js';
import { createWorkReportPdfPreview } from '../pdf/workReportPdfPreview.js';
import { publishWorkReportPdfWithHelper } from '../pdf/workReportPdfExportProcess.js';
import { routeWorkReportWindowClose, type DesktopQuitLifecycle } from './desktopBeforeQuit.js';
import { recoverDesktopSelectorReturn } from './recoverDesktopSelectorReturn.js';
import { BackendRequestQuiescence } from './backendRequestQuiescence.js';
import { createSecretSafeMigrationGate } from './secretSafeMigrationGate.js';
import { readSafeStartupFailureCode } from './earlyStartup.js';
import { createBackendRequestHeaders } from './protocolPolicy.js';
import { assertW6b2PackagedUpdateWriteState } from './w6b2PackagedUpdateWriteProbe.js';
import { assertDifferentRuntimeSessionRejected } from './runtimeSessionAcceptanceValidation.js';
import {
  createInvoiceDeliveryConfirmation,
  type InvoiceDeliveryDialogAdapter,
} from './invoiceDeliveryConfirmation.js';
import {
  assertPackagedSelectorSmokeConfiguration,
  createPackagedSmokeSecretFileStore,
  packagedSelectorVerificationPhase,
  reportPackagedSmokeBackend,
  resolvePackagedSmokeSupportBundlePath,
  runPackagedSelectorSmoke,
  runPackagedSmokeCheck,
  writePackagedSmokeResult,
  type PackagedSmokeConfiguration,
  type PackagedSmokeStage,
} from './packagedSmoke.js';
import {
  resolveW6b2PackagedRollbackProgressPath,
  type W6b2PackagedProofConfiguration,
  type W6b2PackagedProofResult,
} from './w6b2PackagedProof.js';
import {
  createW6b2PackagedFaultInjection,
  createW6b2PackagedHandoffProfileProtection,
} from './w6b2PackagedFaultInjection.js';
import { runW6b2PackagedFaultProofController } from './w6b2PackagedFaultProofController.js';
import { runW6b2PackagedProofController } from './w6b2PackagedProofController.js';
import { runW6b2PackagedSessionProbe } from './w6b2PackagedSessionProbe.js';
import {
  reportDesktopStarted,
  runPackagedDesktopStartupProof,
} from './desktopStartupCompletion.js';
import { restoreWindowInputFocus } from './windowInputFocus.js';
import { resolveDesktopWorkspaceStartup } from './resolveDesktopWorkspaceStartup.js';
import { needsAcceptedWorkspaceRegistryPromotion, promoteAcceptedWorkspaceRegistry } from './desktopAcceptedWorkspaceRegistry.js';
import { startDesktopSelectorComposition } from './desktopSelectorComposition.js';
import { createDesktopWorkspaceRecoverySelection } from './desktopWorkspaceRecoverySelection.js';
import { selectDesktopWorkspaceRecoveryChoice } from './desktopWorkspaceRecoveryChoice.js';
import type { DesktopBuildInfo } from '../release/desktopBuildInfo.js';
import type { DesktopReleaseInfo } from '../release/desktopReleaseInfo.js';
import { createProfileSnapshotBrokerTransport } from '../profileBackup/electronProfileSnapshotBrokerTransport.js';
import type { BackupPasswordWindowController } from '../profileBackup/passwordWindow/backupPasswordWindow.js';
import type { ProfileBackupCapability } from '../profileBackup/profileBackupCapability.js';
import { createProfileBackupComposition } from '../profileBackup/profileBackupComposition.js';
import { createProfileInspectionDeployment } from '../profileBackup/createProfileInspectionDeployment.js';
import { ProfileSnapshotInspectionClient } from '../profileBackup/profileSnapshotInspectionClient.js';
import { captureOwnedProfileInspectionTarget, type OwnedProfileInspectionTarget } from '../profileBackup/runOwnedProfileInspection.js';
import { sameCrashSafeFileSlotIdentity } from '../workspaces/persistence/crashSafeFileSlot.js';
import type { ReadOnlyJournalSlots } from '../workspaces/persistence/readOnlyJournalSlots.js';
import type { LocalWorkspaceRegistry } from '../workspaces/registry/workspaceRegistryTypes.js';
import { withProfileRestoreTerminalAuthority } from '../profileBackup/restore/withProfileRestoreTerminalAuthority.js';
import type { ProfileRestoreTerminalAcceptance, ProfileRestoreRollbackAcceptance,
  ProfileRestoreRolledBackCleanup, ProfileRestoreValidatedRollback } from '../profileBackup/restore/profileRestoreStartupRecovery.js';
import {
  ProfileSnapshotBrokerClient,
  ProfileSnapshotBrokerError,
} from '../profileBackup/profileSnapshotBrokerClient.js';
import { createProfileSnapshotRuntimePaths } from '../profileBackup/profileSnapshotRuntimePaths.js';
import { RecoveryPointCleanShutdownMarker } from '../profileBackup/recoveryPoint/recoveryPointCleanShutdownMarker.js';
import { RecoveryPointKeyProtector } from '../profileBackup/recoveryPoint/recoveryPointKeyProtector.js';
import { RecoveryPointRotationService } from '../profileBackup/recoveryPoint/recoveryPointRotationService.js';
import { RecoveryPointScheduler } from '../profileBackup/recoveryPoint/recoveryPointScheduler.js';
import { RecoveryPointService } from '../profileBackup/recoveryPoint/recoveryPointService.js';
import { RecoveryPointStore } from '../profileBackup/recoveryPoint/recoveryPointStore.js';
import { ProfileRestoreActivationJournalStore } from '../profileBackup/restore/profileRestoreActivationJournalStore.js';
import { ProfileRestoreActivationService } from '../profileBackup/restore/profileRestoreActivationService.js';
import { ProfileRestoreActivationTransaction } from '../profileBackup/restore/profileRestoreActivationTransaction.js';
import { assertProfileRestoreActivationJournalMatches, captureProfileRestoreActivationJournal, profileRestoreForwardActivationPhases } from '../profileBackup/restore/profileRestoreActivationJournal.js';
import { prepareProfileRestoreColdForwardRecovery, type ProfileRestoreColdOperationSelection } from '../profileBackup/restore/prepareProfileRestoreColdForwardRecovery.js';
import { profileInspectionWorkMilliseconds } from '../runtime/profileInspectionMessages.js';
import { prepareDesktopWorkspaceRestoreSelection } from './prepareDesktopWorkspaceRestoreSelection.js';
import { prepareProfileRestoreColdRollbackRecovery, withProfileRestoreColdRollbackAuthority } from '../profileBackup/restore/prepareProfileRestoreColdRollbackRecovery.js';
import { createProfileRestoreOriginalContentAdmission } from '../profileBackup/restore/createProfileRestoreOriginalContentAdmission.js';
import { createProfileRestoreColdContentAdmission } from '../profileBackup/restore/createProfileRestoreColdContentAdmission.js';
import { RecoveryPointRestoreStagingService } from '../profileBackup/restore/recoveryPointRestoreStagingService.js';
import { ProfileRestoreStartupRecovery } from '../profileBackup/restore/profileRestoreStartupRecovery.js';
import { createProfileRecoveryOperationalObserver } from '../profileBackup/profileRecoveryOperationalObserver.js';
import {
  runPackagedEmptyArtifactSnapshotSmoke,
  runPackagedProfileBackupAfterRestore,
  runPackagedProfileBackupBeforeRestore,
  verifyPackagedRestoredDatabaseBeforeBackend,
} from '../profileBackup/packagedProfileBackupSmoke.js';
import {
  runPackagedLegacyProfileBeforeRestore,
  verifyPackagedLegacyInvoice,
} from '../profileBackup/packagedLegacyProfileSmoke.js';
import {
  createLocalUpdateFoundationComposition,
  createLocalUpdatePackageCacheComposition,
} from '../update/localUpdateFoundationComposition.js';
import type { LocalUpdateSelectionCapability } from '../update/localUpdateSelectionCapability.js';
import { createLocalUpdateRuntimePaths } from '../update/localUpdateRuntimePaths.js';
import { DirectSetupMigrationRecoveryStore, maximumDirectSetupMigrationRecoveryBytes } from '../update/directSetupMigrationRecoveryStore.js';
import { parseDirectSetupMigrationRecovery } from '../update/directSetupMigrationRecovery.js';
import { migrateLegacyLocalUpdateState, prepareSelectorLocalUpdateState } from '../update/migrateLegacyLocalUpdateState.js';
import { AcceptedBuildMetadataStore } from '../update/acceptedBuildMetadataStore.js';
import { prepareDeferredBusinessLocalUpdateState, type PreparedDeferredBusinessLocalUpdate } from '../update/deferredBusinessLocalUpdateState.js';
import { createDesktopDeferredBusinessStartup, type DesktopSelectorTerminalRequest, type DesktopSelectorRuntimeTerminalProof } from './desktopDeferredBusinessStartup.js';
import { prepareDesktopAcceptedSelectorStartup } from './desktopAcceptedSelectorStartup.js';
import { readAcceptedApplicationBuild } from '../update/acceptedBuildMetadata.js';
import {
  classifyPreWorkspaceBuildAdmission,
  PreWorkspaceBuildAdmissionError,
  requirePreWorkspaceBuildAdmission,
} from '../update/preWorkspaceBuildAdmission.js';
import { readEncryptedSecretStorageIdentity } from '../update/encryptedSecretStorageIdentity.js';
import { FirstStartUpdateCoordinator } from '../update/firstStartUpdateCoordinator.js';
import { createProfileProtectionComposition } from '../update/profileProtectionComposition.js';
import { validateUpdateActiveProfile } from '../update/validateUpdateActiveProfile.js';
import { maximumUpdateJournalBytes, UpdateJournalStore } from '../update/updateJournalStore.js';
import { parseUpdateJournal } from '../update/updateJournal.js';
import { readUpdateProtectedRecoveryPointReferences } from '../update/updateRecoveryPointProtection.js';
import { createUpdateOperationalObserver } from '../update/updateOperationalObserver.js';
import { LocalUpdateHandoffCoordinator } from '../update/localUpdateHandoffCoordinator.js';
import { confirmLocalUpdateWithNativeDialog } from '../update/localUpdateConfirmation.js';
import { UpdateBusinessRollbackCoordinator, prepareUpdateBusinessRollbackStartupAdmission,
  type UpdateBusinessRollbackStartupAdmission } from '../update/updateBusinessRollbackCoordinator.js';
import { UpdateBinaryRollbackCoordinator } from '../update/updateBinaryRollbackCoordinator.js';
import {
  resolveStartupRecoveryAuthority,
  StartupRecoveryAuthorityConflictError,
} from '../update/startupRecoveryAuthority.js';
import { launchWindowsInstallerForUpdate } from '../update/windowsInstallerHandoff.js';
import { prepareW6b2PackagedInstallerLog } from './w6b2PackagedInstallerLog.js';
import { launchWindowsInstallerRollback } from '../update/windowsInstallerRollbackHandoff.js';
import { createUpdateRecoveryComposition } from '../update/recoveryWindow/updateRecoveryComposition.js';
import {
  resolveActiveWorkspaceStartup,
  type ActiveWorkspaceStartupSelection,
} from '../workspaces/runtime/resolveActiveWorkspaceStartup.js';
import { WorkspaceSwitchError } from '../workspaces/switch/workspaceSwitchError.js';
import { WorkspaceLegacyAdoptionError } from '../workspaces/adoption/workspaceLegacyAdoptionError.js';
import type { WorkspaceLegacyAdoptionPreparationAuthority } from '../workspaces/adoption/workspaceLegacyAdoptionPhaseAuthority.js';
import type { WorkspaceSelectorSwitchStartupAuthority } from '../workspaces/switch/workspaceSelectorSwitchStartup.js';
import { createWorkspaceSwitchJournalPaths, WorkspaceSwitchJournalStore } from '../workspaces/switch/workspaceSwitchJournal.js';
import { InMemoryWorkspaceMaintenanceLease } from '../workspaces/maintenance/workspaceMaintenanceLease.js';
import { validateOwnedActiveProfile, type OwnedActiveProfileValidation,
  type OwnedActiveProfileContinuation } from '../profileBackup/validateOwnedActiveProfile.js';
import { deriveWorkspaceBackupReplacementRuntimePaths } from '../workspaces/replacement/workspaceBackupReplacementPaths.js';
import { createWorkspaceBackupReplacementStartupRecovery } from '../workspaces/replacement/workspaceBackupReplacementStartupRecovery.js';
import { createWorkspaceManagementComposition, recoverWorkspaceManagementBeforeRuntime } from '../workspaces/management/workspaceManagementComposition.js';
import { createWorkspaceBackupOperationalObserver } from '../workspaces/management/workspaceBackupOperationalObserver.js';
import { createWorkspaceDeletionConfirmations } from '../workspaces/management/createWorkspaceDeletionConfirmations.js';
import type { WorkspaceDeletionPreparationOptions } from '../workspaces/management/workspaceDeletionPreparation.js';
import { WorkspaceManagementRecoveryRequiredError } from '../workspaces/management/workspaceManagementOperationGuard.js';
import { assertNoSelectorWorkspaceRecoveryFromRoot, hasWorkspaceRegistryPromotionRecoveryFromRoot, readColdWorkspaceRecoveryAdmissionFromRoot,
  assertColdImportRecoveryConflictsFromRoot } from '../workspaces/runtime/workspaceColdRecoveryAdmissionComposition.js';
import type { WorkspaceColdRecoveryAdmission } from '../workspaces/runtime/workspaceColdRecoveryAdmission.js';
import { WorkspaceRegistryStore } from '../workspaces/registry/workspaceRegistryStore.js';
import { createWorkspaceRegistryPaths, WORKSPACE_REGISTRY_FILE_NAME } from '../workspaces/registry/workspaceRegistryPaths.js';
import { deriveWorkspaceRoot } from '../workspaces/registry/deriveWorkspaceRoot.js';
import { createWorkspaceLegacyAdoptionJournalPaths } from '../workspaces/adoption/workspaceLegacyAdoptionJournal.js';
import { hasAnyJournalSlot, hasReadOnlyJournalSideSlots, readOnlyJournalSlots } from '../workspaces/persistence/readOnlyJournalSlots.js';
import { createReadOnlyJournalSlotPaths } from '../workspaces/management/mainOwnedWorkspaceManagementOperationGuard.js';
import {
  createWorkspaceManagementCapability,
  type WorkspaceManagementCapability,
} from '../workspaces/management/workspaceManagementCapability.js';
import { confirmActiveWorkspaceReplacement } from '../workspaces/management/workspaceReplacementConfirmation.js';
import { DeferredWorkspaceRuntimeRelaunch } from '../workspaces/runtime/deferredWorkspaceRuntimeRelaunch.js';
import {
  MainOwnedActiveWorkspaceLifecycle,
  WorkspaceRuntimeStopError,
} from '../workspaces/runtime/mainOwnedActiveWorkspaceLifecycle.js';
import { createWorkspaceFirstStartMigrationComposition } from '../workspaces/update/workspaceFirstStartMigrationComposition.js';
import { WorkspaceFirstStartMigrationOrchestratorError } from '../workspaces/update/workspaceFirstStartMigrationOrchestratorError.js';
import { createWorkspaceFirstStartMigrationJournalPaths } from '../workspaces/update/workspaceFirstStartMigrationJournalPaths.js';
import { validateWorkspaceFirstStartMigrationJournal, WORKSPACE_FIRST_START_MIGRATION_JOURNAL_MAX_BYTES } from '../workspaces/update/workspaceFirstStartMigrationJournalCodec.js';
import type { WorkspaceFirstStartMigrationOrchestration } from '../workspaces/update/workspaceFirstStartMigrationOrchestratorTypes.js';
import { createWorkspaceActivationMigrationComposition } from '../workspaces/update/workspaceActivationMigrationComposition.js';
import type { WorkspaceActivationMigrationRecoveryReceipt } from '../workspaces/update/workspaceActivationMigrationCoordinator.js';
import type { WorkspaceCandidateReservationOwner } from '../workspaces/runtime/electronWorkspaceCandidateRuntimeFactory.js';

export interface DesktopLifecycleHandle extends DesktopQuitLifecycle {
  applicationWindow: BrowserWindow;
  captureWorkReportWorkspaceBinding?: ReturnType<typeof createWorkReportWorkspaceBindingStore>['capture'];
  workReportWorkspaceFetchGrant?: ReturnType<typeof createWorkReportWorkspaceFetchGrantStore>;
  readWorkReportOwnerOfficeSession?: ReturnType<typeof createWorkReportRuntimeOfficeAccess>['readOfficeSession'];
  openWorkReportOwnerSetup?(): Promise<WorkReportOwnerSetupResult>;
  focusApplicationWindow(): void;
  isInstallerHandoffPending(): boolean;
  deferQuitForInstallerHandoff(): boolean;
  shutdown(): Promise<void>;
}

// Main-only reporting data, never workspace mutation or startup authority.
export interface DesktopWorkspaceStartupSupportReceipt {
  readonly operationalIdentity: Readonly<DesktopOperationalIdentity>;
  readonly operationalLogger: DesktopOperationalLogger;
  readonly observation: SupportBundleDesktopObservation;
  readonly backendState: SupportBundleDesktopAvailability['backend'];
}

export interface DesktopCompositionDependencies {
  selectWorkspaceRecoveryChoice?: typeof selectDesktopWorkspaceRecoveryChoice;
  createWorkspaceManagementCapability: typeof createWorkspaceManagementCapability;
  createRuntimeSession(): string;
  openPath(path: string): Promise<string>;
  showErrorBox(title: string, message: string): void;
  showMessageBox(
    owner: BrowserWindow | undefined,
    options: MessageBoxOptions,
  ): Promise<MessageBoxReturnValue>;
  showOpenDialog(
    owner: BrowserWindow,
    options: OpenDialogOptions,
  ): Promise<OpenDialogReturnValue>;
  showSaveDialog(
    owner: BrowserWindow,
    options: SaveDialogOptions,
  ): Promise<SaveDialogReturnValue>;
  startBackend(
    options: StartDesktopBackendOptions,
  ): Promise<DesktopBackendHandle>;
  resolveActiveWorkspace: Parameters<typeof resolveDesktopWorkspaceStartup>[0]['resolveActiveWorkspace'];
}

export interface StartDesktopCompositionOptions {
  readonly workReportDesktopOAuthClientId?: string;
  readonly workReportOwnerSetup?: WorkReportOwnerSetupPort;
  readonly workReportPilotOfficeProfile?: WorkReportPilotOfficeProfile;
  readonly workReportOfficeSignIn?: ReturnType<typeof createWorkReportGoogleSignIn>;
  readonly workReportPdfExport?: Readonly<{
    executable: string;
    installationRoot: string;
    applicationRoot?: string;
    observeProtectedRoots?: (roots: readonly string[]) => void;
  }>;
  readonly observeStartupStage?: import('./desktopStartupObservation.js').DesktopStartupObserver;
  readonly observeRecoveryPointStartup?: import('../profileBackup/recoveryPoint/recoveryPointStartupObservation.js').RecoveryPointStartupObserver;
  readonly observeWorkspaceDeletionPhase?: import('./desktopSelectorComposition.js').WorkspaceDeletionPhaseObserver;
  readonly observeWorkspaceDeletionDetail?: import('./desktopSelectorComposition.js').WorkspaceDeletionPhaseObserver;
  readonly observeWorkspaceDeletionSlotIo?: import('../workspaces/persistence/crashSafeFileSlot.js').SlotIoObserver;
  readonly recoveryStartup?: import('./desktopRecoveryStartup.js').DesktopRecoveryStartupPort;
  assertSingleInstanceOwnership(): void;
  appVersion: string;
  applicationPath: string;
  buildInfo: Readonly<DesktopBuildInfo>;
  observeWorkspaceStartupFailure?(receipt: Readonly<DesktopWorkspaceStartupSupportReceipt>): void;
  releaseInfo: Readonly<DesktopReleaseInfo> | undefined;
  dependencies?: Partial<DesktopCompositionDependencies>;
  quitApplication(): void;
  requestWindowQuit?(): void;
  relaunchApplication(): void;
  resourcesPath: string;
  runtimeInstanceId: string;
  reportSmokeStage(stage: PackagedSmokeStage): Promise<void>;
  smokeConfiguration: PackagedSmokeConfiguration;
  userDataPath: string;
  observeStartupException?(error: unknown, stage: StartupExceptionStage, secrets?: readonly string[]): void;
  // W7.4 supplies the journal consumer before any delete IPC is registered.
  workspaceDeletionPublisher?: WorkspaceDeletionPreparationOptions['publish'];
  workspaceDeletionCommand?: WorkspaceDeletionMainCommand;
  w6b2PackagedProof?: Readonly<{
    configuration: Readonly<W6b2PackagedProofConfiguration>;
    interruptProcess(
      configuration: Extract<
        W6b2PackagedProofConfiguration,
        { readonly controlFormatVersion: 2 }
      >,
    ): Promise<never>;
    isQuitRequested(): boolean;
    isRelaunchRequested(): boolean;
    reportResult(result: W6b2PackagedProofResult): Promise<void>;
  }>;
}

const defaultDesktopCompositionDependencies: DesktopCompositionDependencies = {
  createWorkspaceManagementCapability,
  selectWorkspaceRecoveryChoice: selectDesktopWorkspaceRecoveryChoice,
  createRuntimeSession: createDesktopRuntimeSession,
  openPath: (path) => shell.openPath(path),
  showErrorBox(title, message) {
    dialog.showErrorBox(title, message);
  },
  showMessageBox(owner, options) {
    return owner === undefined || owner.isDestroyed()
      ? dialog.showMessageBox(options)
      : dialog.showMessageBox(owner, options);
  },
  showOpenDialog: (owner, options) => dialog.showOpenDialog(owner, options),
  showSaveDialog: (owner, options) => dialog.showSaveDialog(owner, options),
  startBackend: startDesktopBackend,
  resolveActiveWorkspace: resolveActiveWorkspaceStartup,
};

const reservationReclaimPollMilliseconds = 10;

/** One installation owner; process senders retain their existing exit/deadline duties. */
export async function acquireDesktopWorkspaceReservation(options: {
  readonly userDataRoot: string;
  readonly expectedIdentity?: string;
  readonly assertSingleInstanceOwnership: () => void;
  readonly signal: AbortSignal;
}) {
  options.assertSingleInstanceOwnership();
  let held: WorkspaceProcessReservation | undefined =
    await acquireWorkspaceProcessReservation(options);
  const identity = held.identity;
  type TransferPhase = 'bound' | 'preparing' | 'released' | 'authorizing' | 'authorized' | 'granted' | 'reclaiming';
  let active: { phase: TransferPhase; pending: boolean } | undefined;
  let mainTenure = {};
  let invalid = false;
  let closing = false;
  let closeTask: Promise<void> | undefined;
  const fail = () => new WorkspaceProcessReservationError('lost');
  const invalidate = () => { invalid = true; };
  const assertMainInstance = () => {
    if (invalid || closing) throw fail();
    try { options.assertSingleInstanceOwnership(); }
    catch { invalidate(); throw fail(); }
  };
  let removeLossListener = () => {};
  const observeHeld = (reservation: WorkspaceProcessReservation) => {
    const lost = () => { if (held === reservation) invalidate(); };
    reservation.invalidated.addEventListener('abort', lost, { once: true });
    removeLossListener = () => reservation.invalidated.removeEventListener('abort', lost);
    if (reservation.invalidated.aborted) lost();
  };
  observeHeld(held);
  try {
    if (options.signal.aborted) throw new WorkspaceProcessReservationError('aborted');
    assertMainInstance();
  }
  catch (error) {
    removeLossListener();
    await held.release();
    throw error;
  }

  const assertMainOwned = async () => {
    assertMainInstance();
    const reservation = held;
    if (active !== undefined || reservation === undefined) throw fail();
    try { await reservation.assertOwned(); }
    catch { invalidate(); throw fail(); }
    assertMainInstance();
    if (active !== undefined || held !== reservation) throw fail();
  };

  return Object.freeze({
    assertMainOwned,
    captureMainOwnership() {
      const tenure = mainTenure, reservation = held;
      if (reservation === undefined) throw fail();
      const assertCaptured = () => {
        if (tenure !== mainTenure || held !== reservation || active !== undefined || invalid || closing) throw fail();
      };
      const assertCurrent = () => {
        assertCaptured();
        try { options.assertSingleInstanceOwnership(); }
        catch {
          assertCaptured();
          invalidate();
          throw fail();
        }
        assertCaptured();
      };
      assertCurrent();
      return Object.freeze({
        assertCurrent,
        async assertOwned() {
          assertCurrent();
          try { await reservation.assertOwned(); }
          catch {
            // A completed old check must not invalidate a successor tenure.
            assertCaptured();
            invalidate();
            throw fail();
          }
          assertCurrent();
        },
      });
    },
    // Repeatable installation lifetime check, not main ownership or a child grant.
    assertInstallationCurrent: assertMainInstance,
    assertMainCurrent() {
      assertMainInstance();
      if (active !== undefined || held === undefined) throw fail();
    },
    invalidate,
    bind(
      generationId: string,
      assertAuthority: () => void,
      prepareMainOwned?: WorkspaceProcessReservationPreparation,
    ): WorkspaceProcessReservationTransfer & { assertGrantedCurrent(): void } {
      assertMainInstance();
      if (active !== undefined || held === undefined) throw fail();
      const descriptor = parseWorkspaceProcessReservationDescriptor({
        generationId, identity, userDataRoot: options.userDataRoot,
      });
      if (descriptor === undefined) throw fail();
      assertAuthority();
      const transfer = { phase: 'bound' as TransferPhase, pending: false };
      mainTenure = {};
      active = transfer;
      let grantSignal: AbortSignal | undefined;
      const assertTransfer = () => {
        assertMainInstance();
        if (active !== transfer) throw fail();
      };
      const assertSignal = (signal: AbortSignal) => {
        assertTransfer();
        if (signal.aborted) throw new WorkspaceProcessReservationError('aborted');
      };
      const assertAuthorityCurrent = () => {
        assertTransfer();
        try { assertAuthority(); }
        catch { invalidate(); throw fail(); }
      };
      const assertIdentity = async () => {
        try {
          if (await readWorkspaceProcessReservationIdentity(options.userDataRoot) !== identity) throw fail();
        } catch { invalidate(); throw fail(); }
        assertTransfer();
      };
      return Object.freeze({
        descriptor,
        async prepare(signal: AbortSignal) {
          assertSignal(signal);
          if (transfer.phase !== 'bound' || held === undefined) { invalidate(); throw fail(); }
          const reservation = held;
          transfer.phase = 'preparing';
          transfer.pending = true;
          try {
            assertAuthorityCurrent();
            try { await reservation.assertOwned(); }
            catch { invalidate(); throw fail(); }
            assertSignal(signal);
            assertAuthorityCurrent();
            if (prepareMainOwned !== undefined) {
              let preparationActive = true;
              const assertPreparationActive = () => {
                if (!preparationActive || invalid || closing || active !== transfer ||
                    transfer.phase !== 'preparing' || !transfer.pending || held !== reservation) throw fail();
              };
              const assertPreparationCurrent = () => {
                // Reject an old callback before evaluating its expired authority.
                assertPreparationActive();
                assertSignal(signal);
                assertAuthorityCurrent();
                assertSignal(signal);
                assertPreparationActive();
              };
              const assertPreparationOwned = async () => {
                assertPreparationCurrent();
                try { await reservation.assertOwned(); }
                catch {
                  assertPreparationCurrent();
                  invalidate();
                  throw fail();
                }
                assertPreparationCurrent();
              };
              try { await prepareMainOwned(signal, assertPreparationCurrent, assertPreparationOwned); }
              finally { preparationActive = false; }
              assertSignal(signal);
              assertAuthorityCurrent();
              try { await reservation.assertOwned(); }
              catch { invalidate(); throw fail(); }
              assertSignal(signal);
              assertAuthorityCurrent();
            }
            removeLossListener();
            try { await reservation.release(); }
            catch { invalidate(); throw fail(); }
            held = undefined;
            assertTransfer();
            transfer.phase = 'released';
            assertSignal(signal);
            assertAuthorityCurrent();
          } finally { transfer.pending = false; }
        },
        async assertGrant(signal: AbortSignal) {
          assertSignal(signal);
          if (transfer.phase !== 'released') { invalidate(); throw fail(); }
          transfer.phase = 'authorizing';
          transfer.pending = true;
          try {
            assertAuthorityCurrent();
            await assertIdentity();
            assertSignal(signal);
            assertAuthorityCurrent();
            grantSignal = signal;
            transfer.phase = 'authorized';
          } finally { transfer.pending = false; }
        },
        assertCurrent() {
          assertTransfer();
          if (transfer.phase !== 'authorized' || grantSignal === undefined) { invalidate(); throw fail(); }
          assertSignal(grantSignal);
          assertAuthorityCurrent();
          transfer.phase = 'granted';
        },
        assertGrantedCurrent() {
          if (active !== transfer || transfer.phase !== 'granted' || grantSignal === undefined) throw fail();
          assertSignal(grantSignal);
          // Observe the captured authority without consuming a grant or invalidating
          // a successor if this old handle is checked after its lifetime.
          try { assertAuthority(); } catch { throw fail(); }
          assertSignal(grantSignal);
          if (transfer.phase !== 'granted') throw fail();
        },
        async reclaimAfterExit(signal: AbortSignal) {
          assertSignal(signal);
          if (transfer.pending || transfer.phase === 'reclaiming') { invalidate(); throw fail(); }
          transfer.phase = 'reclaiming';
          try {
            if (held === undefined) {
              let reclaimed: WorkspaceProcessReservation;
              // Native pipe release can lag the child's exit notification. Ownership
              // is still absent until a real acquisition within the caller's deadline.
              for (;;) {
                assertSignal(signal);
                try {
                  reclaimed = await acquireWorkspaceProcessReservation({
                    userDataRoot: options.userDataRoot, expectedIdentity: identity, signal,
                  });
                  break;
                } catch (error) {
                  if (!(error instanceof WorkspaceProcessReservationError)
                    || error.reason !== 'busy' || error.cleanupFailed) throw error;
                  await waitForReservationRelease(reservationReclaimPollMilliseconds, undefined, { signal });
                }
              }
              // A cancelled acquisition cannot publish ownership or touch a later owner.
              try { assertSignal(signal); }
              catch {
                await reclaimed.release();
                throw fail();
              }
              held = reclaimed;
              observeHeld(reclaimed);
            }
            await held.assertOwned();
            assertSignal(signal);
            active = undefined;
          } catch { invalidate(); throw fail(); }
        },
        invalidate() {
          if (active === transfer) invalidate();
        },
      });
    },
    close(): Promise<void> {
      if (closeTask !== undefined) return closeTask;
      if (active !== undefined || invalid || held === undefined) return Promise.reject(fail());
      closing = true;
      const reservation = held;
      removeLossListener();
      closeTask = Promise.resolve().then(() => reservation.release()).then(() => { held = undefined; });
      return closeTask;
    },
  });
}

type DesktopWorkspaceReservation = Awaited<ReturnType<typeof acquireDesktopWorkspaceReservation>>;

// Reporting is optional: an incomplete or unusual failure graph cannot revive build admission.
const startupReportingMaximumFailureNodes = 32;
function hasRejectedStartupBuild(failure: unknown): boolean {
  const pending: unknown[] = [failure], visited = new Set<unknown>();
  try {
    while (pending.length !== 0) {
      const error = pending.pop();
      if (!(error instanceof Error) || visited.has(error)) continue;
      if (visited.size === startupReportingMaximumFailureNodes) return true;
      visited.add(error);
      if (error instanceof PreWorkspaceBuildAdmissionError) return true;
      const cause = Object.getOwnPropertyDescriptor(error, 'cause');
      if (cause !== undefined) {
        if (!('value' in cause)) return true;
        pending.push(cause.value);
      }
      if (error instanceof AggregateError) {
        const contents = Object.getOwnPropertyDescriptor(error, 'errors');
        if (contents === undefined || !('value' in contents)) return true;
        const errors: unknown = contents.value;
        if (!Array.isArray(errors)) return true;
        const length = errors.length;
        if (!Number.isSafeInteger(length) || length > startupReportingMaximumFailureNodes) return true;
        for (let index = 0; index < length; index += 1) {
          const child = Object.getOwnPropertyDescriptor(errors, index);
          if (child === undefined || !('value' in child)) return true;
          pending.push(child.value);
        }
      }
    }
    return false;
  } catch { return true; }
}

export async function startDesktopComposition(
  options: StartDesktopCompositionOptions,
): Promise<DesktopLifecycleHandle | undefined> {
  const dependencies = {
    ...defaultDesktopCompositionDependencies,
    ...options.dependencies,
  };
  const smokeMode = options.smokeConfiguration.enabled;
  const selectorSmokeConfiguration = options.smokeConfiguration.phase === packagedSelectorVerificationPhase
    ? Object.freeze({ ...options.smokeConfiguration }) : undefined;
  const backendRoot = join(options.resourcesPath, 'backend');
  const installationRuntimeRoot = createDesktopProfilePaths(
    options.userDataPath,
  ).runtimeRoot;
  const operationalLogsRoot = join(installationRuntimeRoot, 'logs');
  const retention = maintainDesktopOperationalLogs({
    logsRoot: operationalLogsRoot,
  });
  maintainDesktopIncidentIndex({ logsRoot: operationalLogsRoot });
  const startupMonotonicMs = performance.now();
  const desktopAppVersion = options.appVersion;
  const desktopOperationalIdentity = {
    appVersion: desktopAppVersion,
    buildRevision: options.buildInfo.buildRevision,
    runtimeInstanceId: options.runtimeInstanceId,
  } as const;
  const selectorSmokeSystem = Object.freeze({ appVersion: desktopAppVersion, buildRevision: desktopOperationalIdentity.buildRevision,
    electronVersion: process.versions.electron, architecture: process.arch, platform: process.platform });
  const selectorStartupObserver = options.observeStartupException;
  const observeSelectorSmokeFailure: NonNullable<StartDesktopCompositionOptions['observeStartupException']> =
    (error, stage, secrets) => selectorStartupObserver?.(error, stage, secrets);
  const operationalLogFailureSink = new IncidentIndexDesktopLogFailureSink({
    logsRoot: operationalLogsRoot,
    operationalIdentity: desktopOperationalIdentity,
  });
  const desktopOperationalLogger = new DesktopIncidentIndexingOperationalLogger(
    new JsonLineDesktopOperationalLogger({ logsRoot: operationalLogsRoot,
      failureSink: operationalLogFailureSink }),
    operationalLogsRoot,
  );

  let startupSessionSecret: string | undefined;
  let reservation: DesktopWorkspaceReservation | undefined;
  let selectorOwnsReservation = false;
  let startupActive = true;
  const adoptionWork: { pending: boolean; uncertainty?: { reason: unknown } } = { pending: false };
  const deletionWork: { pending: boolean; uncertainty?: { reason: unknown } } = { pending: false };
  let workspaceStartupFailure: Readonly<{ cause: unknown; receipt: Readonly<DesktopWorkspaceStartupSupportReceipt> }> | undefined;
  const reportWorkspaceStage = async <T>(work: () => Promise<T>, admitted: () => boolean,
    readObservation: () => SupportBundleDesktopObservation = () => Object.freeze({ scope: 'currentOperation', status: 'unavailable' }),
  ): Promise<T> => {
    workspaceStartupFailure = undefined;
    try { return await work(); }
    catch (cause) {
      if (!smokeMode && options.w6b2PackagedProof === undefined && admitted() && !hasRejectedStartupBuild(cause)) {
        workspaceStartupFailure = Object.freeze({ cause, receipt: Object.freeze({
          operationalIdentity: Object.freeze({ ...desktopOperationalIdentity }), operationalLogger: desktopOperationalLogger,
          observation: readObservation(), backendState: 'exitUnconfirmed',
        }) });
      }
      throw cause;
    }
  };
  const assertStartupAuthority = () => {
    if (!startupActive) throw new WorkspaceProcessReservationError('lost');
    options.assertSingleInstanceOwnership();
    reservation?.assertInstallationCurrent();
  };
  // Quit stops forward startup, not an existing recovery owner's cleanup.
  const assertStartupAdmission = () => {
    assertStartupAuthority();
    if (options.recoveryStartup?.isClosing()) throw new Error('WORKSPACE_MANAGEMENT_RECOVERY_REQUIRED');
  };
  const relaunchApplication = () => {
    if (!options.recoveryStartup?.isClosing()) options.relaunchApplication();
  };
  const workspaceMaintenanceLease = new InMemoryWorkspaceMaintenanceLease();

  try {
    if (selectorSmokeConfiguration !== undefined) {
      assertPackagedSelectorSmokeConfiguration(selectorSmokeConfiguration, options.userDataPath);
    }
    await mkdir(options.userDataPath, { recursive: true });
    reservation = await acquireDesktopWorkspaceReservation({
      userDataRoot: options.userDataPath,
      assertSingleInstanceOwnership: options.assertSingleInstanceOwnership,
      signal: new AbortController().signal,
    });
    const workspaceReservation = reservation;
    const startupReservationOwner: WorkspaceCandidateReservationOwner = {
      assertMainOwned: workspaceReservation.assertMainOwned,
      bindCandidate: ({ generationId, prepareMainOwned }) => workspaceReservation.bind(
        generationId, assertStartupAuthority, prepareMainOwned,
      ),
    };
    await workspaceReservation.assertMainOwned();
    desktopOperationalLogger.write(
      createDesktopOperationalEvent(
        { eventName: 'desktop.starting' },
        desktopOperationalIdentity,
      ),
    );
    desktopOperationalLogger.write(
      createDesktopOperationalEvent(
        {
          deletedByteCount: retention.deletedByteCount,
          deletedFileCount: retention.deletedFileCount,
          eventName: 'operationalLog.retentionCompleted',
          ...(retention.oldestRemainingMonth === undefined
            ? {}
            : { oldestRemainingMonth: retention.oldestRemainingMonth }),
        },
        desktopOperationalIdentity,
      ),
    );
    let coldBuildAdmitted = false, coldObserving = false;
    let coldOperation: Readonly<WorkspaceManagementOperationIdentity> | undefined;
    let coldFirstError: DesktopSupportFailureEvent | null = null, coldCleanupError: DesktopSupportFailureEvent | null = null;
    const coldObserver = createWorkspaceBackupOperationalObserver({ operationalIdentity: desktopOperationalIdentity,
      operationalLogger: desktopOperationalLogger, observeProjectedEvent(event) {
        if (!coldObserving || coldOperation === undefined || event.eventName !== 'workspaceManagement.operationFailed' ||
            event.operationId !== 'workspace.deleteResume' || event.correlationId !== coldOperation.correlationId ||
            event.runtimeInstanceId !== desktopOperationalIdentity.runtimeInstanceId ||
            event.appVersion !== desktopOperationalIdentity.appVersion || event.buildRevision !== desktopOperationalIdentity.buildRevision) return;
        if (event.stage === 'deleteCleanup') {
          if (event.errorCode === 'WORKSPACE_DELETE_CLEANUP_FAILED') coldCleanupError ??= event;
        }
        else coldFirstError ??= event;
      } });
    await reportWorkspaceStage(() => recoverDesktopWorkspaceDeletion({ userDataRoot: options.userDataPath, buildInfo: options.buildInfo,
      releaseInfo: options.releaseInfo, maintenanceLease: workspaceMaintenanceLease,
      reservation: workspaceReservation, work: deletionWork, assertStartupCurrent: assertStartupAuthority,
      observeBuildAdmission(admission) {
        coldBuildAdmitted = admission === 'exactAcceptedBuild' || admission === 'authorizedNewerBuild';
      },
      observer: { record: coldObserver.record,
        operationStarted(operation) { coldOperation = operation; coldObserving = true; },
        operationSettled(operation) { if (operation === coldOperation) coldObserving = false; },
      } }), () => coldBuildAdmitted, () => Object.freeze(coldFirstError === null && coldCleanupError === null
        ? { scope: 'currentOperation', status: 'unavailable' }
        : { scope: 'currentOperation', status: 'available', firstError: coldFirstError, cleanupError: coldCleanupError }));
    // Deletion has settled, closed and released its lease. Re-read ordinary
    // admission instead of carrying any pre-deletion registry/build observation.
    const coldRecoveryAdmission = await readColdWorkspaceRecoveryAdmissionFromRoot(options.userDataPath);
    const installationStateInput = {
      installationRuntimeRoot,
      userDataPath: options.userDataPath,
      buildInfo: options.buildInfo,
      releaseInfo: options.releaseInfo,
      assertAuthority() {
        assertStartupAuthority();
        workspaceReservation.assertMainCurrent();
      },
      assertMainOwned: workspaceReservation.assertMainOwned,
      assertStartupCurrent: assertStartupAuthority,
    };
    let installationUpdateState = await createInstallationUpdateState({
      ...installationStateInput, coldRecoveryAdmission,
    });
    const createDeferredStartup = () => installationUpdateState.deferredBusiness === undefined ? undefined
      : createDesktopDeferredBusinessStartup({
        prepared: installationUpdateState.deferredBusiness,
        assertCurrent: assertStartupAuthority,
        inspectExternal: installationUpdateState.inspectDeferredExternal,
      });
    let deferredBusinessStartup = createDeferredStartup();
    const readBuildAdmission = async () => {
      if (installationUpdateState.acceptedSelectorStartup !== undefined) {
        await installationUpdateState.acceptedSelectorStartup.assertCurrent();
        return 'exactAcceptedBuild' as const;
      }
      if (deferredBusinessStartup !== undefined) {
        await deferredBusinessStartup.assertCurrent();
        if (options.releaseInfo === undefined) return 'development' as const;
        const result = classifyPreWorkspaceBuildAdmission({
          buildInfo: options.buildInfo, releaseInfo: options.releaseInfo,
          acceptedBuild: installationUpdateState.deferredBusiness!.metadata,
          directSetupRecovery: undefined, journal: undefined,
        });
        if (result.status === 'rejected') throw new PreWorkspaceBuildAdmissionError(result.reason);
        return result.admission;
      }
      return requirePreWorkspaceBuildAdmission({
        buildInfo: options.buildInfo, releaseInfo: options.releaseInfo,
        stores: { acceptedBuild: installationUpdateState.acceptedBuildMetadataStore,
          directSetupRecovery: installationUpdateState.directSetupMigrationRecoveryStore,
          journal: installationUpdateState.updateJournalStore },
      });
    };
    const rollbackStartupAdmission = options.releaseInfo === undefined || deferredBusinessStartup !== undefined ||
      installationUpdateState.acceptedSelectorStartup !== undefined ? undefined
      : await prepareUpdateBusinessRollbackStartupAdmission({
        journalStore: installationUpdateState.updateJournalStore,
        releaseInfo: options.releaseInfo,
        selectedJournal: await installationUpdateState.updateJournalStore.readForLiveOwner(),
        assertAuthority: assertStartupAuthority,
      });
    let preWorkspaceBuildAdmission = await readBuildAdmission();
    if (options.recoveryStartup !== undefined && !smokeMode && options.w6b2PackagedProof === undefined &&
        (preWorkspaceBuildAdmission === 'exactAcceptedBuild' || preWorkspaceBuildAdmission === 'authorizedNewerBuild')) {
      const startup = options.recoveryStartup;
      const mainOwnership = workspaceReservation.captureMainOwnership();
      const assertObservationCurrent = () => {
        assertStartupAuthority(); mainOwnership.assertCurrent();
        if (startup.isClosing()) throw new Error('WORKSPACE_MANAGEMENT_RECOVERY_REQUIRED');
      };
      const observation = createDesktopWorkspaceRecoverySelection({ root: options.userDataPath,
        buildInfo: options.buildInfo, releaseInfo: options.releaseInfo,
        authority: { assertCurrent: assertObservationCurrent,
          async assertOwned() { assertObservationCurrent(); await mainOwnership.assertOwned(); assertObservationCurrent(); },
        },
      });
      let recoveryLifecycle: DesktopLifecycleHandle | undefined;
      let closeRequested = false;
      await reportWorkspaceStage(async () => {
        const failures: unknown[] = [];
        try {
          startup.registerObservation(observation);
          const offer = await observation.discover();
          // A choice still requires the unchanged, current recovery offer.
          if (offer.mode === 'offered' && dependencies.selectWorkspaceRecoveryChoice !== undefined) {
            const assertRuntimeAbsent = () => {
              mainOwnership.assertCurrent();
              if (adoptionWork.pending || adoptionWork.uncertainty !== undefined ||
                  deletionWork.pending || deletionWork.uncertainty !== undefined) {
                throw new Error('WORKSPACE_MANAGEMENT_RECOVERY_REQUIRED');
              }
              mainOwnership.assertCurrent();
            };
            const runtimeAbsence = Object.freeze({
              assertCurrent: assertRuntimeAbsent,
              async assertOwned() { assertRuntimeAbsent(); await mainOwnership.assertOwned(); assertRuntimeAbsent(); },
            });
            await runtimeAbsence.assertOwned();
            assertObservationCurrent();
            const choice = await dependencies.selectWorkspaceRecoveryChoice({ selection: offer,
              ownership: runtimeAbsence, signal: observation.signal,
              showMessageBox: input => dependencies.showMessageBox(undefined, input) });
            assertObservationCurrent();
            await runtimeAbsence.assertOwned();
            assertObservationCurrent();
            if (choice === 'manage') {
              selectorOwnsReservation = true;
              recoveryLifecycle = await startDesktopSelectorComposition({
                mode: 'recoveryManagement', selection: offer, runtimeAbsence,
                options: { ...options, relaunchApplication }, dependencies,
                reservation: workspaceReservation, maintenanceLease: workspaceMaintenanceLease,
                localUpdateRuntimePaths: installationUpdateState.localUpdateRuntimePaths,
                operationalIdentity: desktopOperationalIdentity, operationalLogger: desktopOperationalLogger,
                failureSink: operationalLogFailureSink, startupMonotonicMs,
              });
            } else if (choice === 'close') closeRequested = true;
            else if (choice !== 'recover') throw new Error('WORKSPACE_MANAGEMENT_RECOVERY_REQUIRED');
          }
        } catch (cause) { failures.push(cause); }
        try { observation.closeAdmission(); }
        catch (cause) { workspaceReservation.invalidate(); failures.push(cause); }
        try { await observation.waitForSettlement(); }
        catch (cause) { workspaceReservation.invalidate(); failures.push(cause); }
        if (failures.length !== 0) {
          // A fulfilled local selector is not yet owned by the outer startup bridge.
          try { await recoveryLifecycle?.shutdown(); }
          catch (cause) { failures.push(cause); }
          if (failures.length === 1) throw failures[0];
          throw new AggregateError(failures, 'WORKSPACE_MANAGEMENT_RECOVERY_REQUIRED', { cause: failures[0] });
        }
      }, () => preWorkspaceBuildAdmission !== undefined);
      if (recoveryLifecycle !== undefined) return recoveryLifecycle;
      if (closeRequested) {
        try { await workspaceReservation.close(); }
        catch (cause) {
          workspaceReservation.invalidate();
          throw cause;
        }
        options.quitApplication();
        return undefined;
      }
    }
    assertStartupAdmission();
    let coldImportUncertain = false;
    await reportWorkspaceStage(() => recoverWorkspaceManagementBeforeRuntime({
      admission: coldRecoveryAdmission,
      captureColdImportOwner(held) {
        const assertLease = workspaceMaintenanceLease.captureCurrentOwner(['import'], held);
        const assertCurrent = () => {
          assertStartupAuthority(); assertLease();
          if (coldImportUncertain) throw new WorkspaceManagementRecoveryRequiredError();
        };
        assertCurrent();
        return {
          assertCurrent,
          assertMainOwned: workspaceReservation.assertMainOwned,
          async assertRecoveryConflicts({ journal, registry }) {
            assertCurrent();
            await assertColdImportRecoveryConflictsFromRoot(options.userDataPath, journal, registry);
            assertCurrent();
          },
          onUncertain() { coldImportUncertain = true; },
        };
      },
      async assertRecoveryAdmission() {
        assertStartupAuthority();
        await workspaceReservation.assertMainOwned();
        if (await readColdWorkspaceRecoveryAdmissionFromRoot(options.userDataPath) !== coldRecoveryAdmission) {
          throw new WorkspaceManagementRecoveryRequiredError();
        }
        assertStartupAuthority();
      },
      appVersion: desktopAppVersion,
      buildRevision: options.buildInfo.buildRevision,
      maintenanceLease: workspaceMaintenanceLease,
      reservationOwner: {
        assertMainOwned: workspaceReservation.assertMainOwned,
        bindCandidate: ({ generationId, prepareMainOwned }) => {
          const assertLease = workspaceMaintenanceLease.captureCurrentOwner(['create', 'import']);
          return workspaceReservation.bind(generationId, () => {
            assertStartupAuthority();
            assertLease();
          }, prepareMainOwned);
        },
      },
      resourcesPath: options.resourcesPath,
      userDataRoot: options.userDataPath,
      workspaceRuntimeAbsence: {
        async assertNoActiveWorkspaceRuntime() {
          assertStartupAuthority();
          await workspaceReservation.assertMainOwned();
        },
      },
    }), () => preWorkspaceBuildAdmission !== undefined);
    assertStartupAdmission();
    if (coldRecoveryAdmission !== 'none') {
      // Recovery may publish a first v1 selection, or retain v2 null. Do not
      // carry the earlier registry observation into the selector branch.
      installationUpdateState = await createInstallationUpdateState({
        ...installationStateInput, coldRecoveryAdmission: 'none',
      });
      deferredBusinessStartup = createDeferredStartup();
      preWorkspaceBuildAdmission = await readBuildAdmission();
    }
    const createWorkspaceMigration = () =>
      createWorkspaceFirstStartMigrationComposition({
        ...(installationUpdateState.acceptedSelectorStartup === undefined ? {} : {
          acceptedSelector: installationUpdateState.acceptedSelectorStartup,
        }),
        ...(deferredBusinessStartup === undefined ? {} : {
          deferredBusiness: deferredBusinessStartup.authority,
          operationIdFactory: deferredBusinessStartup.operationIdFactory,
        }),
        acceptedBuildStore:
          installationUpdateState.acceptedBuildMetadataStore,
        admission: preWorkspaceBuildAdmission,
        buildInfo: options.buildInfo,
        directSetupRecoveryStore:
          installationUpdateState.directSetupMigrationRecoveryStore,
        releaseInfo: options.releaseInfo,
        resourcesPath: options.resourcesPath,
        reservationOwner: startupReservationOwner,
        updateJournalStore: installationUpdateState.updateJournalStore,
        userDataRoot: options.userDataPath,
      });
    let workspaceFirstStartMigration = createWorkspaceMigration();
    assertStartupAdmission();
    await reportWorkspaceStage(() => workspaceFirstStartMigration.recoverBeforeWorkspaceResolution(),
      () => preWorkspaceBuildAdmission !== undefined);
    assertStartupAdmission();
    if (installationUpdateState.deferredBusiness?.businessAccepted) {
      // Recovery has completed the already-published business target. Subsequent
      // startup is the normal accepted-build path, not a second deferred migration.
      await deferredBusinessStartup!.assertCurrent();
      deferredBusinessStartup = undefined;
      workspaceFirstStartMigration = createWorkspaceMigration();
      assertStartupAdmission();
      await reportWorkspaceStage(() => workspaceFirstStartMigration.recoverBeforeWorkspaceResolution(),
        () => preWorkspaceBuildAdmission !== undefined);
    }
    let runtimeEntered = false;
    let proveRuntimeTerminal: ((request: DesktopSelectorTerminalRequest) => Promise<Readonly<DesktopSelectorRuntimeTerminalProof>>) | undefined;
    const selectorStartup = deferredBusinessStartup;
    const acceptedSelectorStartup = installationUpdateState.acceptedSelectorStartup;
    const selectorMigration = workspaceFirstStartMigration;
    const hasDeferredSelectorSwitch = selectorStartup !== undefined &&
      Object.values(installationUpdateState.deferredBusiness!.selectedState.switchJournal).some(slot => slot !== undefined);
    const proveSelectorRuntime = async (selected: DesktopSelectorTerminalRequest): Promise<Readonly<DesktopSelectorRuntimeTerminalProof>> => {
      if (runtimeEntered) {
        if (proveRuntimeTerminal === undefined) throw new WorkspaceSwitchError('WORKSPACE_SWITCH_RECOVERY_REQUIRED');
        return proveRuntimeTerminal(selected);
      }
      // Invalid-root rejection may precede construction, never substitute for
      // a missing terminal receipt after runtime construction has begun.
      const target = selected.registry.workspaces.find(entry => entry.workspaceId === selected.journal?.targetWorkspaceId);
      if (selected.purpose !== 'selectorReturn' || target === undefined) {
        throw new WorkspaceSwitchError('WORKSPACE_SWITCH_RECOVERY_REQUIRED');
      }
      const root = deriveWorkspaceRoot(options.userDataPath, target.workspaceId, target.layoutVersion).workspaceRoot;
      const profilePaths = createProfileSnapshotRuntimePaths(createDesktopProfilePaths(root).runtimeRoot);
      const replacement = deriveWorkspaceBackupReplacementRuntimePaths(options.userDataPath, target.workspaceId);
      const assertCurrent = () => {
        assertStartupAuthority();
        if (runtimeEntered) throw new WorkspaceSwitchError('WORKSPACE_SWITCH_RECOVERY_REQUIRED');
        workspaceReservation.assertMainCurrent();
      };
      const assertExternal = async () => {
        assertCurrent();
        await workspaceReservation.assertMainOwned();
        if (await new ProfileRestoreActivationJournalStore(profilePaths.restoreActivationJournalPath).peek() !== undefined ||
            await new ProfileRestoreActivationJournalStore(replacement.activationJournalPath).peek() !== undefined) {
          throw new WorkspaceSwitchError('WORKSPACE_SWITCH_RECOVERY_REQUIRED');
        }
        assertCurrent();
      };
      await assertExternal();
      return Object.freeze({ assertCurrent, assertExternal });
    };
    const selectorAuthority: WorkspaceSelectorSwitchStartupAuthority = acceptedSelectorStartup !== undefined
      ? acceptedSelectorStartup.createSwitchAuthority(proveSelectorRuntime) : !hasDeferredSelectorSwitch
      ? {
        assertCurrent: assertStartupAuthority,
        async admitSelection(selected) {
          assertStartupAuthority();
          const registry = selected.registrySlots.current?.value;
          // This owner admits only the stable, journal-free selector. Reject
          // pending business openings before recovery can publish or create a session.
          if (runtimeEntered || registry?.formatVersion !== 2 || registry.activeWorkspaceId !== null ||
              selected.registrySlots.next !== undefined || selected.registrySlots.backup !== undefined ||
              Object.values(selected.journalSlots).some(slot => slot !== undefined)) {
            throw new WorkspaceSwitchError('WORKSPACE_SWITCH_RECOVERY_REQUIRED');
          }
        },
        async proveTerminal(selected) {
          // Plain selector startup has no prior business owner or switch to
          // recover. Journal-bearing paths require their separate terminal proof.
          if (runtimeEntered || selected.purpose !== 'selectorReturn' || selected.journal !== undefined ||
              selected.registry.activeWorkspaceId !== null) {
            throw new WorkspaceSwitchError('WORKSPACE_SWITCH_RECOVERY_REQUIRED');
          }
          const assertCurrent = () => {
            assertStartupAuthority();
            if (runtimeEntered) throw new WorkspaceSwitchError('WORKSPACE_SWITCH_RECOVERY_REQUIRED');
            workspaceReservation.assertMainCurrent();
          };
          assertCurrent();
          await workspaceReservation.assertMainOwned();
          await assertNoSelectorWorkspaceRecoveryFromRoot(options.userDataPath, selected.registry);
          await workspaceReservation.assertMainOwned();
          assertCurrent();
          return Object.freeze({ assertCurrent });
        },
      } : {
        assertCurrent: assertStartupAuthority,
        admitSelection: selectorStartup!.admitSelectorSelection,
        didSettleSelection: receipt => selectorStartup!.settleSelectorSelection(receipt, selectorMigration),
        proveTerminal: request => selectorStartup!.proveSelectorTerminal(request, selectorMigration, proveSelectorRuntime),
      };
    const adoptionPreparation: WorkspaceLegacyAdoptionPreparationAuthority = Object.freeze({
      assertMutationCurrent() {
        assertStartupAuthority();
        if (runtimeEntered) throw new WorkspaceLegacyAdoptionError('WORKSPACE_ADOPTION_RECOVERY_REQUIRED');
        workspaceReservation.assertMainCurrent();
      },
      async assertCurrent() {
        this.assertMutationCurrent();
        await workspaceReservation.assertMainOwned();
        this.assertMutationCurrent();
      },
      onUncertain(reason: unknown) { adoptionWork.uncertainty ??= { reason }; },
    });
    if (selectorSmokeConfiguration !== undefined) {
      await workspaceReservation.assertMainOwned();
      const slots = await new WorkspaceRegistryStore({ installationRoot: options.userDataPath,
        filePath: join(options.userDataPath, WORKSPACE_REGISTRY_FILE_NAME) }).inspectSlots(assertStartupAuthority);
      await workspaceReservation.assertMainOwned();
      assertStartupAuthority();
      const selected = slots.current?.value;
      if (selected?.formatVersion !== 2 || selected.activeWorkspaceId !== null || selected.workspaces.length !== 0 ||
          slots.next !== undefined || slots.backup !== undefined) {
        throw new Error('DESKTOP_SMOKE_SELECTOR_NOT_EMPTY');
      }
    }
    adoptionWork.pending = true;
    let workspaceStartup: Awaited<ReturnType<typeof resolveDesktopWorkspaceStartup>>;
    try { workspaceStartup = await reportWorkspaceStage(() => resolveDesktopWorkspaceStartup({
      assertStartupCurrent: assertStartupAdmission,
      createRuntimeSession: selectorSmokeConfiguration === undefined ? dependencies.createRuntimeSession : () => {
        throw new Error('DESKTOP_SMOKE_SELECTOR_NOT_EMPTY');
      },
      relaunchApplication,
      resolveActiveWorkspace: dependencies.resolveActiveWorkspace,
      selectorAuthority,
      adoptionAuthority: adoptionPreparation,
      userDataRoot: options.userDataPath,
    }), () => preWorkspaceBuildAdmission !== undefined); } finally { adoptionWork.pending = false; }
    if (workspaceStartup.status === 'relaunching') {
      await workspaceReservation.close();
      return undefined;
    }
    if (workspaceStartup.status === 'selector') {
      assertStartupAdmission();
      if (selectorSmokeConfiguration !== undefined && workspaceStartup.selection.registry.workspaces.length !== 0) {
        throw new Error('DESKTOP_SMOKE_SELECTOR_NOT_EMPTY');
      }
      // Transfer the reservation to the selector's real settlement owner. The
      // outer catch must not release it after an uncertain selector close.
      selectorOwnsReservation = true;
      const lifecycle = await reportWorkspaceStage(() => startDesktopSelectorComposition({
        options: { ...options, relaunchApplication,
          ...(selectorSmokeConfiguration === undefined ? {} : { smokeConfiguration: selectorSmokeConfiguration,
            observeStartupException: observeSelectorSmokeFailure }) },
        dependencies, selection: workspaceStartup.selection,
        reservation: workspaceReservation, maintenanceLease: workspaceMaintenanceLease,
        localUpdateRuntimePaths: installationUpdateState.localUpdateRuntimePaths,
        operationalIdentity: desktopOperationalIdentity, operationalLogger: desktopOperationalLogger,
        failureSink: operationalLogFailureSink, startupMonotonicMs,
      }), () => preWorkspaceBuildAdmission !== undefined);
      if (selectorSmokeConfiguration !== undefined) {
        await runPackagedSelectorSmoke({ configuration: selectorSmokeConfiguration,
          system: selectorSmokeSystem, lifecycle,
          observeFailure: error => observeSelectorSmokeFailure(error, 'packagedSmoke'),
          reportStage: options.reportSmokeStage, quitApplication: options.quitApplication });
      }
      return lifecycle;
    }
    if (selectorSmokeConfiguration !== undefined) throw new Error('DESKTOP_SMOKE_SELECTOR_NOT_EMPTY');
    const { activeWorkspace, runtimeSessionSecret } = workspaceStartup;
    if (activeWorkspace.mode === 'adoption' && activeWorkspace.adoptionContext?.preparationAuthority !== adoptionPreparation) {
      throw new WorkspaceLegacyAdoptionError('WORKSPACE_ADOPTION_RECOVERY_REQUIRED');
    }
    startupSessionSecret = runtimeSessionSecret;
    const ordinaryRegistryStartup = activeWorkspace.mode === 'normal' && activeWorkspace.switchContext === undefined &&
      coldRecoveryAdmission === 'none' && rollbackStartupAdmission === undefined && deferredBusinessStartup === undefined &&
      acceptedSelectorStartup === undefined && !smokeMode && options.w6b2PackagedProof === undefined;
    const rollbackAdmission = rollbackStartupAdmission === undefined ? undefined : Object.freeze({
      ...rollbackStartupAdmission,
      async assertCurrent() {
        await rollbackStartupAdmission.assertCurrent();
        const paths = createProfileSnapshotRuntimePaths(createDesktopProfilePaths(activeWorkspace.workspaceRoot).runtimeRoot);
        const replacement = deriveWorkspaceBackupReplacementRuntimePaths(options.userDataPath, activeWorkspace.workspaceId);
        const [profileRestoreJournal, replacementJournal] = await Promise.all([
          new ProfileRestoreActivationJournalStore(paths.restoreActivationJournalPath).peek(),
          new ProfileRestoreActivationJournalStore(replacement.activationJournalPath).peek(),
        ]);
        resolveStartupRecoveryAuthority({ profileRestoreJournal,
          updateJournal: rollbackStartupAdmission.selectedJournal,
          workspaceReplacementRecoveryPending: replacementJournal !== undefined });
        const acceptedMetadata = await installationUpdateState.acceptedBuildMetadataStore.read();
        const acceptedSource = acceptedMetadata === undefined
          ? undefined : readAcceptedApplicationBuild(acceptedMetadata);
        await rollbackStartupAdmission.assertCurrent();
        if (acceptedSource?.appVersion !== rollbackStartupAdmission.selectedJournal.currentVersion ||
            acceptedSource.buildRevision !== rollbackStartupAdmission.selectedJournal.currentPackageIdentity.buildRevision ||
            acceptedSource.releaseChannel !== rollbackStartupAdmission.selectedJournal.releaseChannel) {
          throw new Error('UPDATE_JOURNAL_CONFLICT');
        }
      },
    });
    await workspaceReservation.assertMainOwned();
    assertStartupAdmission();
    await workspaceFirstStartMigration.prepareBeforeBackend({
      activeWorkspaceId: activeWorkspace.workspaceId,
      workspaceState:
        activeWorkspace.mode === 'adoption'
          ? 'legacyAdoptionPendingAcceptance'
          : 'publishedRegistry',
      ...(rollbackAdmission === undefined ? {} : { rollbackOnly: {
        assertCurrent: rollbackAdmission.assertCurrent,
        sourceBuild: { appVersion: rollbackAdmission.selectedJournal.currentVersion,
          buildRevision: rollbackAdmission.selectedJournal.currentPackageIdentity.buildRevision },
      } }),
    });
    await rollbackAdmission?.assertCurrent();
    await deferredBusinessStartup?.assertCurrent();
    assertStartupAdmission();
    if (ordinaryRegistryStartup && preWorkspaceBuildAdmission === 'exactAcceptedBuild' && options.releaseInfo !== undefined) {
      const owner = workspaceReservation.captureMainOwnership();
      const paths = createWorkspaceRegistryPaths(options.userDataPath, join(options.userDataPath, WORKSPACE_REGISTRY_FILE_NAME));
      await promoteAcceptedWorkspaceRegistry({
        registry: new WorkspaceRegistryStore({ installationRoot: paths.directoryPath, filePath: paths.currentPath }),
        buildInfo: options.buildInfo, releaseInfo: options.releaseInfo, activeWorkspaceId: activeWorkspace.workspaceId,
        assertCurrent() { assertStartupAdmission(); owner.assertCurrent(); },
        assertOwned: owner.assertOwned,
        hasRegistrySideSlots: () => hasReadOnlyJournalSideSlots(paths),
        inspectBuildSelection: installationUpdateState.inspectRegistryPromotionBuildSelection,
        hasRecoveryConflict: registry => hasWorkspaceRegistryPromotionRecoveryFromRoot(options.userDataPath, registry),
        onUncertain: workspaceReservation.invalidate,
      });
    }
    let registryPromotionRelaunch = false;
    runtimeEntered = true;
    const lifecycle = await startDesktopCompositionRuntime({
      activeWorkspace,
      backendRoot,
      desktopAppVersion,
      desktopOperationalIdentity,
      desktopOperationalLogger,
      operationalLogFailureSink,
      startupMonotonicMs,
      installationRuntimeRoot,
      installationUpdateState,
      operationalLogsRoot,
      options: { ...options, relaunchApplication },
      dependencies,
      runtimeSessionSecret,
      rollbackStartupAdmission: rollbackAdmission,
      smokeMode,
      workspaceFirstStartMigration,
      deferredBusinessStartup,
      workspaceMaintenanceLease,
      workspaceReservation,
      startupReservationOwner,
      assertStartupAuthority,
      assertStartupAdmission,
      adoptionPreparation,
      adoptionWork,
      ...(ordinaryRegistryStartup && preWorkspaceBuildAdmission === 'authorizedNewerBuild' ? {
          requestRegistryPromotionRelaunch() { registryPromotionRelaunch = true; },
        } : {}),
      ...(!hasDeferredSelectorSwitch && acceptedSelectorStartup === undefined ? {} : { bindSelectorTerminal(prove: NonNullable<typeof proveRuntimeTerminal>) {
        assertStartupAuthority();
        if (proveRuntimeTerminal !== undefined) throw new WorkspaceSwitchError('WORKSPACE_SWITCH_RECOVERY_REQUIRED');
        proveRuntimeTerminal = prove;
      } }),
    });
    if (lifecycle === undefined) {
      await workspaceReservation.close();
      if (registryPromotionRelaunch) relaunchApplication();
      return undefined;
    }
    let shutdown: Promise<void> | undefined;
    return {
      applicationWindow: lifecycle.applicationWindow,
      captureWorkReportWorkspaceBinding: () => lifecycle.captureWorkReportWorkspaceBinding?.(),
      ...(lifecycle.workReportWorkspaceFetchGrant === undefined ? {} : {
        workReportWorkspaceFetchGrant: lifecycle.workReportWorkspaceFetchGrant,
      }),
      ...(lifecycle.readWorkReportOwnerOfficeSession === undefined ? {} : {
        readWorkReportOwnerOfficeSession: lifecycle.readWorkReportOwnerOfficeSession,
      }),
      ...(lifecycle.openWorkReportOwnerSetup === undefined ? {} : {
        openWorkReportOwnerSetup: lifecycle.openWorkReportOwnerSetup,
      }),
      focusApplicationWindow: () => lifecycle.focusApplicationWindow(),
      isInstallerHandoffPending: () => lifecycle.isInstallerHandoffPending(),
      deferQuitForInstallerHandoff: () => lifecycle.deferQuitForInstallerHandoff(),
      shutdown() {
        shutdown ??= Promise.resolve().then(async () => {
          await lifecycle.shutdown();
          await workspaceReservation.close();
        });
        return shutdown;
      },
    };
  } catch (error) {
    if (adoptionWork.pending || adoptionWork.uncertainty !== undefined ||
        deletionWork.pending || deletionWork.uncertainty !== undefined) reservation?.invalidate();
    // Closing refuses unresolved transfers; their reservation stays held until exit.
    if (!selectorOwnsReservation) await reservation?.close().catch(() => undefined);
    try { options.observeStartupException?.(error, 'compositionStartup', startupSessionSecret === undefined ? [] : [startupSessionSecret]); } catch { /* Optional private evidence. */ }
    const errorCode = readSafeStartupFailureCode(error);
    try {
      desktopOperationalLogger.write(
        createDesktopOperationalEvent(
          {
            errorCode,
            eventName: 'desktop.bootstrapFailed',
            retryable: false,
            sideEffectState:
              error instanceof PreWorkspaceBuildAdmissionError
                ? 'none'
                : 'unknown',
            stage:
              error instanceof PreWorkspaceBuildAdmissionError
                ? 'preWorkspaceBuildAdmission'
                : error instanceof WorkspaceFirstStartMigrationOrchestratorError
                  ? 'workspaceFirstStartMigration'
                : 'startup',
          },
          desktopOperationalIdentity,
        ),
      );
    } catch {
      // The safe outer bootstrap boundary remains authoritative.
    }
    if (
      error instanceof WorkspaceFirstStartMigrationOrchestratorError &&
      error.relaunchRequired
    ) {
      relaunchApplication();
      return undefined;
    }
    const reporting = workspaceStartupFailure;
    if (reporting !== undefined && reporting.cause === error) {
      try {
        const notified: unknown = options.observeWorkspaceStartupFailure?.(reporting.receipt);
        if (notified !== undefined) void Promise.resolve(notified).catch(() => undefined);
      } catch { /* Reporting cannot replace the original startup failure or restore authority. */ }
    }
    throw new Error(errorCode);
  } finally {
    startupActive = false;
  }
}

interface DesktopCompositionRuntimeOptions {
  adoptionPreparation: WorkspaceLegacyAdoptionPreparationAuthority;
  adoptionWork: { pending: boolean; uncertainty?: { reason: unknown } };
  activeWorkspace: Readonly<ActiveWorkspaceStartupSelection>;
  backendRoot: string;
  desktopAppVersion: string;
  desktopOperationalIdentity: DesktopOperationalIdentity;
  desktopOperationalLogger: DesktopOperationalLogger;
  operationalLogFailureSink: IncidentIndexDesktopLogFailureSink;
  startupMonotonicMs: number;
  dependencies: DesktopCompositionDependencies;
  installationRuntimeRoot: string;
  installationUpdateState: InstallationUpdateState;
  operationalLogsRoot: string;
  options: StartDesktopCompositionOptions;
  runtimeSessionSecret: string;
  rollbackStartupAdmission: Readonly<UpdateBusinessRollbackStartupAdmission> | undefined;
  smokeMode: boolean;
  workspaceFirstStartMigration: WorkspaceFirstStartMigrationOrchestration;
  deferredBusinessStartup: ReturnType<typeof createDesktopDeferredBusinessStartup> | undefined;
  workspaceMaintenanceLease: InMemoryWorkspaceMaintenanceLease;
  workspaceReservation: DesktopWorkspaceReservation;
  startupReservationOwner: WorkspaceCandidateReservationOwner;
  assertStartupAuthority(): void;
  assertStartupAdmission(): void;
  requestRegistryPromotionRelaunch?(): void;
  bindSelectorTerminal?(prove: (request: DesktopSelectorTerminalRequest) => Promise<Readonly<DesktopSelectorRuntimeTerminalProof>>): void;
}

interface InstallationUpdateState {
  acceptedBuildMetadataStore: AcceptedBuildMetadataStore;
  directSetupMigrationRecoveryStore: DirectSetupMigrationRecoveryStore;
  localUpdateRuntimePaths: ReturnType<typeof createLocalUpdateRuntimePaths>;
  updateJournalStore: UpdateJournalStore;
  deferredBusiness?: Readonly<PreparedDeferredBusinessLocalUpdate>;
  acceptedSelectorStartup?: Awaited<ReturnType<typeof prepareDesktopAcceptedSelectorStartup>>;
  inspectDeferredExternal: Parameters<typeof createDesktopDeferredBusinessStartup>[0]['inspectExternal'];
  inspectRegistryPromotionBuildSelection: Parameters<typeof promoteAcceptedWorkspaceRegistry>[0]['inspectBuildSelection'];
}

async function createInstallationUpdateState(input: {
  installationRuntimeRoot: string;
  userDataPath: string;
  coldRecoveryAdmission: WorkspaceColdRecoveryAdmission;
  buildInfo: Readonly<DesktopBuildInfo>;
  releaseInfo: Readonly<DesktopReleaseInfo> | undefined;
  assertAuthority(): void;
  assertMainOwned(): Promise<void>;
  assertStartupCurrent(): void;
}): Promise<InstallationUpdateState> {
  const localUpdateRuntimePaths = createLocalUpdateRuntimePaths({
    legacyRuntimeRoot: input.installationRuntimeRoot,
    userDataPath: input.userDataPath,
  });
  const updateJournalStore = new UpdateJournalStore(
    localUpdateRuntimePaths.journalPath,
  );
  const acceptedBuildMetadataStore = new AcceptedBuildMetadataStore(
    localUpdateRuntimePaths.acceptedBuildMetadataPath,
  );
  const directSetupMigrationRecoveryStore =
    new DirectSetupMigrationRecoveryStore(
      localUpdateRuntimePaths.directSetupMigrationRecoveryPath,
    );
  const stores = {
    acceptedBuild: {
      current: acceptedBuildMetadataStore,
      legacy: new AcceptedBuildMetadataStore(
        localUpdateRuntimePaths.legacyAcceptedBuildMetadataPath,
      ),
    },
    journal: {
      current: updateJournalStore,
      legacy: new UpdateJournalStore(
        localUpdateRuntimePaths.legacyJournalPath,
      ),
    },
  };
  const registry = new WorkspaceRegistryStore({
    installationRoot: input.userDataPath,
    filePath: join(input.userDataPath, WORKSPACE_REGISTRY_FILE_NAME),
  });
  async function inspectDeferredExternal(includeMetadata: boolean,
    { includeSwitch = true, includeUpdateIdentity = false } = {}) {
    const reads = [
      readColdWorkspaceRecoveryAdmissionFromRoot(input.userDataPath),
      hasAnyJournalSlot(createWorkspaceLegacyAdoptionJournalPaths(input.userDataPath)),
      includeMetadata ? acceptedBuildMetadataStore.inspectSlots() : Promise.resolve(undefined),
      stores.acceptedBuild.legacy.inspectSlots(),
      includeUpdateIdentity ? readOnlyJournalSlots(createReadOnlyJournalSlotPaths(localUpdateRuntimePaths.journalPath),
        maximumUpdateJournalBytes, parseUpdateJournal, { includeIdentity: true }) : updateJournalStore.inspectSlots(),
      stores.journal.legacy.inspectSlots(),
      readOnlyJournalSlots(createReadOnlyJournalSlotPaths(localUpdateRuntimePaths.directSetupMigrationRecoveryPath),
        maximumDirectSetupMigrationRecoveryBytes, parseDirectSetupMigrationRecovery, { includeIdentity: true }),
      includeSwitch ? new WorkspaceSwitchJournalStore(input.userDataPath).inspectSlots()
        : Promise.resolve({ current: undefined, next: undefined, backup: undefined }),
    ] as const;
    await Promise.allSettled(reads);
    const [coldRecovery, adoption, metadata, legacyMetadata, updateJournal,
      legacyUpdateJournal, directSetupRecovery, switchJournal] = await Promise.all(reads);
    if (coldRecovery !== 'none' || adoption) throw new WorkspaceManagementRecoveryRequiredError();
    return { ...(metadata === undefined ? {} : { metadata }),
      legacyMetadata, updateJournal, legacyUpdateJournal, directSetupRecovery, switchJournal };
  }
  input.assertAuthority();
  await input.assertMainOwned();
  const selection = await registry.inspect();
  input.assertAuthority();
  if (selection?.formatVersion === 2 && selection.activeWorkspaceId === null &&
      await hasAnyJournalSlot(createWorkspaceSwitchJournalPaths(input.userDataPath))) {
    const switchJournal = new WorkspaceSwitchJournalStore(input.userDataPath);
    await recoverDesktopSelectorReturn({
      userDataRoot: input.userDataPath, registry, journal: switchJournal, metadata: acceptedBuildMetadataStore,
      expectedRegistry: selection,
      selection: { registrySlots: await registry.inspectSlots(), journalSlots: await switchJournal.inspectSlots() },
      assertCurrent: input.assertAuthority, assertMainOwned: input.assertMainOwned,
      async assertNoUpdateRecovery() {
        for (const paths of [
          createReadOnlyJournalSlotPaths(localUpdateRuntimePaths.legacyAcceptedBuildMetadataPath),
          createReadOnlyJournalSlotPaths(localUpdateRuntimePaths.journalPath),
          createReadOnlyJournalSlotPaths(localUpdateRuntimePaths.legacyJournalPath),
          createReadOnlyJournalSlotPaths(localUpdateRuntimePaths.directSetupMigrationRecoveryPath),
        ]) {
          if (await hasAnyJournalSlot(paths)) throw new WorkspaceManagementRecoveryRequiredError();
        }
      },
      async assertBuildAdmission(metadata) {
        const admission = await requirePreWorkspaceBuildAdmission({
          buildInfo: input.buildInfo, releaseInfo: input.releaseInfo,
          stores: {
            acceptedBuild: { async read() { return metadata; } },
            journal: { async read() { return undefined; } },
            directSetupRecovery: { async read() { return undefined; } },
          },
        });
        input.assertAuthority();
        if (admission !== 'exactAcceptedBuild') throw new WorkspaceManagementRecoveryRequiredError();
      },
    });
    input.assertAuthority();
    if (!isDeepStrictEqual(await registry.inspect(), selection)) throw new WorkspaceManagementRecoveryRequiredError();
  }
  // The existing cold create/import and adoption owners keep their recovery
  // route. A rejected selector preparation never falls back to repairing reads.
  const adoptionPending = selection?.activeWorkspaceId === null &&
    await hasAnyJournalSlot(createWorkspaceLegacyAdoptionJournalPaths(input.userDataPath));
  input.assertAuthority();
  let deferredBusiness: Readonly<PreparedDeferredBusinessLocalUpdate> | undefined;
  // Scoped metadata selects its own admission, regardless of registry version.
  // The historical v1 reader retains its interrupted-unselected-write policy.
  if (selection?.activeWorkspaceId !== null ||
      await hasAnyJournalSlot(createWorkspaceSwitchJournalPaths(input.userDataPath))) {
    const metadataInspection = await acceptedBuildMetadataStore.inspectStartup();
    const legacyMetadataInspection = await stores.acceptedBuild.legacy.inspectStartup();
    input.assertAuthority();
    for (const inspection of [metadataInspection, legacyMetadataInspection]) {
      if (inspection.mode === 'scoped' && Object.values(inspection.slots)
        .some(slot => slot?.value.formatVersion === 1)) {
        throw new WorkspaceManagementRecoveryRequiredError();
      }
    }
    if ([metadataInspection, legacyMetadataInspection].some(inspection => inspection.mode === 'scoped' &&
        Object.values(inspection.slots).some(slot => slot?.value.formatVersion === 2 && slot.value.acceptanceScope === 'selector'))) {
      if (input.coldRecoveryAdmission !== 'none' || input.releaseInfo === undefined) {
        throw new WorkspaceManagementRecoveryRequiredError();
      }
      if (metadataInspection.mode !== 'scoped') throw new WorkspaceManagementRecoveryRequiredError();
      const metadataSlots = metadataInspection.slots;
      // Validate the delivered build before recovery can remove any side slot.
      // Other owners' actual slots are rejected by the joint admission below.
      const observedMetadata = metadataSlots.current ?? metadataSlots.backup ?? metadataSlots.next;
      const buildAdmission = await requirePreWorkspaceBuildAdmission({
        buildInfo: input.buildInfo, releaseInfo: input.releaseInfo,
        stores: {
          acceptedBuild: { async read() { return observedMetadata?.value; } },
          journal: { async read() { return undefined; } },
          directSetupRecovery: { async read() { return undefined; } },
        },
      });
      input.assertAuthority();
      if (buildAdmission !== 'exactAcceptedBuild') throw new WorkspaceManagementRecoveryRequiredError();
      const switchJournal = new WorkspaceSwitchJournalStore(input.userDataPath);
      deferredBusiness = await prepareDeferredBusinessLocalUpdateState({
        metadataStore: acceptedBuildMetadataStore,
        observedMetadata: metadataSlots,
        assertAuthority: input.assertAuthority,
        async inspectExternalState() {
          input.assertAuthority();
          await input.assertMainOwned();
          if (await readColdWorkspaceRecoveryAdmissionFromRoot(input.userDataPath) !== 'none' ||
              await hasAnyJournalSlot(createWorkspaceLegacyAdoptionJournalPaths(input.userDataPath))) {
            throw new WorkspaceManagementRecoveryRequiredError();
          }
          const external = {
            legacyMetadata: await stores.acceptedBuild.legacy.inspectSlots(),
            updateJournal: await stores.journal.current.inspectSlots(),
            legacyUpdateJournal: await stores.journal.legacy.inspectSlots(),
            directSetupRecovery: await readOnlyJournalSlots(
              createReadOnlyJournalSlotPaths(localUpdateRuntimePaths.directSetupMigrationRecoveryPath),
              maximumDirectSetupMigrationRecoveryBytes, parseDirectSetupMigrationRecovery, { includeIdentity: true }),
            registry: await registry.inspectSlots(),
            switchJournal: await switchJournal.inspectSlots(),
            firstStartJournal: await readOnlyJournalSlots(
              createWorkspaceFirstStartMigrationJournalPaths(input.userDataPath),
              WORKSPACE_FIRST_START_MIGRATION_JOURNAL_MAX_BYTES,
              validateWorkspaceFirstStartMigrationJournal, { includeIdentity: true }),
            runningBuild: { appVersion: input.buildInfo.appVersion,
              buildRevision: input.buildInfo.buildRevision, releaseChannel: 'pilot' as const },
          };
          const selectedRegistry = external.registry.current ?? external.registry.backup ?? external.registry.next;
          if (!isDeepStrictEqual(selectedRegistry?.value, selection)) {
            throw new WorkspaceManagementRecoveryRequiredError();
          }
          await input.assertMainOwned();
          input.assertAuthority();
          return external;
        },
      });
    }
  }
  let acceptedSelectorStartup: InstallationUpdateState['acceptedSelectorStartup'];
  if (deferredBusiness === undefined) {
    const switchJournal = new WorkspaceSwitchJournalStore(input.userDataPath);
    const switchInspection = await switchJournal.inspectStartup();
    if (switchInspection.mode === 'selector' && Object.values(switchInspection.slots).some(slot => slot !== undefined)) {
      const releaseInfo = input.releaseInfo;
      if (input.coldRecoveryAdmission !== 'none' || adoptionPending || releaseInfo === undefined) {
        throw new WorkspaceManagementRecoveryRequiredError();
      }
      const registrySlots = await registry.inspectSlots();
      if (!isDeepStrictEqual((registrySlots.current ?? registrySlots.backup ?? registrySlots.next)?.value, selection)) {
        throw new WorkspaceManagementRecoveryRequiredError();
      }
      acceptedSelectorStartup = await prepareDesktopAcceptedSelectorStartup({
        selection: { registrySlots, journalSlots: switchInspection.slots },
        async inspectSelection() {
          return { registrySlots: await registry.inspectSlots(), journalSlots: await switchJournal.inspectSlots() };
        },
        async inspectExternal() {
          // Switch separately guards its own in-flight slots. This reader is
          // also called inside those writes and observes only other owners.
          const { switchJournal: _switch, ...external } = await inspectDeferredExternal(true,
            { includeSwitch: false, includeUpdateIdentity: true });
          if (external.metadata === undefined) throw new WorkspaceManagementRecoveryRequiredError();
          const firstStartJournal = await readOnlyJournalSlots(
            createWorkspaceFirstStartMigrationJournalPaths(input.userDataPath), WORKSPACE_FIRST_START_MIGRATION_JOURNAL_MAX_BYTES,
            validateWorkspaceFirstStartMigrationJournal, { includeIdentity: true });
          return { ...external, metadata: external.metadata, firstStartJournal };
        },
        assertCurrent: input.assertStartupCurrent,
        assertMainOwned: input.assertMainOwned,
        async assertBuildAdmission(metadata, journal) {
          const result = classifyPreWorkspaceBuildAdmission({
            buildInfo: input.buildInfo, releaseInfo,
            acceptedBuild: metadata?.value, journal: journal?.value, directSetupRecovery: undefined,
          });
          if (result.status === 'rejected' || result.admission !== 'exactAcceptedBuild') {
            throw new WorkspaceManagementRecoveryRequiredError();
          }
          input.assertAuthority();
        },
      });
    }
  }
  // Deferred preparation has already recovered exactly the admitted selection;
  // a rejected preparation never falls back to the legacy repairing reader.
  if (deferredBusiness === undefined && acceptedSelectorStartup === undefined && selection?.activeWorkspaceId === null &&
      input.coldRecoveryAdmission === 'none' && !adoptionPending) {
    let directSetupObserved = false;
    let directSetupBytes: Buffer | undefined;
    await prepareSelectorLocalUpdateState({
      ...stores, registry,
      assertAuthority: input.assertAuthority,
      async assertBuildAdmission(metadata) {
        input.assertAuthority();
        const slots = await readOnlyJournalSlots(
          createReadOnlyJournalSlotPaths(localUpdateRuntimePaths.directSetupMigrationRecoveryPath),
          maximumDirectSetupMigrationRecoveryBytes, parseDirectSetupMigrationRecovery,
        );
        input.assertAuthority();
        if (slots.next !== undefined || slots.backup !== undefined ||
            (directSetupObserved && (directSetupBytes === undefined
              ? slots.current !== undefined
              : slots.current === undefined || !directSetupBytes.equals(slots.current.bytes)))) {
          throw new WorkspaceManagementRecoveryRequiredError();
        }
        // The preparer has already validated A=T / A=S for a terminal C journal.
        // It is no longer an outstanding target; DSR retains its existing policy.
        await requirePreWorkspaceBuildAdmission({
          buildInfo: input.buildInfo, releaseInfo: input.releaseInfo,
          stores: {
            acceptedBuild: { async read() { return metadata; } },
            journal: { async read() { return undefined; } },
            directSetupRecovery: { async read() { return slots.current?.value; } },
          },
        });
        input.assertAuthority();
        if (!directSetupObserved) {
          directSetupBytes = slots.current === undefined ? undefined : Buffer.from(slots.current.bytes);
          directSetupObserved = true;
        }
      },
      async assertRecoveryAuthority() {
        input.assertAuthority();
        await input.assertMainOwned();
        const current = await registry.inspect();
        input.assertAuthority();
        if (!isDeepStrictEqual(current, selection)) throw new WorkspaceManagementRecoveryRequiredError();
        await assertNoSelectorWorkspaceRecoveryFromRoot(input.userDataPath, selection);
        await input.assertMainOwned();
        input.assertAuthority();
      },
    });
  } else if (deferredBusiness === undefined && acceptedSelectorStartup === undefined) {
    await migrateLegacyLocalUpdateState(stores);
  }
  input.assertAuthority();
  return {
    inspectDeferredExternal,
    inspectRegistryPromotionBuildSelection: () => inspectDeferredExternal(true, { includeUpdateIdentity: true }),
    acceptedBuildMetadataStore,
    directSetupMigrationRecoveryStore,
    localUpdateRuntimePaths,
    updateJournalStore,
    ...(deferredBusiness === undefined ? {} : { deferredBusiness }),
    ...(acceptedSelectorStartup === undefined ? {} : { acceptedSelectorStartup }),
  };
}

async function startDesktopCompositionRuntime({
  activeWorkspace,
  backendRoot,
  desktopAppVersion,
  desktopOperationalIdentity,
  desktopOperationalLogger,
  operationalLogFailureSink,
  startupMonotonicMs,
  dependencies,
  installationRuntimeRoot,
  installationUpdateState,
  operationalLogsRoot,
  options,
  runtimeSessionSecret,
  rollbackStartupAdmission,
  smokeMode,
  workspaceFirstStartMigration,
  deferredBusinessStartup,
  workspaceMaintenanceLease,
  workspaceReservation,
  startupReservationOwner,
  assertStartupAuthority,
  assertStartupAdmission,
  adoptionPreparation,
  adoptionWork,
  requestRegistryPromotionRelaunch,
  bindSelectorTerminal,
}: DesktopCompositionRuntimeOptions): Promise<
  DesktopLifecycleHandle | undefined
> {
  const selectorCandidateTarget = activeWorkspace.switchContext?.sourceWorkspaceId === null
    ? Object.freeze({ ...activeWorkspace.switchContext, workspaceId: activeWorkspace.workspaceId,
        workspaceRoot: activeWorkspace.workspaceRoot }) : undefined;
  const startupExceptionObservation = options.observeStartupException === undefined ? {} : {
    observeStartupException: (error: unknown) =>
      options.observeStartupException?.(error, 'runtimeStartup', [runtimeSessionSecret]),
  };
  const workspaceProfilePaths = createDesktopProfilePaths(
    activeWorkspace.workspaceRoot,
  );
  const {
    databaseFilePath,
    invoiceDocumentStorageRoot,
    runtimeRoot: workspaceRuntimeRoot,
  } = workspaceProfilePaths;
  const profileSnapshotPaths = createProfileSnapshotRuntimePaths(
    workspaceRuntimeRoot,
  );
  const backendRequestQuiescence = new BackendRequestQuiescence();
  const workspaceRuntimeRelaunch = new DeferredWorkspaceRuntimeRelaunch(
    options.relaunchApplication,
  );
  const w6b2PackagedFaultInjection =
    options.w6b2PackagedProof === undefined
      ? undefined
      : createW6b2PackagedFaultInjection({
          configuration: options.w6b2PackagedProof.configuration,
          interruptProcess: options.w6b2PackagedProof.interruptProcess,
        });
  const {
    acceptedBuildMetadataStore,
    directSetupMigrationRecoveryStore,
    localUpdateRuntimePaths,
    updateJournalStore,
  } = installationUpdateState;
  const acceptedSelectorStartup = installationUpdateState.acceptedSelectorStartup;
  const readStartupUpdateJournal = acceptedSelectorStartup === undefined
    ? () => updateJournalStore.read() : acceptedSelectorStartup.readUpdateJournal;
  const profileRecoveryOperationalObserver =
    createProfileRecoveryOperationalObserver({
      operationalIdentity: desktopOperationalIdentity,
      operationalLogger: desktopOperationalLogger,
    });
  const profileRestoreActivationJournalStore =
    new ProfileRestoreActivationJournalStore(
      profileSnapshotPaths.restoreActivationJournalPath,
    );
  const profileRestoreActivationTransaction =
    new ProfileRestoreActivationTransaction({
      journalStore: profileRestoreActivationJournalStore,
      paths: {
        activeDatabasePath: databaseFilePath,
        activeDocumentsRoot: invoiceDocumentStorageRoot,
        failedRoot: profileSnapshotPaths.restoreFailedRoot,
        rollbackRoot: profileSnapshotPaths.restoreRollbackRoot,
        stagingRoot: profileSnapshotPaths.stagingRoot,
      },
    });
  const profileRestoreStartupRecovery =
    new ProfileRestoreStartupRecovery({
      journalStore: profileRestoreActivationJournalStore,
      observer: profileRecoveryOperationalObserver,
      transaction: profileRestoreActivationTransaction,
      withTerminalAuthority: (journal, use) => withRestoreTerminalAuthority(profileRestoreActivationTransaction, journal, use),
      withRollbackAuthority: (journal, use) => withRestoreRollbackAuthority(profileRestoreActivationTransaction,
        profileRestoreActivationJournalStore, profileSnapshotPaths.restoreFailedRoot, 'profileRestore', journal, use),
    });
  const workspaceReplacementRuntimePaths = deriveWorkspaceBackupReplacementRuntimePaths(
    options.userDataPath, activeWorkspace.workspaceId,
  );
  const workspaceReplacementStartupRecovery =
    createWorkspaceBackupReplacementStartupRecovery({
      observer: profileRecoveryOperationalObserver,
      paths: workspaceReplacementRuntimePaths,
      withTerminalAuthority: (journal, use): Promise<void> => withRestoreTerminalAuthority(
        workspaceReplacementStartupRecovery.activation.transaction, journal, use, true,
      ),
      withRollbackAuthority: (journal, use): Promise<void> => withRestoreRollbackAuthority(
        workspaceReplacementStartupRecovery.activation.transaction, workspaceReplacementStartupRecovery.journalStore,
        workspaceReplacementRuntimePaths.activationFailedRoot, 'workspaceReplacement', journal, use,
      ),
      withRolledBackCleanupAuthority: (journal, use): Promise<void> => withWorkspaceRolledBackCleanupAuthority(journal, use),
    });
  const secretFilePath = join(
    workspaceRuntimeRoot,
    'secrets',
    'company-email-smtp-v1.dat',
  );
  const encryptedSecretFile = createPackagedSmokeSecretFileStore(
    secretFilePath,
    smokeMode,
  );
  const smokePdfPath = join(
    installationRuntimeRoot,
    'smoke',
    'approved-invoice-smoke.pdf',
  );
  const smokeSupportBundlePath = resolvePackagedSmokeSupportBundlePath(options.smokeConfiguration);
  const secretBrokerChannel = new MessageChannelMain();
  const secretBrokerGenerationId = randomUUID();
  const invoicePdfArchiveBrokerChannel = new MessageChannelMain();
  const profileSnapshotBrokerChannel = new MessageChannelMain();
  const profileSnapshotBrokerClient = new ProfileSnapshotBrokerClient(
    createProfileSnapshotBrokerTransport(profileSnapshotBrokerChannel.port1),
  );
  const profileInspectionRunnerPath = join(options.applicationPath, 'dist', 'runtime', 'profileInspectionRunner.js');
  const profileInspectionDeployment = await createProfileInspectionDeployment({ backendRoot, resourcesRoot: options.resourcesPath });
  const inspectionExceptionObservation = options.observeStartupException === undefined ? {} : {
    observeException(error: unknown) {
      if (!workspaceStartupAccepted) options.observeStartupException?.(error, 'runtimeStartup', [runtimeSessionSecret]);
    },
  };
  function captureInspectionTarget(): OwnedProfileInspectionTarget {
    options.assertSingleInstanceOwnership();
    const lineage = activeWorkspace.registeredLineageIdentity ??
      (workspaceStartupAccepted && activeProfileValidation !== undefined
        ? { formatVersion: 1 as const, profileId: activeProfileValidation.profileId } : undefined);
    if (lineage === undefined) return Object.freeze({ kind: 'unbound' });
    const workspaceId = activeWorkspace.workspaceId;
    const profileId = lineage.profileId;
    const registry = new WorkspaceRegistryStore({ installationRoot: options.userDataPath,
      filePath: join(options.userDataPath, WORKSPACE_REGISTRY_FILE_NAME) });
    const startupSelection = !workspaceStartupAccepted && workspaceRestoreSelectionRequired
      ? workspaceRestoreSelection : undefined;
    const startupSelectionRequired = !workspaceStartupAccepted && workspaceRestoreSelectionRequired;
    let pinned: ReadOnlyJournalSlots<LocalWorkspaceRegistry> | undefined;
    return captureOwnedProfileInspectionTarget({ kind: 'bound', installationRoot: options.userDataPath,
      workspaceId, lineageIdentity: lineage,
      async assertSelectionCurrent(assertPhaseCurrent) {
        const assertCurrent = () => { assertPhaseCurrent(); options.assertSingleInstanceOwnership(); };
        assertCurrent();
        if (startupSelectionRequired) {
          if (startupSelection === undefined || workspaceRestoreSelection !== startupSelection) {
            throw new Error('PROFILE_RESTORE_RECOVERY_REQUIRED');
          }
          try { await startupSelection.assertCurrent(assertCurrent); }
          catch (error) { restoreRuntimeRecoveryBlocked = true; throw error; }
        }
        assertCurrent();
        const slots = await registry.inspectSlots(assertCurrent);
        assertCurrent();
        const selected = (slots.current ?? slots.backup ?? slots.next)?.value;
        const entry = selected?.workspaces.find(value => value.workspaceId === workspaceId);
        if (selected?.activeWorkspaceId !== workspaceId || entry?.lineageIdentity.profileId !== profileId) {
          throw new Error('PROFILE_INSPECTION_PROTOCOL_INVALID');
        }
        if (pinned !== undefined) for (const slot of ['current', 'next', 'backup'] as const) {
          const before = pinned[slot], after = slots[slot];
          if (before === undefined ? after !== undefined : after === undefined ||
              before.identity === undefined || after.identity === undefined ||
              !sameCrashSafeFileSlotIdentity(before.identity, after.identity) ||
              !Buffer.from(before.bytes).equals(Buffer.from(after.bytes))) {
            throw new Error('PROFILE_INSPECTION_PROTOCOL_INVALID');
          }
        }
        pinned ??= slots;
        assertCurrent();
      },
    });
  }
  const profileSnapshotInspectionClient = new ProfileSnapshotInspectionClient({
    ...inspectionExceptionObservation,
    broker: profileSnapshotBrokerClient,
    stagingRoot: profileSnapshotPaths.stagingRoot,
    runnerPath: profileInspectionRunnerPath,
    deployment: profileInspectionDeployment,
    assertMainInstance: options.assertSingleInstanceOwnership,
    captureSourceTarget: captureInspectionTarget,
    acquireReservation: ({ operationRoot, signal }) => acquireDesktopWorkspaceReservation({
      userDataRoot: operationRoot, signal,
      assertSingleInstanceOwnership: options.assertSingleInstanceOwnership,
    }),
  });
  let updateRollbackTerminalValidation: Parameters<typeof withProfileRestoreTerminalAuthority>[0]['beforeUpdateRollbackMigrations'];
  let restoreRuntimeRecoveryBlocked = false;
  let workspaceRolledBackValidationFailed = false;
  let workspaceTerminalWorkUnsettled = false;
  let workspaceRestoreSelection: Awaited<ReturnType<typeof prepareDesktopWorkspaceRestoreSelection>> | undefined;
  let workspaceRestoreSelectionRequired = false;
  const retainWorkspaceRestoreOwner = () => {
    restoreRuntimeRecoveryBlocked = true;
    workspaceReservation.invalidate();
  };
  const assertWorkspaceRestoreSelection = async (assertCurrent: () => void) => {
    if (!workspaceRestoreSelectionRequired || workspaceRestoreSelection === undefined) {
      throw new Error('PROFILE_RESTORE_RECOVERY_REQUIRED');
    }
    try { await workspaceRestoreSelection.assertCurrent(assertCurrent); }
    catch (error) { restoreRuntimeRecoveryBlocked = true; throw error; }
  };
  let acceptedSelectorProfileId: string | undefined;
  let activeValidationOwner: {
    release(): Promise<void>;
    assertCurrent(): void;
  } | undefined;
  let workspaceRolledBackValidation: OwnedActiveProfileContinuation | undefined;
  async function validateStartupActiveProfile(
    afterValidation?: () => Promise<void>,
    beforeUpdateRollbackMigrations?: Parameters<typeof validateOwnedActiveProfile>[0]['beforeUpdateRollbackMigrations'],
    useValidatedProfile?: (authority: OwnedActiveProfileContinuation) => Promise<void>,
  ): Promise<Readonly<OwnedActiveProfileValidation>> {
    assertStartupAuthority();
    const lease = await workspaceMaintenanceLease.acquire('restore');
    const owner = { release: () => lease.release(), assertCurrent: workspaceMaintenanceLease.captureCurrentOwner(['restore']) };
    activeValidationOwner = owner;
    // Failure retains this owner until stopped-backend rollback or runtime shutdown.
    const validation = await validateOwnedActiveProfile({
      snapshotClient: profileSnapshotInspectionClient, maintenanceLease: workspaceMaintenanceLease,
      assertBorrowedRestoreOwner: owner.assertCurrent, assertAuthority: assertStartupAuthority,
      assertLineage: profileId => {
        if (acceptedSelectorProfileId === undefined) activeWorkspace.assertCanAccept(profileId);
        else if (profileId !== acceptedSelectorProfileId) throw new WorkspaceSwitchError('WORKSPACE_SWITCH_RECOVERY_REQUIRED');
      },
      ...(beforeUpdateRollbackMigrations === undefined ? {} : { beforeUpdateRollbackMigrations }),
      ...(useValidatedProfile === undefined ? {} : { useValidatedProfile: async (authority: OwnedActiveProfileContinuation) => {
        await afterValidation?.();
        authority.assertMutationCurrent();
        await useValidatedProfile(authority);
      } }),
    });
    if (useValidatedProfile === undefined) await afterValidation?.();
    assertStartupAuthority(); owner.assertCurrent();
    await owner.release();
    if (activeValidationOwner === owner) activeValidationOwner = undefined;
    return validation;
  }
  async function withWorkspaceRolledBackCleanupAuthority(
    journal: Parameters<ProfileRestoreRolledBackCleanup>[0],
    use: Parameters<ProfileRestoreRolledBackCleanup>[1],
  ): Promise<void> {
    const validation = workspaceRolledBackValidation;
    if (validation === undefined || journal.phase !== 'rolledBack' || !workspaceRestoreSelectionRequired) {
      throw new Error('PROFILE_RESTORE_RECOVERY_REQUIRED');
    }
    const assertCurrent = () => {
      try {
        assertStartupAuthority();
        if (workspaceRolledBackValidation !== validation || restoreRuntimeRecoveryBlocked) {
          throw new Error('PROFILE_RESTORE_RECOVERY_REQUIRED');
        }
        validation.assertMutationCurrent();
      } catch (error) {
        validation.reportFirstFailure(error);
        restoreRuntimeRecoveryBlocked = true;
        throw error;
      }
    };
    try {
      assertCurrent();
      await use(async () => {
        assertCurrent();
        await assertWorkspaceRestoreSelection(assertCurrent);
        assertCurrent();
        await validation.assertCurrent();
        assertCurrent();
      }, assertCurrent);
      assertCurrent();
    } catch (error) {
      validation.reportFirstFailure(error);
      restoreRuntimeRecoveryBlocked = true;
      throw error;
    }
  }
  async function withRestoreRollbackAuthority(
    transaction: Pick<ProfileRestoreActivationTransaction, 'prepareColdRollbackAnchor' | 'readRollbackRecoverySources'>,
    journalStore: Pick<ProfileRestoreActivationJournalStore, 'peek'>,
    failedRoot: string,
    layout: Parameters<typeof createProfileRestoreOriginalContentAdmission>[0]['layout'],
    journal: Parameters<ProfileRestoreRollbackAcceptance>[0],
    use: Parameters<ProfileRestoreRollbackAcceptance>[1],
    additionalAuthority?: { assertCurrent(): void; assertExternal(): Promise<void> },
  ): Promise<void> {
    try {
      const validationOwner = activeValidationOwner;
      validationOwner?.assertCurrent();
      // Callers have stopped their writer; pending inspectors must also exit before new file authority.
      await profileSnapshotInspectionClient.shutdown();
      await workspaceReservation.assertMainOwned();
      await withProfileRestoreColdRollbackAuthority({
        journal, journalStore, transaction, maintenanceLease: workspaceMaintenanceLease,
        ...(layout !== 'workspaceReplacement' || !workspaceRestoreSelectionRequired ? {} : {
          operationSelection: { deadline: performance.now() + profileInspectionWorkMilliseconds,
            assertOperationSelection: assertWorkspaceRestoreSelection, onUnsettledWork: retainWorkspaceRestoreOwner },
        }),
        ...(validationOwner === undefined ? {} : { assertBorrowedRestoreOwner: validationOwner.assertCurrent }),
        assertAuthority() {
          assertStartupAuthority();
          additionalAuthority?.assertCurrent();
        },
        assertContent: createProfileRestoreOriginalContentAdmission({
          ...inspectionExceptionObservation,
          target: captureInspectionTarget(),
          operationId: journal.operationId, workspaceRoot: activeWorkspace.workspaceRoot, failedRoot, layout,
          journalStore, transaction, runnerPath: profileInspectionRunnerPath, deployment: profileInspectionDeployment,
          assertLineage: profileId => activeWorkspace.assertCanAccept(profileId),
        }),
        async assertMainOwned() {
          assertStartupAuthority();
          await additionalAuthority?.assertExternal();
          await workspaceReservation.assertMainOwned();
          await updateRollbackTerminalValidation?.assertCurrent();
          assertStartupAuthority();
        },
        acquireReservation: (userDataRoot, expectedIdentity, signal) => acquireDesktopWorkspaceReservation({
          userDataRoot, expectedIdentity, signal, assertSingleInstanceOwnership: assertStartupAuthority,
        }),
        observer: profileRecoveryOperationalObserver,
      }, use);
      if (validationOwner !== undefined) {
        assertStartupAuthority(); validationOwner.assertCurrent();
        await validationOwner.release();
        activeValidationOwner = undefined;
      }
      // Restoring absence must not authorize selecting another business runtime.
      if (!journal.hadActiveDatabase) restoreRuntimeRecoveryBlocked = true;
    } catch (error) {
      restoreRuntimeRecoveryBlocked = true;
      throw error;
    }
  }
  function withRestoreTerminalAuthority(
    transaction: Pick<ProfileRestoreActivationTransaction, 'readTerminalCleanupCensus' | 'assertTerminalCleanupCensus'>,
    journal: Parameters<ProfileRestoreTerminalAcceptance>[0],
    use: Parameters<ProfileRestoreTerminalAcceptance>[1],
    workspaceReplacement = false,
  ): Promise<void> {
    return withProfileRestoreTerminalAuthority({
      journal, transaction, maintenanceLease: workspaceMaintenanceLease,
      snapshotClient: profileSnapshotInspectionClient,
      ...(!workspaceReplacement || !workspaceRestoreSelectionRequired ? {} : { operationSelection: {
        assertOperationSelection: assertWorkspaceRestoreSelection,
        onUnsettledWork() {
          // The live child's reservation must first return through the existing stop/reclaim path.
          workspaceTerminalWorkUnsettled = true;
          restoreRuntimeRecoveryBlocked = true;
        },
      } }),
      ...(updateRollbackTerminalValidation === undefined ? {} : {
        beforeUpdateRollbackMigrations: updateRollbackTerminalValidation,
      }),
      assertAuthority: assertStartupAuthority,
      assertLineage: profileId => activeWorkspace.assertCanAccept(profileId),
      acquireReservation: (userDataRoot, expectedIdentity, signal) => acquireDesktopWorkspaceReservation({
        userDataRoot, expectedIdentity, signal, assertSingleInstanceOwnership: assertStartupAuthority,
      }),
    }, use);
  }
  const safeStorageStringProtector = new SafeStorageStringProtector(
    safeStorage,
  );
  const recoveryPointStore = new RecoveryPointStore({
    keyProtector: new RecoveryPointKeyProtector(
      safeStorageStringProtector,
    ),
    quarantineRoot: profileSnapshotPaths.quarantineRoot,
    recoveryRoot: profileSnapshotPaths.recoveryPointsRoot,
    stagingRoot: profileSnapshotPaths.stagingRoot,
    validator: profileSnapshotInspectionClient,
  });
  const recoveryPointRotation = new RecoveryPointRotationService({
    readDurableProtectedArtifactIds: () =>
      readUpdateProtectedRecoveryPointReferences(
        updateJournalStore,
        directSetupMigrationRecoveryStore,
      ),
    recoveryRoot: profileSnapshotPaths.recoveryPointsRoot,
    store: recoveryPointStore,
  });
  const recoveryPointService = new RecoveryPointService({
    appVersion: desktopAppVersion,
    observer: profileRecoveryOperationalObserver,
    profileSnapshotClient: profileSnapshotInspectionClient,
    rotation: recoveryPointRotation,
    stagingRoot: profileSnapshotPaths.stagingRoot,
    store: recoveryPointStore,
  });
  const recoveryPointScheduler = new RecoveryPointScheduler({
    cleanShutdownMarker: new RecoveryPointCleanShutdownMarker(
      profileSnapshotPaths.recoveryPointCleanShutdownMarkerPath,
    ),
    observer: profileRecoveryOperationalObserver,
    recoveryPointService,
    maintenanceLease: workspaceMaintenanceLease,
  });
  let backendStartupControl: DesktopBackendStartupControl | undefined;
  let updateRecoveryRelaunchRequested = false;
  let updateBinaryRollbackHandoffRequested = false;
  let workspaceActivationMigrationRelaunchRequested = false;
  const recoveryPointRestoreStagingService =
    new RecoveryPointRestoreStagingService({
      profileSnapshotClient: profileSnapshotInspectionClient,
      store: recoveryPointStore,
    });
  const updateRestoreActivationService =
    new ProfileRestoreActivationService({
      async assertRuntimeAuthority(runtimeStopped) {
        assertStartupAuthority();
        if (runtimeStopped) await workspaceReservation.assertMainOwned();
        assertStartupAuthority();
      },
      observer: profileRecoveryOperationalObserver,
      profileSnapshotClient: profileSnapshotInspectionClient,
      relaunchApplication() {
        updateRecoveryRelaunchRequested = true;
        options.relaunchApplication();
      },
      stagingService: recoveryPointRestoreStagingService,
      async stopBusinessRuntime(operationId) {
        if (backendStartupControl === undefined) {
          throw new Error('UPDATE_ROLLBACK_RUNTIME_UNAVAILABLE');
        }
        profileSnapshotInspectionClient.closeAdmission();
        await secretBrokerHandle.sealAndDrain();
        await recoveryPointScheduler.stopChecks();
        await profileSnapshotInspectionClient.shutdown();
        await profileSnapshotBrokerClient.assertRestoreMaintenance(operationId);
        await backendStartupControl.stopStartupRuntime();
      },
      transaction: profileRestoreActivationTransaction,
    });
  const updateProfileProtection = createProfileProtectionComposition({
    validateActiveProfile: () => validateStartupActiveProfile(),
    validateActiveProfileForRollback: context => validateStartupActiveProfile(undefined, context),
    validateActiveProfileForUpdate: context => validateUpdateActiveProfile({
      context, snapshotClient: profileSnapshotInspectionClient, maintenanceLease: workspaceMaintenanceLease,
      assertAuthority() {
        if (shutdownStarted) throw new Error('ACTIVE_PROFILE_VALIDATION_FAILED');
        options.assertSingleInstanceOwnership();
      },
      assertLineage: profileId => activeWorkspace.assertCanAccept(profileId),
    }),
    directSetupRecoveryStore: directSetupMigrationRecoveryStore,
    profileSnapshotClient: profileSnapshotBrokerClient,
    recoveryPointService,
    async restoreRecoveryPoint(input) {
      await input.assertAuthority?.();
      await recoveryPointRestoreStagingService.stage({
        artifactId: input.recoveryPointReference,
        expectedMigrationChainIdentity:
          input.expectedMigrationChainIdentity,
        operationId: input.operationId,
      });
      await input.assertAuthority?.();
      return updateRestoreActivationService.activate(input.operationId, input.assertAuthority);
    },
    updateJournalStore,
  });
  const handoffProfileProtection =
    createW6b2PackagedHandoffProfileProtection(
      updateProfileProtection,
      w6b2PackagedFaultInjection,
    );
  const localUpdatePackageCache =
    options.releaseInfo === undefined
      ? undefined
      : createLocalUpdatePackageCacheComposition({
          releaseInfo: options.releaseInfo,
          resourcesPath: options.resourcesPath,
          systemRoot: process.env.SystemRoot,
          userDataPath: options.userDataPath,
        });
  const updateObserver = createUpdateOperationalObserver({
    identity: desktopOperationalIdentity,
    logger: desktopOperationalLogger,
  });
  const firstStartUpdateCoordinator =
    options.releaseInfo === undefined || localUpdatePackageCache === undefined
      ? undefined
      : new FirstStartUpdateCoordinator({
          acceptedBuildStore: acceptedSelectorStartup === undefined ? acceptedBuildMetadataStore : {
            read: acceptedSelectorStartup.readAcceptedBuild, write: acceptedSelectorStartup.rejectWrite,
          },
          buildInfo: options.buildInfo,
          cache: localUpdatePackageCache,
          directSetupRecoveryStore: acceptedSelectorStartup === undefined ? directSetupMigrationRecoveryStore : {
            read: acceptedSelectorStartup.readDirectSetupRecovery,
            write: acceptedSelectorStartup.rejectWrite, clear: acceptedSelectorStartup.rejectWrite,
          },
          journalStore: acceptedSelectorStartup === undefined ? updateJournalStore : {
            read: acceptedSelectorStartup.readUpdateJournal, write: acceptedSelectorStartup.rejectWrite,
          },
          observer: updateObserver,
          ...startupExceptionObservation,
          profileProtection: updateProfileProtection,
          readSecretStorageIdentity: () =>
            readEncryptedSecretStorageIdentity(encryptedSecretFile),
          releaseInfo: options.releaseInfo,
        });
  const updateBusinessRollbackCoordinator =
    options.releaseInfo === undefined
      ? undefined
      : new UpdateBusinessRollbackCoordinator({
          journalStore: updateJournalStore,
          observer: updateObserver,
          profileProtection: updateProfileProtection,
          releaseInfo: options.releaseInfo,
        });
  const updateBinaryRollbackCoordinator =
    options.releaseInfo === undefined || localUpdatePackageCache === undefined
      ? undefined
      : new UpdateBinaryRollbackCoordinator({
          cache: localUpdatePackageCache,
          journalStore: acceptedSelectorStartup === undefined ? updateJournalStore : {
            read: acceptedSelectorStartup.readUpdateJournal, write: acceptedSelectorStartup.rejectWrite,
          },
          launchInstaller: ({ failedPackage, rollbackPackage }) =>
            Promise.resolve().then(() => {
              w6b2PackagedFaultInjection?.failBinaryRollbackLaunchIfRequested();
              const progressFilePath =
                resolveW6b2PackagedRollbackProgressPath(
                  options.w6b2PackagedProof?.configuration,
                );
              return launchWindowsInstallerRollback({
                failedPackagePath: failedPackage.packagePath,
                failedProductCode: failedPackage.productCode,
                launcherProcessId: process.pid,
                ...(progressFilePath === undefined
                  ? {}
                  : { progressFilePath }),
                rollbackPackagePath: rollbackPackage.packagePath,
                rollbackScriptPath: join(
                  options.resourcesPath,
                  'update-runtime',
                  'rollbackWindowsInstaller.ps1',
                ),
                systemRoot: process.env.SystemRoot,
              });
            }),
          observer: updateObserver,
          releaseInfo: options.releaseInfo,
        });
  let applicationWindow: BrowserWindow | undefined;
  let pdfPreviewController: InvoicePdfPreviewWindowController | undefined;
  let operationalLogFolderCapability:
    | OperationalLogFolderCapability
    | undefined;
  let operationalLogFailureCapability: ReturnType<typeof createOperationalLogFailureCapability> | undefined;
  let invoicePdfArchiveCapability:
    | InvoicePdfArchiveCapability
    | undefined;
  let supportBundleCapability: SupportBundleCapability | undefined;
  let localUpdateSelectionCapability:
    | LocalUpdateSelectionCapability
    | undefined;
  let backupPasswordWindowController:
    | BackupPasswordWindowController
    | undefined;
  let profileBackupCapability: ProfileBackupCapability | undefined;
  let workspaceManagementCapability:
    | WorkspaceManagementCapability
    | undefined;
  let shutdownStarted = false;
  let shutdownTask: Promise<void> | undefined;
  let workspaceStartupAccepted = false;
  let targetBuildAccepted = false;
  let registryPromotionHandoff = false;
  let registryPromotionStop: ReturnType<DesktopBackendHandle['stop']> | undefined;
  let restoredProfileAwaitingDecision = false;
  let workspaceReplacementRecoveryAmbiguous = false;

  await Promise.all(
    [
      profileSnapshotPaths.quarantineRoot,
      profileSnapshotPaths.stagingRoot,
    ].map((path) =>
      mkdir(path, {
        mode: 0o700,
        recursive: true,
      }),
    ),
  );
  const [
    pendingProfileRestoreJournal,
    pendingUpdateJournal,
    pendingWorkspaceReplacementJournal,
  ] =
    await Promise.all([
      profileRestoreActivationJournalStore.peek(),
      readStartupUpdateJournal(),
      workspaceReplacementStartupRecovery.journalStore.peek(),
    ]);
  await rollbackStartupAdmission?.assertCurrent();
  if (rollbackStartupAdmission !== undefined &&
      !isDeepStrictEqual(pendingUpdateJournal, rollbackStartupAdmission.selectedJournal)) {
    throw new Error('UPDATE_JOURNAL_CONFLICT');
  }
  let startupRecoveryAuthority: ReturnType<typeof resolveStartupRecoveryAuthority>;
  try {
    startupRecoveryAuthority = resolveStartupRecoveryAuthority({
      profileRestoreJournal: pendingProfileRestoreJournal,
      updateJournal: pendingUpdateJournal,
      workspaceReplacementRecoveryPending:
        pendingWorkspaceReplacementJournal !== undefined,
    });
  } catch (error) {
    if (!(error instanceof StartupRecoveryAuthorityConflictError)) {
      throw error;
    }
    return createUpdateRecoveryComposition({
      applicationPath: options.applicationPath,
      architecture: process.arch,
      createWindow: (windowOptions) => new BrowserWindow(windowOptions),
      electronVersion: process.versions.electron,
      input: {
        appVersion: desktopAppVersion,
        buildRevision: options.buildInfo.buildRevision,
        errorCode: 'UPDATE_RECOVERY_AUTHORITY_CONFLICT',
        rollbackPackageSelectionAllowed: false,
      },
      ipcMain,
      logsRoot: operationalLogsRoot,
      openPath: dependencies.openPath,
      quitApplication: options.quitApplication,
      showOpenDialog: dependencies.showOpenDialog,
      showSaveDialog: dependencies.showSaveDialog,
    });
  }
  if (
    pendingUpdateJournal?.state === 'failedSafe' ||
    pendingUpdateJournal?.state === 'recoveryRequired' ||
    pendingUpdateJournal?.state === 'rollbackPackageRequired'
  ) {
    const recoveryLifecycle = createUpdateRecoveryComposition({
      applicationPath: options.applicationPath,
      architecture: process.arch,
      createWindow: (windowOptions) => new BrowserWindow(windowOptions),
      electronVersion: process.versions.electron,
      input: {
        appVersion: desktopAppVersion,
        buildRevision: options.buildInfo.buildRevision,
        errorCode:
          pendingUpdateJournal.state === 'rollbackPackageRequired'
            ? 'UPDATE_ROLLBACK_PACKAGE_REQUIRED'
            : 'UPDATE_RECOVERY_REQUIRED',
        rollbackPackageSelectionAllowed:
          pendingUpdateJournal.state === 'rollbackPackageRequired',
      },
      ipcMain,
      logsRoot: operationalLogsRoot,
      openPath: dependencies.openPath,
      quitApplication: options.quitApplication,
      ...(pendingUpdateJournal.state === 'rollbackPackageRequired' &&
      updateBinaryRollbackCoordinator !== undefined
        ? { rollbackCoordinator: updateBinaryRollbackCoordinator }
        : {}),
      showOpenDialog: dependencies.showOpenDialog,
      showSaveDialog: dependencies.showSaveDialog,
    });
    const proofConfiguration =
      options.w6b2PackagedProof?.configuration;
    if (
      pendingUpdateJournal.state === 'failedSafe' &&
      proofConfiguration?.controlFormatVersion === 2 &&
      proofConfiguration.faultScenario === 'binaryRollbackFailure' &&
      proofConfiguration.phase === 'failedSafeVerification'
    ) {
      await options.w6b2PackagedProof!.reportResult({
        faultScenario: proofConfiguration.faultScenario,
        formatVersion: 2,
        phase: proofConfiguration.phase,
        status: 'completed',
      });
    }
    return recoveryLifecycle;
  }
  const activeProfileRestoreStartupRecovery =
    startupRecoveryAuthority === 'workspaceReplacement'
      ? workspaceReplacementStartupRecovery.recovery
      : profileRestoreStartupRecovery;
  const selectedRestoreJournal = startupRecoveryAuthority === 'workspaceReplacement'
    ? pendingWorkspaceReplacementJournal : pendingProfileRestoreJournal;
  workspaceRestoreSelectionRequired = startupRecoveryAuthority === 'workspaceReplacement' && selectedRestoreJournal !== undefined;
  if (workspaceRestoreSelectionRequired && selectedRestoreJournal!.phase === 'failedSafe') {
    throw new Error('PROFILE_RESTORE_RECOVERY_REQUIRED');
  }
  const captureWorkspaceRestoreSelection = async (
    assertPhaseCurrent: () => void, work: Readonly<{ deadline: number } | { signal: AbortSignal }>,
  ) => {
    if (!workspaceRestoreSelectionRequired || selectedRestoreJournal === undefined) throw new Error('PROFILE_RESTORE_RECOVERY_REQUIRED');
    const expected = captureProfileRestoreActivationJournal(selectedRestoreJournal);
    try {
      return await prepareDesktopWorkspaceRestoreSelection({
        selection: { userDataRoot: options.userDataPath, operationId: expected.operationId,
          workspaceId: activeWorkspace.workspaceId, lineageIdentity: activeWorkspace.registeredLineageIdentity,
          mode: activeWorkspace.mode,
          ...(activeWorkspace.switchContext === undefined ? {} : { switchContext: activeWorkspace.switchContext }),
        },
        sources: {
          registry: new WorkspaceRegistryStore({ installationRoot: options.userDataPath,
            filePath: join(options.userDataPath, WORKSPACE_REGISTRY_FILE_NAME) }),
          switchJournal: new WorkspaceSwitchJournalStore(options.userDataPath),
        },
        maintenanceLease: workspaceMaintenanceLease, ...work,
        assertAuthority: assertPhaseCurrent,
        async assertMainOwned() {
          assertPhaseCurrent();
          if ('deadline' in work) await workspaceReservation.assertMainOwned();
          assertPhaseCurrent();
        },
        async assertJournalSelection() {
          assertPhaseCurrent();
          assertProfileRestoreActivationJournalMatches(expected, await workspaceReplacementStartupRecovery.journalStore.peek());
          assertPhaseCurrent();
        },
        onUnsettledWork: retainWorkspaceRestoreOwner,
      });
    } catch (error) { restoreRuntimeRecoveryBlocked = true; throw error; }
  };
  let coldWorkspaceRestoreSelection: ProfileRestoreColdOperationSelection | undefined;
  if (workspaceRestoreSelectionRequired && selectedRestoreJournal!.phase !== 'accepted') {
    const deadline = performance.now() + profileInspectionWorkMilliseconds;
    workspaceRestoreSelection = await captureWorkspaceRestoreSelection(assertStartupAuthority, { deadline });
    coldWorkspaceRestoreSelection = { deadline, assertOperationSelection: assertWorkspaceRestoreSelection,
      onUnsettledWork: retainWorkspaceRestoreOwner };
  }
  const profileRestoreStartupMode = selectedRestoreJournal !== undefined &&
    (profileRestoreForwardActivationPhases as readonly string[]).includes(selectedRestoreJournal.phase)
    ? await prepareProfileRestoreColdForwardRecovery({
        journal: selectedRestoreJournal,
        stagingRoot: startupRecoveryAuthority === 'workspaceReplacement'
          ? workspaceReplacementRuntimePaths.activationStagingRoot : profileSnapshotPaths.stagingRoot,
        journalStore: startupRecoveryAuthority === 'workspaceReplacement'
          ? workspaceReplacementStartupRecovery.journalStore : profileRestoreActivationJournalStore,
        maintenanceLease: workspaceMaintenanceLease,
        ...(coldWorkspaceRestoreSelection === undefined ? {} : { operationSelection: coldWorkspaceRestoreSelection }),
        assertAuthority: assertStartupAuthority,
        assertContent: createProfileRestoreColdContentAdmission({
          ...inspectionExceptionObservation,
          target: captureInspectionTarget(),
          operationId: selectedRestoreJournal.operationId,
          workspaceRoot: activeWorkspace.workspaceRoot,
          stagingRoot: startupRecoveryAuthority === 'workspaceReplacement'
            ? workspaceReplacementRuntimePaths.activationStagingRoot : profileSnapshotPaths.stagingRoot,
          journalStore: startupRecoveryAuthority === 'workspaceReplacement'
            ? workspaceReplacementStartupRecovery.journalStore : profileRestoreActivationJournalStore,
          transaction: startupRecoveryAuthority === 'workspaceReplacement'
            ? workspaceReplacementStartupRecovery.activation.transaction : profileRestoreActivationTransaction,
          runnerPath: profileInspectionRunnerPath,
          deployment: profileInspectionDeployment,
          assertLineage: profileId => activeWorkspace.assertCanAccept(profileId),
        }),
        async assertMainOwned() {
          assertStartupAuthority();
          await workspaceReservation.assertMainOwned();
          assertStartupAuthority();
        },
        acquireReservation: operationRoot => acquireDesktopWorkspaceReservation({
          userDataRoot: operationRoot,
          assertSingleInstanceOwnership: assertStartupAuthority,
          signal: new AbortController().signal,
        }),
        recovery: activeProfileRestoreStartupRecovery,
        observer: profileRecoveryOperationalObserver,
      })
    : selectedRestoreJournal !== undefined &&
      (selectedRestoreJournal.phase === 'rollbackStarting' || selectedRestoreJournal.phase === 'rolledBack')
      ? await prepareProfileRestoreColdRollbackRecovery({
          journal: selectedRestoreJournal,
          journalStore: startupRecoveryAuthority === 'workspaceReplacement'
            ? workspaceReplacementStartupRecovery.journalStore : profileRestoreActivationJournalStore,
          transaction: startupRecoveryAuthority === 'workspaceReplacement'
            ? workspaceReplacementStartupRecovery.activation.transaction : profileRestoreActivationTransaction,
          maintenanceLease: workspaceMaintenanceLease,
          ...(coldWorkspaceRestoreSelection === undefined ? {} : { operationSelection: coldWorkspaceRestoreSelection }),
          assertAuthority: assertStartupAuthority,
          assertContent: createProfileRestoreOriginalContentAdmission({
            ...inspectionExceptionObservation,
            target: captureInspectionTarget(),
            operationId: selectedRestoreJournal.operationId,
            workspaceRoot: activeWorkspace.workspaceRoot,
            failedRoot: startupRecoveryAuthority === 'workspaceReplacement'
              ? workspaceReplacementRuntimePaths.activationFailedRoot : profileSnapshotPaths.restoreFailedRoot,
            layout: startupRecoveryAuthority === 'workspaceReplacement' ? 'workspaceReplacement' : 'profileRestore',
            journalStore: startupRecoveryAuthority === 'workspaceReplacement'
              ? workspaceReplacementStartupRecovery.journalStore : profileRestoreActivationJournalStore,
            transaction: startupRecoveryAuthority === 'workspaceReplacement'
              ? workspaceReplacementStartupRecovery.activation.transaction : profileRestoreActivationTransaction,
            runnerPath: profileInspectionRunnerPath,
            deployment: profileInspectionDeployment,
            assertLineage: profileId => activeWorkspace.assertCanAccept(profileId),
          }),
          async assertMainOwned() {
            assertStartupAuthority();
            await workspaceReservation.assertMainOwned();
            assertStartupAuthority();
          },
          acquireReservation: (userDataRoot, expectedIdentity, signal) => acquireDesktopWorkspaceReservation({
            userDataRoot, expectedIdentity, signal, assertSingleInstanceOwnership: assertStartupAuthority,
          }),
          recovery: activeProfileRestoreStartupRecovery,
          observer: profileRecoveryOperationalObserver,
        })
      : await activeProfileRestoreStartupRecovery.prepareBeforeBackend(undefined, selectedRestoreJournal);
  const restoredProfileMigrationAuthorized =
    ((startupRecoveryAuthority === 'profileRestore' || startupRecoveryAuthority === 'updateBusinessRollback') &&
      profileRestoreStartupMode === 'validateRestoredProfile') ||
    (startupRecoveryAuthority === 'updateBusinessRollback' && profileRestoreStartupMode === 'validateAcceptedProfile');
  const isWorkspaceActivationReplacementRecovery =
    startupRecoveryAuthority === 'workspaceReplacement' &&
    activeWorkspace.mode === 'targetValidation';
  const isLegacyRegisteredWorkspaceRestoreRecovery =
    startupRecoveryAuthority === 'profileRestore' &&
    activeWorkspace.mode === 'normal';
  const shouldDeferRestoredProfileAcceptance =
    (profileRestoreStartupMode === 'validateRestoredProfile' || profileRestoreStartupMode === 'validateAcceptedProfile') &&
    (isWorkspaceActivationReplacementRecovery ||
      isLegacyRegisteredWorkspaceRestoreRecovery);
  if (
    activeWorkspace.mode === 'targetValidation' &&
    startupRecoveryAuthority !== 'none' &&
    startupRecoveryAuthority !== 'workspaceReplacement'
  ) {
    throw new WorkspaceSwitchError('WORKSPACE_SWITCH_RECOVERY_REQUIRED');
  }
  let selectorCandidateRollbackState: 'unused' | 'active' | 'complete' | 'failed' = 'unused';
  let drainSelectorCandidateSecrets: (() => Promise<void>) | undefined;
  async function completeSelectorCandidateRollback(receipt: WorkspaceActivationMigrationRecoveryReceipt): Promise<void> {
    try {
      assertStartupAuthority();
      if (selectorCandidateRollbackState !== 'unused' || startupRecoveryAuthority !== 'none' ||
          pendingProfileRestoreJournal !== undefined || pendingWorkspaceReplacementJournal !== undefined ||
          profileRestoreStartupMode !== 'normal' || selectorCandidateTarget === undefined ||
          selectorCandidateTarget.targetWorkspaceId !== selectorCandidateTarget.workspaceId ||
          profileRestoreStartupRecovery.readAcceptanceState() !== 'notStarted' ||
          workspaceReplacementStartupRecovery.recovery.readAcceptanceState() !== 'notStarted' ||
          drainSelectorCandidateSecrets === undefined ||
          (receipt.kind !== 'noActivation' && receipt.kind !== 'rolledBack')) {
        throw new WorkspaceSwitchError('WORKSPACE_SWITCH_RECOVERY_REQUIRED');
      }
      selectorCandidateRollbackState = 'active';
      const selected = receipt.kind === 'rolledBack' ? captureProfileRestoreActivationJournal(receipt.journal) : undefined;
      if (selected !== undefined && (selected.operationId !== selectorCandidateTarget.operationId ||
          selected.phase !== 'rolledBack' || !selected.hadActiveDatabase)) {
        throw new WorkspaceSwitchError('WORKSPACE_SWITCH_RECOVERY_REQUIRED');
      }
      const assertCandidateSelection = () => {
        assertStartupAuthority();
        if (selectorCandidateRollbackState !== 'active') throw new WorkspaceSwitchError('WORKSPACE_SWITCH_RECOVERY_REQUIRED');
        if (activeWorkspace.workspaceId !== selectorCandidateTarget.workspaceId ||
            activeWorkspace.workspaceRoot !== selectorCandidateTarget.workspaceRoot ||
            !isDeepStrictEqual(activeWorkspace.switchContext, {
              operationId: selectorCandidateTarget.operationId, sourceWorkspaceId: null,
              targetWorkspaceId: selectorCandidateTarget.targetWorkspaceId,
              targetProfileId: selectorCandidateTarget.targetProfileId,
            })) throw new WorkspaceSwitchError('WORKSPACE_SWITCH_RECOVERY_REQUIRED');
        activeWorkspace.assertCanAccept(selectorCandidateTarget.targetProfileId);
      };
      const assertCandidateCurrent = async () => {
        assertCandidateSelection();
        if (await profileRestoreActivationJournalStore.peek() !== undefined) {
          throw new WorkspaceSwitchError('WORKSPACE_SWITCH_RECOVERY_REQUIRED');
        }
        assertCandidateSelection();
      };
      await drainSelectorCandidateSecrets();
      await profileSnapshotInspectionClient.shutdown();
      await workspaceReservation.assertMainOwned();
      await assertCandidateCurrent();
      const observed = await workspaceReplacementStartupRecovery.journalStore.peek();
      await assertCandidateCurrent();
      if (selected === undefined) {
        if (observed !== undefined) throw new WorkspaceSwitchError('WORKSPACE_SWITCH_RECOVERY_REQUIRED');
      } else {
        assertProfileRestoreActivationJournalMatches(selected, observed);
        await withRestoreRollbackAuthority(workspaceReplacementStartupRecovery.activation.transaction,
          workspaceReplacementStartupRecovery.journalStore, workspaceReplacementRuntimePaths.activationFailedRoot,
          'workspaceReplacement', selected, async admission => {
            await assertCandidateCurrent();
            assertProfileRestoreActivationJournalMatches(selected, admission.journal);
            const mode = await workspaceReplacementStartupRecovery.recovery.prepareBeforeBackend(admission, selected);
            await assertCandidateCurrent();
            if (mode !== 'validateRolledBackProfile') throw new WorkspaceSwitchError('WORKSPACE_SWITCH_RECOVERY_REQUIRED');
            await workspaceReplacementStartupRecovery.recovery.completeRolledBackBeforeSelectorReturn(admission);
          }, { assertCurrent: assertCandidateSelection, assertExternal: assertCandidateCurrent });
      }
      // The cold wrapper must also finish releasing its claims, not just delete the journal.
      await workspaceReservation.assertMainOwned();
      await assertCandidateCurrent();
      if (await workspaceReplacementStartupRecovery.journalStore.peek() !== undefined) {
        throw new WorkspaceSwitchError('WORKSPACE_SWITCH_RECOVERY_REQUIRED');
      }
      await assertCandidateCurrent();
      selectorCandidateRollbackState = 'complete';
    } catch (error) {
      selectorCandidateRollbackState = 'failed';
      restoreRuntimeRecoveryBlocked = true;
      throw error;
    }
  }
  const workspaceActivationMigration =
    activeWorkspace.mode === 'targetValidation' &&
    startupRecoveryAuthority === 'none'
      ? await createWorkspaceActivationMigrationComposition({
          activeWorkspace,
          appVersion: desktopAppVersion,
          buildRevision: options.buildInfo.buildRevision,
          ...(activeWorkspace.switchContext?.sourceWorkspaceId === null
            ? { completeSelectorRollback: completeSelectorCandidateRollback } : {}),
          maintenanceLease: workspaceMaintenanceLease,
          recoveryPointService,
          recoveryPointStagingRoot: profileSnapshotPaths.stagingRoot,
          recoveryPointStagingOwner: profileSnapshotInspectionClient,
          recoveryPointStore,
          requestRelaunch() {
            workspaceActivationMigrationRelaunchRequested = true;
            options.relaunchApplication();
          },
          resourcesPath: options.resourcesPath,
          reservationOwner: startupReservationOwner,
          assertMainReservationOwned: workspaceReservation.assertMainOwned,
          assertMainReservationCurrent: workspaceReservation.assertMainCurrent,
          assertStartupCurrent() {
            assertStartupAuthority();
            if (restoreRuntimeRecoveryBlocked) throw new WorkspaceSwitchError('WORKSPACE_SWITCH_RECOVERY_REQUIRED');
          },
          blockContinuation() {
            // The existing startup owner must still reclaim its child before invalidation.
            restoreRuntimeRecoveryBlocked = true;
          },
          userDataRoot: options.userDataPath,
          ...(w6b2PackagedFaultInjection === undefined
            ? {}
            : {
                beforeCandidateMigration: () =>
                  w6b2PackagedFaultInjection.failPassiveWorkspaceMigrationIfRequested(),
              }),
        })
      : undefined;
  let workspaceActivationMigrationPreparation =
    workspaceActivationMigration === undefined || bindSelectorTerminal !== undefined
      ? undefined
      : await workspaceActivationMigration.prepareBeforeBackend();
  if (workspaceActivationMigrationPreparation?.status === 'relaunchRequired') {
    await profileSnapshotInspectionClient.shutdown();
    profileSnapshotBrokerClient.close();
    profileSnapshotBrokerChannel.port2.close();
    secretBrokerChannel.port1.close();
    secretBrokerChannel.port2.close();
    invoicePdfArchiveBrokerChannel.port1.close();
    invoicePdfArchiveBrokerChannel.port2.close();
    return undefined;
  }
  let workspaceActivationMigrationAuthorized =
    workspaceActivationMigrationPreparation?.status === 'migrationRequired';
  if (
    smokeMode &&
    options.smokeConfiguration.phase === 'restoredProfile'
  ) {
    if (profileRestoreStartupMode !== 'validateRestoredProfile') {
      throw new Error('DESKTOP_SMOKE_RESTORE_STARTUP_MODE_FAILED');
    }
    if (options.smokeConfiguration.scenario === 'legacyInvoice' &&
        startupRecoveryAuthority !== 'workspaceReplacement') {
      throw new Error('DESKTOP_SMOKE_LEGACY_REPLACEMENT_REQUIRED');
    }
    await verifyPackagedRestoredDatabaseBeforeBackend({
      activeDatabasePath: databaseFilePath,
      smokeRoot: requireSmokeRoot(options.smokeConfiguration.root),
    });
    await options.reportSmokeStage('restoreActivationJournalLoaded');
  }

  const deliveryDialogAdapter: InvoiceDeliveryDialogAdapter = {
    showErrorBox: dependencies.showErrorBox,
    showMessageBox: dependencies.showMessageBox,
  };
  const deliveryConfirmation = createInvoiceDeliveryConfirmation(
    () => applicationWindow,
    deliveryDialogAdapter,
  );

  const secretBrokerHandle = startSecretBrokerMain({
    encryptedSecretFile,
    generationId: secretBrokerGenerationId,
    observer: {
      drainFailed(errorCode) {
        desktopOperationalLogger.write(
          createDesktopOperationalEvent(
            {
              errorCode,
              eventName: 'desktop.shutdownFailed',
              retryable: false,
              sideEffectState: 'unknown',
              stage: 'secretBrokerDrain',
            },
            desktopOperationalIdentity,
          ),
        );
      },
      operationFailed(operation, errorCode) {
        const isReadOperation =
          operation === 'readCompanyEmailSecret' ||
          operation === 'hasCompanyEmailSecret';
        desktopOperationalLogger.write(
          createDesktopOperationalEvent(
            {
              errorCode,
              eventName: isReadOperation
                ? 'secretStorage.decryptFailed'
                : 'secretStorage.writeFailed',
              retryable: false,
              sideEffectState: 'unknown',
              stage: operation,
            },
            desktopOperationalIdentity,
          ),
        );
      },
    },
    protector: safeStorageStringProtector,
    transport: createMainSecretBrokerTransport(secretBrokerChannel.port1),
  });
  drainSelectorCandidateSecrets = () => secretBrokerHandle.sealAndDrain();
  const invoicePdfArchivePaths =
    createInvoicePdfArchiveRuntimePaths(workspaceRuntimeRoot);
  let backendHandle: DesktopBackendHandle | undefined;
  let backendStartAttempted = false;
  let activeProfileValidation: Readonly<OwnedActiveProfileValidation> | undefined;
  const invoicePdfArchiveService = new InvoicePdfArchiveService({
    configStore: new InvoicePdfArchiveConfigStore(
      invoicePdfArchivePaths.configFilePath,
    ),
    journalStore: new InvoicePdfArchiveJournalStore(
      invoicePdfArchivePaths.journalFilePath,
    ),
    resolveArchiveDirectory:
      createWorkspaceInvoicePdfArchiveDirectoryResolver(
        activeWorkspace.workspaceId,
      ),
    observer: {
      copyFailed({ attemptCount, durationMs, errorCode }) {
        desktopOperationalLogger.write(
          createDesktopOperationalEvent(
            {
              attemptCount,
              durationMs,
              errorCode,
              eventName: 'invoicePdfArchive.copyFailed',
              retryable: errorCode !== 'ARCHIVE_FILE_CONFLICT',
              sideEffectState: 'none',
            },
            desktopOperationalIdentity,
          ),
        );
      },
      copySucceeded({ attemptCount, durationMs }) {
        desktopOperationalLogger.write(
          createDesktopOperationalEvent(
            {
              attemptCount,
              durationMs,
              eventName: 'invoicePdfArchive.copySucceeded',
            },
            desktopOperationalIdentity,
          ),
        );
      },
      taskQueued() {
        desktopOperationalLogger.write(
          createDesktopOperationalEvent(
            { eventName: 'invoicePdfArchive.taskQueued' },
            desktopOperationalIdentity,
          ),
        );
      },
    },
    async loadDocument(task) {
      if (backendHandle === undefined) {
        throw new InvoicePdfArchiveError('ARCHIVE_REQUEST_FAILED', true);
      }
      return createInvoicePdfArchiveBackendLoader({
        backendOrigin: `http://127.0.0.1:${backendHandle.port}`,
        fetchImplementation: (url, init) => net.fetch(url, init),
        runtimeSessionSecret,
      })(task);
    },
  });
  const invoicePdfArchiveBrokerHandle =
    startInvoicePdfArchiveBrokerMain({
      service: invoicePdfArchiveService,
      transport: createInvoicePdfArchiveBrokerTransport(
        invoicePdfArchiveBrokerChannel.port1,
      ),
    });

  let selectorAcceptanceReady = false;
  let selectorBackendExited = false;
  let selectorTerminalFailed = false;
  let selectorRolledBackProfileValidated = false;
  bindSelectorTerminal?.(async request => {
    const selected = structuredClone(request);
    const assertSelection = () => {
      assertStartupAuthority();
      if (selectorTerminalFailed || restoreRuntimeRecoveryBlocked || selectorCandidateTarget === undefined ||
          workspaceStartupAccepted || selected.journal?.operationId !== selectorCandidateTarget.operationId ||
          selected.journal.targetWorkspaceId !== selectorCandidateTarget.workspaceId ||
          selected.registry.activeWorkspaceId !== selectorCandidateTarget.workspaceId ||
          selected.registry.workspaces.find(entry => entry.workspaceId === selectorCandidateTarget.workspaceId)
            ?.lineageIdentity.profileId !== selectorCandidateTarget.targetProfileId ||
          activeWorkspace.workspaceId !== selectorCandidateTarget.workspaceId ||
          activeWorkspace.workspaceRoot !== selectorCandidateTarget.workspaceRoot ||
          !isDeepStrictEqual(activeWorkspace.switchContext, {
            operationId: selectorCandidateTarget.operationId, sourceWorkspaceId: null,
            targetWorkspaceId: selectorCandidateTarget.targetWorkspaceId,
            targetProfileId: selectorCandidateTarget.targetProfileId,
          })) throw new WorkspaceSwitchError('WORKSPACE_SWITCH_RECOVERY_REQUIRED');
    };
    const assertNoNestedJournal = async () => {
      assertSelection();
      if (await profileRestoreActivationJournalStore.peek() !== undefined ||
          await workspaceReplacementStartupRecovery.journalStore.peek() !== undefined) {
        throw new WorkspaceSwitchError('WORKSPACE_SWITCH_RECOVERY_REQUIRED');
      }
      assertSelection();
    };
    try {
      assertSelection();
      if (selected.purpose === 'acceptedTarget') {
        const assertCurrent = () => {
          try {
            assertSelection();
            if (!selectorAcceptanceReady || selectorBackendExited || backendHandle === undefined ||
                activeProfileValidation?.profileId !== selectorCandidateTarget!.targetProfileId ||
                restoredProfileAwaitingDecision || workspaceReplacementRecoveryAmbiguous ||
                activeProfileRestoreStartupRecovery.readAcceptanceState() === 'unverified') {
              throw new WorkspaceSwitchError('WORKSPACE_SWITCH_RECOVERY_REQUIRED');
            }
          } catch (error) { selectorTerminalFailed = true; throw error; }
        };
        const assertExternal = async () => {
          try {
            assertCurrent();
            await assertNoNestedJournal();
            await assertBackendHealth(`http://127.0.0.1:${backendHandle!.port}`, runtimeSessionSecret);
            assertCurrent();
          } catch (error) { selectorTerminalFailed = true; throw error; }
        };
        await assertExternal();
        return Object.freeze({ assertCurrent, assertExternal });
      }
      if (restoredProfileAwaitingDecision || workspaceReplacementRecoveryAmbiguous ||
          activeProfileRestoreStartupRecovery.readAcceptanceState() !== 'notStarted' ||
          selectorCandidateRollbackState === 'active' || selectorCandidateRollbackState === 'failed') {
        throw new WorkspaceSwitchError('WORKSPACE_SWITCH_RECOVERY_REQUIRED');
      }
      await secretBrokerHandle.sealAndDrain();
      await profileSnapshotInspectionClient.shutdown();
      await workspaceReservation.assertMainOwned();
      assertSelection();
      if (await profileRestoreActivationJournalStore.peek() !== undefined) {
        throw new WorkspaceSwitchError('WORKSPACE_SWITCH_RECOVERY_REQUIRED');
      }
      const journal = await workspaceReplacementStartupRecovery.journalStore.peek();
      assertSelection();
      if (journal !== undefined) {
        // A startup/live rollback keeps its selected owner. Candidate rollback
        // has already completed its separate receipt and may not be repeated.
        if (startupRecoveryAuthority !== 'workspaceReplacement' || selectorCandidateRollbackState !== 'unused' ||
            journal.phase !== 'rolledBack' || !journal.hadActiveDatabase ||
            journal.operationId !== selectorCandidateTarget!.operationId) {
          throw new WorkspaceSwitchError('WORKSPACE_SWITCH_RECOVERY_REQUIRED');
        }
        await withRestoreRollbackAuthority(workspaceReplacementStartupRecovery.activation.transaction,
          workspaceReplacementStartupRecovery.journalStore, workspaceReplacementRuntimePaths.activationFailedRoot,
          'workspaceReplacement', journal,
          admission => activeProfileRestoreStartupRecovery.completeRolledBackBeforeSelectorReturn(admission),
          { assertCurrent: assertSelection, async assertExternal() {
            assertSelection();
            if (await profileRestoreActivationJournalStore.peek() !== undefined) {
              throw new WorkspaceSwitchError('WORKSPACE_SWITCH_RECOVERY_REQUIRED');
            }
            assertSelection();
          } });
      } else if (startupRecoveryAuthority !== 'none' && !selectorRolledBackProfileValidated) {
        throw new WorkspaceSwitchError('WORKSPACE_SWITCH_RECOVERY_REQUIRED');
      }
      const assertCurrent = () => {
        try { assertSelection(); workspaceReservation.assertMainCurrent(); }
        catch (error) { selectorTerminalFailed = true; throw error; }
      };
      const assertExternal = async () => {
        try {
          assertCurrent();
          await workspaceReservation.assertMainOwned();
          await assertNoNestedJournal();
          assertCurrent();
        } catch (error) { selectorTerminalFailed = true; throw error; }
      };
      await assertExternal();
      return Object.freeze({ assertCurrent, assertExternal });
    } catch (error) {
      selectorTerminalFailed = true;
      restoreRuntimeRecoveryBlocked = true;
      throw error;
    }
  });

  let openOfficeForFetch: import('../runtime/workReportOfficeScope.js').OpenMainOfficeCapability | undefined;
  let workReportWorkspaceFetchGrant: ReturnType<typeof createWorkReportWorkspaceFetchGrantStore> | undefined;
  try {
    if (bindSelectorTerminal !== undefined && workspaceActivationMigration !== undefined) {
      workspaceActivationMigrationPreparation = await workspaceActivationMigration.prepareBeforeBackend();
      if (workspaceActivationMigrationPreparation.status === 'relaunchRequired') {
        await profileSnapshotInspectionClient.shutdown();
        profileSnapshotBrokerClient.close();
        invoicePdfArchiveBrokerHandle.close();
        await secretBrokerHandle.close();
        profileSnapshotBrokerChannel.port2.close();
        secretBrokerChannel.port2.close();
        invoicePdfArchiveBrokerChannel.port2.close();
        return undefined;
      }
      workspaceActivationMigrationAuthorized = workspaceActivationMigrationPreparation.status === 'migrationRequired';
    }
    await options.reportSmokeStage(
      options.smokeConfiguration.phase === 'restoredProfile'
        ? 'restoredBackend'
        : 'backend',
    );
    const rollbackBackendAdmission = rollbackStartupAdmission ?? (startupRecoveryAuthority === 'none'
      ? await updateBusinessRollbackCoordinator?.prepareStartupAdmission({
        selectedJournal: pendingUpdateJournal, assertAuthority: assertStartupAuthority,
      }) : undefined);
    const ownedLocalDatabaseRecovery = activeWorkspace.mode === 'normal'
      && !restoredProfileMigrationAuthorized && !workspaceActivationMigrationAuthorized
      && rollbackBackendAdmission === undefined
      ? await captureOwnedLocalDatabaseRecoverySelection(activeWorkspace.workspaceRoot)
      : undefined;
    assertStartupAuthority();
    await rollbackBackendAdmission?.assertCurrent();
    assertStartupAdmission();
    const backendReservation = workspaceReservation.bind(randomUUID(), assertStartupAuthority,
      rollbackBackendAdmission === undefined && !workspaceRestoreSelectionRequired ? undefined
        : async (signal, assertPreparationCurrent) => {
          await rollbackBackendAdmission?.assertCurrent();
          assertPreparationCurrent();
          if (workspaceRestoreSelectionRequired && workspaceRestoreSelection === undefined) {
            workspaceRestoreSelection = await captureWorkspaceRestoreSelection(assertPreparationCurrent, { signal });
          }
          assertPreparationCurrent();
        });
    const reservationTransfer = rollbackBackendAdmission === undefined && !workspaceRestoreSelectionRequired ? backendReservation : Object.freeze({
      ...backendReservation,
      async assertGrant(signal: AbortSignal) {
        const assertCurrent = () => {
          assertStartupAuthority();
          if (signal.aborted || restoreRuntimeRecoveryBlocked) throw new Error('PROFILE_RESTORE_RECOVERY_REQUIRED');
        };
        if (workspaceRestoreSelectionRequired) await assertWorkspaceRestoreSelection(assertCurrent);
        await rollbackBackendAdmission?.assertCurrent();
        await backendReservation.assertGrant(signal);
        await rollbackBackendAdmission?.assertCurrent();
        if (workspaceRestoreSelectionRequired) await assertWorkspaceRestoreSelection(assertCurrent);
        assertCurrent();
      },
      assertCurrent() {
        if (workspaceRestoreSelectionRequired && (workspaceRestoreSelection === undefined || restoreRuntimeRecoveryBlocked)) {
          throw new Error('PROFILE_RESTORE_RECOVERY_REQUIRED');
        }
        backendReservation.assertCurrent();
      },
    });
    backendStartAttempted = true;
    backendHandle = await dependencies.startBackend({
      ...startupExceptionObservation,
      reservationTransfer,
      beforeMigrations: createSecretSafeMigrationGate(secretBrokerHandle, async (inspection, control) => {
        backendStartupControl = control;
        await profileSnapshotBrokerClient.waitUntilReady();
        if (workspaceActivationMigrationAuthorized ||
            (activeWorkspace.switchContext?.sourceWorkspaceId === null && workspaceActivationMigration !== undefined)) {
          const activationOutcome = await workspaceActivationMigration!.beforeMigrations(
            inspection,
            control,
          );
          if (activationOutcome === 'relaunchRequired') return;
        }
        if (startupRecoveryAuthority === 'updateBusinessRollback') {
          if (updateBusinessRollbackCoordinator === undefined) {
            throw new Error('UPDATE_BUSINESS_ROLLBACK_RECOVERY_REQUIRED');
          }
          const selectedUpdate = pendingUpdateJournal;
          if (selectedUpdate?.state !== 'businessRollbackStarting' ||
              selectedUpdate.correlationId !== pendingProfileRestoreJournal?.operationId ||
              selectedUpdate.preUpdateMigrationChainIdentity === undefined ||
              inspection.profileState !== 'existing' ||
              inspection.migrationChainIdentity !== selectedUpdate.preUpdateMigrationChainIdentity) {
            throw new Error('UPDATE_BUSINESS_ROLLBACK_RECOVERY_REQUIRED');
          }
          const frozenUpdate = Object.freeze({ ...selectedUpdate,
            candidatePackageIdentity: Object.freeze({ ...selectedUpdate.candidatePackageIdentity }),
            currentPackageIdentity: Object.freeze({ ...selectedUpdate.currentPackageIdentity }),
          });
          const assertUpdateCurrent = async () => {
            assertStartupAuthority();
            const current = await updateJournalStore.readForLiveOwner();
            assertStartupAuthority();
            if (!isDeepStrictEqual(current, frozenUpdate)) throw new Error('UPDATE_BUSINESS_ROLLBACK_RECOVERY_REQUIRED');
          };
          await assertUpdateCurrent();
          updateRollbackTerminalValidation = Object.freeze({
            expectedMigrationChainIdentity: selectedUpdate.preUpdateMigrationChainIdentity,
            assertCurrent: assertUpdateCurrent,
          });
          const restoreResult =
            await activeProfileRestoreStartupRecovery.validateAfterBackend({
              mode: profileRestoreStartupMode,
              async stopBackend() {
                await secretBrokerHandle.sealAndDrain();
                await control.stopStartupRuntime();
              },
              async validateActiveProfile() {
                await updateProfileProtection.validateActiveProfileForRollback(updateRollbackTerminalValidation!);
              },
            });
          if (restoreResult === 'relaunchRequired') {
            updateRecoveryRelaunchRequested = true;
            options.relaunchApplication();
            return;
          }
          if (profileRestoreStartupMode === 'validateRolledBackProfile') {
            await updateBusinessRollbackCoordinator
              .requireRecoveryAfterRestoreRollback({
                selectedJournal: frozenUpdate, assertAuthority: assertStartupAuthority,
              });
          }
          if (profileRestoreStartupMode !== 'validateRestoredProfile' &&
              profileRestoreStartupMode !== 'validateAcceptedProfile') {
            throw new Error('UPDATE_BUSINESS_ROLLBACK_RECOVERY_REQUIRED');
          }
          await assertUpdateCurrent();
        }
        let selectedRollbackJournal = pendingUpdateJournal;
        if (
          startupRecoveryAuthority !== 'updateBusinessRollback' &&
          updateBusinessRollbackCoordinator !== undefined
        ) {
          const rollback =
            await updateBusinessRollbackCoordinator.startIfRequired(
              inspection,
              { selectedJournal: pendingUpdateJournal, assertAuthority: assertStartupAuthority },
            );
          selectedRollbackJournal = rollback.selectedJournal;
          if (rollback.status === 'relaunching') {
            return;
          }
        }
        const rollbackJournal = selectedRollbackJournal;
        await updateRollbackTerminalValidation?.assertCurrent();
        if (
          rollbackJournal?.state === 'businessRollbackStarting' ||
          rollbackJournal?.state === 'businessRollbackCompleted'
        ) {
          if (
            updateBusinessRollbackCoordinator === undefined ||
            updateBinaryRollbackCoordinator === undefined
          ) {
            throw new Error('UPDATE_BINARY_ROLLBACK_RECOVERY_REQUIRED');
          }
          await updateBusinessRollbackCoordinator
            .completeAfterProfileValidation({
              inspection,
              selectedJournal: startupRecoveryAuthority === 'updateBusinessRollback'
                ? pendingUpdateJournal! : rollbackJournal,
              assertAuthority: assertStartupAuthority,
            });
          await secretBrokerHandle.sealAndDrain();
          await control.stopStartupRuntime();
          let binaryRollback: 'launched' | 'notRequired';
          try {
            binaryRollback =
              await updateBinaryRollbackCoordinator.startIfRequired();
          } catch (error) {
            const proofConfiguration =
              options.w6b2PackagedProof?.configuration;
            const journalAfterFailure = await readStartupUpdateJournal();
            if (
              proofConfiguration?.controlFormatVersion === 2 &&
              proofConfiguration.faultScenario === 'binaryRollbackFailure' &&
              proofConfiguration.phase === 'binaryRollbackFailure' &&
              journalAfterFailure?.state === 'failedSafe'
            ) {
              await options.w6b2PackagedProof!.reportResult({
                faultScenario: proofConfiguration.faultScenario,
                formatVersion: 2,
                phase: proofConfiguration.phase,
                status: 'completed',
              });
              updateBinaryRollbackHandoffRequested = true;
              options.quitApplication();
              return;
            }
            throw error;
          }
          if (binaryRollback !== 'launched') {
            throw new Error('UPDATE_BINARY_ROLLBACK_RECOVERY_REQUIRED');
          }
          updateBinaryRollbackHandoffRequested = true;
          options.quitApplication();
          return;
        }
        if (updateBinaryRollbackCoordinator !== undefined) {
          await updateBinaryRollbackCoordinator.startIfRequired();
        }
        if (firstStartUpdateCoordinator === undefined) {
          return;
        }
        await firstStartUpdateCoordinator.beforeMigrations(inspection, deferredBusinessStartup === undefined ? {
          migrationAuthority: restoredProfileMigrationAuthorized
            ? 'profileRestore'
            : 'update',
        } : {
          migrationAuthority: 'deferredBusiness',
          authority: await deferredBusinessStartup.firstStartAuthority(workspaceFirstStartMigration,
            inspection.migrationChainIdentity),
        });
        w6b2PackagedFaultInjection?.failActiveWorkspaceFirstStartIfRequested();
      }),
      config: {
        appVersion: desktopAppVersion,
        architecture: process.arch,
        backendRoot,
        buildCreatedAt: options.buildInfo.buildCreatedAt,
        buildDirty: options.buildInfo.buildDirty,
        buildRevision: options.buildInfo.buildRevision,
        createSmokePdf: smokeMode,
        electronVersion: process.versions.electron,
        databaseFilePath,
        ...(ownedLocalDatabaseRecovery === undefined ? {} : { ownedLocalDatabaseRecovery }),
        invoiceDocumentStorageRoot,
        migrationsDirectory: join(
          backendRoot,
          'dist',
          'database',
          'migrations',
        ),
        migrationStartupPolicy:
          restoredProfileMigrationAuthorized ||
          workspaceActivationMigrationAuthorized
          ? 'restoreCompatible'
          : rollbackBackendAdmission?.migrationStartupPolicy ?? 'exactCurrentManifest',
        operationalLogsRoot,
        platform: process.platform,
        profileSnapshotStagingRoot: profileSnapshotPaths.stagingRoot,
        runtimeInstanceId: options.runtimeInstanceId,
        runtimeSessionSecret,
        secretBrokerGenerationId,
        smokePdfPath,
        verifySmokeSecretBroker:
          smokeMode && options.smokeConfiguration.phase === 'initial',
      },
      operationalIdentity: desktopOperationalIdentity,
      operationalLogger: desktopOperationalLogger,
      invoicePdfArchiveBrokerPort:
        invoicePdfArchiveBrokerChannel.port2,
      profileSnapshotBrokerPort: profileSnapshotBrokerChannel.port2,
      ...(process.platform === 'win32' && options.workReportPilotOfficeProfile?.officeReadServiceReady &&
          options.workReportPilotOfficeProfile.clientId === options.workReportDesktopOAuthClientId && options.workReportOfficeSignIn ? {
        openWorkReportOffice: (id: string, signal: AbortSignal, document?: string) =>
          openOfficeForFetch?.(id, signal, document) ?? Promise.resolve(undefined),
      } : {}),
      readWorkReportFetchGrant(scope) {
        if (scope.workspaceId !== activeWorkspace.workspaceId) return undefined;
        const grant = workReportWorkspaceFetchGrant?.capture(scope);
        if (grant?.isCurrent() !== true) return undefined;
        return { revision: grant.revision, bindingRevision: grant.bindingRevision };
      },
      runnerPath: join(
        options.resourcesPath,
        'desktop-runtime',
        'runtime',
        'backendRunner.js',
      ),
      secretBrokerPort: secretBrokerChannel.port2,
    });
    if (smokeMode) reportPackagedSmokeBackend(options.smokeConfiguration, backendHandle.port);
    if (bindSelectorTerminal !== undefined) backendHandle.onUnexpectedExit(() => { selectorBackendExited = true; });
    emitDesktopStartupObservation(options.observeStartupStage, 'snapshotReady', 'entered');
    await profileSnapshotBrokerClient.waitUntilReady();
    emitDesktopStartupObservation(options.observeStartupStage, 'snapshotReady', 'returned');
    emitDesktopStartupObservation(options.observeStartupStage, 'snapshotStatus', 'entered');
    await profileSnapshotBrokerClient.getStatus();
    emitDesktopStartupObservation(options.observeStartupStage, 'snapshotStatus', 'returned');
    emitDesktopStartupObservation(options.observeStartupStage, 'restoreValidation', 'entered');
    const restoreStartupResult =
      await activeProfileRestoreStartupRecovery.validateAfterBackend({
        ...(shouldDeferRestoredProfileAcceptance
          ? { deferRestoredProfileAcceptance: true }
          : {}),
        mode: profileRestoreStartupMode,
        ...(workspaceRestoreSelectionRequired && profileRestoreStartupMode === 'validateRolledBackProfile' ? {
          async withValidatedRolledBackProfile(use: Parameters<ProfileRestoreValidatedRollback>[0]) {
            try {
              activeProfileValidation = await validateStartupActiveProfile(() => assertBackendHealth(
                `http://127.0.0.1:${backendHandle!.port}`, runtimeSessionSecret,
              ), undefined, async authority => {
                if (workspaceRolledBackValidation !== undefined) throw new Error('PROFILE_RESTORE_RECOVERY_REQUIRED');
                workspaceRolledBackValidation = authority;
                try { await use(authority.reportFirstFailure); }
                finally { if (workspaceRolledBackValidation === authority) workspaceRolledBackValidation = undefined; }
              });
            } catch (error) {
              workspaceRolledBackValidationFailed = true;
              restoreRuntimeRecoveryBlocked = true;
              throw error;
            }
          },
        } : {}),
        async stopBackend() {
          await secretBrokerHandle.sealAndDrain();
          if (await backendHandle!.stop() !== 'exited') {
            throw new Error('WORKSPACE_RUNTIME_STOP_FAILED');
          }
        },
        async validateActiveProfile() {
          activeProfileValidation = await validateStartupActiveProfile(() => assertBackendHealth(
            `http://127.0.0.1:${backendHandle!.port}`,
            runtimeSessionSecret,
          ));
        },
      });
    emitDesktopStartupObservation(options.observeStartupStage, 'restoreValidation', 'returned');
    restoredProfileAwaitingDecision =
      shouldDeferRestoredProfileAcceptance &&
      restoreStartupResult === 'restoredProfileReady';
    selectorRolledBackProfileValidated = profileRestoreStartupMode === 'validateRolledBackProfile' &&
      restoreStartupResult !== 'relaunchRequired';
    emitDesktopStartupObservation(options.observeStartupStage, 'restoreRelaunchHandling', 'entered');
    if (restoreStartupResult === 'relaunchRequired') {
      if (isWorkspaceActivationReplacementRecovery) {
        const workspaceRecovery = await activeWorkspace.recoverFromFailure();
        if (workspaceRecovery !== 'relaunchRequired') {
          throw new WorkspaceSwitchError(
            'WORKSPACE_SWITCH_RECOVERY_REQUIRED',
          );
        }
      }
      await profileSnapshotInspectionClient.shutdown();
      profileSnapshotBrokerClient.close();
      invoicePdfArchiveBrokerHandle.close();
      await secretBrokerHandle.close();
      options.relaunchApplication();
      return undefined;
    }
    emitDesktopStartupObservation(options.observeStartupStage, 'restoreRelaunchHandling', 'returned');
    emitDesktopStartupObservation(options.observeStartupStage, 'backendHealth', 'entered');
    await assertBackendHealth(
      `http://127.0.0.1:${backendHandle.port}`,
      runtimeSessionSecret,
    );
    emitDesktopStartupObservation(options.observeStartupStage, 'backendHealth', 'returned');
    emitDesktopStartupObservation(options.observeStartupStage, 'activeProfileAdmission', 'entered');
    activeProfileValidation ??= await validateStartupActiveProfile();
    emitDesktopStartupObservation(options.observeStartupStage, 'activeProfileAdmission', 'returned');
    emitDesktopStartupObservation(options.observeStartupStage, 'sessionIsolation', 'entered');
    if (firstStartUpdateCoordinator !== undefined) {
      await assertDifferentRuntimeSessionRejected({
        backendOrigin: `http://127.0.0.1:${backendHandle.port}`,
        createRuntimeSession: dependencies.createRuntimeSession,
        fetchImplementation: (url, init) => net.fetch(url, init),
        runtimeSessionSecret,
      });
    }
    emitDesktopStartupObservation(options.observeStartupStage, 'sessionIsolation', 'returned');
    emitDesktopStartupObservation(options.observeStartupStage, 'restoredAcceptance', 'entered');
    if (restoredProfileAwaitingDecision) {
      const restoredProfileId = activeProfileValidation.profileId;
      await activeProfileRestoreStartupRecovery
        .acceptValidatedRestoredProfile({
          assertTargetCanAccept: () =>
            activeWorkspace.assertCanAccept(restoredProfileId),
        });
      restoredProfileAwaitingDecision = false;
    }
    emitDesktopStartupObservation(options.observeStartupStage, 'restoredAcceptance', 'returned');
    selectorAcceptanceReady = true;
    workspaceRestoreSelection?.close();
    emitDesktopStartupObservation(options.observeStartupStage, 'workspaceAcceptance', 'entered');
    try {
      if (activeWorkspace.mode !== 'adoption') await activeWorkspace.accept(activeProfileValidation.profileId);
      else {
        const context = activeWorkspace.adoptionContext;
        const acceptedBackend = backendHandle;
        const profileId = activeProfileValidation.profileId;
        let open = true;
        const assertCurrent = () => {
          assertStartupAuthority();
          if (!open || context === undefined || context.preparationAuthority !== adoptionPreparation ||
              activeWorkspace.adoptionContext !== context || backendHandle !== acceptedBackend ||
              adoptionWork.uncertainty !== undefined) throw new WorkspaceLegacyAdoptionError('WORKSPACE_ADOPTION_RECOVERY_REQUIRED');
          backendReservation.assertGrantedCurrent();
          acceptedBackend.assertRunning();
        };
        adoptionWork.pending = true;
        try {
          assertCurrent();
          await activeWorkspace.accept(profileId, Object.freeze({
            phase: 'acceptance', context: context!, profileId,
            assertMutationCurrent: assertCurrent, async assertCurrent() { assertCurrent(); },
          }));
        } finally { open = false; adoptionWork.pending = false; }
      }
    }
    finally { selectorAcceptanceReady = false; }
    emitDesktopStartupObservation(options.observeStartupStage, 'workspaceAcceptance', 'returned');
    // The switch is now sealed. Later FirstStart validation still checks fresh
    // contents against this accepted lineage, not a consumed switch capability.
    if (bindSelectorTerminal !== undefined) acceptedSelectorProfileId = activeProfileValidation.profileId;
    workspaceStartupAccepted = true;
    emitDesktopStartupObservation(options.observeStartupStage, 'registryTransition', 'entered');
    await workspaceFirstStartMigration.transitionRegistryAfterActiveWorkspaceAcceptance();
    emitDesktopStartupObservation(options.observeStartupStage, 'registryTransition', 'returned');
    emitDesktopStartupObservation(options.observeStartupStage, 'packagedFaultGate', 'entered');
    await w6b2PackagedFaultInjection?.interruptAfterRegistryTransitionIfRequested();
    emitDesktopStartupObservation(options.observeStartupStage, 'packagedFaultGate', 'returned');
    emitDesktopStartupObservation(options.observeStartupStage, 'buildAcceptance', 'entered');
    if (firstStartUpdateCoordinator !== undefined) {
      if (deferredBusinessStartup === undefined) await firstStartUpdateCoordinator.acceptAfterBackendReady();
      else await deferredBusinessStartup.accept(firstStartUpdateCoordinator, workspaceFirstStartMigration);
    }
    emitDesktopStartupObservation(options.observeStartupStage, 'buildAcceptance', 'returned');
    emitDesktopStartupObservation(options.observeStartupStage, 'selectorFreshness', 'entered');
    await acceptedSelectorStartup?.assertCurrent();
    emitDesktopStartupObservation(options.observeStartupStage, 'selectorFreshness', 'returned');
    targetBuildAccepted = true;
    emitDesktopStartupObservation(options.observeStartupStage, 'migrationCompletion', 'entered');
    await workspaceFirstStartMigration.completeAfterTargetAcceptance();
    emitDesktopStartupObservation(options.observeStartupStage, 'migrationCompletion', 'returned');
    if (requestRegistryPromotionRelaunch !== undefined && options.releaseInfo !== undefined) {
      const acceptedBackend = backendHandle;
      const assertCurrent = () => {
        assertStartupAdmission();
        backendReservation.assertGrantedCurrent();
        acceptedBackend.assertRunning();
      };
      const paths = createWorkspaceRegistryPaths(options.userDataPath, join(options.userDataPath, WORKSPACE_REGISTRY_FILE_NAME));
      registryPromotionHandoff = true;
      const needsPromotion = await needsAcceptedWorkspaceRegistryPromotion({
        registry: new WorkspaceRegistryStore({ installationRoot: paths.directoryPath, filePath: paths.currentPath }),
        buildInfo: options.buildInfo, releaseInfo: options.releaseInfo, activeWorkspaceId: activeWorkspace.workspaceId,
        assertCurrent, async assertReadOwner() { assertCurrent(); },
        hasRegistrySideSlots: () => hasReadOnlyJournalSideSlots(paths),
        inspectBuildSelection: installationUpdateState.inspectRegistryPromotionBuildSelection,
        hasRecoveryConflict: registry => hasWorkspaceRegistryPromotionRecoveryFromRoot(options.userDataPath, registry),
      });
      assertCurrent();
      if (needsPromotion) {
        profileSnapshotInspectionClient.closeAdmission();
        await secretBrokerHandle.sealAndDrain();
        await profileSnapshotInspectionClient.shutdown();
        registryPromotionStop = acceptedBackend.stop({ requireGraceful: true });
        if (await registryPromotionStop !== 'exited') throw new WorkspaceManagementRecoveryRequiredError();
        profileSnapshotBrokerClient.close();
        invoicePdfArchiveBrokerHandle.close();
        await secretBrokerHandle.close();
        await workspaceReservation.captureMainOwnership().assertOwned();
        assertStartupAdmission();
        // The next exact-build launch alone can promote the registry before granting a backend.
        requestRegistryPromotionRelaunch();
        return undefined;
      }
      registryPromotionHandoff = false;
    }
    emitDesktopStartupObservation(options.observeStartupStage, 'schedulerInitialCheck', 'entered');
    await recoveryPointScheduler.start(options.observeRecoveryPointStartup);
    emitDesktopStartupObservation(options.observeStartupStage, 'schedulerInitialCheck', 'returned');
  } catch (error) {
    emitDesktopStartupObservation(options.observeStartupStage, 'startupCatch', 'entered');
    try { options.observeStartupException?.(error, 'runtimeStartup', [runtimeSessionSecret]); } catch { /* Optional private evidence. */ }
    emitDesktopStartupObservation(options.observeStartupStage, 'secretDrain', 'entered');
    profileSnapshotInspectionClient.closeAdmission();
    const secretsSettled = await secretBrokerHandle.sealAndDrain().then(() => true, () => false);
    emitDesktopStartupObservation(options.observeStartupStage, 'secretDrain', 'returned');
    emitDesktopStartupObservation(options.observeStartupStage, 'schedulerStop', 'entered');
    await recoveryPointScheduler.stopChecks().catch(() => undefined);
    emitDesktopStartupObservation(options.observeStartupStage, 'schedulerStop', 'returned');
    emitDesktopStartupObservation(options.observeStartupStage, 'inspectionShutdown', 'entered');
    let inspectionCleanupFailed = false;
    try { await profileSnapshotInspectionClient.shutdown(); }
    catch { inspectionCleanupFailed = true; }
    emitDesktopStartupObservation(options.observeStartupStage, 'inspectionShutdown', 'returned');
    emitDesktopStartupObservation(options.observeStartupStage, 'backendStop', 'entered');
    const startedBackend = backendHandle;
    const backendStopped = startedBackend === undefined
      ? !backendStartAttempted || (error instanceof DesktopBackendStartupError &&
          error.ownership.processState === 'absent' && error.ownership.migrationGateSettled &&
          error.ownership.reservationReclaimed)
      : await (registryPromotionStop ?? Promise.resolve().then(() => registryPromotionHandoff
        ? startedBackend.stop({ requireGraceful: true }) : startedBackend.stop()
      )).then(outcome => outcome === 'exited', () => false);
    emitDesktopStartupObservation(options.observeStartupStage, 'backendStop', 'returned');
    // Unsettled startup work must retain ownership even if broker cleanup fails.
    // Reclaim from the stopped child before retaining ownership for uncertain main I/O.
    if (!backendStopped || inspectionCleanupFailed || !secretsSettled || workspaceRolledBackValidationFailed || workspaceTerminalWorkUnsettled || adoptionWork.pending || adoptionWork.uncertainty !== undefined) {
      workspaceReservation.invalidate();
    }
    emitDesktopStartupObservation(options.observeStartupStage, 'brokerClose', 'entered');
    let brokerCleanupFailed = inspectionCleanupFailed || !secretsSettled;
    for (const broker of [
      profileSnapshotBrokerClient,
      invoicePdfArchiveBrokerHandle,
      secretBrokerHandle,
    ]) {
      try {
        await broker.close();
      } catch {
        brokerCleanupFailed = true;
      }
    }
    emitDesktopStartupObservation(options.observeStartupStage, 'brokerClose', 'returned');
    emitDesktopStartupObservation(options.observeStartupStage, 'recoveryAdmission', 'entered');
    if (brokerCleanupFailed) {
      workspaceReservation.invalidate();
      throw error;
    }
    if (!backendStopped) {
      // No recovery may change profile files or select another live runtime.
      throw error;
    }
    // Rejected original-content authority is not permission to select another runtime.
    if (registryPromotionHandoff || restoreRuntimeRecoveryBlocked || adoptionWork.pending || adoptionWork.uncertainty !== undefined) throw error;
    await workspaceReservation.assertMainOwned();
    emitDesktopStartupObservation(options.observeStartupStage, 'recoveryAdmission', 'returned');
    emitDesktopStartupObservation(options.observeStartupStage, 'recoveryHandling', 'entered');
    const recoverWorkspace = async () => {
      if (activeWorkspace.mode !== 'adoption') return activeWorkspace.recoverFromFailure();
      const context = activeWorkspace.adoptionContext;
      let open = true;
      const assertCurrent = () => {
        assertStartupAuthority();
        if (!open || context === undefined || context.preparationAuthority !== adoptionPreparation ||
            adoptionWork.uncertainty !== undefined) throw new WorkspaceLegacyAdoptionError('WORKSPACE_ADOPTION_RECOVERY_REQUIRED');
        workspaceReservation.assertMainCurrent();
      };
      adoptionWork.pending = true;
      try {
        assertCurrent();
        return await activeWorkspace.recoverFromFailure(Object.freeze({
          phase: 'afterExit', context: context!, assertMutationCurrent: assertCurrent,
          async assertCurrent() { assertCurrent(); await workspaceReservation.assertMainOwned(); assertCurrent(); },
        }));
      } catch (recoveryError) {
        const failure = new WorkspaceLegacyAdoptionError('WORKSPACE_ADOPTION_RECOVERY_REQUIRED');
        failure.cause = new AggregateError([error, recoveryError], 'Workspace adoption recovery failed');
        throw failure;
      } finally { open = false; adoptionWork.pending = false; }
    };
    if (
      error instanceof DesktopBackendStartupStoppedError &&
      (updateRecoveryRelaunchRequested ||
        updateBinaryRollbackHandoffRequested ||
        workspaceActivationMigrationRelaunchRequested)
    ) {
      return undefined;
    }
    workspaceReplacementRecoveryAmbiguous ||= activeProfileRestoreStartupRecovery.readAcceptanceState() === 'unverified';
    if (workspaceReplacementRecoveryAmbiguous) {
      await activeWorkspace.requireRecovery?.().catch(() => undefined);
      const failure = new WorkspaceSwitchError('WORKSPACE_SWITCH_RECOVERY_REQUIRED');
      failure.cause = error;
      throw failure;
    }
    const acceptanceStarted = activeProfileRestoreStartupRecovery.readAcceptanceState() !== 'notStarted';
    if (restoredProfileAwaitingDecision && !acceptanceStarted) {
      try {
        await activeProfileRestoreStartupRecovery
          .rollbackValidatedRestoredProfile();
      } catch (rollbackError) {
        await activeWorkspace.requireRecovery?.().catch(() => undefined);
        const failure = new WorkspaceSwitchError('WORKSPACE_SWITCH_RECOVERY_REQUIRED');
        failure.cause = new AggregateError([error, rollbackError], 'WORKSPACE_SWITCH_RECOVERY_REQUIRED');
        throw failure;
      }
      restoredProfileAwaitingDecision = false;
      if (isLegacyRegisteredWorkspaceRestoreRecovery) {
        options.relaunchApplication();
        return undefined;
      }
      const workspaceRecovery = await recoverWorkspace();
      if (workspaceRecovery === 'relaunchRequired') {
        options.relaunchApplication();
        return undefined;
      }
      throw new WorkspaceSwitchError('WORKSPACE_SWITCH_RECOVERY_REQUIRED');
    }
    if (!workspaceStartupAccepted && !acceptanceStarted) {
      const workspaceRecovery = await recoverWorkspace();
      if (workspaceRecovery === 'relaunchRequired') {
        options.relaunchApplication();
        return undefined;
      }
      if (workspaceRecovery === 'recoveryRequired') {
        throw new WorkspaceSwitchError('WORKSPACE_SWITCH_RECOVERY_REQUIRED');
      }
    }
    if (
      firstStartUpdateCoordinator !== undefined &&
      !targetBuildAccepted &&
      !acceptanceStarted &&
      (await firstStartUpdateCoordinator
        .recoverFromStartupFailure()
        .catch(() => false))
    ) {
      options.relaunchApplication();
      return undefined;
    }
    throw error;
  }

  emitDesktopStartupObservation(options.observeStartupStage, 'windowPreparation', 'entered');
  let workReportViewContext: ReturnType<typeof createWorkReportViewContext> | undefined;
  let workReportPdfPreview: ReturnType<typeof createWorkReportPdfPreview> | undefined;
  let workReportBindingAdmissionClosed = false;
  const workReportOfficeLifetime = new AbortController();
  const deviceForWorkspace = process.platform === 'win32' && options.workReportPilotOfficeProfile &&
    readInstalledOfficeDevice({ applicationPath: options.applicationPath, resourcesPath: options.resourcesPath },
      options.workReportPilotOfficeProfile);
  let runtimeOfficeAccess: ReturnType<typeof createWorkReportRuntimeOfficeAccess> | undefined;
  let workReportOwnerSetup: ReturnType<typeof createWorkReportOwnerSetup> | undefined;
  let closeWorkReportView: Promise<void> | undefined;
  function closeWorkReportBindingAdmission(): Promise<void> {
    workReportBindingAdmissionClosed = true;
    workReportOfficeLifetime.abort();
    runtimeOfficeAccess?.dispose();
    workReportOwnerSetup?.cancel();
    closeWorkReportView ??= workReportBackend.publishConfirmedWorkReportView?.().catch(() => undefined) ?? Promise.resolve();
    return closeWorkReportView;
  }
  let backendExited = false;
  backendHandle.onUnexpectedExit(() => {
    backendExited = true;
    workReportOfficeLifetime.abort();
    runtimeOfficeAccess?.dispose();
    workReportOwnerSetup?.cancel();
    workReportPdfPreview?.invalidate();
    profileSnapshotInspectionClient.closeAdmission();
    void profileSnapshotInspectionClient.shutdown().catch(() => undefined);
    void recoveryPointScheduler.stopChecks();
    if (shutdownStarted) {
      return;
    }
    if (!smokeMode) {
      dependencies.showErrorBox(
        'Eky suljettiin',
        'Paikallinen palvelu pysähtyi odottamatta. Sovellus suljetaan turvallisesti.',
      );
    }
    options.quitApplication();
  });
  void invoicePdfArchiveService.retryPending(true).catch(() => undefined);

  registerApplicationProtocol({
    backendOrigin: `http://127.0.0.1:${backendHandle.port}`,
    backendRequestAdmission: backendRequestQuiescence,
    captureWorkReportFetchSignal: viewContext => workReportViewContext?.captureFetchSignal(viewContext, workReportOfficeLifetime.signal),
    captureWorkReportOpeningDocument: viewContext => workReportViewContext?.captureOpeningDocument(viewContext),
    captureWorkReportViewContext: (viewContext) => workReportViewContext?.capture(viewContext),
    workReportReadDiagnostics: { identity: desktopOperationalIdentity, logger: desktopOperationalLogger },
    confirmInvoiceEmailPreparation:
      deliveryConfirmation.confirmInvoiceEmailPreparation,
    confirmSmtpTestPreparation:
      deliveryConfirmation.confirmSmtpTestPreparation,
    runtimeSessionSecret,
    webRoot: join(options.applicationPath, 'web'),
  });

  registerElectronPermissionPolicy({
    operationalIdentity: desktopOperationalIdentity,
    operationalLogger: desktopOperationalLogger,
    permissionSession: session.defaultSession,
  });

  emitDesktopStartupObservation(options.observeStartupStage, 'windowPreparation', 'returned');
  emitDesktopStartupObservation(options.observeStartupStage, 'windowCreation', 'entered');
  applicationWindow = createApplicationWindow(
    options.applicationPath,
    !smokeMode,
    {
      loadFailed() {
        desktopOperationalLogger.write(
          createDesktopOperationalEvent(
            {
              errorCode: 'APPLICATION_WINDOW_LOAD_FAILED',
              eventName: 'applicationWindow.loadFailed',
              retryable: true,
              sideEffectState: 'none',
              stage: 'load',
            },
            desktopOperationalIdentity,
          ),
        );
      },
      navigationBlocked() {
        desktopOperationalLogger.write(
          createDesktopOperationalEvent(
            {
              eventName: 'applicationWindow.navigationBlocked',
              stage: 'will-navigate',
            },
            desktopOperationalIdentity,
          ),
        );
      },
      newWindowBlocked() {
        desktopOperationalLogger.write(
          createDesktopOperationalEvent(
            {
              eventName: 'applicationWindow.newWindowBlocked',
              stage: 'window-open',
            },
            desktopOperationalIdentity,
          ),
        );
      },
      renderProcessGone() {
        desktopOperationalLogger.write(
          createDesktopOperationalEvent(
            {
              errorCode: 'RENDER_PROCESS_GONE',
              eventName: 'applicationWindow.renderProcessGone',
              retryable: true,
              sideEffectState: 'unknown',
              stage: 'runtime',
            },
            desktopOperationalIdentity,
          ),
        );
      },
    },
    () => !options.recoveryStartup?.isClosing(),
  );
  emitDesktopStartupObservation(options.observeStartupStage, 'windowCreation', 'returned');
  const mainWindow = applicationWindow;
  const workReportBackend = backendHandle;
  workReportViewContext = createWorkReportViewContext(
    ipcMain, mainWindow,
    () => {
      if (shutdownStarted || backendExited || backendRequestQuiescence.readState() === 'stopped') return false;
      try { workReportBackend.assertRunning(); }
      catch { return false; }
      return true;
    },
    () => workReportPdfPreview?.invalidate(),
    createWorkReportDesktopOAuthAction(options.workReportDesktopOAuthClientId, mainWindow, () => {
      options.assertSingleInstanceOwnership();
      return readReadyWorkReportRuntime();
    }),
    async (documentCurrent, signal) => {
      options.assertSingleInstanceOwnership();
      if (process.platform !== 'win32' || !options.workReportDesktopOAuthClientId || !workReportOwnerSetup) {
        return { status: 'unavailable' };
      }
      return workReportOwnerSetup.open(documentCurrent, signal);
    },
  );
  const workReportPdfExport = options.workReportPdfExport;
  workReportPdfPreview = createWorkReportPdfPreview({
    ipcMain, mainWindow, capture: workReportViewContext.capture,
    backend: { port: workReportBackend.port, sessionSecret: runtimeSessionSecret },
    admission: backendRequestQuiescence,
    ...(process.platform !== 'win32' || workReportPdfExport === undefined ? {} : {
      exportPdf: {
        readDefaultDirectory: () => invoicePdfArchiveService.getOpenDirectoryPath('existing'),
        async selectTarget(defaultPath) {
          const selected = await dependencies.showSaveDialog(mainWindow, {
            defaultPath, title: 'Tallenna PDF uutena tiedostona',
            filters: [{ name: 'PDF', extensions: ['pdf'] }],
            properties: ['dontAddToRecent'],
          });
          return selected.canceled || !selected.filePath ? undefined : selected.filePath;
        },
        publish(destination, bytes) {
          options.assertSingleInstanceOwnership();
          // All company roots, staging and recovery roots are below userData.
          // The selected root is included separately for scoped/recovered runtimes.
          const protectedRoots = Object.freeze([options.userDataPath, activeWorkspace.workspaceRoot,
            workReportPdfExport.installationRoot,
            ...(workReportPdfExport.applicationRoot === undefined ? [] : [workReportPdfExport.applicationRoot])]);
          workReportPdfExport.observeProtectedRoots?.(protectedRoots);
          return publishWorkReportPdfWithHelper(workReportPdfExport.executable, { destination, bytes, protectedRoots });
        },
        observeUncertain(reason) {
          desktopOperationalLogger.write(createDesktopOperationalEvent({
            eventName: 'pdfPreview.openFailed', stage: 'export',
            errorCode: reason === 'savedCleanupPending' ? 'WR_PDF_EXPORT_CLEANUP_PENDING' : 'WR_PDF_EXPORT_OUTCOME_UNKNOWN',
            retryable: false, sideEffectState: 'unknown',
          }, desktopOperationalIdentity));
        },
      },
    }),
  });
  let installerHandoffPending = false;
  const captureWorkReportClose = () => installerHandoffPending
    ? undefined : workReportViewContext?.capturePrepareLeave('close');
  if (options.requestWindowQuit !== undefined) {
    const requestWindowQuit = options.requestWindowQuit;
    // Install before capability listeners so the veto is visible to their epoch checks.
    mainWindow.on('close', (event) => routeWorkReportWindowClose(
      event, () => captureWorkReportClose() !== undefined, requestWindowQuit,
    ));
  }
  operationalLogFailureCapability = createOperationalLogFailureCapability({
    ipcMain, mainWindow, failureSink: operationalLogFailureSink,
  });
  operationalLogFolderCapability = createOperationalLogFolderCapability({
    ipcMain,
    mainWindow,
    openPath: smokeMode
      ? async (path) =>
          path === operationalLogsRoot
            ? ''
            : 'OPERATIONAL_LOG_FOLDER_SMOKE_ROOT_INVALID'
      : dependencies.openPath,
    operationalLogger: desktopOperationalLogger,
    operationalIdentity: desktopOperationalIdentity,
    runtimeRoot: installationRuntimeRoot,
    showSafeError() {
      deliveryConfirmation.showApplicationError(
        'Lokikansiota ei voitu avata',
        'Eky-lokikansiota ei voitu avata turvallisesti.',
      );
    },
  });
  invoicePdfArchiveCapability = createInvoicePdfArchiveCapability({
    async confirmChange() {
      if (smokeMode) {
        return true;
      }
      const result = await dependencies.showMessageBox(mainWindow, {
        buttons: ['Peruuta', 'Vaihda kansio'],
        cancelId: 0,
        defaultId: 0,
        detail:
          'Uusi kansio koskee vain tämän jälkeen arkistoitavia laskuja ja odottavia kopioita. Aiemmin kopioituja PDF-tiedostoja ei siirretä.',
        message: 'Vaihdatko laskujen PDF-kopiokansion?',
        noLink: true,
        title: 'Vaihda PDF-kopiokansio',
        type: 'warning',
      });
      return result.response === 1;
    },
    async confirmDisable() {
      if (smokeMode) {
        return true;
      }
      const result = await dependencies.showMessageBox(mainWindow, {
        buttons: ['Peruuta', 'Poista käytöstä'],
        cancelId: 0,
        defaultId: 0,
        detail:
          'Jo tallennetut PDF-kopiot säilyvät valitussa kansiossa. Odottavat kopiot säilyvät Ekyssä ja niitä voidaan yrittää uudelleen, kun ominaisuus otetaan myöhemmin käyttöön.',
        message: 'Poistetaanko laskujen paikallinen PDF-kopiointi käytöstä?',
        noLink: true,
        title: 'Poista PDF-kopiointi käytöstä',
        type: 'warning',
      });
      return result.response === 1;
    },
    ipcMain,
    mainWindow,
    onConfigurationChanged(stage) {
      desktopOperationalLogger.write(
        createDesktopOperationalEvent(
          {
            eventName: 'invoicePdfArchive.configurationChanged',
            stage,
          },
          desktopOperationalIdentity,
        ),
      );
    },
    openPath: dependencies.openPath,
    async selectDirectory() {
      const result = await dependencies.showOpenDialog(mainWindow, {
        message: 'Valitse kansio toimitettujen laskujen PDF-kopioille',
        properties: ['openDirectory', 'createDirectory'],
        title: 'Valitse PDF-kopiokansio',
      });
      return result.canceled || result.filePaths.length !== 1
        ? null
        : result.filePaths[0] ?? null;
    },
    service: invoicePdfArchiveService,
    showSafeError() {
      deliveryConfirmation.showApplicationError(
        'PDF-kopiota ei voitu käsitellä',
        'Laskujen paikallista PDF-kopiota ei voitu käsitellä turvallisesti.',
      );
    },
  });
  supportBundleCapability = createSupportBundleCapability({
    appVersion: desktopAppVersion,
    architecture: process.arch,
    async confirmCreation() {
      if (smokeMode) {
        return true;
      }
      const result = await dependencies.showMessageBox(mainWindow, {
        buttons: ['Peruuta', 'Jatka'],
        cancelId: 0,
        defaultId: 0,
        detail:
          'Tukipaketti ei ole salattu. Tallenna ja lähetä se vain luotetulle tukihenkilölle.\n\nPaketti sisältää vain sanitoituja teknisiä tapahtumia, sovellusversiot sekä tietokannan health- ja migraatioyhteenvedon. Se ei sisällä asiakas- tai laskudataa, PDF:iä eikä salaisuuksia.',
        message: 'Luodaanko Eky-tukipaketti?',
        noLink: true,
        title: 'Luo tukipaketti',
        type: 'warning',
      });
      return result.response === 1;
    },
    ipcMain,
    loadBackendData: () =>
      loadSupportBundleBackendData(
        `http://127.0.0.1:${backendHandle.port}`,
        runtimeSessionSecret,
      ),
    mainWindow,
    operationalIdentity: desktopOperationalIdentity,
    operationalLogger: desktopOperationalLogger,
    platform: process.platform,
    runtimeRoot: installationRuntimeRoot,
    async selectTargetPath(defaultFileName) {
      if (smokeSupportBundlePath !== undefined) {
        return smokeSupportBundlePath;
      }
      const result = await dependencies.showSaveDialog(mainWindow, {
        defaultPath: defaultFileName,
        filters: [
          {
            extensions: ['json.gz'],
            name: 'Eky-tukipaketti, GZip-pakattu JSON',
          },
        ],
        title: 'Tallenna Eky-tukipaketti',
      });
      return result.canceled || result.filePath === ''
        ? null
        : result.filePath;
    },
    showSafeError() {
      deliveryConfirmation.showApplicationError(
        'Tukipakettia ei voitu luoda',
        'Eky-tukipakettia ei voitu luoda turvallisesti.',
      );
    },
  });
  const profileBackupComposition =
    await createProfileBackupComposition({
      appVersion: desktopAppVersion,
      createWindow: (windowOptions) => new BrowserWindow(windowOptions),
      forbiddenRoots: [
        installationRuntimeRoot,
        workspaceRuntimeRoot,
        options.applicationPath,
        options.resourcesPath,
      ],
      ipcMain,
      mainWindow,
      maintenanceLease: workspaceMaintenanceLease,
      operationalIdentity: desktopOperationalIdentity,
      operationalLogger: desktopOperationalLogger,
      passwordPreloadPath: join(
        options.applicationPath,
        'dist',
        'profileBackup',
        'passwordWindow',
        'backupPasswordPreload.cjs',
      ),
      paths: profileSnapshotPaths,
      profileRecoveryOperationalObserver,
      portableSnapshotClient: profileSnapshotInspectionClient,
      recoveryPointService,
      readActiveWorkspaceLabel: () => workspaceManagementComposition.readActiveWorkspaceLabel(),
      relaunchApplication: options.relaunchApplication,
      restoreActivationTransaction: profileRestoreActivationTransaction,
      showOpenDialog: dependencies.showOpenDialog,
      showSaveDialog: dependencies.showSaveDialog,
      showSafeError(kind) {
        if (kind === 'recoveryPoint') {
          deliveryConfirmation.showApplicationError(
            'Palautuspistettä ei voitu luoda',
            'Konekohtaista palautuspistettä ei voitu luoda turvallisesti.',
          );
          return;
        }
        deliveryConfirmation.showApplicationError(
          kind === 'create'
            ? 'Varmuuskopiota ei voitu luoda'
            : 'Varmuuskopiota ei voitu tarkistaa',
          kind === 'create'
            ? 'Salattua varmuuskopiota ei voitu luoda turvallisesti.'
            : 'Varmuuskopion salasana, eheys tai sisältö ei läpäissyt tarkistusta.',
        );
      },
      async stopBusinessRuntime(operationId) {
        await closeWorkReportBindingAdmission();
        workReportPdfPreview?.invalidate();
        profileSnapshotInspectionClient.closeAdmission();
        try {
          await Promise.all([
            secretBrokerHandle.sealAndDrain(),
            backendRequestQuiescence.quiesceAndWait(),
            workReportPdfPreview?.dispose(),
          ]);
        } catch (error) {
          backendRequestQuiescence.stop();
          const cleanupFailures: unknown[] = [];
          // Preserve the failed transition while still attempting every owned close.
          for (const close of [
            () => recoveryPointScheduler.stopChecks(),
            () => disposeWorkspaceRuntimeCapabilities(),
            () => backendHandle!.stop(),
            () => closeWorkspaceRuntimeBrokers(),
          ]) {
            try { await close(); } catch (cleanupError) { cleanupFailures.push(cleanupError); }
          }
          if (cleanupFailures.length !== 0) {
            throw new Error('PROFILE_RESTORE_RECOVERY_REQUIRED', { cause: {
              firstFailure: error, cleanupFailures,
            } });
          }
          throw error;
        }
        await recoveryPointScheduler.stopChecks();
        await profileSnapshotInspectionClient.shutdown();
        await backendHandle!.stopForRestore(operationId);
        await acknowledgeFailedSecretMutation();
      },
      async assertRestoreRuntimeAuthority(runtimeStopped) {
        const assertActive = () => {
          if (shutdownStarted) throw new Error('PROFILE_RESTORE_RECOVERY_REQUIRED');
          options.assertSingleInstanceOwnership();
        };
        assertActive();
        if (runtimeStopped) await workspaceReservation.assertMainOwned();
        assertActive();
      },
    });
  backupPasswordWindowController =
    profileBackupComposition.backupPasswordWindowController;
  profileBackupCapability =
    profileBackupComposition.profileBackupCapability;
  const {
    portableProfileBackupService,
    profileRestoreActivationService,
    profileRestoreStagingService,
  } = profileBackupComposition;
  try {
    removeExpiredSupportBundleTemporaryFiles(installationRuntimeRoot);
  } catch {
    desktopOperationalLogger.write(
      createDesktopOperationalEvent(
        {
          correlationId: randomUUID(),
          errorCode: 'SUPPORT_BUNDLE_RETENTION_FAILED',
          eventName: 'supportBundle.creationFailed',
          retryable: true,
          sideEffectState: 'none',
          stage: 'retention',
        },
        desktopOperationalIdentity,
      ),
    );
  }
  pdfPreviewController = createInvoicePdfPreviewController(
    desktopOperationalIdentity,
    desktopOperationalLogger,
    mainWindow,
    smokeMode,
    deliveryConfirmation.showApplicationError,
  );

  let disposeCapabilitiesTask: Promise<void> | undefined;
  let managementAdmissionFailure: { cause: unknown } | undefined;
  let deletionCapabilityCloseStarted = false;
  const disposeWorkspaceRuntimeCapabilities = (purpose?: 'delete'): Promise<void> => {
    if (purpose === 'delete') deletionCapabilityCloseStarted = true;
    profileSnapshotInspectionClient.closeAdmission();
    disposeCapabilitiesTask ??= Promise.resolve().then(async () => {
      const capabilities = [
        workReportViewContext,
        purpose === 'delete' ? undefined : workspaceManagementCapability,
        pdfPreviewController,
        operationalLogFolderCapability,
        operationalLogFailureCapability,
        invoicePdfArchiveCapability,
        supportBundleCapability,
        localUpdateSelectionCapability,
        profileBackupCapability,
        backupPasswordWindowController,
        purpose === 'delete' ? undefined : workspaceManagementComposition,
      ];
      if (purpose === 'delete') workspaceManagementComposition.service.closeAdmission();
      else workspaceManagementCapability = undefined;
      pdfPreviewController = undefined;
      operationalLogFolderCapability = undefined;
      operationalLogFailureCapability = undefined;
      invoicePdfArchiveCapability = undefined;
      supportBundleCapability = undefined;
      localUpdateSelectionCapability = undefined;
      profileBackupCapability = undefined;
      backupPasswordWindowController = undefined;
      let failed = managementAdmissionFailure !== undefined;
      for (const capability of capabilities) {
        try {
          capability?.dispose();
        } catch {
          failed = true;
        }
      }
      try { await workReportPdfPreview?.dispose(); }
      catch { failed = true; }
      try { await profileSnapshotInspectionClient.shutdown(); }
      catch { failed = true; }
      if (failed) throw new Error('WORKSPACE_RUNTIME_STOP_FAILED', {
        cause: managementAdmissionFailure?.cause,
      });
    });
    return disposeCapabilitiesTask;
  };
  let closeBrokersTask: Promise<void> | undefined;
  const closeWorkspaceRuntimeBrokers = (): Promise<void> => {
    closeBrokersTask ??= Promise.resolve().then(async () => {
      let failed = false;
      for (const broker of [
        profileSnapshotBrokerClient,
        invoicePdfArchiveBrokerHandle,
        secretBrokerHandle,
      ]) {
        try {
          await broker.close();
        } catch {
          failed = true;
        }
      }
      if (failed) throw new Error('WORKSPACE_RUNTIME_STOP_FAILED');
    });
    return closeBrokersTask;
  };
  let backendStopAttempted = false;
  let secretFailureAcknowledgement: Promise<void> | undefined;
  const acknowledgeFailedSecretMutation = (): Promise<void> => {
    if (!secretBrokerHandle.hasFailedMutation()) return Promise.resolve();
    secretFailureAcknowledgement ??= Promise.resolve().then(async () => {
      if (mainWindow.isDestroyed()) throw new Error('WORKSPACE_RUNTIME_STOP_FAILED');
      const result = await deliveryDialogAdapter.showMessageBox(mainWindow, {
        buttons: ['Selvä'],
        cancelId: 0,
        defaultId: 0,
        message: 'Sähköpostisalasanan muutos ei tallentunut.',
        detail: 'Nykyisen yrityksen aiempi salasana säilyi. Valittu toiminto jatkuu kuittauksen jälkeen. Salasanaa ei siirretä toiseen yritykseen.',
        noLink: true,
        title: 'Sähköpostisalasanan tallennus',
        type: 'warning',
      });
      if (result.response !== 0) throw new Error('WORKSPACE_RUNTIME_STOP_FAILED');
    });
    return secretFailureAcknowledgement;
  };
  let cleanShutdownBoundaryReached = false;
  const deletionMarker = createWorkspaceDeletionMarkerBoundary(recoveryPointScheduler);
  const persistCleanShutdown = deletionMarker.persistCleanShutdown;
  const activeWorkspaceLifecycle = new MainOwnedActiveWorkspaceLifecycle(
    activeWorkspace.workspaceId,
    backendRequestQuiescence,
    {
      closeBrokers: closeWorkspaceRuntimeBrokers,
      disposeCapabilities: disposeWorkspaceRuntimeCapabilities,
      markCleanShutdown() {
        if (managementAdmissionFailure !== undefined) {
          throw new WorkspaceRuntimeStopError({ phase: 'capabilities', reason: 'operationFailed' });
        }
        cleanShutdownBoundaryReached = true;
        // A deletion request can still own publication/lease finalization after
        // its backend stop. External shutdown joins it before persisting clean.
        if (shutdownStarted || deletionCapabilityCloseStarted) return Promise.resolve();
        return persistCleanShutdown();
      },
      sealAndDrainSecrets: () => {
        return Promise.all([
          closeWorkReportBindingAdmission(), secretBrokerHandle.sealAndDrain(), workReportPdfPreview?.dispose(),
        ]).then(() => undefined);
      },
      deletion: {
        async sealAndDrainArchive() {
          if (await invoicePdfArchiveService.sealAndDrain() !== 'drained') {
            throw new Error('WORKSPACE_RUNTIME_QUIESCE_FAILED');
          }
        },
        async stopBackend(operationId) {
          backendStopAttempted = true;
          await backendHandle.stopForDelete(operationId);
          await workspaceReservation.assertMainOwned();
          await acknowledgeFailedSecretMutation();
        },
      },
      async stopBackend() {
        backendStopAttempted = true;
        return backendHandle.stop();
      },
      async stopBackendForUpdate(operationId) {
        backendStopAttempted = true;
        await backendHandle.stopForUpdate(operationId);
        await acknowledgeFailedSecretMutation();
      },
      stopRecoveryPointScheduler() {
        return recoveryPointScheduler.stopChecks();
      },
    },
    workspaceRuntimeRelaunch,
  );
  const assertDeletionCurrent = () => {
    if (shutdownStarted) throw new Error('WORKSPACE_DELETE_OWNERSHIP_UNCERTAIN');
    options.assertSingleInstanceOwnership();
    workspaceReservation.assertMainCurrent();
    if (shutdownStarted) throw new Error('WORKSPACE_DELETE_OWNERSHIP_UNCERTAIN');
  };
  const assertDeletionOwned = async () => {
    assertDeletionCurrent();
    await activeWorkspaceLifecycle.assertNoActiveWorkspaceRuntime();
    assertDeletionCurrent();
    await workspaceReservation.assertMainOwned();
    assertDeletionCurrent();
  };
  const deletionCommand = options.workspaceDeletionCommand ?? (options.workspaceDeletionPublisher === undefined
    ? createWorkspaceDeletionCommand({ userDataRoot: options.userDataPath,
      registry: new WorkspaceRegistryStore({ installationRoot: options.userDataPath,
        filePath: join(options.userDataPath, WORKSPACE_REGISTRY_FILE_NAME) }),
      assertWritersAbsent: assertDeletionOwned }) : undefined);
  const deletionBinding = deletionCommand === undefined ? undefined : bindWorkspaceDeletionContinuation({
    command: deletionCommand, activeWorkspaceId: activeWorkspace.workspaceId,
    assertCurrent: assertDeletionCurrent,
    assertOwned: assertDeletionOwned,
    sealActiveMarker: deletionMarker.sealActiveMarker,
    recordActiveRemoved: deletionMarker.recordActiveRemoved,
  });
  const deletionPublisher = deletionBinding?.publish ?? options.workspaceDeletionPublisher;
  const workspaceManagementComposition =
    await createWorkspaceManagementComposition({
      ...(deletionBinding === undefined ? {} : { deletionContinuation: deletionBinding.continuation }),
      ...(deletionPublisher === undefined ? {} : { deletionPreparation: {
        runtimeGeneration: options.runtimeInstanceId,
        createRuntime: () => ({ kind: 'active' as const, workspaceId: activeWorkspace.workspaceId,
          lifecycle: activeWorkspaceLifecycle, broker: profileSnapshotBrokerClient,
          ...profileBackupComposition.createDeletionBackupExport() }),
        assertMainReservation: () => workspaceReservation.assertMainOwned(),
        assertMainReservationCurrent: () => workspaceReservation.assertMainCurrent(),
        ...createWorkspaceDeletionConfirmations({ getWindow: () => mainWindow,
          showMessageBox: dependencies.showMessageBox }),
        publish: deletionPublisher,
      } }),
      operationalIdentity: desktopOperationalIdentity,
      operationalLogger: desktopOperationalLogger,
      activeWorkspaceId: activeWorkspace.workspaceId,
      activeWorkspaceLifecycle: {
        async quiesceWrites(workspaceId) {
          if (workspaceId === activeWorkspace.workspaceId) await closeWorkReportBindingAdmission();
          return activeWorkspaceLifecycle.quiesceWrites(workspaceId);
        },
        async stopAndProveHandlesClosed(workspaceId) {
          const stopped = await activeWorkspaceLifecycle.stopAndProveHandlesClosed(workspaceId);
          await workspaceReservation.assertMainOwned();
          await acknowledgeFailedSecretMutation();
          return stopped;
        },
        async ensurePreviousWorkspaceRunning(workspaceId) {
          if (activeWorkspaceLifecycle.readState() === 'stopped') {
            await workspaceReservation.assertMainOwned();
          }
          await activeWorkspaceLifecycle.ensurePreviousWorkspaceRunning(workspaceId);
        },
        async assertNoActiveWorkspaceRuntime() {
          await activeWorkspaceLifecycle.assertNoActiveWorkspaceRuntime();
          await workspaceReservation.assertMainOwned();
        },
      },
      appVersion: desktopAppVersion,
      buildRevision: options.buildInfo.buildRevision,
      localUpdateRuntimePaths,
      maintenanceLease: workspaceMaintenanceLease,
      profileRestoreActivationJournalPath:
        profileSnapshotPaths.restoreActivationJournalPath,
      recoveryPointService,
      replacementOwner: {
        assertCurrent() {
          if (shutdownStarted) throw new Error('WORKSPACE_REPLACEMENT_RECOVERY_REQUIRED');
          workspaceReservation.assertMainCurrent();
        },
        async assertOwned() {
          if (shutdownStarted) throw new Error('WORKSPACE_REPLACEMENT_RECOVERY_REQUIRED');
          workspaceReservation.assertMainCurrent();
          await workspaceReservation.assertMainOwned();
          if (shutdownStarted) throw new Error('WORKSPACE_REPLACEMENT_RECOVERY_REQUIRED');
          workspaceReservation.assertMainCurrent();
        },
        invalidate: () => workspaceReservation.invalidate(),
      },
      importOwner: {
        assertCurrent() {
          if (shutdownStarted) throw new Error('WORKSPACE_IMPORT_RECOVERY_REQUIRED');
          workspaceReservation.assertInstallationCurrent();
        },
        assertMainCurrent: () => workspaceReservation.assertMainCurrent(),
        assertMainOwned: () => workspaceReservation.assertMainOwned(),
        invalidate: () => workspaceReservation.invalidate(),
      },
      resourcesPath: options.resourcesPath,
      reservationOwner: {
        assertMainOwned: workspaceReservation.assertMainOwned,
        bindCandidate: ({ generationId, prepareMainOwned }) => workspaceReservation.bind(
          generationId,
          workspaceMaintenanceLease.captureCurrentOwner(['create', 'import', 'replace']),
          prepareMainOwned,
        ),
      },
      runtimeRelaunch: workspaceRuntimeRelaunch,
      userDataRoot: options.userDataPath,
    });
  if (backupPasswordWindowController === undefined) {
    throw new Error('WORKSPACE_MANAGEMENT_CAPABILITY_UNAVAILABLE');
  }
  workspaceManagementCapability = dependencies.createWorkspaceManagementCapability({
    ipcMain,
    mainWindow,
    captureWorkReportPrepareLeave: (reason) => workReportViewContext?.capturePrepareLeave(reason),
    passwordWindow: backupPasswordWindowController,
    service: workspaceManagementComposition.service,
    ...(deletionBinding === undefined ? {} : { deletionRuntime: createWorkspaceDeletionResultRuntime({
      assertCurrent() {
        if (shutdownStarted) throw new Error('WORKSPACE_DELETE_OWNERSHIP_UNCERTAIN');
        options.assertSingleInstanceOwnership();
        workspaceReservation.assertInstallationCurrent();
        if (shutdownStarted) throw new Error('WORKSPACE_DELETE_OWNERSHIP_UNCERTAIN');
      },
      assertMainCurrent: () => workspaceReservation.assertMainCurrent(),
      assertOwned: () => workspaceReservation.assertMainOwned(),
      assertRuntimeAbsent: () => activeWorkspaceLifecycle.assertNoActiveWorkspaceRuntime(),
      readRuntimeState() {
        const state = activeWorkspaceLifecycle.readState();
        if (state === 'active' && !deletionCapabilityCloseStarted) {
          backendHandle.assertRunning();
          return 'available';
        }
        return state === 'stopped' ? 'stopped' : 'unavailable';
      },
      maintenanceState: workspaceMaintenanceLease,
      runtimeRelaunch: workspaceRuntimeRelaunch,
    }) }),
    confirmActiveWorkspaceReplacement(workspaceLabel) {
      return confirmActiveWorkspaceReplacement({
        mainWindow,
        showMessageBox: dependencies.showMessageBox,
        workspaceLabel,
      });
    },
    async selectBackupSource() {
      const result = await dependencies.showOpenDialog(mainWindow, {
        filters: [
          {
            extensions: ['ekybackup'],
            name: 'Eky-varmuuskopio',
          },
        ],
        properties: ['openFile'],
        title: 'Tuo yritys Eky-varmuuskopiosta',
      });
      return result.canceled || result.filePaths.length !== 1
        ? null
        : result.filePaths[0] ?? null;
    },
    async selectReplacementBackupSource() {
      const result = await dependencies.showOpenDialog(mainWindow, {
        filters: [
          {
            extensions: ['ekybackup'],
            name: 'Eky-varmuuskopio',
          },
        ],
        properties: ['openFile'],
        title: 'Valitse saman yrityksen Eky-varmuuskopio',
      });
      return result.canceled || result.filePaths.length !== 1
        ? null
        : result.filePaths[0] ?? null;
    },
    showSafeError() {
      deliveryConfirmation.showApplicationError(
        'Yritystä ei voitu käsitellä',
        'Yrityksen tietoja ei voitu käsitellä turvallisesti.',
      );
    },
  });

  const revokeManagementAdmission = () => {
    // An external stop revokes an admitted deletion even when joining its
    // existing close task. Its own named stop does not call this entrypoint.
    for (const close of [
      () => workspaceManagementCapability?.closeAdmission(),
      () => workspaceManagementComposition.service.closeAdmission(),
    ]) {
      try { close(); }
      catch (cause) { managementAdmissionFailure ??= { cause }; }
    }
  };
  const shutdownRuntime = (request: { mode: 'ordinary' } | { mode: 'update'; operationId: string }): Promise<void> => {
    if (shutdownTask !== undefined) {
      const previousAdmissionFailure = managementAdmissionFailure;
      revokeManagementAdmission();
      if (previousAdmissionFailure === undefined && managementAdmissionFailure !== undefined) {
        shutdownTask = shutdownTask.then(() => { throw new Error('DESKTOP_SHUTDOWN_FAILED', {
          cause: managementAdmissionFailure?.cause,
        }); });
      }
      return request.mode === 'ordinary'
        ? shutdownTask
        : shutdownTask.then(async () => {
            try {
              await activeWorkspaceLifecycle.stopForUpdate(activeWorkspace.workspaceId, request.operationId);
            } catch (error) {
              throw new Error('DESKTOP_SHUTDOWN_FAILED', {
                cause: error instanceof WorkspaceRuntimeStopError ? error : undefined,
              });
            }
          });
    }

    shutdownStarted = true;
    workReportPdfPreview?.invalidate();
    const capabilityToDrain = workspaceManagementCapability;
    // Publish the shared task before any shutdown callback can re-enter.
    shutdownTask = Promise.resolve().then(async () => {
      const shutdownStartedAt = performance.now();
      // Do not join these owners inside delete-own-stop: that request is one
      // of the pending owners. External shutdown can join both independently.
      const managementShutdown = Promise.allSettled([
        Promise.resolve().then(() => capabilityToDrain?.shutdown()),
        Promise.resolve().then(() => workspaceManagementComposition.shutdown()),
      ]);
      try {
        desktopOperationalLogger.write(
          createDesktopOperationalEvent(
            { eventName: 'desktop.shutdownStarted' },
            desktopOperationalIdentity,
          ),
        );
        if (request.mode === 'update') {
          await activeWorkspaceLifecycle.stopForUpdate(
            activeWorkspace.workspaceId,
            request.operationId,
          );
        } else {
          if (activeWorkspaceLifecycle.readState() === 'active') {
            await activeWorkspaceLifecycle.quiesceWrites(
              activeWorkspace.workspaceId,
            );
          }
          await activeWorkspaceLifecycle.stopAndProveHandlesClosed(
            activeWorkspace.workspaceId,
          );
        }
        const managementFailures = (await managementShutdown).filter(result => result.status === 'rejected');
        if (managementFailures.length !== 0) {
          const failure = new WorkspaceRuntimeStopError({ phase: 'capabilities', reason: 'operationFailed' });
          failure.cause = new AggregateError(managementFailures.map(result => result.reason),
            'WORKSPACE_MANAGEMENT_SHUTDOWN_FAILED');
          throw failure;
        }
        if (managementAdmissionFailure !== undefined) {
          throw new Error('WORKSPACE_RUNTIME_STOP_FAILED', { cause: managementAdmissionFailure.cause });
        }
        if (!cleanShutdownBoundaryReached) {
          throw new WorkspaceRuntimeStopError({ phase: 'cleanMarker', reason: 'operationFailed' });
        }
        await persistCleanShutdown();
        desktopOperationalLogger.write(
          createDesktopOperationalEvent(
            {
              durationMs: Math.round(performance.now() - shutdownStartedAt),
              eventName: 'desktop.shutdownCompleted',
            },
            desktopOperationalIdentity,
          ),
        );
      } catch (error) {
        backendRequestQuiescence.stop();
        const cleanupFailures: string[] = [];
        for (const [phase, close] of [
          ['scheduler', () => recoveryPointScheduler.stopChecks()],
          ['capabilities', disposeWorkspaceRuntimeCapabilities],
          ['backend', async () => {
            if (request.mode === 'ordinary' && !backendStopAttempted) {
              backendStopAttempted = true;
              await backendHandle.stop();
            }
          }],
          ['brokers', closeWorkspaceRuntimeBrokers],
        ] as const) {
          try {
            await close();
          } catch {
            cleanupFailures.push(phase);
          }
        }
        const managementFailures = (await managementShutdown).filter(result => result.status === 'rejected');
        if (managementFailures.length !== 0) {
          cleanupFailures.push('management');
        }
        desktopOperationalLogger.write(
          createDesktopOperationalEvent(
            {
              durationMs: Math.round(performance.now() - shutdownStartedAt),
              errorCode: 'DESKTOP_SHUTDOWN_FAILED',
              eventName: 'desktop.shutdownFailed',
              retryable: false,
              sideEffectState: 'unknown',
              stage: 'shutdown',
            },
            desktopOperationalIdentity,
          ),
        );
        throw new Error('DESKTOP_SHUTDOWN_FAILED', {
          cause: Object.freeze({
            runtimeFailure: error instanceof WorkspaceRuntimeStopError ? error : undefined,
            cleanupFailures: Object.freeze(cleanupFailures),
            ...(managementFailures.length === 0 ? {} : { managementFailure:
              new AggregateError(managementFailures.map(result => result.reason), 'WORKSPACE_MANAGEMENT_SHUTDOWN_FAILED') }),
          }),
        });
      }
    });
    revokeManagementAdmission();
    profileSnapshotInspectionClient.closeAdmission();
    return shutdownTask;
  };
  let installerHandoffQuitRequested = false;
  let updateWindowClosureStarted = false;
  const workReportIdentity = backendHandle.workReportWorkspaceIdentity;
  const acceptedProfileId = activeProfileValidation?.profileId;
  function readReadyWorkReportRuntime(): ReadyWorkReportWorkspaceRuntime | undefined {
    if (workReportIdentity === undefined || workReportIdentity.profileId !== acceptedProfileId ||
        workReportBindingAdmissionClosed || shutdownStarted || backendExited || restoreRuntimeRecoveryBlocked ||
        !workspaceStartupAccepted || !targetBuildAccepted ||
        backendRequestQuiescence.readState() !== 'active' || activeWorkspaceLifecycle.readState() !== 'active') {
      return undefined;
    }
    try {
      workspaceReservation.assertInstallationCurrent();
      workReportBackend.assertRunning();
    } catch { return undefined; }
    return {
      workspaceId: activeWorkspace.workspaceId,
      localCompanyId: workReportIdentity.companyId,
      lineageIdentity: { formatVersion: 1, profileId: workReportIdentity.profileId },
      generationId: options.runtimeInstanceId,
    };
  }
  const workReportBindingStore = workReportIdentity !== undefined && workReportIdentity.profileId === acceptedProfileId
    ? createWorkReportWorkspaceBindingStore({
      userDataPath: options.userDataPath,
      workspaceId: activeWorkspace.workspaceId,
      awaitWriteDrain: () => backendHandle.drainWorkReportWrites?.() ?? Promise.resolve(),
      readReadyRuntime: readReadyWorkReportRuntime,
      publishConfirmedView(binding) {
        return backendHandle.publishConfirmedWorkReportView?.(binding === undefined ? undefined : {
          companyId: binding.localCompanyId, profileId: binding.lineageIdentity.profileId, workspaceId: binding.workspaceId,
        }) ?? Promise.resolve();
      },
    }) : undefined;
  // A missing or unusable setting closes only the reports binding.
  await workReportBindingStore?.load().catch(() => false);
  workReportWorkspaceFetchGrant = workReportBindingStore === undefined ? undefined :
    createWorkReportWorkspaceFetchGrantStore({
      userDataPath: options.userDataPath,
      workspaceId: activeWorkspace.workspaceId,
      captureBinding: workReportBindingStore.capture,
      awaitWriteDrain: () => backendHandle.drainWorkReportWrites?.() ?? Promise.resolve(),
    });
  await workReportWorkspaceFetchGrant?.load().catch(() => false);
  if (process.platform === 'win32' && workReportBindingStore && options.workReportPilotOfficeProfile &&
      options.workReportPilotOfficeProfile.clientId === options.workReportDesktopOAuthClientId && options.workReportOfficeSignIn) {
    const officeDevice = deviceForWorkspace;
    runtimeOfficeAccess = createWorkReportRuntimeOfficeAccess({ profile: options.workReportPilotOfficeProfile,
      ...(officeDevice ? { officeDevice } : {}),
      userDataRoot: options.userDataPath, safeStorage, signIn: options.workReportOfficeSignIn, signal: workReportOfficeLifetime.signal,
      readReadyRuntime: readReadyWorkReportRuntime, captureBinding: workReportBindingStore.capture });
    if (workReportWorkspaceFetchGrant && options.workReportPilotOfficeProfile.officeReadServiceReady) {
      openOfficeForFetch = runtimeOfficeAccess.createFetchOpener(workReportWorkspaceFetchGrant.capture,
        value => workReportViewContext?.acceptsOpeningDocument(value) === true);
    }
  }
  if (workReportBindingStore !== undefined && workReportWorkspaceFetchGrant !== undefined &&
      options.workReportOwnerSetup !== undefined) {
    workReportOwnerSetup = createWorkReportOwnerSetup({
      port: options.workReportOwnerSetup,
      ...(deviceForWorkspace ? { showFingerprint: async (signal: AbortSignal, isCurrent: () => boolean) => {
        return showOfficeDeviceFingerprint({
          device: deviceForWorkspace, window: mainWindow,
          signal: AbortSignal.any([workReportOfficeLifetime.signal, signal]), isCurrent,
          showMessage: input => dependencies.showMessageBox(mainWindow, input),
        });
      } } : {}),
      ...(runtimeOfficeAccess ? { office: runtimeOfficeAccess } : {}),
      binding: workReportBindingStore,
      fetchGrant: workReportWorkspaceFetchGrant,
      readReadyRuntime: readReadyWorkReportRuntime,
      readLocalCompanyName: signal => readOwnerSetupLocalCompanyName(backendHandle.port, runtimeSessionSecret, signal),
      showConfirmation: confirmation => mainWindow.isDestroyed()
        ? Promise.resolve({ response: 0, checkboxChecked: false })
        : dependencies.showMessageBox(mainWindow, confirmation),
    });
  }
  const lifecycleHandle: DesktopLifecycleHandle = {
    applicationWindow: mainWindow,
    captureWorkReportWorkspaceBinding: () => workReportBindingStore?.capture(),
    ...(workReportWorkspaceFetchGrant === undefined ? {} : { workReportWorkspaceFetchGrant }),
    ...(runtimeOfficeAccess ? { readWorkReportOwnerOfficeSession: runtimeOfficeAccess.readOfficeSession } : {}),
    ...(workReportOwnerSetup === undefined ? {} : { openWorkReportOwnerSetup: workReportOwnerSetup.open }),
    captureWorkReportClose,
    focusApplicationWindow() {
      restoreWindowInputFocus(mainWindow);
    },
    isInstallerHandoffPending: () => installerHandoffPending,
    deferQuitForInstallerHandoff() {
      if (!installerHandoffPending) return false;
      installerHandoffQuitRequested = true;
      return true;
    },
    shutdown: () => shutdownRuntime({ mode: 'ordinary' }),
  };

  let handoffCoordinator: LocalUpdateHandoffCoordinator | undefined;
  if (
    options.releaseInfo !== undefined &&
    localUpdatePackageCache !== undefined
  ) {
    handoffCoordinator = new LocalUpdateHandoffCoordinator({
      cache: localUpdatePackageCache,
      journalStore: updateJournalStore,
      maintenanceLease: workspaceMaintenanceLease,
      async launchInstaller(candidate) {
        const testLogPath = await prepareW6b2PackagedInstallerLog(
          options.w6b2PackagedProof?.configuration,
        );
        updateWindowClosureStarted = true;
        if (!mainWindow.isDestroyed()) mainWindow.destroy();
        if (!mainWindow.isDestroyed()) throw new Error('UPDATE_HANDOFF_FAILED');
        await launchWindowsInstallerForUpdate({
          packagePath: candidate.packagePath,
          systemRoot: process.env.SystemRoot,
          ...(testLogPath === undefined ? {} : { testLogPath }),
        });
      },
      onHandoffSettled(outcome) {
        if (!installerHandoffPending) return;
        const shouldQuit = installerHandoffQuitRequested || updateWindowClosureStarted || mainWindow.isDestroyed();
        try {
          if (shouldQuit && outcome === 'failed' && options.w6b2PackagedProof === undefined) {
            updateWindowClosureStarted = true;
            dependencies.showErrorBox(
              'Päivitystä ei voitu käsitellä',
              'Paikallista Eky-päivitystä ei voitu käsitellä turvallisesti.',
            );
          }
        } finally {
          installerHandoffPending = false;
          if (shouldQuit) options.quitApplication();
        }
      },
      observer: updateObserver,
      profileProtection: handoffProfileProtection,
      shutdownRuntime(operationId) {
        // Window closure must not quit between strict stop, journal and spawn.
        installerHandoffPending = true;
        return shutdownRuntime({ mode: 'update', operationId });
      },
    });
    if (options.w6b2PackagedProof === undefined) {
      localUpdateSelectionCapability =
        createLocalUpdateFoundationComposition({
          cache: localUpdatePackageCache,
          captureWorkReportRestart: () => workReportViewContext?.capturePrepareLeave('runtime-restart'),
          confirmUpdate: (status) =>
            confirmLocalUpdateWithNativeDialog({
              mainWindow,
              showMessageBox: (owner, dialogOptions) =>
                dependencies.showMessageBox(owner, dialogOptions),
              status,
            }),
          handoffCoordinator,
          ipcMain,
          journalStore: updateJournalStore,
          mainWindow,
          observer: updateObserver,
          releaseInfo: options.releaseInfo,
          resourcesPath: options.resourcesPath,
          async selectManifestPath() {
            const result = await dependencies.showOpenDialog(mainWindow, {
              filters: [
                {
                  extensions: ['json'],
                  name: 'Eky-päivityksen manifesti',
                },
              ],
              properties: ['openFile'],
              title: 'Valitse paikallinen Eky-päivitys',
            });
            return result.canceled || result.filePaths.length !== 1
              ? null
              : result.filePaths[0] ?? null;
          },
          showSafeError(reason) {
            if (updateWindowClosureStarted) return;
            if (reason === 'versionNotNewer') {
              deliveryConfirmation.showApplicationError(
                'Päivityspaketti ei ole uudempi',
                'Valitun paketin sovellusversio tai asennuspaketin versio ei ole käytössä olevaa uudempi. Samaa tai vanhempaa versiota ei voi asentaa päivityksenä. Valitse uudemman Eky-version päivityspaketti.',
              );
              return;
            }
            deliveryConfirmation.showApplicationError(
              'Päivitystä ei voitu käsitellä',
              'Paikallista Eky-päivitystä ei voitu käsitellä turvallisesti.',
            );
          },
          systemRoot: process.env.SystemRoot,
          userDataPath: options.userDataPath,
        });
    }
  }

  if (options.w6b2PackagedProof !== undefined) {
    const proof = options.w6b2PackagedProof;
    const result = await runPackagedDesktopStartupProof({
      configuration: proof.configuration,
      controllerAvailable:
        localUpdatePackageCache !== undefined &&
        handoffCoordinator !== undefined,
      identity: desktopOperationalIdentity,
      logger: desktopOperationalLogger,
      startupMonotonicMs,
      validateSession: (configuration) =>
        runW6b2PackagedSessionProbe({
          configuration,
          backendPort: backendHandle.port,
          runtimeInstanceId: options.runtimeInstanceId,
          runtimeSessionSecret,
        }),
      runController: async () =>
        localUpdatePackageCache === undefined || handoffCoordinator === undefined
          ? proof.configuration.controlFormatVersion === 1
            ? {
                errorCode: 'W6B2_PROOF_CONFIGURATION_INVALID' as const,
                formatVersion: 1 as const,
                phase: proof.configuration.phase,
                status: 'failed' as const,
              }
            : {
                errorCode: 'W6B2_FAULT_PROOF_UNEXPECTED' as const,
                faultScenario: proof.configuration.faultScenario,
                formatVersion: 2 as const,
                phase: proof.configuration.phase,
                status: 'failed' as const,
              }
          : proof.configuration.controlFormatVersion === 1
            ? await runW6b2PackagedProofController({
                assertUpdateWriteState: (state) => assertW6b2PackagedUpdateWriteState({
                  backendPort: backendHandle.port,
                  runtimeSessionSecret,
                  state,
                  fetchImplementation: (url, init) => net.fetch(url, init),
                }),
                cache: localUpdatePackageCache,
                configuration: proof.configuration,
                handoff: handoffCoordinator,
                isQuitRequested: proof.isQuitRequested,
                isRelaunchRequested: proof.isRelaunchRequested,
                lifecycle: lifecycleHandle,
                readRecoveryPointFailureCode: () =>
                  recoveryPointService.getStatus().lastSafeErrorCode,
                workspaceManagement: workspaceManagementComposition.service,
              })
            : await runW6b2PackagedFaultProofController({
                cache: localUpdatePackageCache,
                configuration: proof.configuration,
                handoff: handoffCoordinator,
                isQuitRequested: proof.isQuitRequested,
                isRelaunchRequested: proof.isRelaunchRequested,
                journalStore: updateJournalStore,
                lifecycle: lifecycleHandle,
                workspaceManagement: workspaceManagementComposition.service,
              }),
    });
    await proof.reportResult(result);
    return lifecycleHandle;
  }

  if (smokeMode) {
    const smokeStartedAt = performance.now();
    desktopOperationalLogger.write(
      createDesktopOperationalEvent(
        { eventName: 'packagedSmoke.started' },
        desktopOperationalIdentity,
      ),
    );
    try {
      const smokeRoot = requireSmokeRoot(
        options.smokeConfiguration.root,
      );

      if (options.smokeConfiguration.phase === 'initial') {
        await loadApplicationWindow(mainWindow);
        if (options.smokeConfiguration.scenario === 'legacyInvoice') {
          await runPackagedLegacyProfileBeforeRestore({
            smokeRoot, backendPort: backendHandle.port, runtimeSessionSecret,
            runtimeInstanceId: options.runtimeInstanceId,
            backupService: portableProfileBackupService,
            profileSnapshotClient: profileSnapshotInspectionClient,
            stagingRoot: profileSnapshotPaths.stagingRoot,
            management: workspaceManagementComposition.service,
            reportStage: options.reportSmokeStage,
          });
          return undefined;
        }
        await runPackagedEmptyArtifactSnapshotSmoke({
          profileSnapshotClient: profileSnapshotInspectionClient,
          reportStage: options.reportSmokeStage,
          stagingRoot: profileSnapshotPaths.stagingRoot,
        });
        await runPackagedSmokeCheck({
          acceptedBuildMetadataPath:
            localUpdateRuntimePaths.acceptedBuildMetadataPath,
          appVersion: desktopAppVersion,
          backend: backendHandle,
          buildRevision: options.buildInfo.buildRevision,
          databaseFilePath,
          invoicePdfArchiveDirectoryPath: join(
            smokeRoot,
            'invoice-pdf-archive',
          ),
          invoicePdfArchiveService,
          mainWindow,
          observeFailure(error) {
            options.observeStartupException?.(error, 'packagedSmoke', [runtimeSessionSecret]);
          },
          pdfPreviewController,
          requiresPilotAcceptance: options.releaseInfo !== undefined,
          runtimeSessionSecret,
          runtimeInstanceId: options.runtimeInstanceId,
          secretFilePath,
          smokePdfPath,
          supportBundlePath: requireSmokeSupportBundlePath(
            smokeSupportBundlePath,
          ),
          writeDiagnosticFixture() {
            return writePackagedDiagnosticFixture({
              identity: desktopOperationalIdentity,
              logger: desktopOperationalLogger,
              logsRoot: operationalLogsRoot,
            });
          },
          reportStage: options.reportSmokeStage,
        });
        await runPackagedProfileBackupBeforeRestore({
          backupService: portableProfileBackupService,
          backendPort: backendHandle.port,
          profileSnapshotClient: profileSnapshotInspectionClient,
          reportStage: options.reportSmokeStage,
          restoreActivationService: profileRestoreActivationService,
          restoreStagingService: profileRestoreStagingService,
          runtimeInstanceId: options.runtimeInstanceId,
          runtimeSessionSecret,
          smokeRoot,
          stagingRoot: profileSnapshotPaths.stagingRoot,
        });
        return undefined;
      }

      await runPackagedProfileBackupAfterRestore({
        backupService: portableProfileBackupService,
        backendPort: backendHandle.port,
        profileSnapshotClient: profileSnapshotInspectionClient,
        reportStage: options.reportSmokeStage,
        runtimeInstanceId: options.runtimeInstanceId,
        runtimeSessionSecret,
        smokeRoot,
        stagingRoot: profileSnapshotPaths.stagingRoot,
      });
      if (options.smokeConfiguration.scenario === 'legacyInvoice') {
        await verifyPackagedLegacyInvoice({ smokeRoot,
          backendPort: backendHandle.port, runtimeSessionSecret });
      }
      desktopOperationalLogger.write(
        createDesktopOperationalEvent(
          {
            durationMs: Math.round(performance.now() - smokeStartedAt),
            eventName: 'packagedSmoke.completed',
          },
          desktopOperationalIdentity,
        ),
      );
      await options.reportSmokeStage('shutdown');
      await lifecycleHandle.shutdown();
      await writePackagedSmokeResult(options.smokeConfiguration, {
        electronVersion: process.versions.electron,
        stage: 'shutdown',
        status: 'ok',
      });
      mainWindow.destroy();
      options.quitApplication();
      return undefined;
    } catch (error) {
      try { options.observeStartupException?.(error, 'packagedSmoke', [runtimeSessionSecret]); } catch { /* Optional private evidence. */ }
      const errorCode =
        error instanceof ProfileSnapshotBrokerError
          ? error.code
          : error instanceof Error &&
              /^DESKTOP_SMOKE_[A-Z0-9_]{1,80}$/.test(error.message)
            ? error.message
          : 'PACKAGED_SMOKE_FAILED';
      desktopOperationalLogger.write(
        createDesktopOperationalEvent(
          {
            durationMs: Math.round(performance.now() - smokeStartedAt),
            errorCode,
            eventName: 'packagedSmoke.failed',
            retryable: false,
            sideEffectState: 'unknown',
            stage: 'smoke',
          },
          desktopOperationalIdentity,
        ),
      );
      throw new Error(errorCode);
    }
  }

  if (!options.recoveryStartup?.isClosing()) {
    reportDesktopStarted({
      identity: desktopOperationalIdentity,
      logger: desktopOperationalLogger,
      startupMonotonicMs,
    });

    void loadApplicationWindow(mainWindow).catch(() => {
      if (options.recoveryStartup?.isClosing()) return;
      dependencies.showErrorBox(
        'Eky ei käynnistynyt',
        'Käyttöliittymää ei voitu ladata turvallisesti.',
      );
      options.quitApplication();
    });
  }

  return lifecycleHandle;
}

const maximumSupportBundleBackendBytes = 8 * 1024 * 1024;
const maximumHealthResponseBytes = 1_024;

export async function readOwnerSetupLocalCompanyName(port: number, session: string, signal: AbortSignal): Promise<string | undefined> {
  const response = await net.fetch(`http://127.0.0.1:${port}/company-settings`, {
    method: 'GET',
    headers: createBackendRequestHeaders(new Headers(), session),
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(5_000)]),
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    return undefined;
  }
  const reader = response.body?.getReader();
  if (reader === undefined) return undefined;
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      length += chunk.value.byteLength;
      if (length > 16 * 1024) return undefined;
      chunks.push(chunk.value);
    }
    const payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks))) as {
      companySettings?: { companyName?: unknown };
    } | null;
    const name = payload?.companySettings?.companyName;
    return typeof name === 'string' ? name : undefined;
  } finally { await reader.cancel().catch(() => undefined); }
}

async function assertBackendHealth(
  backendOrigin: string,
  runtimeSessionSecret: string,
): Promise<void> {
  const response = await net.fetch(`${backendOrigin}/health`, {
    headers: createBackendRequestHeaders(
      new Headers(),
      runtimeSessionSecret,
    ),
    method: 'GET',
  });
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error('PROFILE_RESTORE_HEALTH_FAILED');
  }
  const declaredLength = Number(
    response.headers.get('content-length') ?? '0',
  );
  if (
    !Number.isFinite(declaredLength) ||
    declaredLength < 0 ||
    declaredLength > maximumHealthResponseBytes
  ) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error('PROFILE_RESTORE_HEALTH_FAILED');
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.byteLength > maximumHealthResponseBytes) {
    throw new Error('PROFILE_RESTORE_HEALTH_FAILED');
  }
  try {
    const value = JSON.parse(bytes.toString('utf8')) as unknown;
    if (
      typeof value !== 'object' ||
      value === null ||
      Array.isArray(value) ||
      Object.keys(value).length !== 1 ||
      !('status' in value) ||
      value.status !== 'ok'
    ) {
      throw new Error('PROFILE_RESTORE_HEALTH_FAILED');
    }
  } catch {
    throw new Error('PROFILE_RESTORE_HEALTH_FAILED');
  }
}

async function loadSupportBundleBackendData(
  backendOrigin: string,
  runtimeSessionSecret: string,
): Promise<unknown> {
  const response = await net.fetch(
    `${backendOrigin}/diagnostics/support-bundle-data`,
    {
      headers: createBackendRequestHeaders(
        new Headers(),
        runtimeSessionSecret,
      ),
      method: 'GET',
    },
  );
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error('SUPPORT_BUNDLE_BACKEND_REQUEST_FAILED');
  }
  const declaredLength = Number(
    response.headers.get('content-length') ?? '0',
  );
  if (
    !Number.isFinite(declaredLength) ||
    declaredLength < 0 ||
    declaredLength > maximumSupportBundleBackendBytes
  ) {
    await response.body?.cancel().catch(() => undefined);
    throw new Error('SUPPORT_BUNDLE_BACKEND_RESPONSE_TOO_LARGE');
  }

  const responseBytes = Buffer.from(await response.arrayBuffer());
  if (responseBytes.byteLength > maximumSupportBundleBackendBytes) {
    throw new Error('SUPPORT_BUNDLE_BACKEND_RESPONSE_TOO_LARGE');
  }

  try {
    return JSON.parse(responseBytes.toString('utf8')) as unknown;
  } catch {
    throw new Error('SUPPORT_BUNDLE_BACKEND_RESPONSE_INVALID');
  }
}

function requireSmokeSupportBundlePath(
  value: string | undefined,
): string {
  if (value === undefined) {
    throw new Error('DESKTOP_SMOKE_SUPPORT_BUNDLE_PATH_MISSING');
  }
  return value;
}

function requireSmokeRoot(root: string | undefined): string {
  if (root === undefined) {
    throw new Error('DESKTOP_SMOKE_ROOT_MISSING');
  }

  return root;
}

function createInvoicePdfPreviewController(
  operationalIdentity: DesktopOperationalIdentity,
  operationalLogger: DesktopOperationalLogger,
  mainWindow: BrowserWindow,
  smokeMode: boolean,
  showApplicationError: (title: string, message: string) => void,
): InvoicePdfPreviewWindowController {
  return createInvoicePdfPreviewWindowController({
    createWindow: (windowOptions) => new BrowserWindow(windowOptions),
    ipcMain,
    mainWindow,
    restoreMainWindowFocus() {
      if (!smokeMode) {
        restoreWindowInputFocus(mainWindow);
      }
    },
    showSafeError() {
      operationalLogger.write(
        createDesktopOperationalEvent(
          {
            errorCode: 'PDF_PREVIEW_OPEN_FAILED',
            eventName: 'pdfPreview.openFailed',
            retryable: true,
            sideEffectState: 'none',
            stage: 'open',
          },
          operationalIdentity,
        ),
      );
      showApplicationError(
        'Laskua ei voitu avata',
        'Laskun PDF-esikatselua ei voitu avata turvallisesti.',
      );
    },
    async verifyPdfAvailable(url) {
      const response = await net.fetch(url);
      const contentType = response.headers.get('content-type') ?? '';
      const available =
        response.ok &&
        contentType.toLowerCase().startsWith('application/pdf');

      await response.body?.cancel().catch(() => undefined);

      return available;
    },
  });
}
