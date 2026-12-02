import type { WorkReportV1 } from './workReportV1.js';

type OriginalEntry = WorkReportV1['entries'][number];
type OriginalMaterial = NonNullable<OriginalEntry['materials']>[number];

export interface WorkingReportMaterial extends OriginalMaterial { materialId: string }
export interface WorkingReportEntry extends Omit<OriginalEntry, 'workDate' | 'materials'> {
  entryId: string;
  workDate?: string;
  materials?: WorkingReportMaterial[];
}
export type WorkingReportContent = Pick<WorkReportV1, 'title' | 'site'> & { entries: WorkingReportEntry[] };

export const workReportMaxEntries = 200;
export const workReportMaxMaterials = 500;
export const workReportMaxOfficeNotesLength = 10_000;
