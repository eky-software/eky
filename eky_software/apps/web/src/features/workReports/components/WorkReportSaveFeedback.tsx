import type { WorkReportSaveSection } from '@eky/api-client';
import { uiText } from '../../../i18n/fi.js';
import { MessageBanner } from '../../../shared/ui/index.js';
import type { WorkReportEditor } from '../hooks/workReportEditor.js';
import type { SaveSectionSnapshot } from '../hooks/workReportSaveSection.js';
import { WorkReportContentView, WorkReportMessage } from './WorkReportContentView.js';
import styles from './WorkReportDetailView.module.css';

const labels = uiText.workReports;
const copy = labels.editor;

export function WorkReportSaveFeedback({ editor, section, state, locked, stale }: {
  editor: WorkReportEditor;
  section: WorkReportSaveSection;
  state: SaveSectionSnapshot<unknown>;
  locked: boolean;
  stale: boolean;
}): React.JSX.Element | null {
  if (state.phase === 'clean') {
    return section === 'officeNotes' && state.revision !== null ? <p role="status">{copy.notesSaved}</p> : null;
  }
  const disabled = locked || stale || state.busy;
  const working = state.phase === 'waiting' || state.phase === 'saving' || state.phase === 'checking';
  const canRetry = state.phase === 'paused' || state.phase === 'failed' &&
    (state.error === 'WR_WRITE_UNAVAILABLE' || state.error === 'WR_STORAGE_FULL' || state.error === 'WR_SAVE_FAILED');
  const remote = state.phase === 'conflict' ? state.remote : undefined;

  return (
    <div className={styles.feedback}>
      <MessageBanner variant={working ? 'info' : 'error'}>{copy.sections[section]}: {message(section, state)}</MessageBanner>
      <div className={styles.actions}>
        {state.pending && state.phase !== 'saving' ? (
          <>
            <button type="button" className="secondary-action" disabled={disabled}
              onClick={() => editor.check(section)}>{copy.check}</button>
            {!state.closed ? <button type="button" className="secondary-action" disabled={disabled}
              onClick={() => editor.close(section)}>{copy.close}</button> : null}
          </>
        ) : null}
        {state.phase === 'conflict' ? (
          <button type="button" className="secondary-action" disabled={disabled}
            onClick={() => editor.loadCurrent(section)}>{copy.readCurrent}</button>
        ) : null}
        {canRetry ? <button type="button" className="secondary-action" disabled={disabled}
          onClick={() => editor.retry(section)}>{labels.retry}</button> : null}
        {!state.pending && (state.phase !== 'conflict' || stale) ? (
          <button type="button" className="secondary-action" disabled={locked || state.busy}
            onClick={() => editor.discard(section)}>{copy.discard}</button>
        ) : null}
      </div>
      {remote === undefined ? null : (
        <section className={styles.savedVersion}>
          <h3>{copy.readCurrent}</h3>
          {section === 'workingCopy'
            ? <><h4>{remote.content.value.title}</h4><WorkReportContentView authorName={remote.authorName} content={remote.content.value} /></>
            : section === 'officeNotes' ? <WorkReportMessage title={labels.officeNotes} text={remote.officeNotes.text} empty={labels.noNotes} />
              : <p>{labels.states[remote.handlingState.value]}</p>}
          <button type="button" className="secondary-action" disabled={disabled} onClick={() => {
            if (window.confirm(copy.confirmCurrent)) editor.acceptCurrent(section);
          }}>{copy.acceptCurrent}</button>
        </section>
      )}
    </div>
  );
}

function message(section: WorkReportSaveSection, state: SaveSectionSnapshot<unknown>): string {
  switch (state.phase) {
    case 'waiting': return copy.waiting;
    case 'saving': return section === 'handlingState' ? copy.marking : copy.saving;
    case 'invalid': return copy.invalid;
    case 'checking': return copy.checking;
    case 'unresolved': return state.error === 'WR_MUTATION_CONFLICT' ? copy.mutationConflict
      : section === 'handlingState' ? copy.markingUnresolved : copy.unresolved;
    case 'conflict': return copy.conflict;
    case 'paused': return copy.paused;
    case 'clean': return copy.saved;
    case 'failed':
      switch (state.error) {
        case 'WR_VALIDATION_FAILED': return copy.invalid;
        case 'WR_CONTEXT_CHANGED': return labels.contextChanged;
        case 'WR_FORBIDDEN': return copy.forbidden;
        case 'WR_NOT_FOUND': return copy.notFound;
        case 'WR_WRITE_UNAVAILABLE': return copy.unavailable;
        case 'WR_STORAGE_FULL': return copy.storageFull;
        case 'WR_REQUEST_TOO_LARGE':
        case 'WR_CLIENT_REQUEST_TOO_LARGE': return copy.tooLarge;
        default: return copy.failed;
      }
  }
}
