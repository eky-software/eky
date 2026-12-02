import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ActorContext } from '@eky/auth';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { readSyntheticWorkReportPdfPages as extractPdfPages } from '../../../testFixtures/readSyntheticWorkReportPdfText.mjs';
import { createDatabaseConnection, type DatabaseConnection } from '../../../database/connection/createDatabaseConnection.js';
import { readLocalRuntimeIdentity } from '../../../database/localRuntimeIdentityReader.js';
import { runMigrations } from '../../../database/migration/runMigrations.js';
import { createWorkReportPdfPreparation } from '../application/prepareWorkReportPdfContent.js';
import { createWorkReportLocalAuthority } from '../application/workReportLocalAuthority.js';
import { readSaveRequest, type WorkReportSaveSection } from '../application/workReportSave.js';
import { validateWorkReportV1 } from '../domain/workReportV1.js';
import { SqliteWorkReportDetails } from './sqliteWorkReportDetails.js';
import { SqliteWorkReportMutations } from './sqliteWorkReportMutations.js';
import { SqliteWorkReportOriginals } from './sqliteWorkReportOriginals.js';
import { createWorkReportPdfRenderer } from './pdf/renderWorkReportPdf.js';

function fixture(name: string) {
  return validateWorkReportV1(JSON.parse(readFileSync(
    new URL(`../../../../../work-report-relay/test/fixtures/${name}.json`, import.meta.url), 'utf8',
  )));
}

const bathroom = fixture('bathroom');
const message = fixture('message');
const time = new Date('2026-11-27T09:00:00.000Z');
const officeText = 'Toimiston lisätieto.\nTarkistettu.';

