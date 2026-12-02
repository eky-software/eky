import { inflateSync } from 'node:zlib';

const winAnsi = new TextDecoder('windows-1252', { fatal: true });
const utf16 = new TextDecoder('utf-16be', { fatal: true });

// Test-only reader for the classic xref, page streams and fonts emitted by PDFKit.
// Its inputs are synthetic PDFs produced by the tests, including the older WinAnsi samples.
export function readSyntheticWorkReportPdfDrawing(pdf) {
  const source = pdf.toString('latin1');
  const xref = /startxref\n(\d+)\n%%EOF\s*$/u.exec(source)?.[1];
  if (!source.startsWith('%PDF-') || xref === undefined) throw new Error('WR_PDF_FIXTURE_FORMAT');
  const trailer = source.slice(Number(xref));
  const rows = /^xref\n0 \d+\n([\s\S]+?)trailer\n/u.exec(trailer)?.[1]?.trimEnd().split('\n');
  if (rows === undefined) throw new Error('WR_PDF_FIXTURE_XREF');

  function objectOffset(id) {
    const offset = Number(rows[id]?.slice(0, 10));
    if (!Number.isSafeInteger(offset) || !source.startsWith(id + ' 0 obj\n', offset)) {
      throw new Error('WR_PDF_FIXTURE_OBJECT');
    }
    return offset;
  }

  function dictionary(id) {
    const start = objectOffset(id);
    const end = source.indexOf('\nendobj\n', start);
    if (end === -1) throw new Error('WR_PDF_FIXTURE_DICTIONARY');
    return source.slice(start, end);
  }

  function stream(id) {
    const start = objectOffset(id);
    const header = /\/Length (\d+)\n\/Filter \/FlateDecode\n>>\nstream\n/u.exec(source.slice(start, start + 256));
    if (header === null) throw new Error('WR_PDF_FIXTURE_STREAM');
    const from = start + header.index + header[0].length;
    const end = from + Number(header[1]);
    if (!source.startsWith('\nendstream', end)) throw new Error('WR_PDF_FIXTURE_STREAM_LENGTH');
    return inflateSync(pdf.subarray(from, end), { maxOutputLength: 1024 * 1024 }).toString('ascii');
  }

  const fontDecoders = new Map();
  function decodeFont(id) {
    const cached = fontDecoders.get(id);
    if (cached !== undefined) return cached;
    const font = dictionary(id);
    let decoder;
    if (font.includes('/Encoding /WinAnsiEncoding')) {
      decoder = hex => winAnsi.decode(Buffer.from(hex.length % 2 === 0 ? hex : hex + '0', 'hex'));
    } else if (font.includes('/Encoding /Identity-H')) {
      const cmap = stream(reference(font, 'ToUnicode'));
      const characters = new Map();
      // PDFKit writes array-form bfrange entries with UTF-16BE destinations.
      for (const [, first, last, destinations] of cmap.matchAll(/<([\da-f]{4})>\s*<([\da-f]{4})>\s*\[([^\]]*)\]/gu)) {
        const start = Number.parseInt(first, 16);
        const values = [...destinations.matchAll(/<([\da-f]+)>/gu)];
        if (Number.parseInt(last, 16) - start + 1 !== values.length) {
          throw new Error('WR_PDF_FIXTURE_CMAP_RANGE');
        }
        for (const [index, [, hex]] of values.entries()) {
          characters.set(start + index, utf16.decode(Buffer.from(hex, 'hex')));
        }
      }
      if (characters.size === 0) throw new Error('WR_PDF_FIXTURE_CMAP');
      decoder = hex => {
        if (hex.length % 4 !== 0) throw new Error('WR_PDF_FIXTURE_CID_WIDTH');
        let text = '';
        for (const value of hex.match(/[\da-f]{4}/gu) ?? []) {
          const cid = Number.parseInt(value, 16);
          const character = characters.get(cid);
          if (cid === 0 || character === undefined) throw new Error('WR_PDF_FIXTURE_CID');
          text += character;
        }
        return text;
      };
    } else {
      throw new Error('WR_PDF_FIXTURE_FONT');
    }
    fontDecoders.set(id, decoder);
    return decoder;
  }

  const root = dictionary(reference(trailer, 'Root'));
  const pages = dictionary(reference(root, 'Pages'));
  const kids = /\/Kids \[([^\]]*)\]/u.exec(pages)?.[1];
  if (kids === undefined) throw new Error('WR_PDF_FIXTURE_PAGES');
  const pageIds = [...kids.matchAll(/(\d+) 0 R/gu)].map(([, id]) => Number(id));
  if (pageIds.length === 0 || pageIds.length > 16) throw new Error('WR_PDF_FIXTURE_PAGE_COUNT');

  return pageIds.map(pageId => {
    const page = dictionary(pageId);
    const resources = dictionary(reference(page, 'Resources'));
    const fonts = /\/Font <<([\s\S]*?)>>/u.exec(resources)?.[1] ?? '';
    const fontIds = new Map([...fonts.matchAll(/\/(F\d+) (\d+) 0 R/gu)].map(([, key, id]) => [key, Number(id)]));
    const fragments = [];
    let decode;
    let x = 0;
    let y = 0;
    const operators = stream(reference(page, 'Contents'));
    for (const [, key, runs, left, baseline] of operators.matchAll(
      /^\/(F\d+) [\d.]+ Tf$|^\[(.*)\] TJ$|^1 0 0 1 ([-\d.]+) ([-\d.]+) Tm$/gmu,
    )) {
      if (left !== undefined) { x = Number(left); y = Number(baseline); continue; }
      if (key !== undefined) {
        const id = fontIds.get(key);
        if (id === undefined) throw new Error('WR_PDF_FIXTURE_FONT_REFERENCE');
        decode = decodeFont(id);
        continue;
      }
      if (decode === undefined) throw new Error('WR_PDF_FIXTURE_FONT_SELECTION');
      const text = [...runs.matchAll(/<([\da-f]+)>/gu)].map(([, run]) => decode(run)).join('');
      fragments.push({ text, x, y });
    }
    const horizontalRules = [...operators.matchAll(/^([-\d.]+) ([-\d.]+) m\n([-\d.]+) \2 l\nS$/gmu)]
      .map(([, start, top, end]) => ({ start: Number(start), end: Number(end), top: Number(top) }));
    return { runs: fragments, horizontalRules };
  });
}

function reference(dictionary, name) {
  const id = new RegExp('/' + name + ' (\\d+) 0 R', 'u').exec(dictionary)?.[1];
  if (id === undefined) throw new Error('WR_PDF_FIXTURE_REFERENCE');
  return Number(id);
}

export function readSyntheticWorkReportPdfText(pdf) {
  return readSyntheticWorkReportPdfPages(pdf).join('\n');
}

export function readSyntheticWorkReportPdfPages(pdf) {
  return readSyntheticWorkReportPdfRuns(pdf).map(page => page.map(({ text }) => text).join('\n'));
}

export function readSyntheticWorkReportPdfRuns(pdf) {
  return readSyntheticWorkReportPdfDrawing(pdf).map(page => page.runs);
}
