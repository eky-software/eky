import type { SentInvoiceGroup } from '@eky/api-client';

import tableStyles from './InvoiceDraftList.module.css';
import styles from './SentInvoiceGroupList.module.css';
import { uiText } from '../../../i18n/fi.js';
import {
  formatInvoiceListCurrency,
  formatInvoiceListDate,
  InvoiceListTable,
  type InvoiceListTableLabels,
  type InvoiceListTableRow,
} from '../../../shared/invoiceList/index.js';

export interface VisibilityAction {
  hidden: boolean;
  request(group: SentInvoiceGroup, hidden: boolean): void;
}

interface SentInvoiceGroupListProps {
  groups: SentInvoiceGroup[];
  listLabel: string;
  visibilityAction?: VisibilityAction | undefined;
  onOpenApprovedInvoice(id: string): void;
}

export function SentInvoiceGroupList({
  groups,
  listLabel,
  visibilityAction,
  onOpenApprovedInvoice,
}: SentInvoiceGroupListProps): React.JSX.Element {
  return (
    <InvoiceListTable
      ariaLabel={listLabel}
      labels={invoiceListLabels}
      rows={groups.flatMap((group): InvoiceListTableRow[] => [
        {
          action: visibilityAction ? (
            <button
              aria-haspopup="dialog"
              className={`ghost-button ${styles.visibilityButton}`}
              onClick={() => visibilityAction.request(group, visibilityAction.hidden)}
              title={visibilityAction.hidden
                ? uiText.invoicing.hideInvoiceTitle(group.rootInvoice.invoiceNumber)
                : uiText.invoicing.restoreInvoiceTitle(group.rootInvoice.invoiceNumber)}
              type="button"
            >
              {visibilityAction.hidden ? uiText.invoicing.hideInvoice : uiText.invoicing.restoreInvoice}
            </button>
          ) : null,
          customer: formatCustomer(group.rootInvoice),
          dueDate: group.rootInvoice.dueDate,
          invoiceDate: group.rootInvoice.invoiceDate,
          key: group.rootInvoice.id,
          reference: (
            <div className={tableStyles.mainCell}>
              <button
                className={tableStyles.openButton}
                disabled={visibilityAction?.hidden === false}
                title={visibilityAction?.hidden === false ? uiText.invoicing.restoreBeforeOpening : undefined}
                onClick={() => onOpenApprovedInvoice(group.rootInvoice.id)}
                type="button"
              >
                {uiText.invoicing.invoiceNumber}{' '}
                {group.rootInvoice.invoiceNumber}
              </button>
              {group.creditStatus !== 'none' ? (
                <span className={styles.remaining}>
                  {uiText.invoicing.remainingCreditableAmount(
                    formatInvoiceListCurrency(
                      group.remainingCreditableGrossCents,
                    ),
                  )}
                </span>
              ) : null}
            </div>
          ),
          status: (
            <span className="status-pill status-pill-active">
              {group.creditStatus === 'full'
                ? uiText.invoicing.statusCredited
                : group.creditStatus === 'partial'
                  ? uiText.invoicing.creditStatusPartial
                  : group.rootInvoice.paymentState === 'paid'
                    ? uiText.invoicing.statusPaid
                    : uiText.invoicing.statusSent}
            </span>
          ),
          statusDetail:
            group.rootInvoice.paidOn === null ? undefined : (
              <span>
                {uiText.invoicing.invoicePaymentDate}{' '}
                <time dateTime={group.rootInvoice.paidOn}>
                  {formatInvoiceListDate(group.rootInvoice.paidOn)}
                </time>
              </span>
            ),
          totalCents: group.rootInvoice.grossTotalCents,
        },
        ...group.creditInvoices.map(
          (creditInvoice): InvoiceListTableRow => ({
            className: styles.creditRow,
            customer: formatCustomer(creditInvoice),
            dueDate: null,
            invoiceDate: creditInvoice.invoiceDate,
            key: creditInvoice.id,
            reference: (
              <div className={tableStyles.mainCell}>
                <button
                  className={`${tableStyles.openButton} ${styles.creditLink}`}
                  disabled={visibilityAction?.hidden === false}
                  title={visibilityAction?.hidden === false ? uiText.invoicing.restoreBeforeOpening : undefined}
                  onClick={() => onOpenApprovedInvoice(creditInvoice.id)}
                  type="button"
                >
                  <span aria-hidden="true">↳ </span>
                  {uiText.invoicing.creditInvoice}{' '}
                  {creditInvoice.invoiceNumber}
                </button>
              </div>
            ),
            status: (
              <span className="status-pill status-pill-active">
                {uiText.invoicing.statusSent}
              </span>
            ),
            totalCents: -Math.abs(creditInvoice.grossTotalCents),
          }),
        ),
      ])}
      showActions={visibilityAction !== undefined}
      showCustomer
    />
  );
}

function formatCustomer(
  invoice: SentInvoiceGroup['rootInvoice'],
): string {
  return `${invoice.customerNumberSnapshot} – ${invoice.customerNameSnapshot}`;
}

const invoiceListLabels: InvoiceListTableLabels = {
  actions: uiText.customers.actions,
  creditRelation: uiText.customers.creditRelation,
  customer: uiText.invoicing.customer,
  dueDate: uiText.invoicing.dueDate,
  invoice: uiText.invoicing.invoice,
  invoiceDate: uiText.invoicing.invoiceDate,
  status: uiText.invoicing.status,
  total: uiText.invoicing.total,
};
