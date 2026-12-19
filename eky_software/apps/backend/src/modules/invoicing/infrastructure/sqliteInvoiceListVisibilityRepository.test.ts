import type { ActorContext } from '@eky/auth';
import { AuthorizationError } from '@eky/permissions';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { DatabaseConnection } from '../../../database/connection/createDatabaseConnection.js';
import {
  createInvoiceReadModelTestDatabase,
  createSentInvoiceGroupQuery,
  insertInvoiceClone,
  markInvoiceSent,
} from '../../../testFixtures/invoiceReadModelTestFixtures.js';
import {
  getInvoiceListPreferences,
  setInvoiceListPreferences,
  setInvoiceListVisibility,
} from '../application/invoiceListVisibility.js';
import { SqliteInvoiceActivityReader } from './sqliteInvoiceActivityReader.js';
import { SqliteInvoiceListVisibilityRepository } from './sqliteInvoiceListVisibilityRepository.js';
import { SqliteSentInvoiceGroupReader } from './sqliteSentInvoiceGroupReader.js';

const actorContext: ActorContext = {
  actorId: 'owner',
  companyId: 'dev-company',
  authenticationMode: 'local',
  permissions: ['manageInvoiceSettings', 'manageInvoiceCorrections'],
};
const change = {
  actorContext, hidden: true, invoiceId: 'invoice-1', confirmationInvoiceNumber: '20260001',
};

describe('reversible sent invoice visibility', () => {
  let db: DatabaseConnection;
  let repository: SqliteInvoiceListVisibilityRepository;

  beforeEach(async () => {
    db = await createInvoiceReadModelTestDatabase();
    repository = new SqliteInvoiceListVisibilityRepository(db);
  });

  afterEach(() => db.close());

  function addCredit(status: 'approved' | 'sent') {
    insertInvoiceClone(db, {
      id: 'credit-1', sourceDraftId: 'draft-2', invoiceKind: 'credit',
      creditedInvoiceId: 'invoice-1', invoiceNumber: '20260002', status,
      totalGrossCents: 5000, invoiceDate: '2026-06-15',
    });
  }

  it('moves a whole group once, restores it unchanged and records both events', async () => {
    markInvoiceSent(db, 'invoice-1');
    addCredit('sent');
    const reader = new SqliteSentInvoiceGroupReader(db);
    const list = (hidden = false) =>
      reader.listSentInvoiceGroups(createSentInvoiceGroupQuery({ hidden }));
    const before = await list();
    const invoices = () => db.prepare('SELECT * FROM invoices ORDER BY id').all();
    const original = invoices();
    await expect(setInvoiceListVisibility(change, repository)).resolves.toEqual({ hidden: true });
    await setInvoiceListVisibility(change, repository);
    expect(await list()).toEqual({ totalCount: 0, groups: [] });
    expect(await list(true)).toEqual(before);
    expect(invoices()).toEqual(original);
    const restore = { ...change, hidden: false };
    await expect(setInvoiceListVisibility({
      ...restore, confirmationInvoiceNumber: '20260002',
    }, repository)).rejects.toMatchObject({ code: 'conflict' });
    expect(await list(true)).toEqual(before);
    await setInvoiceListVisibility(restore, repository);
    await setInvoiceListVisibility(restore, repository);
    expect(await list()).toEqual(before);
    expect(await list(true)).toEqual({ totalCount: 0, groups: [] });
    expect(invoices()).toEqual(original);

    const events = await new SqliteInvoiceActivityReader(db).listInvoiceActivity({
      companyId: actorContext.companyId, occurredAtFrom: '2000', occurredAtTo: '2100',
      outcomes: ['success'], limit: 50,
    });
    const changes = events.filter((event) => event.action.startsWith('invoice.list_'));
    expect(changes.map((event) => event.action).sort()).toEqual([
      'invoice.list_hidden', 'invoice.list_restored',
    ]);
    for (const event of changes) {
      expect(event).toMatchObject({ invoiceNumber: '20260001', outcome: 'success' });
      expect(event).not.toHaveProperty('actorUserId');
    }
  });

  it('checks authority, exact confirmation, company and sent root status', async () => {
    const set = (overrides: Partial<typeof change>) =>
      setInvoiceListVisibility({ ...change, ...overrides }, repository);
    await expect(set({})).rejects.toMatchObject({ code: 'conflict' });
    markInvoiceSent(db, 'invoice-1');
    addCredit('sent');
    await expect(set({ actorContext: { ...actorContext, permissions: [] } }))
      .rejects.toBeInstanceOf(AuthorizationError);
    await expect(set({ actorContext: { ...actorContext, companyId: 'other' } }))
      .rejects.toMatchObject({ code: 'notFound' });
    await expect(set({ invoiceId: 'credit-1', confirmationInvoiceNumber: '20260002' }))
      .rejects.toMatchObject({ code: 'conflict' });
    await expect(set({ confirmationInvoiceNumber: '20260002' }))
      .rejects.toMatchObject({ code: 'conflict' });
    await expect(set({ confirmationInvoiceNumber: '20260001 ' }))
      .rejects.toMatchObject({ code: 'invalid' });
    expect(db.prepare('SELECT * FROM invoice_list_hidden').all()).toEqual([]);
    expect(db.prepare('SELECT * FROM invoice_list_visibility_events').all()).toEqual([]);
  });

  it('keeps unsent corrections visible and rolls back a failed audit write', async () => {
    markInvoiceSent(db, 'invoice-1');
    addCredit('approved');
    await expect(setInvoiceListVisibility(change, repository))
      .rejects.toMatchObject({ code: 'conflict' });
    markInvoiceSent(db, 'credit-1');
    db.exec(`CREATE TRIGGER reject_event BEFORE INSERT ON invoice_list_visibility_events
      BEGIN SELECT RAISE(ABORT, 'fixture rejected event'); END`);
    await expect(setInvoiceListVisibility(change, repository)).rejects.toThrow('fixture rejected event');
    expect(db.prepare('SELECT * FROM invoice_list_hidden').all()).toEqual([]);
  });

  it('isolates the opt-in display preference and checks permission on read and write', async () => {
    const get = (actor = actorContext) => getInvoiceListPreferences({ actorContext: actor }, repository);
    const save = (actor: ActorContext, show: boolean) => setInvoiceListPreferences({
      actorContext: actor, showHiddenSentInvoices: show,
    }, repository);
    const denied = { ...actorContext, permissions: [] };
    await expect(get(denied)).rejects.toBeInstanceOf(AuthorizationError);
    await expect(save(denied, true)).rejects.toBeInstanceOf(AuthorizationError);
    expect(await get()).toEqual({ showHiddenSentInvoices: false });
    await save(actorContext, true);
    expect(await get()).toEqual({ showHiddenSentInvoices: true });
    expect(await get({ ...actorContext, companyId: 'other' })).toEqual({ showHiddenSentInvoices: false });
    await save(actorContext, false);
    expect(await get()).toEqual({ showHiddenSentInvoices: false });
  });
});
