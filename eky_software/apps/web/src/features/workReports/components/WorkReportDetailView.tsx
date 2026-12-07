import type { WorkReportDetail, WorkReportSaveApi, WorkReportViewContext, WorkReportsApi } from '@eky/api-client';
import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';

import { uiText } from '../../../i18n/fi.js';
import { MessageBanner } from '../../../shared/ui/index.js';
import { createWorkReportEditor, type WorkReportEditor } from '../hooks/workReportEditor.js';
import { editorLimits, validEditorText } from '../hooks/workReportEditorForm.js';
import { useWorkReportRead, type WorkReportRead } from '../hooks/useWorkReportRead.js';
import type { OpenWorkReportPdf, SaveWorkReportPdf } from '../workReportPdf.js';
import { WorkReportContentView, WorkReportMessage, WorkReportReceiptDetails } from './WorkReportContentView.js';
import { WorkReportEditorFields, WorkReportFieldInput } from './WorkReportEditorFields.js';
import { WorkReportPdfActions, WorkReportPdfFeedback } from './WorkReportPdfControls.js';
import { WorkReportSaveFeedback } from './WorkReportSaveFeedback.js';
import styles from './WorkReportDetailView.module.css';

const labels = uiText.workReports;
const copy = labels.editor;
const randomId = () => globalThis.crypto.randomUUID();

interface ReadProps {
  api: WorkReportsApi;
  context: WorkReportViewContext;
  onContextChanged(): void;
  reportId: string;
}

interface DetailProps extends ReadProps {
  api: WorkReportsApi & WorkReportSaveApi;
  workspaceConfirmed: boolean;
  openWorkReportPdf?: OpenWorkReportPdf | undefined;
  saveWorkReportPdf?: SaveWorkReportPdf | undefined;
  isDesktopLeaveActive?: (() => boolean) | undefined;
  onBack(): void;
  onEditorChange(editor: WorkReportEditor | undefined): void;
}

export function WorkReportDetailView(props: DetailProps): React.JSX.Element | null {
  const { api, context, onContextChanged, onBack, reportId, workspaceConfirmed } = props;
  const load = useCallback((signal: AbortSignal) => api.getWorkReport(reportId, context, signal),
    [api, reportId, context]);
  const read = useWorkReportRead(load, onContextChanged, labels.detailError);
  if (read.status === 'ready') return <LoadedWorkReport {...props} report={read.value} />;
  if (!workspaceConfirmed) return null;
  return (
    <div>
      <div className={styles.actions}>
        <button className="secondary-action" type="button" onClick={onBack}>{labels.backToList}</button>
      </div>
      <ReadFeedback read={read} />
    </div>
  );
}

function LoadedWorkReport(props: DetailProps & { report: WorkReportDetail }): React.JSX.Element | null {
  const { api, context, report, onEditorChange, openWorkReportPdf, saveWorkReportPdf } = props;
  const [editor, setEditor] = useState<WorkReportEditor>();
  useLayoutEffect(() => {
    const controller = createWorkReportEditor({ api, context, report, createId: randomId, openWorkReportPdf, saveWorkReportPdf });
    onEditorChange(controller);
    setEditor(controller);
    return () => {
      onEditorChange(undefined);
      controller.dispose();
    };
  }, [api, context, report, onEditorChange, openWorkReportPdf, saveWorkReportPdf]);
  useLayoutEffect(() => {
    editor?.setWorkspaceConfirmed(props.workspaceConfirmed);
  }, [editor, props.workspaceConfirmed]);
  return editor === undefined ? null : <ActiveWorkReport {...props} editor={editor} />;
}

