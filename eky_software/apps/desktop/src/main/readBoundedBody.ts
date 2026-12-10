export async function readBoundedBody(
  body: ReadableStream<Uint8Array>,
  maximumBytes: number,
  isCurrent: () => boolean,
  signal?: AbortSignal,
): Promise<Uint8Array<ArrayBuffer> | 'oversized' | undefined> {
  let buffer = new Uint8Array(0);
  const reader = body.getReader();
  const cancel = () => { void reader.cancel().catch(() => undefined); };
  let length = 0;
  let complete = false;
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    if (signal?.aborted) { cancel(); return undefined; }
    while (isCurrent()) {
      const { done, value } = await reader.read();
      if (!isCurrent() || signal?.aborted) return undefined;
      if (done) {
        complete = true;
        return buffer.subarray(0, length);
      }
      if (value.byteLength > maximumBytes - length) return 'oversized';
      const required = length + value.byteLength;
      if (required > buffer.length) {
        const capacity = Math.min(maximumBytes, Math.max(required, buffer.length * 2));
        const next = new Uint8Array(capacity);
        next.set(buffer.subarray(0, length));
        buffer = next;
      }
      buffer.set(value, length);
      length += value.byteLength;
    }
    return undefined;
  } finally {
    signal?.removeEventListener('abort', cancel);
    if (!complete && !signal?.aborted) cancel();
    reader.releaseLock();
  }
}
