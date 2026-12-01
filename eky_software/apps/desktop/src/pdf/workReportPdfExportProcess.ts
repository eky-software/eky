import { spawn } from 'node:child_process';
import { win32 } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

import { workReportPdfByteLimit } from './workReportPdfProtocol.js';

const states = ['saved', 'savedCleanupPending', 'exists', 'unsupportedDestination', 'failed', 'unknown'] as const;
export type WorkReportPdfExportOutcome = (typeof states)[number];

export interface WorkReportPdfExportInput {
  readonly destination: string;
  readonly protectedRoots: readonly string[];
  readonly bytes: Uint8Array;
}

const length = (value: number) => {
  const encoded = Buffer.alloc(4);
  encoded.writeUInt32LE(value);
  return encoded;
};

function dosPath(value: string): Buffer | undefined {
  if (typeof value !== 'string' || !/^[A-Za-z]:\\[^\0]*$/u.test(value) || !win32.isAbsolute(value)) return undefined;
  const encoded = Buffer.from(value, 'utf8');
  return encoded.length <= 32_767 && encoded.toString('utf8') === value ? encoded : undefined;
}

// Paths and PDF bytes travel only through the private stdin pipe.
export function encodeWorkReportPdfExport(input: WorkReportPdfExportInput): readonly Buffer[] | undefined {
  if (input.protectedRoots.length < 1 || input.protectedRoots.length > 256 ||
      input.bytes.byteLength < 1 || input.bytes.byteLength > workReportPdfByteLimit) return undefined;
  const destination = dosPath(input.destination);
  if (!destination || !/\.pdf$/iu.test(input.destination)) return undefined;
  const paths = [destination];
  for (const root of input.protectedRoots) {
    const encoded = dosPath(root);
    if (!encoded) return undefined;
    paths.push(encoded);
  }
  return [Buffer.from('EKYPDF1\n', 'ascii'), length(input.protectedRoots.length),
    ...paths.flatMap(path => [length(path.length), path]), length(input.bytes.byteLength),
    Buffer.from(input.bytes.buffer, input.bytes.byteOffset, input.bytes.byteLength)];
}

export function readWorkReportPdfExportOutcome(
  output: Buffer, code: number | null, signal: NodeJS.Signals | null, deliveryComplete: boolean,
): WorkReportPdfExportOutcome {
  if (code !== 0 || signal !== null || output.length > 24) return 'unknown';
  const exact = states.find(state => output.equals(Buffer.from(state + '\n', 'ascii')));
  if (!deliveryComplete && (exact === 'saved' || exact === 'savedCleanupPending')) return 'unknown';
  return exact ?? 'unknown';
}

export function publishWorkReportPdfWithHelper(
  executable: string, input: WorkReportPdfExportInput,
): Promise<WorkReportPdfExportOutcome> {
  if (!dosPath(executable) || win32.basename(executable) !== 'EkyWorkReportPdfExport.exe') {
    return Promise.resolve('unknown');
  }
  const chunks = encodeWorkReportPdfExport(input);
  if (!chunks) return Promise.resolve('unsupportedDestination');
  let child;
  try {
    child = spawn(executable, [], {
      shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], cwd: win32.dirname(executable),
      env: process.env.SystemRoot === undefined ? {} : { SystemRoot: process.env.SystemRoot },
    });
  } catch { return Promise.resolve('unknown'); }
  let output = Buffer.alloc(0);
  let uncertain = false;
  child.once('error', () => { uncertain = true; });
  child.stdout.on('error', () => { uncertain = true; });
  child.stderr.on('error', () => { uncertain = true; });
  child.stderr.resume(); // Never surface or persist stderr.
  child.stdout.on('data', (chunk: Buffer) => {
    if (uncertain) return;
    if (chunk.length > 24 - output.length) { uncertain = true; return; }
    output = Buffer.concat([output, chunk]);
  });
  const closed = new Promise<[number | null, NodeJS.Signals | null]>(resolve => {
    child.once('close', (code, signal) => resolve([code, signal]));
  });
  const delivered = pipeline(Readable.from(chunks), child.stdin).then(() => true, () => false);
  return Promise.all([closed, delivered]).then(([[code, signal], complete]) =>
    uncertain ? 'unknown' : readWorkReportPdfExportOutcome(output, code, signal, complete));
}
