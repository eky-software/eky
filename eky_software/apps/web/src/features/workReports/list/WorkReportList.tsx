import {
  isValidWorkReportSearch,
  workReportListDefaults,
  type WorkReportHandlingState,
  type WorkReportViewContext,
  type WorkReportsApi,
} from '@eky/api-client';
import { useCallback, useEffect, useState, type RefObject } from 'react';

import { uiText } from '../../../i18n/fi.js';
import { useWorkReportRead } from '../hooks/useWorkReportRead.js';
import { WorkReportListSection, type WorkReportListControls } from './WorkReportListSection.js';
import type { WorkReportFetchObserver } from '../fetch/workReportFetchObserver.js';
import { WorkReportFetchPanel } from '../fetch/WorkReportFetchPanel.js';
import styles from './WorkReportList.module.css';

const labels = uiText.workReports;
const searchDelayMs = 300;
type Filter = WorkReportHandlingState | 'all';
type ListSettings = Record<WorkReportHandlingState, WorkReportListControls>;

const initialGroup: WorkReportListControls = { ...workReportListDefaults, corrected: false };
const initialSettings: ListSettings = { unhandled: initialGroup, handled: initialGroup };
const groups = ['unhandled', 'handled'] as const;

export function WorkReportList({ active, visible, observer, api, context, onContextChanged, onOpen, searchInput }: {
  active: boolean;
  visible: boolean;
  observer: WorkReportFetchObserver | undefined;
  api: WorkReportsApi;
  context: WorkReportViewContext;
  onContextChanged(): void;
  onOpen(reportId: string): void;
  searchInput: RefObject<HTMLInputElement | null>;
}): React.JSX.Element | null {
  const [settings, setSettings] = useState(initialSettings);
  const [draft, setDraft] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [reconciling, setReconciling] = useState(false);
  const validSearch = isValidWorkReportSearch(draft);
  const waitingToSearch = draft !== search;

  useEffect(() => {
    if (!active || !validSearch || !waitingToSearch) return;
    const timer = setTimeout(() => setSearch(draft), searchDelayMs);
    return () => clearTimeout(timer);
  }, [active, validSearch, waitingToSearch, draft]);

  const enabled = active && validSearch && !waitingToSearch;
  const loadUnhandled = useLoadGroup(api, context, 'unhandled', search, settings.unhandled);
  const loadHandled = useLoadGroup(api, context, 'handled', search, settings.handled);
  const unhandled = useWorkReportRead(enabled && filter !== 'handled' ? loadUnhandled : null, onContextChanged, labels.listError);
  const handled = useWorkReportRead(enabled && filter !== 'unhandled' ? loadHandled : null, onContextChanged, labels.listError);
  const reads = { unhandled, handled };
  const duplicate = unhandled.status === 'ready' && handled.status === 'ready' &&
    containsDuplicate(unhandled.value.reports, handled.value.reports);
  const { retry: retryUnhandled } = unhandled;
  const { retry: retryHandled } = handled;
  const refreshBoth = useCallback(() => {
    retryUnhandled();
    retryHandled();
  }, [retryUnhandled, retryHandled]);

  useEffect(() => {
    if (!duplicate || reconciling) return;
    setReconciling(true);
    refreshBoth();
  }, [duplicate, reconciling, refreshBoth]);

  function updateGroup(group: WorkReportHandlingState, controls: WorkReportListControls) {
    if (!controls.corrected) setReconciling(false);
    setSettings(current => ({ ...current, [group]: controls }));
  }

  if (!visible) return null;
  return (
    <div hidden={!active}>
      {observer && <WorkReportFetchPanel observer={observer} active={active} onContextChanged={onContextChanged} refreshList={refreshBoth} />}
      <form className={styles.controls} role="search" onSubmit={event => {
        event.preventDefault();
        if (validSearch) setSearch(draft);
      }}>
        <label className={styles.control}>
          <span>{labels.search}</span>
          <input
            aria-invalid={!validSearch}
            className={styles.searchInput}
            onChange={event => {
              setDraft(event.currentTarget.value);
              setReconciling(false);
              setSettings(current => ({
                unhandled: firstPage(current.unhandled), handled: firstPage(current.handled),
              }));
            }}
            onKeyDown={event => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
              event.preventDefault();
              if (validSearch) setSearch(draft);
            }}
            ref={searchInput}
            type="search"
            value={draft}
          />
        </label>
        <label className={styles.control}>
          <span>{labels.filter}</span>
          <select value={filter} onChange={event => {
            const value = event.currentTarget.value as Filter;
            setFilter(value);
            setReconciling(false);
            setSettings(current => ({
              unhandled: value === 'handled' ? current.unhandled : firstPage(current.unhandled),
              handled: value === 'unhandled' ? current.handled : firstPage(current.handled),
            }));
          }}>
            <option value="all">{labels.all}</option>
            {groups.map(group => <option value={group} key={group}>{labels.groups[group]}</option>)}
          </select>
        </label>
      </form>
      {!validSearch ? <p role="alert">{labels.invalidSearch}</p> : null}
      {validSearch && duplicate ? (
        <>
          <p role="alert">{labels.inconsistentList}</p>
          <button className="secondary-action" type="button" onClick={refreshBoth}>{labels.retry}</button>
        </>
      ) : null}
      {validSearch && !duplicate && groups.filter(group => filter === 'all' || filter === group).map(group => (
        <WorkReportListSection
          controls={settings[group]}
          group={group}
          key={group}
          onChange={controls => updateGroup(group, controls)}
          onOpen={onOpen}
          read={reads[group]}
        />
      ))}
    </div>
  );
}

function firstPage(controls: WorkReportListControls): WorkReportListControls {
  return { ...controls, page: workReportListDefaults.page, corrected: false };
}

function useLoadGroup(api: WorkReportsApi, context: WorkReportViewContext,
  handlingState: WorkReportHandlingState, search: string, { page, pageSize, sort }: WorkReportListControls) {
  return useCallback((signal: AbortSignal) => api.listWorkReports({
    handlingState, page, pageSize, sort, ...(search === '' ? {} : { search }),
  }, context, signal), [api, context, handlingState, search, page, pageSize, sort]);
}

function containsDuplicate(first: readonly { reportId: string }[], second: readonly { reportId: string }[]): boolean {
  const firstIds = new Set(first.map(item => item.reportId));
  return second.some(item => firstIds.has(item.reportId));
}