describe('work report PDF preparation from SQLite', () => {
  let root: string;
  let db: DatabaseConnection;
  let actor: ActorContext;
  let details: SqliteWorkReportDetails;
  let prepare: ReturnType<typeof createWorkReportPdfPreparation>;
  let confirmed: boolean;

  beforeEach(async () => {
    root = mkdtempSync(join(tmpdir(), 'eky-wr-pdf-snapshot-'));
    db = createDatabaseConnection({ databaseFilePath: join(root, 'synthetic.sqlite') });
    await runMigrations(db);
    const { companyId, actorId } = readLocalRuntimeIdentity(db);
    actor = { companyId, actorId, authenticationMode: 'local', permissions: ['manageWorkReports'] };
    confirmed = true;
    const originals = new SqliteWorkReportOriginals(db, () => time);
    for (const report of [bathroom, message]) {
      originals.receive({
        actor,
        source: { environmentId: 'synthetic', cloudCompanyId: 'synthetic-pdf' },
        writeScope: originals.writeScope,
        item: { report, submittedByUid: 'synthetic-worker', cloudReceivedAt: '2026-11-27T08:00:00.000000Z' },
        assertCurrent() {},
      });
    }
    details = new SqliteWorkReportDetails(db);
    prepare = createWorkReportPdfPreparation({
      authorize: createWorkReportLocalAuthority(selected => confirmed && selected.companyId === companyId),
      readSnapshot: (selected, reportId, select) => details.readSnapshot(selected, reportId, snapshot => {
        expect(db.inTransaction).toBe(true);
        return select(snapshot);
      }),
      now: () => time,
    });
  });

  afterEach(() => {
    db?.close();
    if (root !== undefined) rmSync(root, { recursive: true, force: true });
  });

  function request(reportId = bathroom.reportId) {
    const detail = details.read(actor, reportId)!;
    const { source, revision } = detail.content;
    return {
      actor: { ...actor, permissions: [] },
      verifiedLocalSession: true,
      reportId,
      expected: {
        content: source === 'original' ? { source, revision } : { source, revision },
        officeNotesRevision: detail.officeNotes.revision,
        handlingStateRevision: detail.handlingState.revision,
      },
    };
  }

  function save(section: WorkReportSaveSection, mutation: object) {
    return new SqliteWorkReportMutations(db, { now: () => time }).save({
      actor, reportId: bathroom.reportId,
      request: readSaveRequest(section, { mutationId: randomUUID(), ...mutation }),
      allowNewWrite: true, assertCurrent() {},
    });
  }

  function editBath({ omitDateAndHours = false, fullSite = false, notes = officeText } = {}) {
    save('workingCopy', { expectedRevision: null, content: {
      title: bathroom.title,
      // Omitting an original field must not fill it back from the worker's report.
      site: fullSite ? bathroom.site : { name: bathroom.site.name },
      entries: bathroom.entries.map(({ materials, workDate, workHoursHundredths, ...entry }, index) => ({
        ...entry, entryId: randomUUID(),
        ...(omitDateAndHours ? {} : { workDate, workHoursHundredths: index === 1 ? 725 : workHoursHundredths }),
        ...(materials === undefined ? {} : { materials: materials.map(material => ({ ...material, materialId: randomUUID() })) }),
      })),
    } });
    save('officeNotes', { expectedRevision: null, officeNotes: notes });
    save('handlingState', {
      expectedRevision: details.read(actor, bathroom.reportId)!.handlingState.revision, handlingState: 'handled',
    });
  }

  it('renders a committed PDF with 7.25h / 19.25h and keeps the original 8h / 20h', async () => {
    const before = prepare(request());
    editBath();
    const countChanges = db.prepare('SELECT total_changes()').pluck();
    const changes = countChanges.get();
    const selected = prepare(request());
    expect(db.inTransaction).toBe(false);
    expect(countChanges.get()).toBe(changes);
    expect(selected.status).toBe('selected');
    if (selected.status !== 'selected') throw new Error('fixture selection failed');
    expect(selected.content).toMatchObject({
      formedAt: time.toISOString(), source: 'workingCopy', handlingState: 'handled',
      authorName: bathroom.authorName, workerMessage: bathroom.officeMessage, officeNotes: officeText,
      summary: { hoursHundredths: 1925, materials: expect.arrayContaining([
        { name: 'Suojamuovi', unit: 'm', quantityHundredths: 500 },
      ]) },
    });
    expect(selected.content.site).toEqual({ name: bathroom.site.name });
    expect(selected.content.entries.map(entry => entry.workHoursHundredths)).toEqual([400, 725, 800]);
    expect(selected.content.entries.flatMap(entry => entry.materials ?? [])).toHaveLength(5);
    expect(selected.content.entries[1]).not.toHaveProperty('entryId');
    expect(selected.content.entries[1]?.materials?.[0]).not.toHaveProperty('materialId');
    expect(before).toMatchObject({ status: 'selected', content: { source: 'original', summary: { hoursHundredths: 2000 } } });
    const original = validateWorkReportV1(JSON.parse(db.prepare<[string], string>(
      'SELECT original_json FROM work_reports WHERE report_id = ?',
    ).pluck().get(bathroom.reportId)!));
    expect(original).toEqual(bathroom);
    expect(original.entries[1]?.workHoursHundredths).toBe(800);

    const render = createWorkReportPdfRenderer();
    const text = extractPdfPages(await render(selected.content)).join('\n');
    expect(text).toContain('13/01/2026 | 7,25 h');
    expect(text).toContain('Ajanjakso: 12/01/2026 - 14/01/2026');
    expect(text).toContain('Muodostettu: 27/11/2026 klo 11:00:00 (UTC+02:00)');
    expect(text).toContain('Tunnit yhteensä: 19,25 h');
    expect(text).toContain('Versio: Työversio | Käsittelytila: Käsitelty');
    expect(text).toContain('Työntekijän viesti\n' + bathroom.officeMessage);
    expect(text).toContain('Toimiston lisätiedot\n' + officeText);
    expect(text).toContain(`Työntekijä: ${bathroom.authorName}\n${bathroom.title}`);
    if (before.status !== 'selected') throw new Error('original fixture selection failed');
    const originalText = extractPdfPages(await render(before.content)).join('\n');
    expect(originalText).toContain('13/01/2026 | 8 h');
    expect(originalText).toContain('Tunnit yhteensä: 20 h');
    expect(originalText).toContain('Versio: Alkuperäinen | Käsittelytila: Käsittelemätön');
    expect(countChanges.get()).toBe(changes);

    save('officeNotes', { expectedRevision: request().expected.officeNotesRevision, officeNotes: '' });
    expect(selected.content.officeNotes).toBe(officeText);
    expect(prepare(request())).toMatchObject({ status: 'selected', content: { officeNotes: '' } });
  });

  it('renders a message-only PDF and does not invent missing work dates or hours', async () => {
    const messageOnly = prepare(request(message.reportId));
    expect(messageOnly).toMatchObject({
      status: 'selected', content: {
        source: 'original', entries: [], summary: { materials: [] },
        workerMessage: message.officeMessage, authorName: null, officeNotes: '',
      },
    });
    if (messageOnly.status !== 'selected') throw new Error('message fixture selection failed');
    const text = extractPdfPages(await createWorkReportPdfRenderer()(messageOnly.content)).join('\n');
    expect(text).toContain('Työntekijän viesti\n' + message.officeMessage);
    expect(text).not.toContain('Työntekijä:');
    expect(text).not.toMatch(/Tunnit yhteensä|Tarvikkeet yhteensä/u);
    editBath({ omitDateAndHours: true });
    const selected = prepare(request());
    if (selected.status !== 'selected') throw new Error('fixture selection failed');
    expect(selected.content.summary).not.toHaveProperty('hoursHundredths');
    expect(selected.content.summary).not.toHaveProperty('firstDate');
    expect(selected.content.entries.every(entry => !('workDate' in entry) && !('workHoursHundredths' in entry))).toBe(true);
  });

  it.each([
    { case: 'the preview fixture', notes: 'Toimiston synteettinen huomio.' },
    { case: 'a wrapping field', notes: 'Z'.repeat(10_000) },
  ])('keeps the office heading with the first visible line for $case', async ({ notes }) => {
    editBath({ fullSite: true, notes });
    const selected = prepare(request());
    if (selected.status !== 'selected') throw new Error('fixture selection failed');
    const pages = extractPdfPages(await createWorkReportPdfRenderer()(selected.content));
    const heading = 'Toimiston lisätiedot';
    const notesPage = pages.findIndex(page => page.includes(heading));
    expect(notesPage).toBeGreaterThanOrEqual(0);
    expect(pages[notesPage]).toContain(heading + '\n' + notes.slice(0, 30));
    expect(pages.map(page => page.split('\n', 1)[0])).toEqual(pages.map((_, index) => 'Sivu ' + (index + 1)));

    // Text after the heading consists of the note and any later page labels and visual line wraps.
    const renderedNotes = pages.slice(notesPage).join('\n').split(heading + '\n')[1];
    expect(renderedNotes?.replace(/^Sivu \d+$|\n/gmu, '')).toBe(notes);
  });

  it('rejects unsupported glyphs and concurrent rendering, then releases a cancelled slot', async () => {
    const selected = prepare(request(message.reportId));
    if (selected.status !== 'selected') throw new Error('fixture selection failed');
    const { content } = selected;
    const render = createWorkReportPdfRenderer();
    await expect(render({ ...content, workerMessage: 'Puuttuva 李' })).rejects.toMatchObject({ reason: 'unsupportedGlyph' });
    const controller = new AbortController();
    const first = render(content, controller.signal);
    await expect(render(content)).rejects.toMatchObject({ reason: 'busy' });
    controller.abort();
    await expect(first).rejects.toMatchObject({ reason: 'cancelled' });
    expect((await render(content)).subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });

  it('requires each expected revision separately, with no fallback to the original', () => {
    const original = request();
    editBath();
    const current = request();
    for (const mismatch of [
      { content: original.expected.content }, { content: { source: 'workingCopy' as const, revision: randomUUID() } },
      { officeNotesRevision: null }, { handlingStateRevision: original.expected.handlingStateRevision },
    ]) {
      expect(prepare({ ...current, expected: { ...current.expected, ...mismatch } })).toEqual({ status: 'revisionConflict' });
    }
    db.prepare('UPDATE work_report_working_copies SET title = ?').run('   ');
    expect(prepare(current)).toEqual({ status: 'readFailed' });
  });

  it('denies stale session, unconfirmed workspace and foreign actors before the report lookup', () => {
    const current = request();
    const reader = vi.spyOn(details, 'readSnapshot');
    expect(prepare({ ...current, verifiedLocalSession: false })).toEqual({ status: 'denied' });
    expect(prepare({ ...current, actor: { ...actor, companyId: 'synthetic-other-company' } })).toEqual({ status: 'denied' });
    expect(prepare({ ...current, actor: { ...actor, actorId: 'synthetic-other-actor' } })).toEqual({ status: 'denied' });
    confirmed = false;
    expect(prepare(current)).toEqual({ status: 'denied' });
    expect(reader).not.toHaveBeenCalled();
    confirmed = true;
    expect(prepare({ ...current, reportId: randomUUID() })).toEqual({ status: 'notFound' });
  });
});
