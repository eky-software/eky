import type { WorkReportContent } from '@eky/api-client';

import { uiText } from '../../../i18n/fi.js';
import { summarizeWorkReport } from './summarizeWorkReport.js';
import styles from './WorkReportDetailView.module.css';
import { WorkReportTime } from './WorkReportTime.js';

const labels = uiText.workReports;
const amount = new Intl.NumberFormat('fi-FI', { maximumFractionDigits: 2 });
type Material = NonNullable<WorkReportContent['entries'][number]['materials']>[number];

export function WorkReportReceiptDetails({ reportId, cloudReceivedAt, localImportedAt }: {
  reportId: string;
  cloudReceivedAt: string;
  localImportedAt: string;
}): React.JSX.Element {
  return (
    <>
      <div><dt>{labels.cloudReceipt}</dt><dd><WorkReportTime value={cloudReceivedAt} /></dd></div>
      <div><dt>{labels.localImport}</dt><dd><WorkReportTime value={localImportedAt} /></dd></div>
      <div><dt>{labels.reportId}</dt><dd className={styles.reportId}>{reportId}</dd></div>
    </>
  );
}

export function WorkReportMessage({ title, text, empty }: {
  title: string;
  text: string | null | undefined;
  empty: string;
}): React.JSX.Element {
  return <section><h3>{title}</h3><p>{text || empty}</p></section>;
}

export function WorkReportContentView({ authorName, content }: {
  authorName: string | null;
  content: WorkReportContent;
}): React.JSX.Element {
  return (
    <>
      <dl className={styles.metadata}>
        {authorName === null ? null : <div><dt>{labels.author}</dt><dd>{authorName}</dd></div>}
        {content.site.name ? <div><dt>{labels.site}</dt><dd>{content.site.name}</dd></div> : null}
        {content.site.address ? <div><dt>{labels.address}</dt><dd>{content.site.address}</dd></div> : null}
        {content.site.organizationName ? <div><dt>{labels.organization}</dt><dd>{content.site.organizationName}</dd></div> : null}
      </dl>
      <WorkReportTotals entries={content.entries} />
      {content.entries.length === 0 ? null : (
        <section>
          <h3>{labels.entries}</h3>
          <ol className={styles.entries}>
            {content.entries.map((entry, index) => (
              <li key={'entryId' in entry ? entry.entryId : index}>
                <h4>{entry.workDate === undefined ? labels.entry(index + 1) : <WorkReportTime value={entry.workDate} calendarDate />}</h4>
                {entry.description ? <p>{entry.description}</p> : null}
                {entry.workHoursHundredths === undefined ? null : <p>{amount.format(entry.workHoursHundredths / 100)} h</p>}
                {entry.materials?.length ? <MaterialTable materials={entry.materials} /> : null}
              </li>
            ))}
          </ol>
        </section>
      )}
    </>
  );
}

export function WorkReportTotals({ entries }: { entries: WorkReportContent['entries'] }): React.JSX.Element | null {
  const { firstDate, lastDate, hours, materials } = summarizeWorkReport(entries);
  if (firstDate === undefined && hours === undefined && materials.length === 0) return null;
  return (
    <>
      {firstDate === undefined && hours === undefined ? null : <dl className={styles.metadata}>
        {firstDate === undefined ? null : (
          <div>
            <dt>{labels.period}</dt>
            <dd>
              <WorkReportTime value={firstDate} calendarDate />
              {lastDate === undefined || lastDate === firstDate ? null : <> – <WorkReportTime value={lastDate} calendarDate /></>}
            </dd>
          </div>
        )}
        {hours === undefined ? null : <div><dt>{labels.totalHours}</dt><dd>{amount.format(hours / 100)} h</dd></div>}
      </dl>}
      {materials.length === 0 ? null : <section><h3>{labels.materialSummary}</h3><MaterialTable materials={materials} /></section>}
    </>
  );
}

function MaterialTable({ materials }: { materials: readonly Material[] }): React.JSX.Element {
  return (
    <table className={styles.materials}>
      <thead><tr><th scope="col">{labels.material}</th><th scope="col">{labels.quantity}</th></tr></thead>
      <tbody>
        {materials.map((material, index) => (
          <tr key={'materialId' in material ? material.materialId : index}>
            <td>{material.name}</td><td>{amount.format(material.quantityHundredths / 100)} {material.unit}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
