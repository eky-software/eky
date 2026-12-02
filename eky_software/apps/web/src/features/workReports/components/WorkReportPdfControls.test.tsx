import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { uiText } from '../../../i18n/fi.js';
import { WorkReportPdfActions, WorkReportPdfFeedback } from './WorkReportPdfControls.js';

const labels = uiText.workReports.pdf;
const preview = { enabled: true, preparing: false, result: 'opened' } as const;
const readyToSave = { available: true, enabled: true, saving: false, result: undefined };

describe('Work Reports PDF controls', () => {
  it('shows a separate save command only for an available preview handle', () => {
    const onOpen = vi.fn();
    const onSave = vi.fn();
    for (const pdf of [{ ...preview, export: undefined }, {
      ...preview, result: undefined, export: { ...readyToSave, available: false, enabled: false },
    }]) {
      const html = renderToStaticMarkup(<WorkReportPdfActions pdf={pdf} onOpen={onOpen} onSave={onSave} />);
      expect(html).toContain(labels.open);
      expect(html).not.toContain(labels.export.save);
    }
    const pdf = { ...preview, export: readyToSave };
    const html = renderToStaticMarkup(<WorkReportPdfActions pdf={pdf} onOpen={onOpen} onSave={onSave} />);
    expect(html).toContain(`type="button">${labels.export.save}</button>`);
    const pending = { ...pdf, enabled: false, export: { ...readyToSave, saving: true, enabled: false } };
    expect(renderToStaticMarkup(<WorkReportPdfActions pdf={pending} onOpen={onOpen} onSave={onSave} />))
      .toContain(`disabled="">${labels.export.save}</button>`);
    expect(onOpen).not.toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it.each([
    ['saved', 'status'], ['savedCleanupPending', 'status'], ['cancelled', 'status'],
    ['exists', 'alert'], ['unsupportedDestination', 'alert'], ['outcomeUnknown', 'alert'],
  ] as const)('announces the %s result as %s', (result, role) => {
    const pdf = { ...preview, export: { ...readyToSave, result } };
    const html = renderToStaticMarkup(<WorkReportPdfFeedback pdf={pdf} />);
    expect(html).toContain(`role="${role}"`);
    expect(html).toContain(labels.export[result]);
    if (result === 'outcomeUnknown') {
      expect(html).toContain('Tarkista, syntyikö tiedosto');
      expect(html).not.toContain(labels.export.saved);
    }
  });
});
