import type { EkyApiClient } from '@eky/api-client';
import { useCallback, useEffect, useState } from 'react';

import { useInvoiceListPreferences } from '../../../shared/invoicePreferences/useInvoiceListPreferences.js';
import { useInvoiceListVisibility, type InvoiceListVisibility } from './useInvoiceListVisibility.js';
import {
  useApprovedInvoicePage,
  type ApprovedInvoicePageState,
} from './useApprovedInvoicePage.js';

type ApprovedInvoiceListClient = Pick<
  EkyApiClient,
  | 'getInvoiceListPreferences'
  | 'updateInvoiceListPreferences'
  | 'setInvoiceListVisibility'
  | 'getInvoiceNumberingSettings'
  | 'getInvoiceNumberingSeriesOverview'
  | 'listApprovedInvoices'
  | 'listSentInvoiceGroups'
>;

export interface ApprovedInvoiceListState {
  approved: ApprovedInvoicePageState;
  cancelled: ApprovedInvoicePageState;
  credited: ApprovedInvoicePageState;
  hidden: ApprovedInvoicePageState | null;
  hiddenPreference: Pick<ReturnType<typeof useInvoiceListPreferences>, 'status' | 'reload'>;
  visibility: InvoiceListVisibility;
  paid: ApprovedInvoicePageState;
  sent: ApprovedInvoicePageState;
  refreshApprovedInvoices(): Promise<void>;
}

export async function loadFiscalYearStartMonth(
  client: Pick<ApprovedInvoiceListClient, 'getInvoiceNumberingSettings' | 'getInvoiceNumberingSeriesOverview'>,
): Promise<number> {
  const settings = await client.getInvoiceNumberingSettings();
  if (!settings.hasUsedNumbering) {
    return settings.fiscalYearStartMonth;
  }
  // The editable settings endpoint always refers to the original default series.
  const overview = await client.getInvoiceNumberingSeriesOverview();
  return overview.activeSeries.fiscalYearStartMonth;
}

export function useApprovedInvoices(
  apiClient: ApprovedInvoiceListClient,
): ApprovedInvoiceListState {
  const [fiscalYearStartMonth, setFiscalYearStartMonth] = useState<
    number | null
  >(null);

  useEffect(() => {
    let isCurrent = true;

    void loadFiscalYearStartMonth(apiClient)
      .then((month) => {
        if (isCurrent) {
          setFiscalYearStartMonth(month);
        }
      })
      .catch(() => {
        if (isCurrent) {
          setFiscalYearStartMonth(null);
        }
      });

    return () => {
      isCurrent = false;
    };
  }, [apiClient]);

  const approved = useApprovedInvoicePage(
    apiClient,
    'approved',
    fiscalYearStartMonth,
  );
  const sent = useApprovedInvoicePage(
    apiClient,
    'sent',
    fiscalYearStartMonth,
    'uncredited',
    'unpaid',
  );
  const paid = useApprovedInvoicePage(
    apiClient,
    'sent',
    fiscalYearStartMonth,
    'uncredited',
    'paid',
  );
  const credited = useApprovedInvoicePage(
    apiClient,
    'sent',
    fiscalYearStartMonth,
    'credited',
    'all',
  );
  const cancelled = useApprovedInvoicePage(
    apiClient,
    'cancelled',
    fiscalYearStartMonth,
  );
  const hiddenPreference = useInvoiceListPreferences(apiClient);
  const hidden = useApprovedInvoicePage(
    apiClient,
    'sent',
    fiscalYearStartMonth,
    'all',
    'all',
    hiddenPreference.showHidden ? 'hidden' : 'disabled',
  );
  const refreshSent = useCallback(async () => {
    await Promise.all([sent.refresh(), paid.refresh(), credited.refresh(), hidden.refresh()]);
  }, [sent.refresh, paid.refresh, credited.refresh, hidden.refresh]);

  const visibility = useInvoiceListVisibility(apiClient, refreshSent);
  const refreshApprovedInvoices = useCallback(async (): Promise<void> => {
    await Promise.all([
      approved.refresh(),
      cancelled.refresh(),
      refreshSent(),
    ]);
  }, [
    approved.refresh,
    cancelled.refresh,
    refreshSent,
  ]);

  return {
    approved,
    cancelled,
    credited,
    hidden: hiddenPreference.showHidden ? hidden : null,
    hiddenPreference,
    visibility,
    paid,
    sent,
    refreshApprovedInvoices,
  };
}
