import type { EkyApiClient } from '@eky/api-client';
import { useCallback, useLayoutEffect, useRef, useState } from 'react';

type PreferenceClient = Pick<
  EkyApiClient,
  'getInvoiceListPreferences' | 'updateInvoiceListPreferences'
>;

interface PreferenceState {
  showHidden: boolean;
  status: 'loading' | 'ready' | 'saving' | 'saved' | 'loadFailed' | 'saveFailed';
}

const initialState: PreferenceState = { showHidden: false, status: 'loading' };

export function useInvoiceListPreferences(client: PreferenceClient) {
  const [state, setState] = useState({ ...initialState, client });
  const owner = useRef<PreferenceClient | null>(null);
  const pending = useRef<object | null>(null);

  const request = useCallback(async (next?: boolean) => {
    if (owner.current !== client || pending.current !== null) {
      return;
    }

    const attempt = {};
    pending.current = attempt;
    setState(next === undefined ? { ...initialState, client } : { client, showHidden: next, status: 'saving' });
    try {
      const { showHiddenSentInvoices } = next === undefined
        ? await client.getInvoiceListPreferences()
        : await client.updateInvoiceListPreferences({ showHiddenSentInvoices: next });
      if (pending.current === attempt) {
        setState({
          client,
          showHidden: showHiddenSentInvoices,
          status: next === undefined ? 'ready' : 'saved',
        });
      }
    } catch {
      if (pending.current === attempt) {
        // A failed write can have committed. Require a fresh read before another change.
        setState({ client, showHidden: false, status: next === undefined ? 'loadFailed' : 'saveFailed' });
      }
    } finally {
      if (pending.current === attempt) {
        pending.current = null;
      }
    }
  }, [client]);

  useLayoutEffect(() => {
    owner.current = client;
    void request();
    return () => {
      owner.current = null;
      pending.current = null;
    };
  }, [client, request]);

  const current = state.client === client ? state : initialState;
  return {
    status: current.status,
    showHidden: current.showHidden,
    reload: () => void request(),
    save: (showHidden: boolean) => void request(showHidden),
  };
}
