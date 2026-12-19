import { describe, expect, it } from 'vitest';

import type { InvoiceDraft } from '../domain/invoiceDraft.js';
import type {
  StoredInvoicePaymentSettings,
} from '../domain/invoicePaymentSettings.js';
import { InvoiceDraftValidationError } from '../domain/invoiceDraftValidationError.js';
import type { CustomerAccessReader } from '../ports/customerAccessReader.js';
import type { InvoiceDraftRepository } from '../ports/invoiceDraftRepository.js';
import type { InvoicePaymentSettingsRepository } from '../ports/invoicePaymentSettingsRepository.js';
import {
  saveInvoiceDraft,
  type SaveInvoiceDraftDependencies,
  type SaveInvoiceDraftInput,
} from './saveInvoiceDraft.js';

class FakeInvoiceDraftRepository implements InvoiceDraftRepository {
  savedDraft: InvoiceDraft | undefined;

  async deleteDraft(): Promise<boolean> {
    return false;
  }

  async saveDraft(draft: InvoiceDraft): Promise<InvoiceDraft> {
    this.savedDraft = draft;
    return draft;
  }

  async updateDraft(draft: InvoiceDraft): Promise<InvoiceDraft> {
    this.savedDraft = draft;
    return draft;
  }

  async getDraftById(): Promise<InvoiceDraft | undefined> {
    return undefined;
  }

  async listDraftSummaries() {
    return [];
  }
}

class FakeCustomerAccessReader implements CustomerAccessReader {
  calls: Array<{ customerId: string; companyId: string }> = [];
  private readonly deniedCustomerIds = new Set<string>();

  constructor(private readonly customerBelongsToCompany = true) {}

  denyCustomer(customerId: string): void {
    this.deniedCustomerIds.add(customerId);
  }

  async belongsToCompany(
    customerId: string,
    companyId: string,
  ): Promise<boolean> {
    this.calls.push({ customerId, companyId });
    return (
      this.customerBelongsToCompany &&
      !this.deniedCustomerIds.has(customerId)
    );
  }
}

class FakeInvoicePaymentSettingsRepository
  implements InvoicePaymentSettingsRepository
{
  getCalls: string[] = [];

  constructor(
    private readonly settings?: StoredInvoicePaymentSettings,
  ) {}

  async getSettings(
    companyId: string,
  ): Promise<StoredInvoicePaymentSettings | undefined> {
    this.getCalls.push(companyId);
    return this.settings;
  }

  async saveSettings(
    settings: StoredInvoicePaymentSettings,
  ): Promise<StoredInvoicePaymentSettings> {
    return settings;
  }
}

function createDependencies(
  customerBelongsToCompany = true,
  invoicePaymentSettings?: StoredInvoicePaymentSettings,
): SaveInvoiceDraftDependencies & {
  customerAccessReader: FakeCustomerAccessReader;
  invoiceDraftRepository: FakeInvoiceDraftRepository;
  invoicePaymentSettingsRepository: FakeInvoicePaymentSettingsRepository;
} {
  return {
    customerAccessReader: new FakeCustomerAccessReader(
      customerBelongsToCompany,
    ),
    invoiceCustomerTaxProfileReader: {
      async getTaxProfile() {
        return {
          customerType: 'company',
          businessId: '1234567-8',
        };
      },
    },
    invoiceDraftRepository: new FakeInvoiceDraftRepository(),
    invoicePaymentSettingsRepository:
      new FakeInvoicePaymentSettingsRepository(invoicePaymentSettings),
  };
}

function createInput(
  overrides: Partial<SaveInvoiceDraftInput> = {},
): SaveInvoiceDraftInput {
  return {
    companyId: 'dev-company',
    customerId: 'customer-1',
    billingRecipientCustomerId: 'billing-customer-1',
    invoiceDate: '2026-06-13',
    priceInputMode: 'net',
    subject: ' Test invoice ',
    deliveryAddressText: ' Työkohde 1 ',
    lines: [
      {
        code: ' WORK ',
        description: ' Installation work ',
        quantityHundredths: 150,
        unit: 'h',
        unitPriceCents: 10_000,
        vatRateBasisPoints: 2550,
        discount: { type: 'percentage', basisPoints: 500 },
      },
      {
        description: ' Travel ',
        quantityHundredths: 100,
        unit: 'km',
        unitPriceCents: 1000,
        vatRateBasisPoints: 1350,
        discount: { type: 'none' },
      },
    ],
    ...overrides,
  };
}

