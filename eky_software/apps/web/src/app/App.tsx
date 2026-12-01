import type { EkyApiClient } from '@eky/api-client';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';

import { CompanySettingsPage } from '../features/companySettings/CompanySettingsPage.js';
import { CustomerPage } from '../features/customers/CustomerPage.js';
import { InvoicingPage } from '../features/invoicing/InvoicingPage.js';
import { ActivityPage } from '../features/activity/ActivityPage.js';
import { DiagnosticsPage } from '../features/diagnostics/DiagnosticsPage.js';
import { WorkspaceSelectorPage } from '../features/workspaces/WorkspaceSelectorPage.js';
import {
  createWorkReportFetchTracking, WorkReportsPage, type OpenWorkReportPdf, type SaveWorkReportPdf, type WorkReportEditorLeaveGuard,
} from '../features/workReports/WorkReportsPage.js';
import { uiText } from '../i18n/fi.js';
import { AppLayout } from '../layout/AppLayout.js';
import {
  activateAppView,
  initialAppNavigationState,
  type AppNavigationAction,
} from './appNavigation.js';
import { DesktopOperationalLogNotice } from './DesktopOperationalLogNotice.js';
import type { WebAppComposition } from './createWebAppComposition.js';
import { registerDesktopWorkReportLeave, type ReadWorkReportContext } from './desktopWorkReportContext.js';
import {
  getDesktopInvoicePdfPreview,
  getDesktopInvoicePdfArchive,
  getDesktopWorkReportOAuthSetup,
  getDesktopWorkReportOwnerSetup,
  getDesktopLocalUpdate,
  getDesktopOperationalLogFolder,
  getDesktopProfileProtection,
  getDesktopSupportBundleCreator,
  getDesktopWorkspaceManagement,
} from './desktopBridge.js';

interface AppProps {
  apiClient: EkyApiClient;
  readWorkReportContext?: ReadWorkReportContext;
  openWorkReportPdf?: OpenWorkReportPdf;
  saveWorkReportPdf?: SaveWorkReportPdf;
}

export function App(composition: WebAppComposition): React.JSX.Element {
  if (composition.mode === 'workspaceSelector') {
    return (
      <>
        <DesktopOperationalLogNotice />
        <WorkspaceSelectorPage
          capability={composition.workspaceManagementCapability}
          {...(composition.createSupportBundle === undefined ? {} : {
            createSupportBundle: composition.createSupportBundle,
          })}
        />
      </>
    );
  }
  return <BusinessApp {...composition} />;
}

