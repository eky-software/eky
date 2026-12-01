export function readSyntheticWorkReportPdfPages(pdf: Buffer): string[];
export function readSyntheticWorkReportPdfText(pdf: Buffer): string;
export function readSyntheticWorkReportPdfRuns(pdf: Buffer): { text: string; x: number; y: number }[][];
export function readSyntheticWorkReportPdfDrawing(pdf: Buffer): {
  runs: { text: string; x: number; y: number }[];
  horizontalRules: { start: number; end: number; top: number }[];
}[];
