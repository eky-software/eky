import { useEffect, useRef, useState } from 'react';

import styles from './InvoiceListVisibilityDialog.module.css';
import type { InvoiceVisibilityChange } from '../hooks/useInvoiceListVisibility.js';
import { uiText } from '../../../i18n/fi.js';
import { formatInvoiceListCurrency } from '../../../shared/invoiceList/index.js';
import { LoadingStatus, MessageBanner } from '../../../shared/ui/index.js';

interface InvoiceListVisibilityDialogProps {
  change: InvoiceVisibilityChange;
  close(): void;
  confirm(confirmationInvoiceNumber: string): Promise<void>;
}

export function InvoiceListVisibilityDialog({
  change: { group, hidden, status },
  close,
  confirm,
}: InvoiceListVisibilityDialogProps): React.JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null);
  const [number, setNumber] = useState('');
  const { rootInvoice, creditInvoices, remainingCreditableGrossCents } = group;
  const text = uiText.invoicing;
  const canSubmit = status === 'confirming' && number !== '' && number === rootInvoice.invoiceNumber;
  const complete = status === 'saved' || status === 'failed';

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return (
    <dialog
      aria-labelledby="invoice-visibility-heading"
      className={`panel ${styles.dialog}`}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      ref={dialog}
    >
      <h2 id="invoice-visibility-heading">
        {hidden ? text.hideInvoiceTitle(rootInvoice.invoiceNumber) : text.restoreInvoiceTitle(rootInvoice.invoiceNumber)}
      </h2>
      <p>{rootInvoice.customerNameSnapshot}</p>
      {complete ? (
        <>
          {status === 'failed' ? (
            <MessageBanner variant="error">{text.invoiceVisibilityError}</MessageBanner>
          ) : (
            <MessageBanner variant="success">{hidden ? text.invoiceHidden : text.invoiceRestored}</MessageBanner>
          )}
          <button autoFocus onClick={close} type="button">{text.invoiceVisibilityClose}</button>
        </>
      ) : (
        <form onSubmit={(event) => {
          event.preventDefault();
          if (canSubmit) {
            void confirm(number);
          }
        }}>
          <p>{hidden ? text.hideInvoiceDescription : text.restoreInvoiceDescription}</p>
          {creditInvoices.length > 0 ? (
            <p>{text.invoiceVisibilityCredits(creditInvoices.map((invoice) => invoice.invoiceNumber).join(', '))}</p>
          ) : null}
          <p>{text.invoiceVisibilityPreserved}</p>
          {hidden ? <p>{text.hiddenInvoiceRecovery}</p> : null}
          {rootInvoice.paymentState === 'unpaid' && remainingCreditableGrossCents > 0 ? (
            <p className={styles.warning}>
              {text.invoiceVisibilityUnpaid(formatInvoiceListCurrency(remainingCreditableGrossCents))}
            </p>
          ) : null}
          <label className={styles.confirmation}>
            {text.invoiceVisibilityConfirmation(rootInvoice.invoiceNumber)}
            <input
              autoComplete="off"
              disabled={status === 'saving'}
              onChange={(event) => setNumber(event.currentTarget.value)}
              required
              type="text"
              value={number}
            />
          </label>
          {status === 'saving' ? <LoadingStatus>{text.invoiceVisibilitySaving}</LoadingStatus> : null}
          <div className={styles.actions}>
            <button className="ghost-button" disabled={status === 'saving'} onClick={close} type="button">
              {text.cancel}
            </button>
            <button disabled={!canSubmit} type="submit">{hidden ? text.hideInvoice : text.restoreInvoice}</button>
          </div>
        </form>
      )}
    </dialog>
  );
}
