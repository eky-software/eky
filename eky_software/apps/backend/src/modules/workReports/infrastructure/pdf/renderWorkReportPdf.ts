import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { setImmediate } from 'node:timers/promises';

import PDFDocument from 'pdfkit';

import type { WorkReportPdfContent } from '../../application/prepareWorkReportPdfContent.js';
import {
  WorkReportPdfRenderError, workReportPdfLimits, type WorkReportPdfRenderFailure,
} from '../../application/workReportPdfRendering.js';

import { isSupportedWorkReportPdfLine } from './sourceSans3Coverage.js';
import { workReportPdfFontAssets, workReportPdfFontDirectory } from './workReportPdfFontAssets.js';

export { WorkReportPdfRenderError } from '../../application/workReportPdfRendering.js';

const amount = new Intl.NumberFormat('fi-FI', { maximumFractionDigits: 2, useGrouping: false });
const formationTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Helsinki', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23', timeZoneName: 'longOffset',
});
const styles = {
  body: { font: 'report-regular', size: 10, color: '#192535', gap: 2 },
  heading: { font: 'report-bold', size: 12, color: '#174578', gap: 2 },
  title: { font: 'report-bold', size: 21, color: '#192535', gap: 7 },
  meta: { font: 'report-regular', size: 9, color: '#425369', gap: 1 },
  row: { font: 'report-regular', size: 10, color: '#192535', gap: 0.5 },
  page: { font: 'report-regular', size: 9, color: '#425369', gap: 0 },
} as const;
const fieldLabelWidth = 104;
const entryLabelWidth = 62;
const quantityGap = 14;
const leaderInset = 6;
const minimumLeaderWidth = 12;

interface ReportBlock {
  text: string;
  style?: keyof typeof styles;
  label?: string;
  indent?: number;
  quantity?: string;
}

function formatCalendarDate(date: string): string {
  const [year, month, day] = date.split('-');
  return `${day}/${month}/${year}`;
}

function formatFormationTime(instant: string): string {
  const parts = formationTime.formatToParts(new Date(instant));
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)?.value;
  return `${part('day')}/${part('month')}/${part('year')} klo ${part('hour')}:${part('minute')}:${part('second')} ` +
    `(${part('timeZoneName')?.replace('GMT', 'UTC')})`;
}

function materialRow(
  material: WorkReportPdfContent['summary']['materials'][number], indent = 0, label?: string,
): ReportBlock {
  return { text: material.name, style: 'row', indent, ...(label === undefined ? {} : { label }),
    quantity: amount.format(material.quantityHundredths / 100) + ' ' + material.unit };
}

function drawReportLine(doc: PDFKit.PDFDocument, text: string, x: number, width: number): void {
  // PDFKit reshapes the entire remaining word after every forced wrap. For long
  // unbroken identifiers, fit bounded prefixes using the current font and width.
  const probeLength = 512;
  if (text.length > 4 * probeLength && /^[0-9A-Za-zÀ-ÖØ-öø-ÿ]+$/u.test(text)) {
    const betweenOneAndTwoLines = 1.5 * doc.currentLineHeight(true);
    while (text.length > probeLength) {
      let fits = 0;
      let upper = probeLength + 1;
      while (upper - fits > 1) {
        const middle = Math.floor((fits + upper) / 2);
        if (doc.heightOfString(text.slice(0, middle), { width }) < betweenOneAndTwoLines) fits = middle;
        else upper = middle;
      }
      // Keep native wrapping when a bounded probe does not locate a full line.
      if (fits === 0 || fits === probeLength) break;
      doc.text(text.slice(0, fits), x, doc.y, { width });
      text = text.slice(fits);
    }
  }
  doc.text(text, x, doc.y, { width });
}

function drawMaterialLeader(
  doc: PDFKit.PDFDocument, name: string, x: number, y: number, width: number, quantityX: number,
): void {
  const nameWidth = doc.widthOfString(name);
  // A wrapped name may fill its whole column; do not infer a free gap on its first line.
  if (nameWidth > width) return;
  const start = x + nameWidth + leaderInset;
  const end = quantityX - leaderInset;
  if (end - start < minimumLeaderWidth) return;
  const ruleY = y + doc.currentLineHeight(true) * 0.72;
  doc.save().strokeColor('#9ca4ae').lineWidth(0.55).moveTo(start, ruleY).lineTo(end, ruleY).stroke().restore();
}

