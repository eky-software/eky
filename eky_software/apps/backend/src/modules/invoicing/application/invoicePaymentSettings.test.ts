import { createActorContext } from '@eky/auth';
import { AuthorizationError } from '@eky/permissions';
import { describe, expect, it } from 'vitest';

import type {
  StoredInvoicePaymentSettings,
} from '../domain/invoicePaymentSettings.js';
import { InvoicePaymentSettingsError } from '../domain/invoicePaymentSettingsError.js';
import type { InvoiceSettingsAuditEvent } from '../domain/invoiceSettingsAuditEvent.js';
import type {
  InvoicePaymentSettingsRepository,
} from '../ports/invoicePaymentSettingsRepository.js';
import { getInvoicePaymentSettings } from './getInvoicePaymentSettings.js';
import {
  updateInvoicePaymentSettings,
  type UpdateInvoicePaymentSettingsInput,
} from './updateInvoicePaymentSettings.js';

class FakeInvoicePaymentSettingsRepository
  implements InvoicePaymentSettingsRepository
{
  savedSettings: StoredInvoicePaymentSettings[] = [];
  savedAuditEvents: InvoiceSettingsAuditEvent[] = [];
  private readonly settingsByCompanyId = new Map<string, StoredInvoicePaymentSettings>();

  constructor(settings: StoredInvoicePaymentSettings[] = []) {
    for (const item of settings) {
      this.settingsByCompanyId.set(item.companyId, item);
    }
  }

  async getSettings(
    companyId: string,
  ): Promise<StoredInvoicePaymentSettings | undefined> {
    return this.settingsByCompanyId.get(companyId);
  }

  async saveSettings(
    settings: StoredInvoicePaymentSettings,
    auditEvent: InvoiceSettingsAuditEvent,
  ): Promise<StoredInvoicePaymentSettings> {
    const currentSettings = await this.getSettings(settings.companyId);
    const savedSettings = {
      ...settings,
      createdAt: currentSettings?.createdAt ?? settings.createdAt,
    };

    this.savedSettings.push(savedSettings);
    this.savedAuditEvents.push(auditEvent);
    this.settingsByCompanyId.set(savedSettings.companyId, savedSettings);

    return savedSettings;
  }
}

function createSettings(
  overrides: Partial<StoredInvoicePaymentSettings> = {},
): StoredInvoicePaymentSettings {
  return {
    companyId: 'dev-company',
    defaultLatePaymentInterestBasisPoints: 950,
    defaultReminderPeriodDays: 8,
    createdAt: '2026-06-30T10:00:00.000Z',
    updatedAt: '2026-06-30T10:00:00.000Z',
    ...overrides,
  };
}

function createUpdateInput(
  overrides: Partial<UpdateInvoicePaymentSettingsInput> = {},
): UpdateInvoicePaymentSettingsInput {
  return {
    actorContext: createActorContextForCompany('dev-company'),
    defaultLatePaymentInterestBasisPoints: 950,
    defaultReminderPeriodDays: 8,
    now: '2026-06-30T11:00:00.000Z',
    ...overrides,
  };
}

