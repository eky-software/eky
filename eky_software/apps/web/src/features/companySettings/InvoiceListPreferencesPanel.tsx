import type { EkyApiClient } from '@eky/api-client';

import styles from './InvoiceListPreferencesPanel.module.css';
import { uiText } from '../../i18n/fi.js';
import { useInvoiceListPreferences } from '../../shared/invoicePreferences/useInvoiceListPreferences.js';
import { LoadingStatus, MessageBanner } from '../../shared/ui/index.js';

interface InvoiceListPreferencesPanelProps {
  apiClient: Pick<EkyApiClient, 'getInvoiceListPreferences' | 'updateInvoiceListPreferences'>;
}

export function InvoiceListPreferencesPanel({
  apiClient,
}: InvoiceListPreferencesPanelProps): React.JSX.Element {
  const { showHidden, status, reload, save } = useInvoiceListPreferences(apiClient);
  const text = uiText.companySettings;

  return (
    <section className="panel">
      <header className="panel-header">
        <h2>{text.invoiceListHeading}</h2>
      </header>
      {status === 'loading' ? (
        <LoadingStatus>{text.invoiceListLoading}</LoadingStatus>
      ) : status === 'loadFailed' || status === 'saveFailed' ? (
        <>
          <MessageBanner variant="error">
            {status === 'loadFailed' ? text.invoiceListLoadError : text.invoiceListSaveError}
          </MessageBanner>
          <button className="ghost-button" onClick={reload} type="button">{text.reload}</button>
        </>
      ) : (
        <>
          <label className={styles.toggle}>
            <input
              aria-describedby="invoice-list-preferences-help"
              checked={showHidden}
              disabled={status === 'saving'}
              onChange={(event) => save(event.currentTarget.checked)}
              type="checkbox"
            />
            {text.showHiddenSentInvoices}
          </label>
          <p className="panel-description" id="invoice-list-preferences-help">
            {text.invoiceListDescription}
          </p>
          {status === 'saving' ? <LoadingStatus>{text.saving}</LoadingStatus> : null}
          {status === 'saved' ? (
            <MessageBanner variant="success">{text.invoiceListSaved}</MessageBanner>
          ) : null}
        </>
      )}
    </section>
  );
}
