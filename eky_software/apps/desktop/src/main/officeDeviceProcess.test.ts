import { EventEmitter } from 'node:events';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createOfficeDeviceProcess } from './officeDeviceProcess.js';

const boundary = vi.hoisted(() => ({ fork: vi.fn(), check: vi.fn(), makeTemp: vi.fn(), remove: vi.fn() }));
vi.mock('electron', () => ({ app: { getPath: () => 'synthetic-user-temp' }, utilityProcess: { fork: boundary.fork } }));
vi.mock('./officeDeviceArchive.js', () => ({ assertPackedOfficeDeviceEntry: boundary.check }));
vi.mock('./officeDeviceTemp.js', () => ({ createOfficeDeviceTemp: boundary.makeTemp }));
const archive = resolve('resources', 'app.asar');
const entry = join(archive, 'dist', 'main', 'officeDeviceUtility.js');
const scratch = resolve('synthetic-user-temp', 'owned-run');

class Child extends EventEmitter {
  postMessage = vi.fn();
  kill = vi.fn(() => true);
}

function fixture() {
  const child = new Child();
  boundary.fork.mockReturnValue(child);
  return { child, run: createOfficeDeviceProcess(archive), controller: new AbortController() };
}

async function flushSetup() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

beforeEach(() => {
  boundary.fork.mockReset();
  boundary.check.mockReset().mockResolvedValue({ path: entry, size: 1000 });
  boundary.remove.mockReset().mockResolvedValue(undefined);
  boundary.makeTemp.mockReset().mockResolvedValue({ path: scratch, remove: boundary.remove });
});
afterEach(() => vi.useRealTimers());

it('passes only the operation to the utility and waits for clean exit and deletion', async () => {
  const { child, run, controller } = fixture();
  const original = Buffer.alloc(32, 7);
  const completion = vi.fn();
  let confirmRemoval!: () => void;
  boundary.remove.mockImplementationOnce(() => new Promise<void>(resolve => { confirmRemoval = resolve; }));
  const result = run({ op: 'sign', digest: original }, controller.signal).then(completion);
  original.fill(0);
  await flushSetup();
  expect(boundary.check).toHaveBeenCalledWith(archive, 'dist/main/officeDeviceUtility.js');
  expect(boundary.makeTemp).toHaveBeenCalledWith('synthetic-user-temp');
  expect(boundary.fork).toHaveBeenCalledWith(entry, [], expect.objectContaining({ stdio: 'ignore', execArgv: [] }));
  const options = boundary.fork.mock.calls[0]?.[2];
  expect(options.env).not.toHaveProperty('NODE_OPTIONS');
  expect(options.env).not.toHaveProperty('PATH');
  expect(options.env).toMatchObject({ TEMP: scratch, TMP: scratch });
  child.emit('spawn');
  expect(child.postMessage).toHaveBeenLastCalledWith({ op: 'sign', digest: Buffer.alloc(32, 7) });
  child.emit('message', new Uint8Array(64).fill(8));
  expect(child.postMessage).toHaveBeenLastCalledWith('received');
  expect(boundary.remove).not.toHaveBeenCalled();
  child.emit('exit', 0);
  await flushSetup();
  expect(completion).not.toHaveBeenCalled();
  expect(boundary.remove).toHaveBeenCalledOnce();
  confirmRemoval();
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
  expect(boundary.makeTemp).not.toHaveBeenCalled();
});

it.each(['bad_size', 'duplicate', 'nonzero_exit', 'timeout', 'abort'] as const)('removes scratch after %s and observed exit', async fault => {
  vi.useFakeTimers();
  const { child, run, controller } = fixture();
  const observed = expect(run({ op: 'readPublic' }, controller.signal)).rejects.toThrow('office_device_unavailable');
  await flushSetup();
  child.emit('spawn');
  if (fault === 'bad_size') child.emit('message', new Uint8Array(64));
  if (fault === 'duplicate') {
    child.emit('message', new Uint8Array(91));
    child.emit('message', new Uint8Array(91));
  }
  if (fault === 'nonzero_exit') child.emit('message', new Uint8Array(91));
  if (fault === 'timeout') await vi.advanceTimersByTimeAsync(5000);
  if (fault === 'abort') controller.abort();
  if (fault !== 'nonzero_exit') expect(child.kill).toHaveBeenCalledOnce();
  expect(boundary.remove).not.toHaveBeenCalled();
  child.emit('exit', 1);
  await observed;
  expect(boundary.remove).toHaveBeenCalledOnce();
});

it('kills a cancelled process when it becomes available and then cleans its scratch', async () => {
  const { child, run, controller } = fixture();
  child.kill.mockReturnValueOnce(false);
  const observed = expect(run({ op: 'readPublic' }, controller.signal)).rejects.toThrow('office_device_unavailable');
  await flushSetup();
  controller.abort();
  child.emit('spawn');
  expect(child.kill).toHaveBeenCalledTimes(2);
  expect(child.postMessage).not.toHaveBeenCalled();
  child.emit('exit', 1);
  await observed;
  expect(boundary.remove).toHaveBeenCalledOnce();
});

it('cleans a prepared directory if fork throws', async () => {
  const { run, controller } = fixture();
  boundary.fork.mockImplementationOnce(() => { throw new Error('test spawn failure'); });
  await expect(run({ op: 'readPublic' }, controller.signal)).rejects.toThrow('office_device_unavailable');
  expect(boundary.remove).toHaveBeenCalledOnce();
});

it('cleans a directory that arrives after cancellation and never forks', async () => {
  const { run, controller } = fixture();
  let confirmPreparation!: () => void;
  boundary.makeTemp.mockImplementationOnce(() => new Promise(resolve => {
    confirmPreparation = () => resolve({ path: scratch, remove: boundary.remove });
  }));
  const observed = expect(run({ op: 'readPublic' }, controller.signal)).rejects.toThrow('office_device_unavailable');
  await flushSetup();
  controller.abort();
  confirmPreparation();
  await observed;
  expect(boundary.fork).not.toHaveBeenCalled();
  expect(boundary.remove).toHaveBeenCalledOnce();
});

it('reports cleanup failure instead of returning a signature', async () => {
  const { child, run, controller } = fixture();
  boundary.remove.mockRejectedValueOnce(new Error('private temporary path'));
  const observed = expect(run({ op: 'readPublic' }, controller.signal)).rejects.toThrow('office_device_cleanup_unverified');
  await flushSetup();
  child.emit('spawn');
  child.emit('message', new Uint8Array(91));
  child.emit('exit', 0);
  await observed;
});

it('bounds concurrent work and cleans late-exiting children after reporting uncertainty', async () => {
  vi.useFakeTimers();
  const { child, run, controller } = fixture();
  const second = new Child();
  boundary.fork.mockReturnValueOnce(child).mockReturnValueOnce(second);
  const firstResult = expect(run({ op: 'readPublic' }, controller.signal)).rejects.toThrow('office_device_cleanup_unverified');
  const secondResult = expect(run({ op: 'readPublic' }, controller.signal)).rejects.toThrow('office_device_cleanup_unverified');
  await flushSetup();
  controller.abort();
  await vi.advanceTimersByTimeAsync(1500);
  await Promise.all([firstResult, secondResult]);
  await expect(run({ op: 'readPublic' }, new AbortController().signal)).rejects.toThrow('office_device_unavailable');
  expect(boundary.fork).toHaveBeenCalledTimes(2);
  expect(boundary.remove).not.toHaveBeenCalled();
  child.emit('exit', 1);
  second.emit('exit', 1);
  await flushSetup();
  expect(boundary.remove).toHaveBeenCalledTimes(2);
});
