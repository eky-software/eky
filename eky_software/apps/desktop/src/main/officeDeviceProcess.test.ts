import { EventEmitter } from 'node:events';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createOfficeDeviceProcess } from './officeDeviceProcess.js';

const boundary = vi.hoisted(() => ({ fork: vi.fn(), check: vi.fn() }));
vi.mock('electron', () => ({ utilityProcess: { fork: boundary.fork } }));
vi.mock('./officeDeviceArchive.js', () => ({ assertPackedOfficeDeviceEntry: boundary.check }));
const archive = resolve('resources', 'app.asar');
const entry = join(archive, 'dist', 'main', 'officeDeviceUtility.js');

class Child extends EventEmitter {
  postMessage = vi.fn();
  kill = vi.fn(() => true);
}

function fixture() {
  const child = new Child();
  boundary.fork.mockReturnValue(child);
  return { child, run: createOfficeDeviceProcess(archive), controller: new AbortController() };
}

beforeEach(() => {
  boundary.fork.mockReset();
  boundary.check.mockReset().mockResolvedValue({ path: entry, size: 1000 });
});
afterEach(() => vi.useRealTimers());

it('passes only the operation to the packaged utility and waits for clean exit after reply', async () => {
  const { child, run, controller } = fixture();
  const original = Buffer.alloc(32, 7);
  const completion = vi.fn();
  const result = run({ op: 'sign', digest: original }, controller.signal).then(completion);
  original.fill(0);
  await Promise.resolve();
  expect(boundary.check).toHaveBeenCalledWith(archive, 'dist/main/officeDeviceUtility.js');
  expect(boundary.fork).toHaveBeenCalledWith(entry, [], expect.objectContaining({ stdio: 'ignore', execArgv: [] }));
  const options = boundary.fork.mock.calls[0]?.[2];
  expect(options.env).not.toHaveProperty('NODE_OPTIONS');
  expect(options.env).not.toHaveProperty('PATH');
  child.emit('spawn');
  expect(child.postMessage).toHaveBeenLastCalledWith({ op: 'sign', digest: Buffer.alloc(32, 7) });
  child.emit('message', new Uint8Array(64).fill(8));
  expect(child.postMessage).toHaveBeenLastCalledWith('received');
  expect(completion).not.toHaveBeenCalled();
  child.emit('exit', 0);
  await result;
  expect(completion).toHaveBeenCalledWith(Buffer.alloc(64, 8));
  expect(child.kill).not.toHaveBeenCalled();
});

it('rejects before fork if packed entry validation fails or cancellation wins', async () => {
  const { run, controller } = fixture();
  boundary.check.mockRejectedValueOnce(new Error('private ambient path'));
  await expect(run({ op: 'readPublic' }, controller.signal)).rejects.toThrow('office_device_unavailable');
  const pending = run({ op: 'readPublic' }, controller.signal);
  controller.abort();
  await expect(pending).rejects.toThrow('office_device_unavailable');
  expect(boundary.fork).not.toHaveBeenCalled();
});

it.each(['bad_size', 'duplicate', 'nonzero_exit', 'timeout', 'abort'] as const)('fails closed on %s', async fault => {
  vi.useFakeTimers();
  const { child, run, controller } = fixture();
  const observed = expect(run({ op: 'readPublic' }, controller.signal)).rejects.toThrow('office_device_unavailable');
  await Promise.resolve();
  child.emit('spawn');
  if (fault === 'bad_size') child.emit('message', new Uint8Array(64));
  if (fault === 'duplicate') {
    child.emit('message', new Uint8Array(91));
    child.emit('message', new Uint8Array(91));
  }
  if (fault === 'nonzero_exit') {
    child.emit('message', new Uint8Array(91));
    child.emit('exit', 1);
  }
  if (fault === 'timeout') await vi.advanceTimersByTimeAsync(5000);
  if (fault === 'abort') controller.abort();
  await observed;
  if (fault !== 'nonzero_exit') {
    expect(child.kill).toHaveBeenCalledOnce();
    child.emit('exit', 1);
  }
});

it('bounds concurrent work and holds killed slots until exit', async () => {
  const { child, run, controller } = fixture();
  const second = new Child();
  boundary.fork.mockReturnValueOnce(child).mockReturnValueOnce(second);
  const firstResult = expect(run({ op: 'readPublic' }, controller.signal)).rejects.toThrow('office_device_unavailable');
  const secondResult = expect(run({ op: 'readPublic' }, controller.signal)).rejects.toThrow('office_device_unavailable');
  await Promise.resolve();
  controller.abort();
  await Promise.all([firstResult, secondResult]);
  await expect(run({ op: 'readPublic' }, new AbortController().signal)).rejects.toThrow('office_device_unavailable');
  expect(boundary.fork).toHaveBeenCalledTimes(2);
  child.emit('exit', 1);
  second.emit('exit', 1);
});
