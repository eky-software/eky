import { useLayoutEffect, useState } from 'react';

import { WorkspaceManagementDialog } from '../features/workspaces/WorkspaceManagementDialog.js';
import { useWorkspaceManagement } from '../features/workspaces/useWorkspaceManagement.js';
import { Sidebar } from './Sidebar.js';
import { TopBar } from './TopBar.js';
import styles from './AppLayout.module.css';
import type { AppView } from '../app/appNavigation.js';
import type { WorkspaceManagementCapability } from '../app/desktopWorkspaceManagement.js';
import type { WorkspaceSelectorState } from '../features/workspaces/workspaceSelectorState.js';
import { uiText } from '../i18n/fi.js';

interface AppLayoutProps {
  activeView: AppView;
  children: React.ReactNode;
  onViewChange(view: AppView): void;
  renderWorkReports?(workspaceId: string, workspaceConfirmed: boolean): React.ReactNode;
  title: string;
  workspaceManagementCapability?: WorkspaceManagementCapability;
}

export function AppLayout({
  activeView,
  children,
  onViewChange,
  renderWorkReports,
  title,
  workspaceManagementCapability,
}: AppLayoutProps): React.JSX.Element {
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);
  const workspaceManagement = useWorkspaceManagement(
    workspaceManagementCapability,
    true,
  );
  const [dialogOpener, setDialogOpener] = useState<HTMLButtonElement | null>(null);
  const dialogOpen = workspaceManagementCapability !== undefined && workspaceManagement.state.isDialogOpen;
  const toggleLabel = isSidebarCollapsed
    ? uiText.layout.expandSidebar
    : uiText.layout.collapseSidebar;
  const [mountedReportWorkspace, setMountedReportWorkspace] = useState<string | null>(null);
  const { availableId, retainedId, workspaceConfirmed } = resolveWorkReportsWorkspace(
    workspaceManagement.state, mountedReportWorkspace,
  );
  const reportWorkspace = renderWorkReports !== undefined && activeView === 'workReports' ? retainedId : null;
  useLayoutEffect(() => {
    setMountedReportWorkspace(reportWorkspace);
  }, [reportWorkspace]);

  return (
    <div
      className={`${styles.shell}${isSidebarCollapsed ? ` ${styles.collapsed}` : ''}`}
    >
      <Sidebar
        activeView={activeView}
        activeWorkspaceLabel={workspaceManagement.activeWorkspaceLabel}
        brandState={workspaceManagement.brandState}
        isCollapsed={isSidebarCollapsed}
        isWorkspaceManagementOpen={dialogOpen}
        onViewChange={onViewChange}
        onOpenWorkspaceManagement={event => {
          setDialogOpener(event.currentTarget);
          workspaceManagement.openDialog();
        }}
        workspaceManagementAvailable={
          workspaceManagementCapability !== undefined
        }
        workReportsAvailable={renderWorkReports !== undefined && availableId !== null}
      />
      <button
        aria-expanded={!isSidebarCollapsed}
        aria-label={toggleLabel}
        className={styles.toggle}
        inert={dialogOpen}
        onClick={() => setIsSidebarCollapsed((isCollapsed) => !isCollapsed)}
        title={toggleLabel}
        type="button"
      >
        <span aria-hidden="true">{isSidebarCollapsed ? '›' : '‹'}</span>
      </button>
      <div className={styles.workspace} inert={dialogOpen}>
        <TopBar title={title} />
        <main className={styles.mainArea}>
          {children}
          {reportWorkspace === null ? null : renderWorkReports?.(reportWorkspace, workspaceConfirmed)}
          {activeView === 'workReports' && (reportWorkspace === null || !workspaceConfirmed) ? (
            <>
              <p role="status">{uiText.workReports.unavailable}</p>
              {reportWorkspace !== null && !workspaceManagement.state.isDialogOpen &&
              !workspaceManagement.state.isSubmitting ? (
                <button type="button" onClick={workspaceManagement.retryStatus}>{uiText.workspaces.retry}</button>
              ) : null}
            </>
          ) : null}
        </main>
      </div>
      {dialogOpen ? (
        <WorkspaceManagementDialog
          canDeleteWorkspace={workspaceManagement.canDeleteWorkspace}
          backupAvailableForSelectedWorkspace={workspaceManagement.backupAvailableForSelectedWorkspace}
          onBackupChoiceChange={workspaceManagement.setBackupChoice}
          canReplaceActiveWorkspace={
            workspaceManagement.canReplaceActiveWorkspace
          }
          onClose={workspaceManagement.closeDialog}
          onLabelChange={workspaceManagement.setLabelInput}
          onModeChange={workspaceManagement.selectMode}
          onRetry={workspaceManagement.retryStatus}
          onSubmit={workspaceManagement.submitOperation}
          restoreFocusTo={dialogOpener}
          state={workspaceManagement.state}
        />
      ) : null}
    </div>
  );
}

export function resolveWorkReportsWorkspace(state: WorkspaceSelectorState, mountedId: string | null) {
  const unavailable = { availableId: null, retainedId: null, workspaceConfirmed: false };
  if (state.isRelaunching || state.deletionCompleted || state.requiresRestart) return unavailable;

  const status = state.loadState === 'ready' ? state.status : null;
  if (status?.formatVersion === 2) return unavailable;
  if (status === null || status.operationState !== 'idle') {
    return { ...unavailable, retainedId: mountedId };
  }
  const id = status.activeWorkspaceId;
  if (id === null || !status.workspaces.some(entry =>
    entry.workspaceId === id && entry.isActive && entry.availability === 'ready')) return unavailable;
  // The existing editor can answer Main's leave request while it still owns
  // the confirmed workspace, but a pending command may not mount a new one.
  if (state.isSubmitting) return mountedId === id
    ? { ...unavailable, retainedId: id, workspaceConfirmed: true } : unavailable;
  return { availableId: id, retainedId: id, workspaceConfirmed: true };
}