function* reportBlocks(content: WorkReportPdfContent): Generator<ReportBlock> {
  if (content.authorName !== null) yield { text: `Työntekijä: ${content.authorName}`, style: 'meta' };
  yield { text: content.title, style: 'title' };
  for (const [label, text] of [
    ['Kohteen nimi:', content.site.name], ['Kohteen osoite:', content.site.address],
    ['Taloyhtiö:', content.site.organizationName],
  ] as const) {
    if (text?.trim()) yield { text, style: 'row', label, indent: fieldLabelWidth };
  }
  const state = content.handlingState === 'handled' ? 'Käsitelty' : 'Käsittelemätön';
  const source = content.source === 'workingCopy' ? 'Työversio' : 'Alkuperäinen';
  yield { text: `Versio: ${source} | Käsittelytila: ${state}`, style: 'meta' };
  yield { text: 'Raportin tunniste: ' + content.reportId };
  yield { text: 'Muodostettu: ' + formatFormationTime(content.formedAt), style: 'meta' };
  for (const entry of content.entries) {
    const date = entry.workDate === undefined ? 'Päivä puuttuu' : formatCalendarDate(entry.workDate);
    const hours = entry.workHoursHundredths === undefined ? '' : ' | ' + amount.format(entry.workHoursHundredths / 100) + ' h';
    yield { text: date + hours, style: 'heading' };
    if (entry.description?.trim()) yield { text: entry.description, label: 'Työ:', indent: entryLabelWidth };
    for (const [index, material] of (entry.materials ?? []).entries()) {
      yield materialRow(material, entryLabelWidth, index === 0 ? 'Tarvikkeet:' : undefined);
    }
  }
  if (content.summary.hoursHundredths !== undefined) {
    yield { text: 'Tunnit yhteensä: ' + amount.format(content.summary.hoursHundredths / 100) + ' h', style: 'heading' };
  }
  if (content.summary.firstDate !== undefined && content.summary.lastDate !== undefined) {
    const first = formatCalendarDate(content.summary.firstDate);
    const range = content.summary.firstDate === content.summary.lastDate ? first :
      first + ' - ' + formatCalendarDate(content.summary.lastDate);
    yield { text: 'Ajanjakso: ' + range };
  }
  if (content.summary.materials.length !== 0) yield { text: 'Tarvikkeet yhteensä', style: 'heading' };
  for (const material of content.summary.materials) yield materialRow(material);
  if (content.workerMessage?.trim()) {
    yield { text: 'Työntekijän viesti', style: 'heading' };
    yield { text: content.workerMessage };
  }
  if (content.officeNotes.trim()) {
    yield { text: 'Toimiston lisätiedot', style: 'heading' };
    yield { text: content.officeNotes };
  }
}

export function createWorkReportPdfRenderer() {
  let active = false;
  return async (content: WorkReportPdfContent, signal?: AbortSignal): Promise<Buffer> => {
    if (active) throw new WorkReportPdfRenderError('busy');
    active = true;
    try {
      return await render(content, signal);
    } finally {
      active = false;
    }
  };
}

async function readWorkReportPdfFont(asset: typeof workReportPdfFontAssets[0 | 1]): Promise<Buffer> {
  const moduleRoot = new URL('../../../../', import.meta.url);
  const file = new URL(workReportPdfFontDirectory + '/' + asset.name, moduleRoot);
  try {
    const bytes = await readFile(file);
    if (bytes.length !== asset.bytes || createHash('sha256').update(bytes).digest('hex') !== asset.sha256) {
      throw new WorkReportPdfRenderError('renderFailed');
    }
    return bytes;
  } catch {
    throw new WorkReportPdfRenderError('renderFailed');
  }
}

