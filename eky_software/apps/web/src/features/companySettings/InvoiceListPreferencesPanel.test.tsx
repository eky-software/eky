import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { InvoiceListPreferencesPanel } from './InvoiceListPreferencesPanel.js';
import { uiText } from '../../i18n/fi.js';
import { useInvoiceListPreferences } from '../../shared/invoicePreferences/useInvoiceListPreferences.js';

vi.mock('../../shared/invoicePreferences/useInvoiceListPreferences.js', () => ({
  useInvoiceListPreferences: vi.fn(),
}));

function render(status: ReturnType<typeof useInvoiceListPreferences>['status'], showHidden = false) {
  vi.mocked(useInvoiceListPreferences).mockReturnValue({
    status, showHidden, reload: vi.fn(), save: vi.fn(),
  });
  return renderToStaticMarkup(<InvoiceListPreferencesPanel apiClient={{
    getInvoiceListPreferences: vi.fn(), updateInvoiceListPreferences: vi.fn(),
  }} />);
}

describe('InvoiceListPreferencesPanel', () => {
  it('reflects the loaded company preference and locks the checkbox during a save', () => {
    const disabled = render('ready');
    expect(disabled).toContain('Näytä poistetut lähetetyt laskut');
    expect(disabled).toContain('type="checkbox"');
    expect(disabled).not.toContain('checked=""');
    expect(render('ready', true)).toContain('checked=""');
    expect(render('saving', true)).toContain('disabled=""');
  });

  it.each(['loading', 'loadFailed', 'saveFailed'] as const)('does not edit an unknown preference during %s', (status) => {
    const html = render(status);
    expect(html).not.toContain('type="checkbox"');
    expect(html).toContain(status === 'loading'
      ? uiText.companySettings.invoiceListLoading : uiText.companySettings.reload);
  });
});
