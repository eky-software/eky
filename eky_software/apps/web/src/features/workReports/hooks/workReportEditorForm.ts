import type { WorkReportDetail, WorkReportField, WorkReportWorkingContent } from '@eky/api-client';

type Entry = WorkReportWorkingContent['entries'][number];
type Material = NonNullable<Entry['materials']>[number];
export type MaterialDraft = Omit<Material, 'quantityHundredths'> & { quantity: string };
export type EntryDraft = Omit<Entry, 'materials' | 'workHoursHundredths'> & {
  hours: string;
  materials?: MaterialDraft[];
};
export type WorkingDraft = Omit<WorkReportWorkingContent, 'entries'> & { entries: EntryDraft[] };

export const editorLimits = Object.freeze({
  title: 200, site: 500, description: 5_000, material: 5_000, unit: 8,
  notes: 10_000, entries: 200, materials: 500, hours: 2_400, quantity: 99_999_999,
});

export type FieldIssue = {
  field: WorkReportField;
  reason: 'text' | 'required' | 'hundredths' | 'date' | 'unit' | 'server';
  entryId?: string;
  materialId?: string;
};

export function toWorkingDraft(content: WorkReportDetail['content'], createId: () => string): WorkingDraft {
  const { title, site, entries } = content.value;
  return {
    title, site: { ...site },
    entries: entries.map(entry => ({
      entryId: 'entryId' in entry ? entry.entryId : createId(),
      ...(entry.workDate === undefined ? {} : { workDate: entry.workDate }),
      ...(entry.description === undefined ? {} : { description: entry.description }),
      hours: displayHundredths(entry.workHoursHundredths),
      ...(entry.materials === undefined ? {} : {
        materials: entry.materials.map(material => ({
          materialId: 'materialId' in material ? (material as Material).materialId : createId(),
          name: material.name, quantity: displayHundredths(material.quantityHundredths), unit: material.unit,
        })),
      }),
    })),
  };
}

export function validEditorText(text: string, max: number): boolean {
  return text.length <= max && !/[\uD800-\uDFFF]/u.test(text);
}

export function hasEditorText(text: string | undefined): boolean {
  return text !== undefined && /[^\p{White_Space}\uFEFF]/u.test(text);
}

function displayHundredths(value: number | undefined): string {
  return value === undefined ? '' : String(value / 100).replace('.', ',');
}

function parseHundredths(value: string, max: number): number | undefined {
  const match = /^(\d+)(?:[,.](\d{1,2}))?$/u.exec(value);
  if (!match || match[0] !== value) return undefined;
  const parsed = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  return Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= max ? parsed : undefined;
}

export function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(value) || value.startsWith('0000')) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

export function inspectWorkingDraft(draft: WorkingDraft): { content: WorkReportWorkingContent; issues: FieldIssue[] } {
  const issues: FieldIssue[] = [];
  const { title, site } = draft;
  const text = (value: string | undefined, max: number, issue: Omit<FieldIssue, 'reason'>, required = false) => {
    if (required && !hasEditorText(value)) issues.push({ ...issue, reason: 'required' });
    else if (value !== undefined && !validEditorText(value, max)) issues.push({ ...issue, reason: 'text' });
  };
  text(title, editorLimits.title, { field: 'title' }, true);
  for (const field of ['name', 'address', 'organizationName'] as const) {
    text(site[field], editorLimits.site, { field: `site.${field}` });
  }
  if (!hasEditorText(site.name) && !hasEditorText(site.address)) issues.push({ field: 'site', reason: 'required' });
  if (draft.entries.length > editorLimits.entries ||
    draft.entries.reduce((total, entry) => total + (entry.materials?.length ?? 0), 0) > editorLimits.materials) {
    issues.push({ field: 'entries', reason: 'server' });
  }
  const entries = draft.entries.map(({ entryId, workDate, description, hours, materials }) => {
    const usableDate = workDate && validDate(workDate);
    if (workDate && !usableDate) issues.push({ field: 'entry.workDate', entryId, reason: 'date' });
    text(description, editorLimits.description, { field: 'entry.description', entryId });
    const workHoursHundredths = parseHundredths(hours, editorLimits.hours);
    if (hours !== '' && workHoursHundredths === undefined) {
      issues.push({ field: 'entry.workHoursHundredths', entryId, reason: 'hundredths' });
    }
    return {
      entryId,
      ...(usableDate ? { workDate } : {}),
      ...(description === undefined ? {} : { description }),
      ...(workHoursHundredths === undefined ? {} : { workHoursHundredths }),
      ...(materials === undefined ? {} : { materials: materials.flatMap(({ materialId, name, quantity, unit }) => {
        text(name, editorLimits.material, { field: 'material.name', entryId, materialId }, true);
        const quantityHundredths = parseHundredths(quantity, editorLimits.quantity);
        if (quantityHundredths === undefined) {
          issues.push({ field: 'material.quantityHundredths', entryId, materialId, reason: 'hundredths' });
        }
        if (!validEditorText(unit, editorLimits.unit) || !/^[\p{L}\p{N}.-]+$/u.test(unit) || /\s/u.test(unit)) {
          issues.push({ field: 'material.unit', entryId, materialId, reason: 'unit' });
        }
        return quantityHundredths === undefined ? [] : [{ materialId, name, quantityHundredths, unit }];
      }) }),
    };
  });
  // Only the summary may use the valid subset while a field is being edited.
  return { content: { title, site, entries }, issues };
}

export function sameEditorValue(left: unknown, right: unknown): boolean {
  const canonical = (_key: string, value: unknown) =>
    value !== null && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a === b ? 0 : 1))
      : value;
  return JSON.stringify(left, canonical) === JSON.stringify(right, canonical);
}

export function matchesWorkingContent(report: WorkReportDetail, value: WorkReportWorkingContent): boolean {
  const entries = report.content.source === 'workingCopy' ? value.entries
    : value.entries.map(({ entryId: _, materials, ...entry }) => ({
      ...entry,
      ...(materials === undefined ? {} : { materials: materials.map(({ materialId: _, ...material }) => material) }),
    }));
  // The read projection omits empty material lists; the frozen PUT does not.
  return sameEditorValue(
    { ...report.content.value, entries: report.content.value.entries.map(entry => omitEmptyMaterials(entry)) },
    { ...value, entries: entries.map(entry => omitEmptyMaterials(entry)) },
  );
}

function omitEmptyMaterials<T extends { materials?: readonly unknown[] }>({ materials, ...entry }: T) {
  return materials?.length ? { ...entry, materials } : entry;
}