async function render(content: WorkReportPdfContent, signal?: AbortSignal): Promise<Buffer> {
  if (signal?.aborted) throw new WorkReportPdfRenderError('cancelled');
  const deadline = performance.now() + workReportPdfLimits.preparationMilliseconds;
  // Normalize only the generated display strings; the selected report stays unchanged.
  const blocks = Array.from(reportBlocks(content), ({ text, style = 'body', label, indent = 0, quantity }) => ({
    lines: text.normalize('NFC').split(/\r\n|\r|\n/u), style, label, indent, quantity: quantity?.normalize('NFC'),
  }));
  if (blocks.some(({ lines, label, quantity }) => lines.some(line => !isSupportedWorkReportPdfLine(line)) ||
      (label !== undefined && !isSupportedWorkReportPdfLine(label)) ||
      (quantity !== undefined && !isSupportedWorkReportPdfLine(quantity)))) {
    throw new WorkReportPdfRenderError('unsupportedGlyph');
  }
  const [regular, bold] = await Promise.all([
    readWorkReportPdfFont(workReportPdfFontAssets[0]),
    readWorkReportPdfFont(workReportPdfFontAssets[1]),
  ]);
  const doc = new PDFDocument({ size: 'A4', autoFirstPage: false, margins: { top: 54, right: 42, bottom: 46, left: 42 } });
  const chunks: Buffer[] = [];
  let size = 0;
  let failure: WorkReportPdfRenderError | undefined;
  let page = 0;
  const stop = (reason: WorkReportPdfRenderFailure) => {
    failure ??= new WorkReportPdfRenderError(reason);
    doc.destroy();
  };
  const onAbort = () => stop('cancelled');
  const completion = new Promise<boolean>(resolve => {
    doc.once('end', () => resolve(true));
    doc.once('close', () => resolve(false));
    doc.on('error', () => stop('renderFailed'));
    doc.on('data', (chunk: Buffer) => {
      if (failure !== undefined) return;
      if (size + chunk.length > workReportPdfLimits.pdfBytes) { stop('byteLimit'); return; }
      chunks.push(chunk);
      size += chunk.length;
    });
  });
  const check = () => {
    if (failure !== undefined) throw failure;
    if (signal?.aborted) throw new WorkReportPdfRenderError('cancelled');
    if (performance.now() >= deadline) throw new WorkReportPdfRenderError('timeLimit');
  };
  const timer = setTimeout(() => stop('timeLimit'), Math.max(0, deadline - performance.now()));
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    let style: keyof typeof styles = 'body';
    function selectStyle(key: keyof typeof styles) {
      const { font, size, color } = styles[key];
      doc.font(font).fontSize(size).fillColor(color);
    }
    doc.on('pageAdded', () => {
      check();
      const { x, y } = doc;
      selectStyle('page');
      const label = 'Sivu ' + ++page;
      doc.text(label, doc.page.width - doc.page.margins.right - doc.widthOfString(label), 26, { lineBreak: false });
      selectStyle(style);
      doc.x = x;
      doc.y = y;
    });
    check();
    doc.registerFont('report-regular', regular).registerFont('report-bold', bold);
    doc.addPage();
    const left = doc.page.margins.left;
    const right = doc.page.width - doc.page.margins.right;
    const width = right - left;
    for (const [index, block] of blocks.entries()) {
      const { lines, label, indent, quantity } = block;
      style = block.style;
      selectStyle(style);
      const next = blocks[index + 1];
      if ((style === 'heading' || style === 'title') && next !== undefined && next.style !== 'heading') {
        const firstVisibleLine = next.lines.findIndex(line => line.trim() !== '');
        if (firstVisibleLine >= 0) {
          check();
          const headingLineHeight = doc.currentLineHeight(true);
          const headingHeight = lines.reduce((height, line) =>
            height + (line === '' ? headingLineHeight : doc.heightOfString(line, { width })), 0);
          selectStyle(next.style);
          const nextLineHeight = doc.currentLineHeight(true);
          selectStyle(style);
          // Reserve one visual body line and let PDFKit flow the rest of the paragraph.
          const required = headingHeight + styles[style].gap + (firstVisibleLine + 1) * nextLineHeight;
          const bottom = doc.page.maxY();
          if (doc.y + required > bottom && required <= bottom - doc.page.margins.top) doc.addPage();
        }
      }
      const quantityX = quantity === undefined ? right : right - doc.widthOfString(quantity);
      const textX = left + indent;
      const textWidth = quantityX - textX - (quantity === undefined ? 0 : quantityGap);
      let first = true;
      for (const line of lines) {
        check();
        if (line.trim() === '') doc.moveDown();
        else {
          if (first && (label !== undefined || quantity !== undefined)) {
            // Place the side columns only after the first name or description line fits on this page.
            if (doc.y + doc.currentLineHeight(true) > doc.page.maxY()) doc.addPage();
            const y = doc.y;
            if (label !== undefined) {
              doc.font('report-bold').text(label, left, y, { lineBreak: false });
              selectStyle(style);
            }
            if (quantity !== undefined) {
              doc.text(quantity, quantityX, y, { lineBreak: false });
              drawMaterialLeader(doc, line, textX, y, textWidth, quantityX);
            }
            doc.y = y;
            first = false;
          }
          drawReportLine(doc, line, textX, textWidth);
        }
        await setImmediate();
      }
      doc.y += styles[style].gap;
    }
    check();
    doc.end();
    if (!await completion) throw failure ?? new WorkReportPdfRenderError('renderFailed');
    check();
    return Buffer.concat(chunks, size);
  } catch (error) {
    doc.destroy();
    await completion;
    if (error instanceof WorkReportPdfRenderError) throw error;
    throw failure ?? new WorkReportPdfRenderError('renderFailed');
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}