function BusinessApp({ apiClient, readWorkReportContext, openWorkReportPdf, saveWorkReportPdf }: AppProps): React.JSX.Element {
  const [navigation, dispatchNavigation] = useReducer(
    activateAppView,
    initialAppNavigationState,
  );
  const { activeView } = navigation;
  const fetchTracking = useMemo(() => readWorkReportContext && createWorkReportFetchTracking(apiClient, readWorkReportContext),
    [apiClient, readWorkReportContext]);
  const workReportLeaveGuard = useRef<WorkReportEditorLeaveGuard | undefined>(undefined);
  const desktopLeaveActive = useRef(false);
  const isDesktopLeaveActive = useCallback(() => desktopLeaveActive.current, []);
  const setWorkReportLeaveGuard = useCallback((guard: WorkReportEditorLeaveGuard | undefined) => {
    workReportLeaveGuard.current = guard;
  }, []);
  useEffect(() => {
    if (readWorkReportContext === undefined) return;
    return registerDesktopWorkReportLeave(window, readWorkReportContext, () => workReportLeaveGuard.current,
      active => { desktopLeaveActive.current = active; });
  }, [readWorkReportContext]);
  function activateView(action: AppNavigationAction) {
    if (desktopLeaveActive.current) return;
    const guard = workReportLeaveGuard.current;
    if (activeView !== 'workReports' || action === 'workReports' || guard === undefined) {
      dispatchNavigation(action);
      return;
    }
    void guard.prepareLeave('navigation').then(result => {
      if (result === 'ready' && workReportLeaveGuard.current === guard) dispatchNavigation(action);
    });
  }
  const activeTitle = uiText.modules[activeView];
  const openInvoicePdfPreview = getDesktopInvoicePdfPreview();
  const openWorkReportOwnerSetup = getDesktopWorkReportOwnerSetup();
  const configureWorkReportOAuth = getDesktopWorkReportOAuthSetup();
  const invoicePdfArchiveCapability = getDesktopInvoicePdfArchive();
  const profileProtectionCapability = getDesktopProfileProtection();
  const localUpdateCapability = getDesktopLocalUpdate();
  const openOperationalLogFolder = getDesktopOperationalLogFolder();
  const createSupportBundle = getDesktopSupportBundleCreator();
  const [workspaceManagementCapability] = useState(() =>
    getDesktopWorkspaceManagement(),
  );

  return (
    <AppLayout
      activeView={activeView}
      onViewChange={activateView}
      title={activeTitle}
      {...(readWorkReportContext === undefined ? {} : {
        renderWorkReports: (workspaceId: string, workspaceConfirmed: boolean) => (
          <WorkReportsPage api={apiClient} key={workspaceId} observeFetch={context => fetchTracking?.(workspaceId, context)} readContext={readWorkReportContext} workspaceConfirmed={workspaceConfirmed}
            openWorkReportPdf={openWorkReportPdf}
            saveWorkReportPdf={saveWorkReportPdf}
            onEditorLeaveGuardChange={setWorkReportLeaveGuard} isDesktopLeaveActive={isDesktopLeaveActive} />
        ),
      })}
      {...(workspaceManagementCapability === undefined
        ? {}
        : { workspaceManagementCapability })}
    >
      <DesktopOperationalLogNotice />
      {activeView === 'customers' ? (
        <CustomerPage
          apiClient={apiClient}
          navigationRequest={{
            revision: navigation.customerNavigationRevision,
          }}
          onCreateInvoice={(customerId) =>
            activateView({
              target: {
                customerId,
                type: 'createInvoiceForCustomer',
              },
              type: 'openInvoicingTarget',
            })
          }
          onOpenInvoice={(target) =>
            activateView({
              target,
              type: 'openInvoicingTarget',
            })
          }
        />
      ) : null}
      {activeView === 'activity' ? <ActivityPage apiClient={apiClient} /> : null}
      {activeView === 'diagnostics' ? (
        <DiagnosticsPage
          apiClient={apiClient}
          {...(openOperationalLogFolder === undefined
            ? {}
            : { openOperationalLogFolder })}
          {...(createSupportBundle === undefined
            ? {}
            : { createSupportBundle })}
        />
      ) : null}
      {activeView === 'companySettings' ? (
        <CompanySettingsPage
          {...(openWorkReportOwnerSetup === undefined ? {} : { openWorkReportOwnerSetup })}
          {...(configureWorkReportOAuth === undefined ? {} : { configureWorkReportOAuth })}
          apiClient={apiClient}
          isEmailSecretManagementAvailable={
            openInvoicePdfPreview !== undefined
          }
          {...(invoicePdfArchiveCapability === undefined
            ? {}
            : { invoicePdfArchiveCapability })}
          {...(profileProtectionCapability === undefined
            ? {}
            : { profileProtectionCapability })}
          {...(localUpdateCapability === undefined
            ? {}
            : { localUpdateCapability })}
          onOpenActivity={() => activateView('activity')}
          onOpenDiagnostics={() => activateView('diagnostics')}
        />
      ) : null}
      {activeView === 'invoicing' ? (
        <InvoicingPage
          apiClient={apiClient}
          navigationRequest={{
            revision: navigation.invoicingNavigationRevision,
            target: navigation.invoicingNavigationTarget,
          }}
          {...(openInvoicePdfPreview === undefined
            ? {}
            : { openInvoicePdfPreview })}
        />
      ) : null}
    </AppLayout>
  );
}
