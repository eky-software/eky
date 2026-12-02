import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';

import { expect, it, vi } from 'vitest';

import { encodeWorkReportPdfExport, publishWorkReportPdfWithHelper } from './workReportPdfExportProcess.js';

vi.mock('node:child_process', () => ({ spawn: vi.fn() }));

it('never searches PATH for an unqualified helper', async () => {
  vi.mocked(spawn).mockClear();
  expect(await publishWorkReportPdfWithHelper('EkyWorkReportPdfExport.exe', {
    destination: 'C:\\reports\\synthetic.pdf', protectedRoots: ['C:\\installed'], bytes: new Uint8Array([1]),
  })).toBe('unknown');
  expect(spawn).not.toHaveBeenCalled();
});

it('hands the child only private pipe data and waits for close after the correct result line', async () => {
  const stdin = new PassThrough();
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const child = Object.assign(new EventEmitter(), { stdin, stdout, stderr });
  const exe = 'C:\\installed\\resources\\desktop-runtime\\workReportPdfExport\\EkyWorkReportPdfExport.exe';
  vi.mocked(spawn).mockReturnValue(child as unknown as ReturnType<typeof spawn>);
  const received: Buffer[] = [];
  stdin.on('data', (chunk: Buffer) => received.push(chunk));
  const complete = new Promise<void>(resolve => stdin.once('end', resolve));
  const input = { destination: 'C:\\reports\\synthetic.pdf', protectedRoots: ['C:\\installed'],
    bytes: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d]) };
  const settled = vi.fn();
  const result = publishWorkReportPdfWithHelper(exe, input).then(settled);
  await complete;
  expect(Buffer.concat(received)).toEqual(Buffer.concat(encodeWorkReportPdfExport(input)!));
  expect(spawn).toHaveBeenCalledExactlyOnceWith(exe, [], {
    cwd: 'C:\\installed\\resources\\desktop-runtime\\workReportPdfExport',
    env: process.env.SystemRoot === undefined ? {} : { SystemRoot: process.env.SystemRoot },
    shell: false, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true,
  });
  stdout.write('sav');
  stdout.end('ed\n');
  stderr.end('synthetic private diagnostic');
  child.emit('exit', 0, null);
  expect(settled).not.toHaveBeenCalled();
  child.emit('close', 0, null);
  await result;
  expect(settled).toHaveBeenCalledExactlyOnceWith('saved');
});
