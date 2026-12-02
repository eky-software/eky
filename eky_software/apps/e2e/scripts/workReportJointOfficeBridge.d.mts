export function openWorkReportJointOfficeBridge(
  readPage: (signal: AbortSignal) => Promise<Uint8Array>,
  options: { maximumBytes: number; signal: AbortSignal },
): Promise<{
  channel: { port: number; key: string };
  completed(): number;
  close(): Promise<void>;
}>;
