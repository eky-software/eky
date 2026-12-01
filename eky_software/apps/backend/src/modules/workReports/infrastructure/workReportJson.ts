import { invalidWorkReportNumericPrecision } from '../application/workReportSaveFields.js';

const maximumDepth = 16;
const unsignedIntegerToken = /^(?:0|[1-9][0-9]{0,15})$/u;
const integerToken = /^-?(?:0|[1-9][0-9]*)$/u;
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export function parseBoundedWorkReportJson(bytes: Uint8Array, maximumBytes: number): unknown {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength > maximumBytes) throw new Error('invalidWorkReportJson');
  try {
    const source = decoder.decode(bytes);
    checkContainers(source);
    return JSON.parse(source, (key: string, value: unknown, context?: { source?: string }) => {
      if (/[\uD800-\uDFFF]/u.test(key) ||
        (typeof value === 'string' && /[\uD800-\uDFFF]/u.test(value))) {
        throw new Error('invalidWorkReportJson');
      }
      if (typeof value === 'number' &&
        (!unsignedIntegerToken.test(context?.source ?? '') || !Number.isSafeInteger(value))) {
        throw new Error('invalidWorkReportJson');
      }
      return value;
    });
  } catch {
    throw new Error('invalidWorkReportJson');
  }
}

export function parseWorkReportSaveJson(bytes: Uint8Array): unknown {
  const source = decoder.decode(bytes);
  checkContainers(source);
  return JSON.parse(source, (key: string, value: unknown, context?: { source?: string }) => {
    // Preserve the numeric syntax verdict before rounding can hide a fraction.
    if ((key === 'workHoursHundredths' || key === 'quantityHundredths') &&
      typeof value === 'number' && !integerToken.test(context?.source ?? '')) {
      return invalidWorkReportNumericPrecision;
    }
    return value;
  });
}

// JSON.parse validates grammar; this scan rejects duplicate keys and depth
// before parsing can discard a key or allocate a deeply nested object.
function checkContainers(source: string): void {
  const stack: (Set<string> | null)[] = [];
  const colon = /[ \t\r\n]*:/y;
  let offset = 0;
  while (offset < source.length) {
    const start = offset;
    const char = source[offset++];
    if (char === '{' || char === '[') {
      if (stack.length >= maximumDepth) throw new Error('invalidWorkReportJson');
      stack.push(char === '{' ? new Set() : null);
    } else if (char === '}' || char === ']') {
      const current = stack.pop();
      if (current === undefined || (char === ']') !== (current === null)) throw new Error('invalidWorkReportJson');
    } else if (char === '"') {
      while (offset < source.length && source[offset] !== '"') offset += source[offset] === '\\' ? 2 : 1;
      if (offset === source.length || source[offset] !== '"') throw new Error('invalidWorkReportJson');
      offset += 1;
      colon.lastIndex = offset;
      if (colon.test(source)) {
        const keys = stack.at(-1);
        const key: string = JSON.parse(source.slice(start, offset));
        if (!keys || keys.has(key)) throw new Error('invalidWorkReportJson');
        keys.add(key);
      }
    }
  }
  if (stack.length !== 0) throw new Error('invalidWorkReportJson');
}
