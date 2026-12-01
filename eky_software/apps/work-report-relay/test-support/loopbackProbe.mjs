import { once } from 'node:events';
import { createServer } from 'node:http';
import { buffer as readStreamBuffer } from 'node:stream/consumers';
import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { authorizationProbe } from '../src/index.mjs';
import { assertLocalEmulators, demoProject } from '../src/probeContract.mjs';

export async function startLoopbackProbe(t) {
  // Run the exported HTTP handler in this test process so faults apply only
  // to its Admin client and leave the Functions emulator unmodified.
  assertLocalEmulators({ ...process.env, FUNCTIONS_EMULATOR: 'true' });
  const previousFlag = process.env.FUNCTIONS_EMULATOR;
  process.env.FUNCTIONS_EMULATOR = 'true';
  t.after(() => {
    if (previousFlag === undefined) delete process.env.FUNCTIONS_EMULATOR;
    else process.env.FUNCTIONS_EMULATOR = previousFlag;
  });

  // The handler keeps this named app for its lifetime. Its test caller closes it
  // when all requests to the handler in the test process have completed.
  const name = 'eky-local-authorization-probe';
  const app = getApps().find(candidate => candidate.name === name) ?? initializeApp({ projectId: demoProject }, name);
  const server = createServer((request, response) => {
    readStreamBuffer(request).then(body => {
      request.rawBody = body;
      request.originalUrl = request.url;
      request.path = new URL(request.url, 'http://127.0.0.1').pathname;
      request.get = name => request.headers[name.toLowerCase()];
      request.is = type => request.get('Content-Type')?.split(';')[0].trim().toLowerCase() === type;
      response.set = response.setHeader.bind(response);
      response.status = (status) => {
        response.statusCode = status;
        return response;
      };
      response.json = (value) => {
        response.setHeader('Content-Type', 'application/json; charset=utf-8');
        response.end(JSON.stringify(value));
      };
      return authorizationProbe(request, response);
    }).catch(error => response.destroy(error));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    const closed = new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    server.closeAllConnections();
    await closed;
  });
  return { app, db: getFirestore(app), baseUrl: `http://127.0.0.1:${server.address().port}` };
}
