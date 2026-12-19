import { afterEach, describe, expect, it, vi } from 'vitest';

import { useInvoiceListPreferences } from './useInvoiceListPreferences.js';

const observed = vi.hoisted(() => ({ write: vi.fn(), cleanup: () => {} }));
vi.mock('react', () => ({
  useState: (initial: unknown) => [initial, observed.write],
  useRef: (initial: unknown) => ({ current: initial }),
  useCallback: (callback: unknown) => callback,
  useLayoutEffect: (setup: () => () => void) => { observed.cleanup = setup(); },
}));
afterEach(() => {
  observed.cleanup();
  observed.write.mockClear();
});

describe('company invoice list preference', () => {
  it('starts off and only sends one explicit change while the save is pending', async () => {
    const client = {
      getInvoiceListPreferences: vi.fn().mockResolvedValue({ showHiddenSentInvoices: false }),
      updateInvoiceListPreferences: vi.fn().mockResolvedValue({ showHiddenSentInvoices: true }),
    };
    const state = useInvoiceListPreferences(client);
    expect(state.showHidden).toBe(false);
    await Promise.resolve();
    expect(observed.write).toHaveBeenLastCalledWith({ client, status: 'ready', showHidden: false });
    expect(client.updateInvoiceListPreferences).not.toHaveBeenCalled();
    state.save(true);
    state.save(false);
    await Promise.resolve();
    expect(client.updateInvoiceListPreferences).toHaveBeenCalledExactlyOnceWith({ showHiddenSentInvoices: true });
    expect(observed.write).toHaveBeenLastCalledWith({ client, status: 'saved', showHidden: true });
  });

  it('ignores a stale read even when the previous company enabled hidden invoices', async () => {
    const client = {
      getInvoiceListPreferences: vi.fn().mockResolvedValue({ showHiddenSentInvoices: true }),
      updateInvoiceListPreferences: vi.fn(),
    };
    const state = useInvoiceListPreferences(client);
    observed.cleanup();
    observed.write.mockClear();
    await Promise.resolve();
    state.save(false);
    expect(client.updateInvoiceListPreferences).not.toHaveBeenCalled();
    expect(observed.write).not.toHaveBeenCalled();
  });

  it('requires a new read after an uncertain save', async () => {
    const client = {
      getInvoiceListPreferences: vi.fn().mockResolvedValue({ showHiddenSentInvoices: true }),
      updateInvoiceListPreferences: vi.fn().mockRejectedValue(new Error('private')),
    };
    const state = useInvoiceListPreferences(client);
    await Promise.resolve();
    state.save(false);
    await Promise.resolve();
    expect(observed.write).toHaveBeenLastCalledWith({ client, status: 'saveFailed', showHidden: false });
    state.reload();
    await Promise.resolve();
    expect(observed.write).toHaveBeenLastCalledWith({ client, status: 'ready', showHidden: true });
  });
});
