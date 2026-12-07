import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it, vi } from 'vitest';

import { WorkReportEditorFields } from './WorkReportEditorFields.js';

it('offers a calendar for a new entry and preserves the ISO value of a saved work day', () => {
  const draft = { title: 'Raportti', site: {}, entries: [
    { entryId: 'old', workDate: '2026-01-14', hours: '8' },
    { entryId: 'new', hours: '' },
  ], officeMessage: '' };
  const html = renderToStaticMarkup(<WorkReportEditorFields
    state={{ value: draft, confirmed: draft, revision: null, phase: 'clean', fields: [], pending: false,
      closed: false, remote: undefined, error: undefined, busy: false }}
    editor={{ changeWorking: vi.fn() }} createId={() => 'next'} disabled={false} />);
  expect(html.match(/<input[^>]*type="date"/g)).toHaveLength(2);
  expect(html).toMatch(/<input[^>]*type="date"[^>]*value="2026-01-14"/);
  expect(html).toMatch(/<input[^>]*type="date"[^>]*value=""/);
  expect(html).toContain('<time dateTime="2026-01-14">14.1.2026</time>');
});
