import type { EkyApiClient, SentInvoiceGroup } from '@eky/api-client';
import { useLayoutEffect, useRef, useState } from 'react';

type VisibilityClient = Pick<EkyApiClient, 'setInvoiceListVisibility'>;

export interface InvoiceVisibilityChange {
  group: SentInvoiceGroup;
  hidden: boolean;
  status: 'confirming' | 'saving' | 'saved' | 'failed';
}

export interface InvoiceListVisibility {
  change: InvoiceVisibilityChange | null;
  request(group: SentInvoiceGroup, hidden: boolean): void;
  confirm(confirmationInvoiceNumber: string): Promise<void>;
  close(): void;
}

export function useInvoiceListVisibility(
  client: VisibilityClient,
  refresh: () => Promise<void>,
): InvoiceListVisibility {
  const [change, setChange] = useState<InvoiceVisibilityChange | null>(null);
  const active = useRef<InvoiceVisibilityChange | null>(null);
  const currentRefresh = useRef(refresh);
  const owner = useRef<VisibilityClient | null>(null);

  function replace(next: InvoiceVisibilityChange | null): void {
    active.current = next;
    setChange(next);
  }

  useLayoutEffect(() => {
    currentRefresh.current = refresh;
  }, [refresh]);

  useLayoutEffect(() => {
    owner.current = client;
    replace(null);
    return () => {
      owner.current = null;
      active.current = null;
    };
  }, [client]);

  return {
    change,
    request(group, hidden) {
      if (owner.current === client && active.current === null) {
        replace({ group, hidden, status: 'confirming' });
      }
    },
    close() {
      if (change === active.current && change?.status !== 'saving') {
        replace(null);
      }
    },
    async confirm(confirmationInvoiceNumber) {
      if (
        change !== active.current ||
        change?.status !== 'confirming' ||
        confirmationInvoiceNumber === '' ||
        confirmationInvoiceNumber !== change.group.rootInvoice.invoiceNumber
      ) {
        return;
      }
      const { group, hidden } = change;
      const attempt: InvoiceVisibilityChange = { group, hidden, status: 'saving' };
      replace(attempt);
      let saved = false;
      try {
        const result = await client.setInvoiceListVisibility(group.rootInvoice.id, {
          hidden,
          confirmationInvoiceNumber,
        });
        saved = result.hidden === hidden;
      } catch {
        // The server might have committed. Refresh before allowing a new attempt.
      }
      if (active.current === attempt) {
        replace({ group, hidden, status: saved ? 'saved' : 'failed' });
        await currentRefresh.current();
      }
    },
  };
}
