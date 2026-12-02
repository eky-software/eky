import { uiText } from '../../../i18n/fi.js';
import { MessageBanner } from '../../../shared/ui/index.js';
import type { WorkReportEditor } from '../hooks/workReportEditor.js';

type PdfState = NonNullable<ReturnType<WorkReportEditor['getSnapshot']>['pdf']>;
const labels = uiText.workReports.pdf;

export function WorkReportPdfActions({ pdf, onOpen, onSave }: {
  pdf: PdfState;
  onOpen(): void;
  onSave(): void;
}) {
  return (
    <>
      <button className="secondary-action" type="button" disabled={!pdf.enabled} onClick={onOpen}>{labels.open}</button>
      {pdf.export?.available ? (
        <button className="secondary-action" type="button" disabled={!pdf.export.enabled} onClick={onSave}>{labels.export.save}</button>
      ) : null}
    </>
  );
}

export function WorkReportPdfFeedback({ pdf }: { pdf: PdfState }) {
  if (pdf.preparing) return <p role="status">{labels.preparing}</p>;
  if (pdf.export?.saving) return <p role="status">{labels.export.saving}</p>;
  const exportResult = pdf.export?.result;
  if (exportResult !== undefined && exportResult !== 'contextChanged') {
    const message = labels.export[exportResult];
    if (exportResult === 'saved' || exportResult === 'savedCleanupPending' || exportResult === 'cancelled') {
      return <p role="status">{message}</p>;
    }
    return <MessageBanner variant="error">{message}</MessageBanner>;
  }
  if (pdf.result === 'opened') return <p role="status">{labels.opened}</p>;
  if (pdf.result === undefined || pdf.result === 'contextChanged') return null;
  return <MessageBanner variant="error">{labels[pdf.result]}</MessageBanner>;
}