describe('saveInvoiceDraft', () => {
  it('calculates and saves a draft through the repository port', async () => {
    const dependencies = createDependencies();

    const draft = await saveInvoiceDraft(createInput(), dependencies);

    expect(dependencies.customerAccessReader.calls).toEqual([
      {
        customerId: 'customer-1',
        companyId: 'dev-company',
      },
      {
        customerId: 'billing-customer-1',
        companyId: 'dev-company',
      },
    ]);
    expect(dependencies.invoiceDraftRepository.savedDraft).toBe(draft);
    expect(draft).toMatchObject({
      companyId: 'dev-company',
      customerId: 'customer-1',
      billingRecipientCustomerId: 'billing-customer-1',
      status: 'draft',
      invoiceDate: '2026-06-13',
      dueDate: '2026-06-27',
      paymentTermDays: 14,
      reminderPeriodDays: 8,
      latePaymentInterestBasisPoints: 0,
      priceInputMode: 'net',
      subject: 'Test invoice',
      deliveryAddressText: 'Työkohde 1',
    });
    expect(draft.id).toEqual(expect.any(String));
    expect(draft.lines.map((line) => line.position)).toEqual([1, 2]);
    expect(draft.lines.map((line) => line.description)).toEqual([
      'Installation work',
      'Travel',
    ]);
    expect(draft.lines[0]).toMatchObject({
      code: 'WORK',
      baseCents: 15_000,
      discountCents: 750,
      netCents: 14_250,
      vatCents: 3634,
      grossCents: 17_884,
    });
    expect(draft.totals).toEqual({
      netTotalCents: 15_250,
      vatTotalCents: 3769,
      grossTotalCents: 19_019,
      vatBreakdown: [
        {
          vatRateBasisPoints: 1350,
          netCents: 1000,
          vatCents: 135,
          grossCents: 1135,
        },
        {
          vatRateBasisPoints: 2550,
          netCents: 14_250,
          vatCents: 3634,
          grossCents: 17_884,
        },
      ],
    });
    expect(draft.createdAt).toBe(draft.updatedAt);
  });

  it('saves an eligible reverse charge draft without VAT values', async () => {
    const dependencies = createDependencies();
    const taxProfileCalls: Array<{
      customerId: string;
      companyId: string;
    }> = [];
    dependencies.invoiceCustomerTaxProfileReader = {
      async getTaxProfile(customerId, companyId) {
        taxProfileCalls.push({ customerId, companyId });
        return { customerType: 'company', businessId: '1234567-8' };
      },
    };

    const draft = await saveInvoiceDraft(
      createInput({
        taxTreatment: 'reverseChargeConstruction',
        performancePeriod: {
          type: 'dateRange',
          startDate: '2026-06-01',
          endDate: '2026-06-13',
        },
        lines: [
          {
            description: 'Construction service',
            quantityHundredths: 100,
            unit: 'h',
            unitPriceCents: 10_000,
            discount: { type: 'none' },
          },
        ],
      }),
      dependencies,
    );

    expect(taxProfileCalls).toEqual([
      { customerId: 'customer-1', companyId: 'dev-company' },
    ]);
    expect(draft).toMatchObject({
      priceInputMode: 'net',
      taxTreatment: 'reverseChargeConstruction',
      performancePeriod: {
        type: 'dateRange',
        startDate: '2026-06-01',
        endDate: '2026-06-13',
      },
      totals: {
        netTotalCents: 10_000,
        vatTotalCents: 0,
        grossTotalCents: 10_000,
        vatBreakdown: [],
      },
    });
    expect(draft.lines[0]).toMatchObject({
      vatRateBasisPoints: null,
      netCents: 10_000,
      vatCents: 0,
      grossCents: 10_000,
    });
  });

  it('does not read the customer tax profile for normal VAT drafts', async () => {
    const dependencies = createDependencies();
    dependencies.invoiceCustomerTaxProfileReader = {
      async getTaxProfile() {
        throw new Error('Normal VAT must not read the tax profile.');
      },
    };

    await expect(
      saveInvoiceDraft(createInput(), dependencies),
    ).resolves.toBeDefined();
  });

  it.each([
    {
      name: 'a private customer',
      profile: { customerType: 'privatePerson', businessId: '' },
      message: 'Reverse charge cannot be used for a private customer.',
    },
    {
      name: 'a customer without a business id',
      profile: { customerType: 'company', businessId: '   ' },
      message: 'Reverse charge requires the invoice customer business id.',
    },
  ])('rejects reverse charge for $name', async ({ profile, message }) => {
    const dependencies = createDependencies();
    dependencies.invoiceCustomerTaxProfileReader = {
      async getTaxProfile() {
        return profile;
      },
    };

    await expect(
      saveInvoiceDraft(
        createInput({
          taxTreatment: 'reverseChargeConstruction',
          lines: [
            {
              description: 'Construction service',
              quantityHundredths: 100,
              unit: 'h',
              unitPriceCents: 10_000,
              discount: { type: 'none' },
            },
          ],
        }),
        dependencies,
      ),
    ).rejects.toThrow(message);
    expect(dependencies.invoiceDraftRepository.savedDraft).toBeUndefined();
  });

  it('rejects gross input and VAT placeholders on reverse charge drafts', async () => {
    const dependencies = createDependencies();
    const reverseLine = {
      description: 'Construction service',
      quantityHundredths: 100,
      unit: 'h',
      unitPriceCents: 10_000,
      discount: { type: 'none' as const },
    };

    await expect(
      saveInvoiceDraft(
        createInput({
          priceInputMode: 'gross',
          taxTreatment: 'reverseChargeConstruction',
          lines: [reverseLine],
        }),
        dependencies,
      ),
    ).rejects.toThrow('Reverse charge invoices must use net price input.');
    await expect(
      saveInvoiceDraft(
        createInput({
          taxTreatment: 'reverseChargeConstruction',
          lines: [{ ...reverseLine, vatRateBasisPoints: 0 }],
        }),
        dependencies,
      ),
    ).rejects.toThrow(
      'Reverse charge invoice lines cannot contain a VAT rate.',
    );
    expect(dependencies.invoiceDraftRepository.savedDraft).toBeUndefined();
  });

  it('rejects a zero VAT rate on a new normal VAT draft', async () => {
    const dependencies = createDependencies();

    await expect(
      saveInvoiceDraft(
        createInput({
          lines: [
            {
              description: 'Invalid normal VAT line',
              quantityHundredths: 100,
              unit: 'h',
              unitPriceCents: 10_000,
              vatRateBasisPoints: 0,
              discount: { type: 'none' },
            },
          ],
        }),
        dependencies,
      ),
    ).rejects.toThrow(
      'Normal VAT invoice lines require a positive VAT rate.',
    );
    expect(dependencies.invoiceDraftRepository.savedDraft).toBeUndefined();
  });

  it('keeps a manually provided due date', async () => {
    const draft = await saveInvoiceDraft(
      createInput({
        dueDate: '2026-07-15',
        paymentTermDays: 30,
      }),
      createDependencies(),
    );

    expect(draft.dueDate).toBe('2026-07-15');
    expect(draft.paymentTermDays).toBe(30);
  });

  it('accepts package and short custom invoice units', async () => {
    const draft = await saveInvoiceDraft(
      createInput({
        lines: [
          {
            description: 'Package work',
            quantityHundredths: 100,
            unit: 'pak',
            unitPriceCents: 10_000,
            vatRateBasisPoints: 2550,
            discount: { type: 'none' },
          },
          {
            description: 'Custom unit',
            quantityHundredths: 100,
            unit: 'ltk',
            unitPriceCents: 1000,
            vatRateBasisPoints: 2550,
            discount: { type: 'none' },
          },
        ],
      }),
      createDependencies(),
    );

    expect(draft.lines.map((line) => line.unit)).toEqual(['pak', 'ltk']);
  });

  it('rejects excessive manual and legacy defaults until explicitly corrected', async () => {
    const dependencies = createDependencies(true, {
      companyId: 'dev-company',
      createdAt: '2026-06-13T10:00:00.000Z',
      defaultLatePaymentInterestBasisPoints: 100_000,
      defaultReminderPeriodDays: 8,
      updatedAt: '2026-06-13T10:00:00.000Z',
    });

    await expect(saveInvoiceDraft(createInput(), dependencies))
      .rejects.toBeInstanceOf(InvoiceDraftValidationError);
    await expect(
      saveInvoiceDraft(createInput({ latePaymentInterestBasisPoints: 10_001 }), dependencies),
    ).rejects.toBeInstanceOf(InvoiceDraftValidationError);
    expect(dependencies.invoiceDraftRepository.savedDraft).toBeUndefined();
    await expect(
      saveInvoiceDraft(createInput({ latePaymentInterestBasisPoints: 10_000 }), dependencies),
    ).resolves.toMatchObject({ latePaymentInterestBasisPoints: 10_000 });
  });

  it('uses invoice payment settings as the late payment interest default', async () => {
    const draft = await saveInvoiceDraft(
      createInput(),
      createDependencies(true, {
        companyId: 'dev-company',
        createdAt: '2026-06-13T10:00:00.000Z',
        defaultLatePaymentInterestBasisPoints: 950,
        defaultReminderPeriodDays: 8,
        updatedAt: '2026-06-13T10:00:00.000Z',
      }),
    );

    expect(draft.latePaymentInterestBasisPoints).toBe(950);
  });

  it('uses invoice payment settings as the reminder period default', async () => {
    const draft = await saveInvoiceDraft(
      createInput(),
      createDependencies(true, {
        companyId: 'dev-company',
        createdAt: '2026-06-13T10:00:00.000Z',
        defaultLatePaymentInterestBasisPoints: 950,
        defaultReminderPeriodDays: 8,
        updatedAt: '2026-06-13T10:00:00.000Z',
      }),
    );

    expect(draft.reminderPeriodDays).toBe(8);
  });

  it('keeps a manually provided reminder period', async () => {
    const draft = await saveInvoiceDraft(
      createInput({ reminderPeriodDays: 12 }),
      createDependencies(true, {
        companyId: 'dev-company',
        createdAt: '2026-06-13T10:00:00.000Z',
        defaultLatePaymentInterestBasisPoints: 950,
        defaultReminderPeriodDays: 8,
        updatedAt: '2026-06-13T10:00:00.000Z',
      }),
    );

    expect(draft.reminderPeriodDays).toBe(12);
  });

  it('rejects an unavailable billing recipient before saving', async () => {
    const dependencies = createDependencies();
    dependencies.customerAccessReader.denyCustomer('billing-customer-1');

    await expect(
      saveInvoiceDraft(createInput(), dependencies),
    ).rejects.toThrow('Billing recipient is not available for invoicing.');
    expect(dependencies.customerAccessReader.calls).toEqual([
      {
        customerId: 'customer-1',
        companyId: 'dev-company',
      },
      {
        customerId: 'billing-customer-1',
        companyId: 'dev-company',
      },
    ]);
    expect(dependencies.invoiceDraftRepository.savedDraft).toBeUndefined();
  });

  it('keeps a manually provided late payment interest', async () => {
    const dependencies = createDependencies(true, {
      companyId: 'dev-company',
      createdAt: '2026-06-13T10:00:00.000Z',
      defaultLatePaymentInterestBasisPoints: 950,
      defaultReminderPeriodDays: 8,
      updatedAt: '2026-06-13T10:00:00.000Z',
    });

    const draft = await saveInvoiceDraft(
      createInput({
        latePaymentInterestBasisPoints: 1200,
        reminderPeriodDays: 8,
      }),
      dependencies,
    );

    expect(draft.latePaymentInterestBasisPoints).toBe(1200);
    expect(
      dependencies.invoicePaymentSettingsRepository.getCalls,
    ).toEqual([]);
  });

  it('rejects drafts without lines before calling the repository', async () => {
    const dependencies = createDependencies();

    await expect(
      saveInvoiceDraft(createInput({ lines: [] }), dependencies),
    ).rejects.toBeInstanceOf(InvoiceDraftValidationError);
    expect(dependencies.invoiceDraftRepository.savedDraft).toBeUndefined();
  });

  it('rejects invalid invoice units before calling the repository', async () => {
    const dependencies = createDependencies();
    const input = createInput({
      lines: [
        {
          description: 'Invalid unit',
          quantityHundredths: 100,
          unit: 'bad unit',
          unitPriceCents: 1000,
          vatRateBasisPoints: 2550,
          discount: { type: 'none' },
        },
      ],
    });

    await expect(
      saveInvoiceDraft(input, dependencies),
    ).rejects.toBeInstanceOf(InvoiceDraftValidationError);
    expect(dependencies.invoiceDraftRepository.savedDraft).toBeUndefined();
  });

  it('does not save a draft when the customer is outside the company', async () => {
    const dependencies = createDependencies(false);

    await expect(
      saveInvoiceDraft(createInput(), dependencies),
    ).rejects.toThrow('Customer is not available for invoicing.');

    expect(dependencies.customerAccessReader.calls).toEqual([
      {
        customerId: 'customer-1',
        companyId: 'dev-company',
      },
    ]);
    expect(dependencies.invoiceDraftRepository.savedDraft).toBeUndefined();
  });

  it('uses the same generic error when customer access is denied', async () => {
    const dependencies = createDependencies(false);

    try {
      await saveInvoiceDraft(createInput(), dependencies);
      throw new Error('Expected customer access validation to fail.');
    } catch (error) {
      expect(error).toBeInstanceOf(InvoiceDraftValidationError);
      expect(error).toMatchObject({
        message: 'Customer is not available for invoicing.',
      });
      expect(error).not.toMatchObject({
        message: expect.stringMatching(/other company|not found/i),
      });
    }
  });
});
