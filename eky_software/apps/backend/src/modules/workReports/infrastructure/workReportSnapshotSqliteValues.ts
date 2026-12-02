import { createActorContext } from '@eky/auth';

import { workReportIdPattern } from '../domain/workReportV1.js';

const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export function invalidSnapshot(): never {
  throw new Error('invalidWorkReportSnapshot');
}

// Only fixed, module-owned column names are used here. An out-of-bounds or
// non-TEXT cell yields a number so it cannot masquerade as an optional NULL.
export function boundedTextColumn(column: string, maximumBytes: number): string {
  return `CASE WHEN ${column} IS NULL THEN NULL
    WHEN typeof(${column}) = 'text' AND length(CAST(${column} AS BLOB)) <= ${maximumBytes}
      THEN CAST(${column} AS BLOB) ELSE 0 END AS ${column}`;
}

export function readText(value: unknown): string {
  if (!Buffer.isBuffer(value)) return invalidSnapshot();
  return decoder.decode(value);
}

export function readOptionalText(value: unknown): string | null {
  return value === null ? null : readText(value);
}

export function readUuid(value: unknown): string {
  const id = readText(value);
  if (!workReportIdPattern.test(id)) return invalidSnapshot();
  return id;
}

export function readOptionalUuid(value: unknown): string | null {
  return value === null ? null : readUuid(value);
}

export function readActorId(value: unknown, companyId: string): string {
  const actorId = readText(value);
  const identity = createActorContext({ actorId, companyId, authenticationMode: 'local', permissions: [] });
  if (identity.actorId !== actorId || identity.companyId !== companyId) return invalidSnapshot();
  return actorId;
}

export function readLocalTime(value: unknown): string {
  const time = readText(value);
  const date = new Date(time);
  if (time.length !== 24 || !Number.isFinite(date.getTime()) || date.toISOString() !== time) return invalidSnapshot();
  return time;
}

export function integerColumn(column: string): string {
  return `CASE WHEN ${column} IS NULL OR typeof(${column}) = 'integer' THEN ${column}
    ELSE 'invalid' END AS ${column}`;
}
