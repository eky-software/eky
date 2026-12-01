import {
  workReportPageSizes,
  workReportSorts,
  type WorkReportHandlingState,
  type WorkReportPage,
  type WorkReportPageSize,
  type WorkReportSort,
} from '@eky/api-client';
import { useEffect, useId } from 'react';

import { uiText } from '../../../i18n/fi.js';
import { InvoiceListPageSizeSelect, InvoiceListPagination, InvoiceListSortSelect } from '../../../shared/invoiceList/index.js';
import { WorkReportTime } from '../components/WorkReportTime.js';
import type { WorkReportRead } from '../hooks/useWorkReportRead.js';
import styles from './WorkReportList.module.css';

export interface WorkReportListControls {
  page: number;
  pageSize: WorkReportPageSize;
  sort: WorkReportSort;
  corrected: boolean;
}

const labels = uiText.workReports;
const sortOptions = workReportSorts.map(value => ({ value, label: labels.sorts[value] }));

export function WorkReportListSection({ controls, group, onChange, onOpen, read }: {
  controls: WorkReportListControls;
  group: WorkReportHandlingState;
  onChange(controls: WorkReportListControls): void;
  onOpen(reportId: string): void;
  read: WorkReportRead<WorkReportPage>;
}): React.JSX.Element {
  const heading = useId();
  const name = labels.groups[group];
  const page = read.status === 'ready' ? read.value : undefined;
  const lastAvailablePage = page === undefined ? controls.page : Math.max(1, page.totalPages);
  const pageMissing = controls.page > lastAvailablePage;
  const message = read.status === 'error' ? read.message
    : pageMissing && controls.corrected ? labels.inconsistentList : undefined;

  useEffect(() => {
    if (pageMissing && !controls.corrected) {
      onChange({ ...controls, page: lastAvailablePage, corrected: true });
    } else if (page !== undefined && !pageMissing && controls.corrected) {
      onChange({ ...controls, corrected: false });
    }
  }, [page, pageMissing, controls, lastAvailablePage, onChange]);

  return (
    <section aria-labelledby={heading} className={styles.group}>
      <div className={styles.groupHeader}>
        <h2 id={heading}>{name}</h2>
        {page !== undefined && !pageMissing ? <span className="count-badge">{page.totalCount}</span> : null}
      </div>
      <div className={styles.controls}>
        <InvoiceListSortSelect
          className={styles.control}
          label={labels.sort}
          options={sortOptions}
          value={controls.sort}
          onChange={sort => onChange({ ...controls, sort: sort as WorkReportSort, page: 1, corrected: false })}
        />
        <InvoiceListPageSizeSelect
          className={styles.control}
          label={labels.pageSize}
          options={workReportPageSizes}
          value={controls.pageSize}
          onChange={pageSize => onChange({ ...controls, pageSize: pageSize as WorkReportPageSize, page: 1, corrected: false })}
        />
      </div>
      {message !== undefined ? (
        <>
          <p role="alert">{message}</p>
          <button className="secondary-action" type="button" onClick={() => {
            if (pageMissing) onChange({ ...controls, page: lastAvailablePage });
            else read.retry();
          }}>{labels.retry}</button>
        </>
      ) : page === undefined || pageMissing ? (
        <p role="status">{labels.loading}</p>
      ) : page.reports.length === 0 ? (
        <p role="status">{labels.noMatches}</p>
      ) : (
        <>
          <div className={styles.tableFrame}>
            <table aria-label={name} className={styles.table}>
              <thead><tr>
                <th scope="col">{labels.title}</th>
                <th scope="col">{labels.site}</th>
                <th scope="col">{labels.cloudArrival}</th>
                <th scope="col">{labels.handlingState}</th>
              </tr></thead>
              <tbody>
                {page.reports.map(report => (
                  <tr key={report.reportId}>
                    <td>
                      <button className={styles.openReport} type="button" onClick={() => onOpen(report.reportId)}>
                        {report.title}
                      </button>
                      {report.contentSource === 'workingCopy' ? (
                        <span className={styles.secondaryText}>{labels.workingCopy}</span>
                      ) : null}
                    </td>
                    <td>{/[^\p{White_Space}\uFEFF]/u.test(report.site.name ?? '') ? report.site.name : report.site.address}</td>
                    <td><WorkReportTime value={report.cloudReceivedAt} /></td>
                    <td>{labels.states[report.handlingState]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <InvoiceListPagination
            ariaLabel={name}
            className={styles.controls}
            nextLabel={labels.next}
            onNextPage={() => onChange({ ...controls, page: controls.page + 1, corrected: false })}
            onPreviousPage={() => onChange({ ...controls, page: controls.page - 1, corrected: false })}
            page={page.page}
            pageLabel={labels.page(page.page, page.totalPages)}
            previousLabel={labels.previous}
            totalPages={page.totalPages}
          />
        </>
      )}
    </section>
  );
}
