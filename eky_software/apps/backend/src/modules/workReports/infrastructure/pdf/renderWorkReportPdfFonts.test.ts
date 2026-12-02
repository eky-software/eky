import PDFDocument from 'pdfkit';
import { describe, expect, it } from 'vitest';

import { readSyntheticWorkReportPdfText } from '../../../../testFixtures/readSyntheticWorkReportPdfText.mjs';
import type { WorkReportPdfContent } from '../../application/prepareWorkReportPdfContent.js';
import { createWorkReportPdfRenderer } from './renderWorkReportPdf.js';

const content: WorkReportPdfContent = Object.freeze({
  reportId: 'd5615da8-0baa-48f2-bdf7-d4c4b97df281',
  formedAt: '2026-11-27T09:00:00.000Z',
  source: 'original',
  title: 'Łukasz Żółć – Työpäivä',
  site: { name: 'Олена Коваль' },
  authorName: 'Päivi Åström',
  workerMessage: 'Ελένη Παπαδοπούλου\nJo\u0308rgen Ko\u0308nig',
  officeNotes: 'Rivi ääkkösillä ja eurolla €',
  handlingState: 'unhandled',
  entries: [],
  summary: { materials: [] },
});

describe('work report PDF fonts', () => {
  it('embeds both Source Sans 3 faces and extracts NFC from immutable input', async () => {
    const pdf = await createWorkReportPdfRenderer()(content);
    const descriptors = pdf.toString('latin1');
    expect(descriptors).toMatch(/\/BaseFont \/[A-Z]{6}\+SourceSans3-Regular/u);
    expect(descriptors).toMatch(/\/BaseFont \/[A-Z]{6}\+SourceSans3-Bold/u);
    expect(descriptors.match(/\/FontFile2 \d+ 0 R/gu)).toHaveLength(2);
    expect(descriptors.match(/\/ToUnicode \d+ 0 R/gu)).toHaveLength(2);
    const text = readSyntheticWorkReportPdfText(pdf);
    for (const value of [content.title, content.site.name, content.authorName!, content.officeNotes]) {
      expect(text).toContain(value);
    }
    expect(text).toContain('Ελένη Παπαδοπούλου\nJörgen König');
    expect(content.workerMessage).toBe('Ελένη Παπαδοπούλου\nJo\u0308rgen Ko\u0308nig');
  });

  it.each(['李', '🧱', 'Q\u0308', 'a\u202E', 'A\uFE0F', '\uD800'])(
    'rejects an unsupported input without leaking the text',
    async unsupported => {
      const render = createWorkReportPdfRenderer();
      await expect(render({ ...content, title: 'Piilotettava ' + unsupported })).rejects.toMatchObject({
        reason: 'unsupportedGlyph',
        message: 'workReportPdf:unsupportedGlyph',
      });
      expect(readSyntheticWorkReportPdfText(await render(content))).toContain(content.title);
    },
  );

  it('still reads the older Helvetica WinAnsi fixture', async () => {
    const doc = new PDFDocument();
    const chunks: Buffer[] = [];
    const pdf = new Promise<Buffer>((resolve, reject) => {
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.once('end', () => resolve(Buffer.concat(chunks)));
      doc.once('error', reject);
    });
    doc.font('Helvetica').text('Ääkköset ja euro €');
    doc.font('Helvetica-Bold').text('Päivi Åström');
    doc.end();
    expect(readSyntheticWorkReportPdfText(await pdf)).toBe('Ääkköset ja euro €\nPäivi Åström');
  });
});
