import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import type { EkyDesktopApi } from '../../app/desktopBridge.js';
import { getDesktopWorkspaceManagement, type WorkspaceManagementStatus } from '../../app/desktopWorkspaceManagement.js';
import { uiText } from '../../i18n/fi.js';
import { WorkspaceManagementDialog } from './WorkspaceManagementDialog.js';
import { runWorkspaceManagementOperation } from './workspaceManagementOperation.js';
import { reduceWorkspaceSelectorState, type WorkspaceSelectorState } from './workspaceSelectorState.js';

const activeWorkspaceId = '11111111-1111-4111-8111-111111111111';
const readyWorkspaceId = '22222222-2222-4222-8222-222222222222';
const recoveryWorkspaceId = '33333333-3333-4333-8333-333333333333';
const status: WorkspaceManagementStatus = {
  activeWorkspaceId,
  formatVersion: 1,
  operationState: 'idle',
  workspaces: [
    {
      availability: 'ready',
      isActive: true,
      workspaceId: activeWorkspaceId,
      workspaceLabel: 'Sama nimi',
    },
    {
      availability: 'ready',
      isActive: false,
      workspaceId: readyWorkspaceId,
      workspaceLabel: 'Sama nimi',
    },
    {
      availability: 'recoveryRequired',
      isActive: false,
      workspaceId: recoveryWorkspaceId,
      workspaceLabel: 'Tarkistettava yritys',
    },
  ],
};

