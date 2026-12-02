import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { uiText } from '../../../i18n/fi.js';
import { WorkReportContentView, WorkReportMessage } from './WorkReportContentView.js';

describe('Work Reports read-only content', () => {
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
