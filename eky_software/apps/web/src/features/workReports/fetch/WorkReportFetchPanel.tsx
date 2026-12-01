import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';

import { uiText } from '../../../i18n/fi.js';
import { mayStartFetch, type WorkReportFetchObserver } from './workReportFetchObserver.js';

const text = uiText.workReports.fetch;

export function WorkReportFetchPanel({ observer, active, onContextChanged, refreshList }: {
  observer: WorkReportFetchObserver; active: boolean; onContextChanged(): void; refreshList(): void;
}): React.JSX.Element {
  const view = useSyncExternalStore(observer.subscribe, observer.snapshot, observer.snapshot);
  const { status, phase } = view;
  const lastCount = useRef<{ id: string; count: number } | undefined>(undefined);
  useLayoutEffect(() => {
    const visibility = () => observer.setVisible(active && !document.hidden);
    visibility();
    document.addEventListener('visibilitychange', visibility);
    return () => { document.removeEventListener('visibilitychange', visibility); observer.setVisible(false); };
  }, [observer, active]);
  useEffect(() => { if (active && phase === 'changed') onContextChanged(); }, [active, phase, onContextChanged]);
  useEffect(() => {
    if (active && status && status.newReportCount > 0 &&
        (lastCount.current?.id !== status.operationId || lastCount.current.count < status.newReportCount)) {
      lastCount.current = { id: status.operationId, count: status.newReportCount };
      refreshList();
    }
  }, [active, status, refreshList]);
  const confirmed = phase === 'observed';
  const reason = status?.reasonCode;
  const completion = status?.completionErrorCode;
  return (
    <section aria-label={text.start}>
      <button className="primary-action" type="button" disabled={!mayStartFetch(view)} onClick={() => void observer.start()}>{text.start}</button>
      {confirmed && status?.state === 'running' &&
        <button className="secondary-action" type="button" onClick={() => void observer.cancel()}>{text.cancel}</button>}
      {(phase === 'unknown' || phase === 'forbidden' || phase === 'missing') &&
        <button className="secondary-action" type="button" onClick={() => void observer.check()}>{text.check}</button>}
      <div role="status">
        {phase !== 'observed' && phase !== 'idle' && <p>{text.phases[phase]}</p>}
        {status && <>
          {!confirmed && <p>{text.lastConfirmed}</p>}
          <p>{status.writeOutcomePending ? text.writePending :
            completion && reason === 'WR_FETCH_CANCELLED' ? text.cancelError : text.states[status.state]}</p>
          <p>{text.counts(status.newReportCount, status.duplicateReportCount)}</p>
          {reason && <p>{text.reasons[reason]}</p>}
          {completion && completion !== reason && <p>{text.reasons[completion]}</p>}
        </>}
      </div>
    </section>
  );
}
