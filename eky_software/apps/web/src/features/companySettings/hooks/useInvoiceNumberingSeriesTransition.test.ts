import { EkyApiError, type InvoiceNumberingSeriesActivationPreviewView } from '@eky/api-client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  toSafeSeriesErrorMessage,
  useInvoiceNumberingSeriesTransition,
} from './useInvoiceNumberingSeriesTransition.js';
import { uiText } from '../../../i18n/fi.js';

const writes = vi.hoisted(() => vi.fn());
vi.mock('react', () => ({
  useCallback: (callback: unknown) => callback,
  useEffect: vi.fn(),
  useRef: (initial: unknown) => ({ current: initial }),
  useState: (initial: unknown) => [initial, writes],
}));
afterEach(() => { writes.mockClear(); });

describe('invoice numbering preview', () => {
  it.each(['resolve', 'reject'])('ignores a late %s after the year changes', async (outcome) => {
    let resolve!: (value: InvoiceNumberingSeriesActivationPreviewView) => void;
    let reject!: (error: Error) => void;
    const old = new Promise<InvoiceNumberingSeriesActivationPreviewView>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    const result: InvoiceNumberingSeriesActivationPreviewView = {
      capacity: 'available',
      maximumSequenceNumber: 9999,
      minimumFirstSequenceNumber: 100,
      previewDate: '2026-12-01',
      previewInvoiceNumber: '20270100',
    };
    const state = useInvoiceNumberingSeriesTransition({
      activateInvoiceNumberingSeries: vi.fn(),
      getInvoiceNumberingSeriesOverview: vi.fn(),
      previewInvoiceNumberingSeriesActivation: vi.fn()
        .mockReturnValueOnce(old)
        .mockResolvedValueOnce(result),
    });
    const query = {
      mode: 'fiscalYearSequence' as const,
      fiscalYearStartMonth: 12,
      previewDate: result.previewDate,
      sequencePadding: 4,
    };

    const pending = state.preview({ ...query, fiscalYearLabel: 'start' });
    state.invalidatePreview();
    expect(await state.preview({ ...query, fiscalYearLabel: 'end' })).toBe(result);
    expect(writes).toHaveBeenCalledWith(result);
    writes.mockClear();
    if (outcome === 'resolve') {
      resolve({ ...result, previewInvoiceNumber: '20260100' });
    } else {
      reject(new Error('stale preview'));
    }

    expect(await pending).toBeNull();
    expect(writes).not.toHaveBeenCalled();
  });
});

describe('toSafeSeriesErrorMessage', () => {
  it('maps conflicts without exposing backend response bodies', () => {
    const message = toSafeSeriesErrorMessage(
      new EkyApiError('SQLITE_CONSTRAINT_SECRET', {
        responseBody: { stack: 'sensitive stack' },
        status: 409,
      }),
      'activate',
    );

    expect(message).toBe(
      uiText.companySettings.invoiceNumberingSeriesConflictError,
    );
    expect(message).not.toContain('SQLITE');
    expect(message).not.toContain('stack');
  });

  it('uses operation-specific safe fallbacks for unknown failures', () => {
    expect(toSafeSeriesErrorMessage(new Error('secret'), 'preview')).toBe(
      uiText.companySettings.invoiceNumberingSeriesPreviewError,
    );
    expect(toSafeSeriesErrorMessage(new Error('secret'), 'activate')).toBe(
      uiText.companySettings.invoiceNumberingSeriesActivationError,
    );
  });
});
