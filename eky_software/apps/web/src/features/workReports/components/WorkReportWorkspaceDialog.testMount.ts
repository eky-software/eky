import { readWorkReportViewContext, type WorkReportDetail, type WorkReportSaveApi, type WorkReportsApi } from '@eky/api-client';
import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';

import type { WorkspaceManagementCapability, WorkspaceManagementStatus } from '../../../app/desktopWorkspaceManagement.js';
import { AppLayout } from '../../../layout/AppLayout.js';
import { WorkReportsWorkspace } from './WorkReportsWorkspace.js';

const syntheticReportTitle = 'Synthetic focus report';

export function mountWorkReportWorkspaceDialogProbe() {
  if (import.meta.env.MODE !== 'eky-e2e') throw new Error('Work Report dialog probe requires the E2E runtime.');
  const workspaceId = '11111111-1111-4111-8111-111111111111';
  const reportId = '22222222-2222-4222-8222-222222222222';
  const context = readWorkReportViewContext('33333333-3333-4333-8333-333333333333')!;
  const received = { cloudReceivedAt: '2026-01-13T10:00:00.000000Z', localImportedAt: '2026-01-13T10:00:00.000Z' };
  const original = { title: syntheticReportTitle, site: {}, entries: [{ workDate: '2026-01-13', workHoursHundredths: 800 }] };
  const detail: WorkReportDetail = {
    reportId, canManageWorkReports: true, authorName: null, received,
    content: { source: 'original', revision: null, value: original }, officeMessage: null,
    officeNotes: { text: '', revision: null }, handlingState: { value: 'unhandled', revision: context },
  };
  const api: WorkReportsApi & WorkReportSaveApi = {
    async listWorkReports(query) {
      const reports = query.handlingState === 'unhandled' ? [{ reportId, title: syntheticReportTitle,
        site: { name: null, address: null }, contentSource: 'original' as const, handlingState: 'unhandled' as const,
        cloudReceivedAt: received.cloudReceivedAt }] : [];
      return { reports, handlingState: query.handlingState, page: 1, pageSize: 20, totalCount: reports.length, totalPages: 1 };
    },
    async getWorkReport() { return detail; },
    async getOriginalWorkReport() { return { report: { ...original, reportId, schemaVersion: 1 }, received }; },
    async saveWorkReportSection() { throw new Error('Unexpected focus probe write.'); },
    async getWorkReportSaveResult() { throw new Error('Unexpected focus probe lookup.'); },
    async closeWorkReportSave() { throw new Error('Unexpected focus probe close.'); },
  };
  const idle: WorkspaceManagementStatus = { formatVersion: 1, operationState: 'idle', activeWorkspaceId: workspaceId,
    workspaces: [{ workspaceId, workspaceLabel: 'Synthetic company', isActive: true, availability: 'ready' }] };
  let statusReads = 0;
  let releaseStatus: ((status: WorkspaceManagementStatus) => void) | undefined;
  const management: WorkspaceManagementCapability = {
    async getStatus() {
      if (++statusReads === 1) return idle;
      return new Promise(resolve => { releaseStatus = resolve; });
    },
    async createEmpty() { throw new Error('Unexpected focus probe creation.'); },
    async switchTo() { throw new Error('Unexpected focus probe switch.'); },
    async importBackupAsNew() { throw new Error('Unexpected focus probe import.'); },
    async rename() { throw new Error('Unexpected focus probe rename.'); },
  };
  const container = document.createElement('section');
  const app = document.getElementById('root');
  const wasHidden = app?.hidden;
  if (app !== null) app.hidden = true;
  container.setAttribute('aria-label', 'Work Report workspace dialog probe');
  document.body.append(container);
  const root = createRoot(container);
  const readContext = async () => context;
  function close() {
    try { root.unmount(); }
    finally {
      releaseStatus?.(idle);
      container.remove();
      if (app !== null) app.hidden = wasHidden ?? false;
    }
  }
  try {
    flushSync(() => root.render(createElement(AppLayout, {
      title: syntheticReportTitle, activeView: 'workReports', children: null,
      onViewChange() {}, workspaceManagementCapability: management,
      renderWorkReports: (key, workspaceConfirmed) => createElement(WorkReportsWorkspace, { key, api, readContext, workspaceConfirmed }),
    })));
  } catch (error) {
    try { close(); }
    catch (cleanupError) { throw new AggregateError([error, cleanupError], 'Focus probe setup and cleanup failed.', { cause: error }); }
    throw error;
  }
  return { close, releaseStatus() {
    const resolve = releaseStatus;
    if (resolve === undefined) throw new Error('No active focus probe status read.');
    releaseStatus = undefined;
    resolve(idle);
  } };
}
