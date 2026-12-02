import type { WorkReportSaveApi, WorkReportsApi, WorkReportViewContext } from '@eky/api-client';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { uiText } from '../../../i18n/fi.js';
import type { WorkReportEditorLeaveGuard } from '../hooks/workReportEditor.js';
import { createWorkReportWorkspaceLeave } from '../hooks/workReportWorkspaceLeave.js';
import { WorkReportList } from '../list/WorkReportList.js';
import { WorkReportDetailView } from './WorkReportDetailView.js';
import type { OpenWorkReportPdf, SaveWorkReportPdf } from '../workReportPdf.js';

import type { WorkReportFetchObserver } from '../fetch/workReportFetchObserver.js';

export interface WorkReportsWorkspaceProps {
  observeFetch?(context: WorkReportViewContext): WorkReportFetchObserver | undefined;
  api: WorkReportsApi & WorkReportSaveApi;
  readContext(): Promise<WorkReportViewContext | undefined>;
  workspaceConfirmed: boolean;
  openWorkReportPdf?: OpenWorkReportPdf | undefined;
  saveWorkReportPdf?: SaveWorkReportPdf | undefined;
  onEditorLeaveGuardChange?(guard: WorkReportEditorLeaveGuard | undefined): void;
  isDesktopLeaveActive?(): boolean;
}

const labels = uiText.workReports;

export function WorkReportsWorkspace({
  api, readContext, observeFetch, workspaceConfirmed, openWorkReportPdf, saveWorkReportPdf, onEditorLeaveGuardChange, isDesktopLeaveActive,
}: WorkReportsWorkspaceProps): React.JSX.Element | null {
  const [session, setSession] = useState<WorkReportViewContext | 'unavailable' | 'changed'>();
  const [attempt, setAttempt] = useState(0);
  const onContextChanged = useCallback(() => setSession('changed'), []);

  useEffect(() => {
    let active = true;
    void readContext().then(context => {
      if (active) setSession(context ?? 'unavailable');
    }).catch(() => {
      if (active) setSession('unavailable');
    });
    return () => { active = false; };
  }, [readContext, attempt]);

  if (session === undefined) return workspaceConfirmed ? <p role="status">{labels.loading}</p> : null;
  if (session === 'unavailable' || session === 'changed') {
    if (!workspaceConfirmed) return null;
    return (
      <div>
        <p role="alert">{session === 'changed' ? labels.contextChanged : labels.unavailable}</p>
        <button className="secondary-action" type="button" onClick={() => {
          setSession(undefined);
          setAttempt(value => value + 1);
        }}>{session === 'changed' ? labels.reopen : labels.retry}</button>
      </div>
    );
  }
  return <WorkReportViews observer={observeFetch?.(session)} api={api} context={session} key={session} onContextChanged={onContextChanged} workspaceConfirmed={workspaceConfirmed}
    openWorkReportPdf={openWorkReportPdf} saveWorkReportPdf={saveWorkReportPdf}
    onEditorLeaveGuardChange={onEditorLeaveGuardChange} isDesktopLeaveActive={isDesktopLeaveActive} />;
}

function WorkReportViews({ observer, api, context, onContextChanged, openWorkReportPdf, saveWorkReportPdf,
  onEditorLeaveGuardChange, isDesktopLeaveActive, workspaceConfirmed }: {
  api: WorkReportsApi & WorkReportSaveApi;
  observer: WorkReportFetchObserver | undefined;
  context: WorkReportViewContext;
  onContextChanged(): void;
  onEditorLeaveGuardChange: WorkReportsWorkspaceProps['onEditorLeaveGuardChange'];
  isDesktopLeaveActive: WorkReportsWorkspaceProps['isDesktopLeaveActive'];
  workspaceConfirmed: boolean;
  openWorkReportPdf: OpenWorkReportPdf | undefined;
  saveWorkReportPdf: SaveWorkReportPdf | undefined;
}): React.JSX.Element {
  const [reportId, setReportId] = useState<string>();
  const [leave] = useState(() => createWorkReportWorkspaceLeave(context));
  const searchInput = useRef<HTMLInputElement>(null);
  const restoreListFocus = useRef(false);

  useLayoutEffect(() => {
    onEditorLeaveGuardChange?.(leave.guard);
    return () => {
      onEditorLeaveGuardChange?.(undefined);
      leave.guard.cancelPrepareLeave();
    };
  }, [leave, onEditorLeaveGuardChange]);

  const listContextChanged = useCallback(() => {
    if (reportId === undefined && !leave.locked()) onContextChanged();
  }, [reportId, leave, onContextChanged]);
  const detailContextChanged = useCallback(() => {
    if (!leave.locked()) onContextChanged();
  }, [leave, onContextChanged]);

  useEffect(() => {
    if (workspaceConfirmed && reportId === undefined && restoreListFocus.current) {
      restoreListFocus.current = false;
      searchInput.current?.focus();
    }
  }, [reportId, workspaceConfirmed]);

  return (
    <>
      <WorkReportList
        observer={observer}
        active={workspaceConfirmed && reportId === undefined}
        visible={workspaceConfirmed}
        api={api}
        context={context}
        onContextChanged={listContextChanged}
        onOpen={id => { if (workspaceConfirmed && !leave.locked() && !isDesktopLeaveActive?.()) setReportId(id); }}
        searchInput={searchInput}
      />
      {reportId === undefined ? null : (
        <WorkReportDetailView
          api={api}
          context={context}
          key={reportId}
          onContextChanged={detailContextChanged}
          onEditorChange={leave.setEditor}
          openWorkReportPdf={openWorkReportPdf}
          saveWorkReportPdf={saveWorkReportPdf}
          isDesktopLeaveActive={isDesktopLeaveActive}
          onBack={() => {
            if (!leave.locked()) {
              restoreListFocus.current = true;
              setReportId(undefined);
            }
          }}
          reportId={reportId}
          workspaceConfirmed={workspaceConfirmed}
        />
      )}
    </>
  );
}
