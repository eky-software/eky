import { expect, it } from 'vitest';

import {
  readSyntheticWorkReportPdfDrawing, readSyntheticWorkReportPdfText,
} from '../../../../testFixtures/readSyntheticWorkReportPdfText.mjs';
import type { WorkReportPdfContent } from '../../application/prepareWorkReportPdfContent.js';
import { createWorkReportPdfRenderer } from './renderWorkReportPdf.js';

const material = { name: 'Vedeneriste', quantityHundredths: 450, unit: 'l' };
const content: WorkReportPdfContent = {
  reportId: 'd5615da8-0baa-48f2-bdf7-d4c4b97df281', formedAt: '2026-10-25T00:30:14.000Z',
  source: 'workingCopy', title: 'Kylpyhuoneen remontti', authorName: 'Esimerkkitekijä',
  site: { name: 'Kylpyhuone', address: 'Mallikuja 12 A 1', organizationName: 'Asunto Oy Mallipiha' },
  handlingState: 'handled', workerMessage: null, officeNotes: '',
  entries: [{ workDate: '2026-01-03', workHoursHundredths: 725, materials: [material] }],
  summary: { firstDate: '2026-01-03', lastDate: '2026-01-03', hoursHundredths: 725, materials: [material] },
};

const a4Height = 841.89;

it('draws labels, values and bounded material leaders on the same physical rows', async () => {
  const second = { ...material, name: 'Suojausmuovi sisätyökohteen pinnoille', quantityHundredths: 650 };
  const materials = [material, second];
  const pages = readSyntheticWorkReportPdfDrawing(await createWorkReportPdfRenderer()({
    ...content,
    entries: [{ ...content.entries[0]!, description: 'Alkurivi\nJatkorivi', materials }],
    summary: { ...content.summary, materials },
  }));
  expect(pages).toHaveLength(1);
  const { runs: page, horizontalRules } = pages[0]!;
  expect(page.slice(1, 3).map(run => run.text)).toEqual(['Työntekijä: Esimerkkitekijä', content.title]);
  expect(page.map(run => run.text)).toContain('Versio: Työversio | Käsittelytila: Käsitelty');
  for (const [label, value] of [
    ['Kohteen nimi:', content.site.name], ['Kohteen osoite:', content.site.address],
    ['Taloyhtiö:', content.site.organizationName],
  ]) {
    const left = page.find(run => run.text === label)!;
    const right = page.find(run => run.text === value)!;
    expect(left.y).toBeCloseTo(right.y, 1);
    expect(left.x).toBe(42);
    expect(right.x - left.x).toBeGreaterThan(65);
  }
  const find = (text: string) => page.find(run => run.text === text)!;
  expect(find('Työ:').y).toBeCloseTo(find('Alkurivi').y, 1);
  expect(find('Tarvikkeet:').y).toBeCloseTo(find(material.name).y, 1);
  expect(page.filter(run => run.text === 'Tarvikkeet:')).toHaveLength(1);
  expect(find('Alkurivi').x).toBe(find(material.name).x);
  expect(find('Jatkorivi').x).toBe(find(material.name).x);
  expect(horizontalRules).toHaveLength(4);
  for (const [nameText, quantityText, minNameWidth] of [
    [material.name, '4,5 l', 40], [second.name, '6,5 l', 140],
  ] as const) {
    const names = page.filter(run => run.text === nameText);
    const quantities = page.filter(run => run.text === quantityText);
    expect(names.map(name => name.x)).toEqual([104, 42]);
    expect(quantities).toHaveLength(2);
    for (const [i, name] of names.entries()) {
      const quantity = quantities[i]!;
      expect(quantity.y).toBeCloseTo(name.y, 1);
      expect(quantity.x).toBeGreaterThan(500);
      const rule = horizontalRules.find(rule => Math.abs(a4Height - rule.top - name.y) < 4)!;
      expect(rule.start).toBeGreaterThan(name.x + minNameWidth);
      expect(rule.end).toBeLessThan(quantity.x);
      expect(rule.end - rule.start).toBeGreaterThan(12);
    }
  }
});

it('does not label empty work, material or note sections', async () => {
  const text = readSyntheticWorkReportPdfText(await createWorkReportPdfRenderer()({
    ...content, entries: [{ ...content.entries[0]!, description: ' \n ', materials: [] }],
    workerMessage: ' ', officeNotes: ' ', summary: { ...content.summary, materials: [] },
  }));
  expect(text).toContain('03/01/2026 | 7,25 h');
  expect(text).not.toMatch(/Työ:|Tarvikkeet:|Tarvikkeet yhteensä|Työntekijän viesti|Toimiston lisätiedot/u);
});

it('formats calendar dates without a time-zone shift and distinguishes the repeated Finnish autumn hour', async () => {
  const render = createWorkReportPdfRenderer();
  const summer = readSyntheticWorkReportPdfText(await render(content));
  const winter = readSyntheticWorkReportPdfText(await render({ ...content, formedAt: '2026-10-25T01:30:14.000Z' }));
  expect(summer).toContain('Muodostettu: 25/10/2026 klo 03:30:14 (UTC+03:00)');
  expect(winter).toContain('Muodostettu: 25/10/2026 klo 03:30:14 (UTC+02:00)');
  expect(summer).toContain('03/01/2026 | 7,25 h');
  expect(summer.split('\n').filter(line => line.startsWith('Ajanjakso:'))).toEqual(['Ajanjakso: 03/01/2026']);
});

it('flows long names in their name column across pages without drawing through the text', async () => {
  const long = { ...material, name: 'W'.repeat(4_994) + 'LoppuQ', quantityHundredths: 900 };
  const pages = readSyntheticWorkReportPdfDrawing(await createWorkReportPdfRenderer()({
    ...content, entries: [{ ...content.entries[0]!, materials: [material, long] }],
    summary: { ...content.summary, materials: [material, long] },
  }));
  expect(pages.length).toBeGreaterThan(2);
  const allRuns = pages.flatMap(page => page.runs);
  const names = allRuns.filter(run => /^(?:W+[a-zA-Z]*|LoppuQ)$/u.test(run.text));
  expect(names.map(run => run.text).join('')).toBe(long.name.repeat(2));
  const summaryStart = allRuns.findIndex(run => run.text === 'Tarvikkeet yhteensä');
  expect(summaryStart).toBeGreaterThan(0);
  for (const run of names) expect(run.x).toBe(allRuns.indexOf(run) < summaryStart ? 104 : 42);
  expect(pages.flatMap(page => page.horizontalRules)).toHaveLength(2);
  let count = 0;
  for (const [index, { runs: page, horizontalRules }] of pages.entries()) {
    expect(page[0]?.text).toBe('Sivu ' + (index + 1));
    for (const quantity of page.filter(run => run.text === '9 l')) {
      expect(page.some(run => /^W{2,}/u.test(run.text) && Math.abs(run.y - quantity.y) < 0.1)).toBe(true);
      expect(horizontalRules.some(rule => Math.abs(a4Height - rule.top - quantity.y) < 4)).toBe(false);
      count++;
    }
  }
  expect(count).toBe(2);
});