function ActiveWorkReport({ api, context, onContextChanged, onBack, reportId, report, editor, workspaceConfirmed, isDesktopLeaveActive }: DetailProps & {
  report: WorkReportDetail;
  editor: WorkReportEditor;
}): React.JSX.Element | null {
  const state = useSyncExternalStore(editor.subscribe, editor.getSnapshot);
  const { canManage, workingCopy, officeNotes, handlingState, locked, leaving, preparing, stale, editing, pdf } = state;
  const [showOriginal, setShowOriginal] = useState(false);
  const [leaveBlocked, setLeaveBlocked] = useState(false);
  const backButton = useRef<HTMLButtonElement>(null);
  const originalButton = useRef<HTMLButtonElement>(null);
  const returnScroll = useRef<number | undefined>(undefined);
  const allSaved = [workingCopy?.phase ?? 'clean', officeNotes.phase, handlingState.phase].every(phase => phase === 'clean');

  useLayoutEffect(() => {
    if (!workspaceConfirmed || showOriginal) return;
    if (returnScroll.current === undefined) {
      backButton.current?.focus();
    } else {
      originalButton.current?.focus({ preventScroll: true });
      window.scrollTo(0, returnScroll.current);
      returnScroll.current = undefined;
    }
  }, [showOriginal, editing, workspaceConfirmed]);

  async function leaveReport(action: () => void) {
    if (editor.getSnapshot().locked) return;
    setLeaveBlocked(false);
    if (await editor.prepareLeave('navigation') !== 'ready') {
      setLeaveBlocked(true);
      return;
    }
    action();
  }

  if (!workspaceConfirmed) return null;

  const leaveStatus = leaving ? (
    <div className={styles.actions}>
      <p role="status">{copy.opening}</p>
      {preparing ? <button className="secondary-action" type="button"
        onClick={editor.cancelPendingLeave}>{copy.cancelLeave}</button> : null}
    </div>
  ) : leaveBlocked && !pdf?.preparing ? <MessageBanner variant="error">{copy.leaveBlocked}</MessageBanner> : null;

  if (showOriginal) return (
    <>
      {leaveStatus}
      {stale ? <MessageBanner variant="error">{labels.contextChanged}</MessageBanner> : null}
      <WorkReportOriginal api={api} context={context} onContextChanged={editor.contextChanged} locked={locked}
        onBack={() => setShowOriginal(false)} reportId={reportId} />
    </>
  );

  return (
    <div>
      <div className={styles.actions}>
        <button className="secondary-action" disabled={locked} ref={backButton} type="button" onClick={() => {
          void leaveReport(editing ? () => { editor.closeEditor(); editor.cancelPrepareLeave(); } : onBack);
        }}>{editing ? labels.backToReport : labels.backToList}</button>
        {canManage && !editing ? <button className="secondary-action" type="button" disabled={locked || stale}
          onClick={editor.openEditor}>{copy.open}</button> : null}
        <button className="secondary-action" disabled={locked || stale} ref={originalButton} type="button" onClick={() => {
          returnScroll.current = window.scrollY;
          setShowOriginal(true);
        }}>{labels.openOriginal}</button>
        {pdf === undefined ? null : <WorkReportPdfActions pdf={pdf}
          onOpen={() => {
            if (isDesktopLeaveActive?.()) return;
            setLeaveBlocked(false);
            void editor.openPdf();
          }}
          onSave={() => {
            if (isDesktopLeaveActive?.()) return;
            void editor.savePdf();
          }} />}
      </div>
      {leaveStatus}
      {!leaving && pdf ? <WorkReportPdfFeedback pdf={pdf} /> : null}
      {stale ? <>
        <MessageBanner variant="error">{labels.contextChanged}</MessageBanner>
        {allSaved && !locked ? <button type="button" className="secondary-action"
          onClick={onContextChanged}>{labels.reopen}</button> : null}
      </> : null}
      <article className={styles.report}>
        <header>
          <h2>{state.content.value.title}</h2>
          <p>{state.content.source === 'workingCopy' ? labels.workingCopy : labels.original}</p>
        </header>
        {canManage && allSaved && !stale &&
          (state.content.revision !== null || officeNotes.revision !== null ||
            handlingState.revision !== report.handlingState.revision) ? <p role="status">{copy.saved}</p> : null}
        <dl className={styles.metadata}>
          <div><dt>{labels.handlingState}</dt><dd>{labels.states[handlingState.confirmed]}</dd></div>
          <WorkReportReceiptDetails reportId={report.reportId} {...report.received} />
        </dl>
        {canManage && !editing ? <div className={styles.actions}>
          <button className="secondary-action" type="button" disabled={locked || stale || handlingState.phase !== 'clean'}
            onClick={() => editor.changeHandling(handlingState.confirmed === 'handled' ? 'unhandled' : 'handled')}>
            {copy.mark[handlingState.confirmed === 'handled' ? 'unhandled' : 'handled']}
          </button>
        </div> : null}
        <WorkReportSaveFeedback editor={editor} section="handlingState" state={handlingState} locked={locked} stale={stale} />
        {editing && workingCopy !== undefined ? (
          <>
            {report.authorName === null ? null : <dl className={styles.metadata}>
              <div><dt>{labels.author}</dt><dd>{report.authorName}</dd></div>
            </dl>}
            <WorkReportEditorFields state={workingCopy} editor={editor} disabled={locked || stale} createId={randomId} />
            <WorkReportSaveFeedback editor={editor} section="workingCopy" state={workingCopy} locked={locked} stale={stale} />
          </>
        ) : <WorkReportContentView authorName={report.authorName} content={state.content.value} />}
        <WorkReportMessage title={labels.officeMessage} text={report.officeMessage} empty={labels.noMessage} />
        {canManage ? (
          <section>
            <fieldset className={styles.editorFields} disabled={locked || stale}>
              <WorkReportFieldInput label={labels.officeNotes} value={officeNotes.value} multiline
                issue={!validEditorText(officeNotes.value, editorLimits.notes) ? { field: 'officeNotes', reason: 'text' }
                  : officeNotes.fields.length ? { field: 'officeNotes', reason: 'server' } : undefined}
                onChange={text => editor.changeNotes(text)} />
            </fieldset>
            <WorkReportSaveFeedback editor={editor} section="officeNotes" state={officeNotes} locked={locked} stale={stale} />
          </section>
        ) : <WorkReportMessage title={labels.officeNotes} text={report.officeNotes.text} empty={labels.noNotes} />}
      </article>
    </div>
  );
}

