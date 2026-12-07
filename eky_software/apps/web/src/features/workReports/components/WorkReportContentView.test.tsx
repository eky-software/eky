import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { uiText } from '../../../i18n/fi.js';
import { WorkReportContentView, WorkReportMessage, WorkReportReceiptDetails } from './WorkReportContentView.js';

describe('Work Reports read-only content', () => {
  it('shows the full report identifier as selectable text alongside the receipt times', () => {
    const reportId = 'c91d31f0-81d1-4462-b5ec-54417b2f3c93';
    const html = renderToStaticMarkup(<dl>
      <WorkReportReceiptDetails reportId={reportId} cloudReceivedAt="2026-01-15T10:00:00Z"
        localImportedAt="2026-01-15T11:00:00Z" />
    </dl>);
    expect(html).toContain('<dt>Raportin tunniste</dt>');
    expect(html).toContain(`>${reportId}</dd>`);
  });

  it('renders a message-only report without empty tables or invented hours and escapes its text', () => {
    const html = renderToStaticMarkup(
      <>
        <WorkReportContentView authorName={null} content={{
          title: 'Synthetic report', entries: [], site: { name: 'Synthetic site' },
        }} />
        <WorkReportMessage title={uiText.workReports.officeMessage} text={'<img src="https://example.invalid/">\nNext line'}
          empty={uiText.workReports.noMessage} />
      </>,
    );
    expect(html).not.toContain('<table');
    expect(html).not.toContain(uiText.workReports.totalHours);
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img src=&quot;https://example.invalid/&quot;&gt;\nNext line');
  });

  it('sums only given hours and combines materials only when the name and unit match', () => {
    const html = renderToStaticMarkup(
      <WorkReportContentView authorName="Synthetic worker" content={{
        title: 'Synthetic report', site: { name: 'Synthetic site' },
        entries: [
          { workDate: '2026-01-13', workHoursHundredths: 725, materials: [
            { name: 'Synthetic material', quantityHundredths: 350, unit: 'kg' },
          ] },
          { workDate: '2026-01-12', materials: [
            { name: 'Synthetic material', quantityHundredths: 200, unit: 'kg' },
            { name: 'Synthetic material', quantityHundredths: 100, unit: 'kpl' },
          ] },
        ],
      }} />,
    );
    expect(html).toContain('<dd>7,25 h</dd>');
    expect(html).toContain('5,5 kg</td>');
    expect(html).toContain('1 kpl</td>');
    expect(html.indexOf('dateTime="2026-01-12"')).toBeLessThan(html.indexOf('dateTime="2026-01-13"'));
  });
});
