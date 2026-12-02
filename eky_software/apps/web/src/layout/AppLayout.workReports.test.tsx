import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { WorkspaceManagementCapability } from '../app/desktopWorkspaceManagement.js';
import { uiText } from '../i18n/fi.js';
import { initialWorkspaceSelectorState } from '../features/workspaces/workspaceSelectorState.js';
import { useWorkspaceManagement } from '../features/workspaces/useWorkspaceManagement.js';
import { AppLayout, resolveWorkReportsWorkspace } from './AppLayout.js';

vi.mock('../features/workspaces/useWorkspaceManagement.js', () => ({ useWorkspaceManagement: vi.fn() }));

const workspace = {
  workspaceId: '7e16a47c-799d-469f-8904-a8f03f6b22dd',
  workspaceLabel: 'Synthetic company', isActive: true, availability: 'ready',
} as const;
const stableWorkspace = {
  ...initialWorkspaceSelectorState,
  status: { activeWorkspaceId: workspace.workspaceId, formatVersion: 1, operationState: 'idle', workspaces: [workspace] },
  loadState: 'ready',
} as const;

afterEach(() => vi.clearAllMocks());

describe('AppLayout Work Reports admission', () => {
  it('mounts the selected report view for the ready workspace, not on unrelated views', () => {
    vi.mocked(useWorkspaceManagement).mockReturnValue(controller(stableWorkspace));
    const renderWorkReports = vi.fn(() => <p>Rendered report reader</p>);
    renderToStaticMarkup(
      <AppLayout title="Customers" activeView="customers" onViewChange={() => undefined} renderWorkReports={renderWorkReports}>
        <p>Customers</p>
      </AppLayout>,
    );
    expect(renderWorkReports).not.toHaveBeenCalled();

    const html = renderToStaticMarkup(
      <AppLayout title={uiText.modules.workReports} activeView="workReports" onViewChange={() => undefined}
        renderWorkReports={renderWorkReports}>{null}</AppLayout>,
    );
    expect(renderWorkReports).toHaveBeenCalledExactlyOnceWith(workspace.workspaceId, true);
    expect(html).toContain('Rendered report reader');
  });

  it.each([initialWorkspaceSelectorState, { ...stableWorkspace, isSubmitting: true },
    { ...stableWorkspace, requiresRestart: true }])('does not mount reports without a stable active workspace', state => {
    vi.mocked(useWorkspaceManagement).mockReturnValue(controller(state));
    const renderWorkReports = vi.fn(() => <p>Rendered report reader</p>);
    const html = renderToStaticMarkup(
      <AppLayout title={uiText.modules.workReports} activeView="workReports" onViewChange={() => undefined}
        renderWorkReports={renderWorkReports}>{null}</AppLayout>,
    );
    expect(renderWorkReports).not.toHaveBeenCalled();
    expect(html).not.toContain('<span>Työraportit</span>');
    expect(html).toContain(uiText.workReports.unavailable);
  });

  it.each([
    { ...stableWorkspace, loadState: 'loading' },
    { ...stableWorkspace, loadState: 'error', status: null },
    { ...stableWorkspace, status: { ...stableWorkspace.status, operationState: 'busy' } },
  ] as const)('keeps the same mount without confirming it during a status interruption', interrupted => {
    const first = resolveWorkReportsWorkspace(stableWorkspace, null);
    const held = resolveWorkReportsWorkspace(interrupted, first.retainedId);
    expect(held).toEqual({ availableId: null, retainedId: workspace.workspaceId, workspaceConfirmed: false });
    expect(resolveWorkReportsWorkspace(interrupted, null).retainedId).toBeNull();
    expect(resolveWorkReportsWorkspace(stableWorkspace, held.retainedId)).toEqual(first);
  });

  it('replaces the retained key only after a different workspace is confirmed', () => {
    const other = { ...workspace, workspaceId: '22222222-2222-4222-8222-222222222222' };
    const next = { ...stableWorkspace, status: { ...stableWorkspace.status, activeWorkspaceId: other.workspaceId,
      workspaces: [other] } };
    const busy = { ...next, status: { ...next.status, operationState: 'busy' } } as const;
    const held = resolveWorkReportsWorkspace(busy, workspace.workspaceId);
    expect(held).toEqual({ availableId: null, retainedId: workspace.workspaceId, workspaceConfirmed: false });
    expect(resolveWorkReportsWorkspace(next, held.retainedId)).toEqual({
      availableId: other.workspaceId, retainedId: other.workspaceId, workspaceConfirmed: true,
    });
    expect(resolveWorkReportsWorkspace({ ...next, requiresRestart: true }, other.workspaceId).retainedId).toBeNull();
  });

  it('keeps the confirmed editor when a local command needs its leave guard without admitting a new editor', () => {
    const submitting = { ...stableWorkspace, isSubmitting: true };
    expect(resolveWorkReportsWorkspace(submitting, workspace.workspaceId)).toEqual({
      availableId: null, retainedId: workspace.workspaceId, workspaceConfirmed: true,
    });
    expect(resolveWorkReportsWorkspace(submitting, null).retainedId).toBeNull();
  });

  it('keeps confirmed report content in an inert shell behind an active modal', () => {
    const capability: WorkspaceManagementCapability = {
      getStatus: async () => stableWorkspace.status, createEmpty: vi.fn(), switchTo: vi.fn(),
      importBackupAsNew: vi.fn(), rename: vi.fn(),
    };
    function html(isDialogOpen: boolean) {
      vi.mocked(useWorkspaceManagement).mockReturnValue(controller({ ...stableWorkspace, isDialogOpen }));
      return renderToStaticMarkup(<AppLayout title="Work Reports" activeView="workReports" onViewChange={vi.fn()}
        workspaceManagementCapability={capability} renderWorkReports={() => <button>Report background</button>}>
        {null}
      </AppLayout>);
    }
    const closed = html(false);
    expect(closed).not.toContain('inert=""');
    expect(closed).not.toContain('aria-modal');
    const open = html(true);
    expect(open.match(/ inert=""/g)).toHaveLength(3);
    expect(open).toMatch(/<div[^>]* inert=""><header.*<main.*<button>Report background<\/button>/);
    expect(open).toContain('aria-modal="true"');
  });
});

function controller(state: ReturnType<typeof useWorkspaceManagement>['state']): ReturnType<typeof useWorkspaceManagement> {
  const noop = () => undefined;
  return {
    state, activeWorkspaceLabel: workspace.workspaceLabel, brandState: 'idle',
    canReplaceActiveWorkspace: false, canDeleteWorkspace: false, backupAvailableForSelectedWorkspace: false,
    closeDialog: noop, openDialog: noop, retryStatus: noop, selectMode: noop,
    setLabelInput: noop, setBackupChoice: noop, submitOperation: noop,
  };
}
