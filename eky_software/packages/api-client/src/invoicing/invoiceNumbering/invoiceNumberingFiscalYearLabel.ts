import { EkyApiError } from '../../http.js';
import type { FiscalYearLabel } from './invoiceNumberingTypes.js';

export function readFiscalYearLabel(
  mode: unknown,
  fiscalYearLabel: unknown,
): { fiscalYearLabel?: FiscalYearLabel } {
  if (fiscalYearLabel === undefined) {
    return {};
  }
  if (
    fiscalYearLabel === 'start' ||
    (fiscalYearLabel === 'end' && mode === 'fiscalYearSequence')
  ) {
    return { fiscalYearLabel };
  }

  throw new EkyApiError('Invalid invoice numbering fiscal year label.');
}