function WorkReportOriginal({ api, context, onContextChanged, onBack, reportId, locked }: ReadProps & {
  onBack(): void;
  locked: boolean;
}): React.JSX.Element {
  const backButton = useRef<HTMLButtonElement>(null);
  const load = useCallback((signal: AbortSignal) => api.getOriginalWorkReport(reportId, context, signal),
    [api, reportId, context]);
  const read = useWorkReportRead(load, onContextChanged, labels.originalError);

  useLayoutEffect(() => { backButton.current?.focus(); }, []);

  return (
    <article className={styles.report}>
      <div className={styles.actions}>
        <button className="secondary-action" disabled={locked} ref={backButton} type="button" onClick={onBack}>{labels.backToReport}</button>
      </div>
      <h2>{labels.originalHeading}</h2>
      <ReadFeedback read={read} />
      {read.status !== 'ready' ? null : (
        <>
          <h3>{read.value.report.title}</h3>
          <dl className={styles.metadata}><WorkReportReceiptDetails reportId={read.value.report.reportId} {...read.value.received} /></dl>
          <WorkReportContentView authorName={read.value.report.authorName ?? null} content={read.value.report} />
          <WorkReportMessage title={labels.officeMessage} text={read.value.report.officeMessage} empty={labels.noMessage} />
        </>
      )}
    </article>
  );
}

function ReadFeedback({ read }: { read: WorkReportRead<unknown> }): React.JSX.Element | null {
  if (read.status === 'ready') return null;
  if (read.status === 'loading') return <p role="status">{labels.loadingReport}</p>;
  return (
    <>
      <p role="alert">{read.message}</p>
      <button className="secondary-action" type="button" onClick={read.retry}>{labels.retry}</button>
    </>
  );
}
