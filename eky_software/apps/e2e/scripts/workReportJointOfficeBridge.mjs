import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';

export async function openWorkReportJointOfficeBridge(readPage, { maximumBytes, signal }) {
  const key = randomBytes(32).toString('base64url');
  const keyBytes = Buffer.from(key);
  let started = 0;
  let completed = 0;
  let stopped = false;
  let pending;
  const stop = new AbortController();
  const server = createServer({ maxHeaderSize: 4_096, headersTimeout: 5_000, requestTimeout: 35_000 }, (request, response) => {
    const supplied = request.headers['x-eky-wr-joint-channel'];
    const bytes = typeof supplied === 'string' ? Buffer.from(supplied) : null;
    if (request.method !== 'GET' || request.url !== '/page' || bytes?.length !== keyBytes.length ||
        !timingSafeEqual(bytes, keyBytes) || request.headers['content-length'] !== undefined ||
        request.headers['transfer-encoding'] !== undefined) {
      response.writeHead(403, { connection: 'close' }).end();
      return;
    }
    if (stopped || pending !== undefined || started >= 2 || signal.aborted) {
      response.writeHead(409, { connection: 'close' }).end();
      return;
    }
    started++;
    const client = new AbortController();
    response.once('close', () => client.abort());
    pending = (async () => {
      try {
        const page = await readPage(AbortSignal.any([signal, stop.signal, client.signal]));
        if (!(page instanceof Uint8Array) || page.byteLength === 0 || page.byteLength > maximumBytes ||
            signal.aborted || stop.signal.aborted || client.signal.aborted) throw new Error();
        completed++;
        response.writeHead(200, {
          'content-length': page.byteLength,
          'cache-control': 'no-store',
          'content-type': 'application/json',
          connection: 'close',
        }).end(page);
      } catch {
        if (!response.destroyed) response.writeHead(502, { connection: 'close' }).end();
      } finally {
        pending = undefined;
      }
    })();
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  return {
    channel: { port: server.address().port, key },
    completed: () => completed,
    async close() {
      stopped = true;
      stop.abort();
      const reading = pending;
      const closed = new Promise((resolve, reject) => {
        server.close(error => error ? reject(error) : resolve());
      });
      server.closeAllConnections();
      await Promise.all([closed, reading]);
    },
  };
}
