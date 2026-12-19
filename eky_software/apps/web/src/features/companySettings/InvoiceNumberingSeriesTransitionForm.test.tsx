import type {
  InvoiceNumberingSeriesActivationPreviewView,
  InvoiceNumberingSeriesOverviewView,
} from '@eky/api-client';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { InvoiceNumberingSeriesTransitionForm } from './InvoiceNumberingSeriesTransitionForm.js';
import { InvoiceNumberingSeriesOverview } from './InvoiceNumberingSeriesTransitionPanel.js';
import { createInvoiceNumberingSeriesTransitionForm } from './invoiceNumberingSeriesTransitionFormModel.js';
import { uiText } from '../../i18n/fi.js';

describe('InvoiceNumberingSeriesTransitionForm', () => {
  it('distinguishes the active fiscal year from a read-only legacy series', () => {
    const overview = createOverview();
    overview.activeSeries.mode = 'fiscalYearSequence';
    overview.activeSeries.fiscalYearStartMonth = 12;
    overview.activeSeries.fiscalYearLabel = 'end';
    overview.history = [{
      previousSeries: {
        mode: 'fiscalYearSequence',
        fiscalYearStartMonth: 2,
        firstSequenceNumber: 1,
        sequencePadding: 4,
        createdAt: '2025-02-01T00:00:00.000Z',
      },
      replacedAt: overview.activeSeries.activatedAt,
    }];

    const html = renderToStaticMarkup(<InvoiceNumberingSeriesOverview overview={overview} />);
    const [active, history] = html.split('<details>');
    expect(active).toMatch(/Joulukuu.*Tilikauden päättymisvuosi/);
    expect(history).toMatch(/Helmikuu.*Tilikauden alkamisvuosi/);
    expect(html).not.toMatch(/<(select|input|button)/);
  });

  it('shows backend preview data and keeps technical identifiers hidden', () => {
    const overview = createOverview();
    overview.activeSeries.mode = 'fiscalYearSequence';
    overview.activeSeries.fiscalYearStartMonth = 12;
    const form = createInvoiceNumberingSeriesTransitionForm(overview, '2026-12-01');
    form.fiscalYearLabel = 'end';
    const html = renderToStaticMarkup(
      <InvoiceNumberingSeriesTransitionForm
        activationErrorMessage={null}
        form={form}
        isActivating={false}
        isPreviewLoading={false}
        onActivate={vi.fn()}
        onCancel={vi.fn()}
        onContinue={vi.fn()}
        onFieldChange={vi.fn()}
        onPreview={vi.fn()}
        overview={overview}
        preview={{
          ...createPreview(),
          previewDate: form.previewDate,
          previewInvoiceNumber: '20270100',
        }}
        previewErrorMessage={null}
        step="configure"
        validationErrors={{}}
      />,
    );

    expect(html).toContain(
      uiText.companySettings.invoiceNumberingSeriesMinimum,
    );
    expect(html).toContain('100');
    expect(html).toContain('20270100');
    expect(html).toContain('1.12.2026–30.11.2027 → 2027');
    expect(html).toContain('name="fiscalYearLabel"');
    expect(html).toContain(
      uiText.companySettings.invoiceNumberingSeriesPreviewWarning,
    );
    expect(html).not.toContain('seriesKey');
    expect(html).not.toContain('companyId');
  });

  it('renders the destructive confirmation empty and disabled by default', () => {
    const overview = createOverview();
    overview.activeSeries.mode = 'fiscalYearSequence';
    overview.activeSeries.fiscalYearStartMonth = 12;
    const form = createInvoiceNumberingSeriesTransitionForm(overview, '2026-08-02');
    form.fiscalYearLabel = 'end';
    const html = renderToStaticMarkup(
      <InvoiceNumberingSeriesTransitionForm
        activationErrorMessage={null}
        form={form}
        isActivating={false}
        isPreviewLoading={false}
        onActivate={vi.fn()}
        onCancel={vi.fn()}
        onContinue={vi.fn()}
        onFieldChange={vi.fn()}
        onPreview={vi.fn()}
        overview={overview}
        preview={createPreview()}
        previewErrorMessage={null}
        step="confirm"
        validationErrors={{}}
      />,
    );

    expect(html).toContain(overview.activationConfirmationText);
    expect(html).toMatch(/Nykyinen sarja.*Joulukuu.*Tilikauden alkamisvuosi/);
    expect(html).toMatch(/Uusi sarja.*Joulukuu.*Tilikauden päättymisvuosi/);
    expect(html).not.toContain('name="fiscalYearLabel"');
    expect(html).toContain('autofocus');
    expect(html).toMatch(
      /<input[^>]*id="invoice-numbering-series-confirmation"[^>]*value=""/,
    );
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*type="submit"/);
  });
});

function createOverview(): InvoiceNumberingSeriesOverviewView {
  return {
    activeSeries: {
      mode: 'calendarYearSequence',
      fiscalYearStartMonth: 1,
      sequencePadding: 4,
      firstSequenceNumber: 1,
      createdAt: '2026-01-01T00:00:00.000Z',
      activatedAt: '2026-01-01T00:00:00.000Z',
    },
    activationConfirmationText: 'OTA UUSI LASKUNUMEROSARJA KÄYTTÖÖN',
    history: [],
    revision: 1,
  };
}

function createPreview(): InvoiceNumberingSeriesActivationPreviewView {
  return {
    capacity: 'available',
    maximumSequenceNumber: 9999,
    minimumFirstSequenceNumber: 100,
    previewDate: '2026-08-02',
    previewInvoiceNumber: '20260100',
  };
}
