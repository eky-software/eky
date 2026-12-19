import type { InvoiceNumberingSettingsView } from '@eky/api-client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { InvoiceNumberingSettingsForm } from './InvoiceNumberingSettingsForm.js';
import {
  initialInvoiceNumberingSettingsForm,
} from './invoiceNumberingSettingsFormModel.js';
import { uiText } from '../../i18n/fi.js';

describe('InvoiceNumberingSettingsForm', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders default invoice numbering settings', () => {
    const html = renderForm({
      settings: createSettings({ isPersisted: false }),
    });

    expect(html).toContain(uiText.companySettings.invoiceNumberingHeading);
    expect(html).toContain(
      uiText.companySettings.invoiceNumberingModes.calendarYearSequence,
    );
    expect(html).toContain(uiText.companySettings.invoiceNumberingDefaultInfo);
    expect(html).toContain('default');
    expect(html).toContain(uiText.companySettings.no);
    expect(html).not.toContain('name="fiscalYearLabel"');
  });

  it.each([
    ['12', 'start', '2026-12-01', '1.12.2026–30.11.2027 → 2026'],
    ['12', 'end', '2026-12-01', '1.12.2026–30.11.2027 → 2027'],
    ['12', 'end', '2027-11-30', '1.12.2026–30.11.2027 → 2027'],
    ['12', 'end', '2027-12-01', '1.12.2027–30.11.2028 → 2028'],
    ['3', 'end', '2028-02-29', '1.3.2027–29.2.2028 → 2028'],
    ['1', 'end', '2026-12-01', '1.1.2026–31.12.2026 → 2026'],
  ] as const)('explains month %s and %s year on %s', (month, label, date, example) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(date + 'T12:00:00Z'));
    const html = renderForm({
      form: {
        ...initialInvoiceNumberingSettingsForm,
        mode: 'fiscalYearSequence',
        fiscalYearStartMonth: month,
        fiscalYearLabel: label,
      },
    });

    expect(html).toContain('for="invoice-numbering-fiscal-year-label"');
    expect(html).toContain('aria-describedby="invoice-numbering-fiscal-year-example"');
    expect(html).toContain(`<option value="${label}" selected=""`);
    expect(html).toContain(example);
  });

  it('disables editing when numbering has already been used', () => {
    const html = renderForm({
      settings: createSettings({
        hasUsedNumbering: true,
        isPersisted: true,
      }),
    });

    expect(html).toContain(uiText.companySettings.invoiceNumberingUsedWarning);
    expect(html).toContain(uiText.companySettings.invoiceNumberingLocked);
    expect(html).toContain('disabled=""');
  });

  it('renders validation errors without native browser-required validation', () => {
    const html = renderForm({
      validationErrors: {
        firstSequenceNumber:
          uiText.companySettings.invoiceNumberingValidation.firstSequenceNumberInvalid,
      },
    });

    expect(html).toContain(
      uiText.companySettings.invoiceNumberingValidation.firstSequenceNumberInvalid,
    );
    expect(html).toContain('noValidate=""');
    expect(html).not.toContain('required=""');
  });

  it('renders a safe API error without technical response data', () => {
    const html = renderForm({
      errorMessage: uiText.companySettings.invoiceNumberingSaveError,
    });

    expect(html).toContain(uiText.companySettings.invoiceNumberingSaveError);
    expect(html).not.toContain('responseBody');
    expect(html).not.toContain('stack');
  });
});

function renderForm(
  props: Partial<React.ComponentProps<typeof InvoiceNumberingSettingsForm>> = {},
): string {
  return renderToStaticMarkup(
    <InvoiceNumberingSettingsForm
      errorMessage={null}
      form={initialInvoiceNumberingSettingsForm}
      isSaving={false}
      onFieldChange={vi.fn()}
      onSubmit={vi.fn()}
      settings={createSettings()}
      successMessage={null}
      validationErrors={{}}
      {...props}
    />,
  );
}

function createSettings(
  overrides: Partial<InvoiceNumberingSettingsView> = {},
): InvoiceNumberingSettingsView {
  return {
    firstSequenceNumber: 1,
    fiscalYearStartMonth: 1,
    hasUsedNumbering: false,
    isPersisted: true,
    mode: 'calendarYearSequence',
    sequencePadding: 3,
    seriesKey: 'default',
    ...overrides,
  };
}
