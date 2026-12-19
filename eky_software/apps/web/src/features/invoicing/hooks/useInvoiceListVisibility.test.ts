import type { SentInvoiceGroup } from '@eky/api-client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useInvoiceListVisibility, type InvoiceVisibilityChange } from './useInvoiceListVisibility.js';

// Keep hook state and refs through the request and its confirmation render.
const observed = vi.hoisted(() => ({
  state: null as InvoiceVisibilityChange | null,
  refs: [] as { current: unknown }[],
  index: 0,
  mounted: false,
  cleanup: () => {},
}));
vi.mock('react', () => ({
  useState: () => [observed.state, (value: InvoiceVisibilityChange | null) => { observed.state = value; }],
  useRef: (initial: unknown) => observed.refs[observed.index++] ??= { current: initial },
  useLayoutEffect: (setup: () => (() => void) | undefined) => {
    if (!observed.mounted) observed.cleanup = setup() ?? observed.cleanup;
  },
}));
afterEach(() => {
  observed.cleanup();
  observed.mounted = false;
  observed.index = 0;
  observed.refs.length = 0;
  observed.state = null;
});

function openConfirmation(hidden: boolean) {
  const group = {
    rootInvoice: { id: 'root', invoiceNumber: '00042' },
    creditInvoices: [{ id: 'child', invoiceNumber: '00043' }],
  } as SentInvoiceGroup;
  const client = { setInvoiceListVisibility: vi.fn().mockResolvedValue({ hidden }) };
  const refresh = vi.fn(async () => {});
  const initial = useInvoiceListVisibility(client, refresh);
  initial.request(group, hidden);
  observed.mounted = true;
  observed.index = 0;
  return { client, refresh, ...useInvoiceListVisibility(client, refresh) };
}

describe('invoice list visibility', () => {
  it.each([true, false])('confirms hidden=%s only once with the exact root number', async (hidden) => {
    const { client, confirm, refresh } = openConfirmation(hidden);
    for (const invalid of ['', '42', '00042 ', '00043']) {
      await confirm(invalid);
    }
    expect(client.setInvoiceListVisibility).not.toHaveBeenCalled();
    await Promise.all([confirm('00042'), confirm('00042')]);
    expect(client.setInvoiceListVisibility).toHaveBeenCalledExactlyOnceWith('root', {
      hidden, confirmationInvoiceNumber: '00042',
    });
    expect(refresh).toHaveBeenCalledOnce();
    expect(observed.state?.status).toBe('saved');
  });

  it('invalidates an old confirmation on cancellation', async () => {
    const { client, close, confirm } = openConfirmation(true);
    close();
    await confirm('00042');
    expect(client.setInvoiceListVisibility).not.toHaveBeenCalled();
  });

  it('refreshes after an uncertain result without exposing exception details', async () => {
    const { client, confirm, refresh } = openConfirmation(true);
    client.setInvoiceListVisibility.mockRejectedValue(new Error('private'));
    await confirm('00042');
    expect(observed.state?.status).toBe('failed');
    expect(JSON.stringify(observed.state)).not.toContain('private');
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('does not refresh or report a stale completion after unmount', async () => {
    const { confirm, refresh } = openConfirmation(false);
    const pending = confirm('00042');
    observed.cleanup();
    await pending;
    expect(observed.state?.status).toBe('saving');
    expect(refresh).not.toHaveBeenCalled();
  });
});