describe('invoice payment settings application services', () => {
  it('reads a historical rate unchanged and allows an explicit correction', async () => {
    const repository = new FakeInvoicePaymentSettingsRepository([
      createSettings({ defaultLatePaymentInterestBasisPoints: 100_000 }),
    ]);

    await expect(
      getInvoicePaymentSettings({ companyId: 'dev-company' }, repository),
    ).resolves.toMatchObject({ defaultLatePaymentInterestBasisPoints: 100_000 });
    await expect(
      updateInvoicePaymentSettings(
        createUpdateInput({ defaultLatePaymentInterestBasisPoints: 10_001 }),
        repository,
      ),
    ).rejects.toBeInstanceOf(InvoicePaymentSettingsError);
    expect(repository.savedSettings).toEqual([]);
    expect(repository.savedAuditEvents).toEqual([]);

    await expect(
      updateInvoicePaymentSettings(
        createUpdateInput({ defaultLatePaymentInterestBasisPoints: 10_000 }),
        repository,
      ),
    ).resolves.toMatchObject({ defaultLatePaymentInterestBasisPoints: 10_000 });
    expect(repository.savedAuditEvents).toHaveLength(1);
  });

  it('still rejects persisted values outside the historical range', async () => {
    const repository = new FakeInvoicePaymentSettingsRepository([
      createSettings({ defaultLatePaymentInterestBasisPoints: 100_001 }),
    ]);
    await expect(
      getInvoicePaymentSettings({ companyId: 'dev-company' }, repository),
    ).rejects.toBeInstanceOf(InvoicePaymentSettingsError);
  });

  it('returns saved payment settings', async () => {
    const repository = new FakeInvoicePaymentSettingsRepository([
      createSettings({ defaultLatePaymentInterestBasisPoints: 1050 }),
    ]);

    await expect(
      getInvoicePaymentSettings({ companyId: 'dev-company' }, repository),
    ).resolves.toEqual({
      defaultLatePaymentInterestBasisPoints: 1050,
      defaultReminderPeriodDays: 8,
      isPersisted: true,
    });
  });

  it('returns default payment settings without writing when settings are missing', async () => {
    const repository = new FakeInvoicePaymentSettingsRepository();

    await expect(
      getInvoicePaymentSettings({ companyId: 'dev-company' }, repository),
    ).resolves.toEqual({
      defaultLatePaymentInterestBasisPoints: 0,
      defaultReminderPeriodDays: 8,
      isPersisted: false,
    });
    expect(repository.savedSettings).toEqual([]);
  });

  it('creates payment settings when none exist', async () => {
    const repository = new FakeInvoicePaymentSettingsRepository();

    await expect(
      updateInvoicePaymentSettings(createUpdateInput(), repository),
    ).resolves.toEqual({
      defaultLatePaymentInterestBasisPoints: 950,
      defaultReminderPeriodDays: 8,
      isPersisted: true,
    });
    expect(repository.savedSettings).toEqual([
      {
        companyId: 'dev-company',
        defaultLatePaymentInterestBasisPoints: 950,
        defaultReminderPeriodDays: 8,
        createdAt: '2026-06-30T11:00:00.000Z',
        updatedAt: '2026-06-30T11:00:00.000Z',
      },
    ]);
    expect(repository.savedAuditEvents[0]).toMatchObject({
      action: 'invoicePaymentSettings.updated',
      actorUserId: 'local-owner',
      companyId: 'dev-company',
      occurredAt: '2026-06-30T11:00:00.000Z',
      outcome: 'success',
    });
  });

  it('updates payment settings while preserving their createdAt timestamp', async () => {
    const repository = new FakeInvoicePaymentSettingsRepository([
      createSettings(),
    ]);

    await expect(
      updateInvoicePaymentSettings(
        createUpdateInput({ defaultLatePaymentInterestBasisPoints: 1050 }),
        repository,
      ),
    ).resolves.toEqual({
      defaultLatePaymentInterestBasisPoints: 1050,
      defaultReminderPeriodDays: 8,
      isPersisted: true,
    });
    expect(repository.savedSettings[0]).toEqual({
      companyId: 'dev-company',
      defaultLatePaymentInterestBasisPoints: 1050,
      defaultReminderPeriodDays: 8,
      createdAt: '2026-06-30T10:00:00.000Z',
      updatedAt: '2026-06-30T11:00:00.000Z',
    });
  });

  it('denies updates without invoice settings permission', async () => {
    const repository = new FakeInvoicePaymentSettingsRepository();

    await expect(
      updateInvoicePaymentSettings(
        createUpdateInput({
          actorContext: createActorContext({
            actorId: 'user-1',
            authenticationMode: 'local',
            companyId: 'dev-company',
            permissions: [],
          }),
        }),
        repository,
      ),
    ).rejects.toBeInstanceOf(AuthorizationError);
    expect(repository.savedSettings).toEqual([]);
  });

  it('rejects invalid payment settings', async () => {
    const repository = new FakeInvoicePaymentSettingsRepository();

    await expect(
      updateInvoicePaymentSettings(
        createUpdateInput({ defaultLatePaymentInterestBasisPoints: -1 }),
        repository,
      ),
    ).rejects.toThrow();
    expect(repository.savedSettings).toEqual([]);
  });
});

function createActorContextForCompany(companyId: string) {
  return createActorContext({
    actorId: 'local-owner',
    authenticationMode: 'local',
    companyId,
    permissions: ['manageInvoiceSettings'],
  });
}
