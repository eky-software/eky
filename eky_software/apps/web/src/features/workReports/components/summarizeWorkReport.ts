import type { WorkReportContent } from '@eky/api-client';

export function summarizeWorkReport(entries: WorkReportContent['entries']) {
  let firstDate: string | undefined;
  let lastDate: string | undefined;
  let hours: number | undefined;
  const materials = new Map<string, NonNullable<WorkReportContent['entries'][number]['materials']>[number]>();
  for (const entry of entries) {
    if (entry.workDate !== undefined) {
      if (firstDate === undefined || entry.workDate < firstDate) firstDate = entry.workDate;
      if (lastDate === undefined || entry.workDate > lastDate) lastDate = entry.workDate;
    }
    if (entry.workHoursHundredths !== undefined) hours = (hours ?? 0) + entry.workHoursHundredths;
    for (const material of entry.materials ?? []) {
      const key = JSON.stringify([material.name, material.unit]);
      const total = materials.get(key);
      materials.set(key, {
        name: material.name,
        unit: material.unit,
        quantityHundredths: (total?.quantityHundredths ?? 0) + material.quantityHundredths,
      });
    }
  }
  // The client caps both row counts and each integer amount, so these sums stay exact.
  return { firstDate, lastDate, hours, materials: [...materials.values()] };
}