describe('WorkspaceManagementDialog', () => {
  it('renders conditional deletion actions alongside the existing availability blocks', () => {
    const html = renderToStaticMarkup(<WorkspaceManagementDialog
      canDeleteWorkspace canReplaceActiveWorkspace={false} state={createState()}
      onBackupChoiceChange={() => {}} onLabelChange={() => {}} onModeChange={() => {}} onSubmit={() => {}} />);
    expect(html.match(/>Poista yritys<\/button>/g)).toHaveLength(3);
    expect(html.match(/disabled=""/g)).toHaveLength(2);
  });

  it('requires both the conditional capability and choice callback before showing deletion confirmation', () => {
    const selected = createState({ mode: 'confirmDelete', selectedWorkspaceId: activeWorkspaceId });
    for (const props of [{}, { canDeleteWorkspace: true }, { onBackupChoiceChange: () => {} }]) {
      const html = renderToStaticMarkup(<WorkspaceManagementDialog
        {...props} canReplaceActiveWorkspace={false} state={selected}
        onLabelChange={() => {}} onModeChange={() => {}} onSubmit={() => {}} />);
      expect(html).toContain(uiText.workspaces.safeError);
      expect(html).not.toContain('<form');
    }
  });

  it('shows restart uncertainty without a pending spinner or new mutation controls', () => {
    const html = renderToStaticMarkup(<WorkspaceManagementDialog
      canDeleteWorkspace canReplaceActiveWorkspace={false}
      state={createState({ requiresRestart: true, errorMessage: uiText.workspaces.deleteOutcomeUnknown })}
      onBackupChoiceChange={() => {}} onLabelChange={() => {}} onModeChange={() => {}} onSubmit={() => {}} />);
    expect(html).toContain(uiText.workspaces.deleteOutcomeUnknown);
    expect(html).not.toContain('role="status"');
    expect(html).not.toContain('<form');
    expect(html).not.toContain(uiText.workspaces.deleteWorkspace);
    expect(html).not.toContain(uiText.workspaces.addWorkspace);
  });

  it('lists active, duplicate-labelled and recovery workspaces without destructive actions', () => {
    const html = renderDialog(createState());

    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    expect(html).toContain('Yritykset');
    expect(html.match(/Sama nimi/g)).toHaveLength(2);
    expect(html).toContain('Aktiivinen yritys');
    expect(html).toContain('Valmis avattavaksi');
    expect(html).toContain('Vaatii palautuksen');
    expect(html).toContain('Avaa yritys');
    expect(html).toContain('Lisää yritys Ekyyn');
    expect(html).toContain('Tuo yritys varmuuskopiosta');
    expect(html).not.toContain('Korvaa aktiivisen yrityksen tiedot');
    expect(html).not.toContain('Poista yritys');
    expect(html).not.toContain('Yrityslistassa on samannimisiä yrityksiä');
    expect(html).not.toContain('Työtilan tunniste:');
  });

  it('lets a busy status be read again without unlocking company operations', () => {
    const busyState = createState({ status: { ...status, operationState: 'busy' } });
    const html = renderDialog(busyState);
    expect(html).toContain(`>${uiText.workspaces.retry}</button>`);
    expect(html).toMatch(new RegExp(`<button aria-label="${uiText.workspaces.close}"[^>]*disabled=""`));
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Avaa yritys<\/button>/);
    expect(renderDialog({ ...busyState, isSubmitting: true })).not.toContain(uiText.workspaces.retry);
    expect(renderDialog({ ...busyState, isRelaunching: true })).not.toContain(uiText.workspaces.retry);
    const ready = reduceWorkspaceSelectorState(busyState, { type: 'loadSucceeded', status });
    expect(renderDialog(ready)).not.toContain(uiText.workspaces.retry);
  });

  it('shows the projected duplicate warning and ids without adding an operation block', () => {
    const html = renderDialog(createState({
      status: { ...status, duplicateWorkspaceLabelIds: [activeWorkspaceId, readyWorkspaceId] },
    }));

    expect(html).toContain('role="status"');
    expect(html).toContain('Yrityslistassa on samannimisiä yrityksiä');
    expect(html).toContain(`Työtilan tunniste: ${activeWorkspaceId}`);
    expect(html).toContain(`Työtilan tunniste: ${readyWorkspaceId}`);
    expect(html).not.toContain(`Työtilan tunniste: ${recoveryWorkspaceId}`);
    expect(html.match(/Sama nimi/g)).toHaveLength(2);
    expect(html.match(/disabled=""/g)).toHaveLength(
      renderDialog(createState()).match(/disabled=""/g)!.length,
    );
  });

  it.each([
    ['create', 'Lisää yritys Ekyyn', 'Luo yritys'],
    ['import', 'Tuo yritys varmuuskopiosta', 'Valitse varmuuskopio'],
    ['rename', 'Nimeä uudelleen', 'Tallenna nimi'],
    ['confirmSwitch', 'Avaa yritys', 'Vaihda yritys'],
    [
      'confirmReplace',
      'Aktiivisen yrityksen palautus',
      'Jatka tiedoston valintaan',
    ],
  ] as const)('renders the %s operation as a labelled form', (mode, heading, action) => {
    const selectedWorkspaceId =
      mode === 'rename' || mode === 'confirmSwitch'
        ? readyWorkspaceId
        : mode === 'confirmReplace'
          ? activeWorkspaceId
          : null;
    const html = renderDialog(
      createState({
        labelInput: mode === 'rename' ? 'Sama nimi' : '',
        mode,
        selectedWorkspaceId,
      }),
    );

    expect(html).toContain('<form');
    expect(html).toContain(heading);
    expect(html).toContain(action);
    if (mode === 'import') {
      expect(html).toContain('.ekybackup');
      expect(html).not.toMatch(/tiedostopolku|salasana/i);
    }
    if (mode === 'confirmSwitch') {
      expect(html).toContain('Eky vaihtaa yrityksen ja käynnistyy uudelleen.');
      expect(html).toContain('data-autofocus="true"');
    } else if (mode === 'confirmReplace') {
      expect(html).toContain('Sama nimi');
      expect(html).toContain('täsmälleen samalle yritykselle');
      expect(html).toContain('luodaan ensin palautuspiste');
      expect(html).toContain('käynnistyy uudelleen');
      expect(html).not.toMatch(/tiedostopolku|salasana|lineage|journal/i);
      expect(html.indexOf('data-autofocus="true"')).toBeLessThan(
        html.indexOf('Jatka tiedoston valintaan'),
      );
    } else {
      expect(html).toContain('data-autofocus="true"');
    }
  });

  it('shows replacement only for an idle ready active workspace with desktop support', () => {
    const availableHtml = renderDialog(createState(), true);
    const unavailableHtml = renderDialog(createState(), false);
    const busyHtml = renderDialog(
      createState({ status: { ...status, operationState: 'busy' } }),
      true,
    );
    const activeRecoveryHtml = renderDialog(
      createState({
        status: {
          ...status,
          activeWorkspaceId: null,
          workspaces: status.workspaces.map((workspace) => ({
            ...workspace,
            isActive: false,
          })),
        },
      }),
      true,
    );

    expect(availableHtml).toContain('Korvaa tiedot varmuuskopiosta');
    expect(unavailableHtml).not.toContain('Korvaa tiedot varmuuskopiosta');
    expect(busyHtml).not.toContain('Korvaa tiedot varmuuskopiosta');
    expect(activeRecoveryHtml).not.toContain(
      'Korvaa tiedot varmuuskopiosta',
    );
  });

  it('disables mutation controls while global recovery is required', () => {
    const html = renderDialog(
      createState({
        status: { ...status, operationState: 'recoveryRequired' },
      }),
    );

    expect(html).toContain('odottaa palautuksen tarkistusta');
    expect(html.match(/disabled=""/g)?.length).toBeGreaterThanOrEqual(5);
  });

  it('keeps relaunching visible and all operation controls disabled', () => {
    const html = renderDialog(
      createState({
        isSubmitting: true,
        isRelaunching: true,
        mode: 'confirmSwitch',
        selectedWorkspaceId: readyWorkspaceId,
      }),
    );

    expect(html).toContain('Eky vaihtaa yrityksen ja käynnistyy uudelleen.');
    expect(html.match(/disabled=""/g)?.length).toBeGreaterThanOrEqual(3);
  });

  it.each(['create', 'confirmSwitch'] as const)(
    'returns a native %s cancellation to the same company list without refreshing or relaunching',
    async (mode) => {
      const cancelledReply = { formatVersion: 1, status: 'cancelled' };
      const createEmptyWorkspace = vi.fn(async () => cancelledReply);
      const switchWorkspace = vi.fn(async () => cancelledReply);
      const getWorkspaceManagementStatus = vi.fn(async () => status);
      const unexpected = vi.fn(async () => { throw new Error('Unexpected workspace command.'); });
      const desktop: Partial<EkyDesktopApi> = {
        createEmptyWorkspace,
        getWorkspaceManagementStatus,
        importWorkspaceBackupAsNew: unexpected,
        renameWorkspace: unexpected,
        switchWorkspace,
      };
      const capability = getDesktopWorkspaceManagement({ ekyDesktop: desktop as EkyDesktopApi })!;
      const loaded = await capability.getStatus();
      const target = loaded.workspaces.find((workspace) => workspace.workspaceId === readyWorkspaceId)!;
      const workspaceLabel = mode === 'create' ? 'Uusi yritys' : '';
      const pending = reduceWorkspaceSelectorState(createState({
        mode,
        labelInput: workspaceLabel,
        selectedWorkspaceId: mode === 'confirmSwitch' ? target.workspaceId : null,
        status: loaded,
      }), { type: 'operationStarted' });
      expect(renderDialog(pending)).toContain(uiText.workspaces.processing);

      const outcome = await runWorkspaceManagementOperation({
        capability,
        mode,
        status: loaded,
        workspaceLabel,
        ...(mode === 'confirmSwitch' ? { selectedWorkspace: target } : {}),
      });

      expect(outcome).toEqual({ type: 'cancelled' });
      if (mode === 'create') {
        expect(createEmptyWorkspace).toHaveBeenCalledExactlyOnceWith({ workspaceLabel });
        expect(switchWorkspace).not.toHaveBeenCalled();
      } else {
        expect(switchWorkspace).toHaveBeenCalledExactlyOnceWith({ workspaceId: readyWorkspaceId });
        expect(createEmptyWorkspace).not.toHaveBeenCalled();
      }
      expect(unexpected).not.toHaveBeenCalled();
      expect(getWorkspaceManagementStatus).toHaveBeenCalledOnce();

      const settled = reduceWorkspaceSelectorState(pending, { type: 'operationCancelled' });
      expect(settled.status).toBe(loaded);
      const html = renderDialog(settled);
      expect(html).toBe(renderDialog(createState({ status: loaded })));
      expect(html).not.toContain('role="alert"');
    },
  );
});

function createState(
  overrides: Partial<WorkspaceSelectorState> = {},
): WorkspaceSelectorState {
  return {
    backupChoice: null,
    deletionCompleted: false,
    progressMessage: null,
    requiresRestart: false,
    errorMessage: null,
    isDialogOpen: true,
    isSubmitting: false,
    isRelaunching: false,
    labelInput: '',
    loadState: 'ready',
    mode: 'list',
    selectedWorkspaceId: null,
    status,
    ...overrides,
  };
}

function renderDialog(
  state: WorkspaceSelectorState,
  canReplaceActiveWorkspace = false,
): string {
  return renderToStaticMarkup(
    <WorkspaceManagementDialog
      canReplaceActiveWorkspace={canReplaceActiveWorkspace}
      onClose={() => undefined}
      onLabelChange={() => undefined}
      onModeChange={() => undefined}
      onRetry={() => undefined}
      onSubmit={() => undefined}
      state={state}
    />,
  );
}
