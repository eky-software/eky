import type { UpdateInvoiceNumberingSettingsRequest } from '@eky/api-client';

import {
  monthOptions,
  type InvoiceNumberingSettingsForm,
} from './invoiceNumberingSettingsFormModel.js';
import styles from './InvoiceNumberingFiscalYear.module.css';
import { uiText } from '../../i18n/fi.js';
import { getBusinessCalendarDate } from '../../shared/date/getBusinessCalendarDate.js';

const text = uiText.companySettings;

export function InvoiceNumberingFiscalYearField({
  form,
  onFieldChange,
  previewDate,
}: {
  form: InvoiceNumberingSettingsForm;
  previewDate?: string;
  onFieldChange(fieldName: 'fiscalYearLabel', value: string): void;
}): React.JSX.Element | null {
  if (form.mode !== 'fiscalYearSequence') {
    return null;
  }

  const startMonth = Number(form.fiscalYearStartMonth);
  const date = previewDate ?? getBusinessCalendarDate(new Date());
  const yearOfDate = Number(date.slice(0, 4));
  const exampleStartYear = Number(date.slice(5, 7)) >= startMonth ? yearOfDate : yearOfDate - 1;
  const end = new Date(Date.UTC(exampleStartYear + 1, startMonth - 1, 0));
  const period = `1.${startMonth}.${exampleStartYear}–${end.getUTCDate()}.${end.getUTCMonth() + 1}.${end.getUTCFullYear()}`;
  const year = form.fiscalYearLabel === 'end' ? end.getUTCFullYear() : exampleStartYear;

  return (
    <>
      <label htmlFor="invoice-numbering-fiscal-year-label">
        {text.invoiceNumberingFiscalYearLabel}
        <select
          aria-describedby="invoice-numbering-fiscal-year-example"
          id="invoice-numbering-fiscal-year-label"
          name="fiscalYearLabel"
          onChange={(event) => onFieldChange('fiscalYearLabel', event.target.value)}
          value={form.fiscalYearLabel}
        >
          <option value="start">{text.invoiceNumberingFiscalYearLabels.start}</option>
          <option value="end">{text.invoiceNumberingFiscalYearLabels.end}</option>
        </select>
      </label>
      <span className={styles.example} id="invoice-numbering-fiscal-year-example" role="status">
        {text.invoiceNumberingFiscalYearExample(period, year)}
      </span>
    </>
  );
}

export function InvoiceNumberingFiscalYearDetails({
  series,
}: {
  series: UpdateInvoiceNumberingSettingsRequest;
}): React.JSX.Element {
  const month = monthOptions.find((option) => option.value === series.fiscalYearStartMonth);

  return (
    <>
      <div>
        <dt>{text.invoiceNumberingFiscalYearStartMonth}</dt>
        <dd>{month ? text.invoiceNumberingMonths[month.labelKey] : series.fiscalYearStartMonth}</dd>
      </div>
      {series.mode === 'fiscalYearSequence' ? (
        <div>
          <dt>{text.invoiceNumberingFiscalYearLabel}</dt>
          <dd>{text.invoiceNumberingFiscalYearLabels[series.fiscalYearLabel ?? 'start']}</dd>
        </div>
      ) : null}
    </>
  );
}
