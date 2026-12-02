import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { Socket } from 'node:net';

const authorizationEndpoint = 'https://accounts.google.com/o/oauth2/v2/auth';
const googleIssuer = 'https://accounts.google.com';
const callbackHost = '127.0.0.1';
const callbackPath = '/oauth/callback';
const browserDeadlineMs = 5 * 60 * 1000;
const requestDeadlineMs = 5 * 1000;
const maxRequestBytes = 8 * 1024;
const maxCallbackParameters = 16;
const maxParameterBytes = 2048;
const maxConnections = 16;

type FailureStatus =
  | 'alreadyInProgress'
  | 'browserUnavailable'
  | 'cancelled'
  | 'expired'
  | 'listenerUnavailable'
  | 'providerRejected'
  | 'workspaceChanged';

export type WorkReportGoogleBrowserResult =
  | Readonly<{
    status: 'codeReceived';
    authorizationCode: string;
    clientId: string;
    codeVerifier: string;
    nonce: string;
    redirectUri: string;
  }>
  | Readonly<{ status: FailureStatus }>;

type WorkspaceLoginLifetime = Readonly<{
  signal: AbortSignal;
  // Checks the exact workspace runtime generation captured by main at start.
  isCurrent: () => boolean;
}>;

type BrowserLoginOptions = Readonly<{
  clientId: string;
  openSystemBrowser: (authorizationUrl: string) => Promise<void>;
}>;

export function assertWorkReportGoogleClientId(clientId: string): void {
  if (!/^[A-Za-z0-9_-]{1,200}\.apps\.googleusercontent\.com$/u.test(clientId)) {
    throw new Error('WORK_REPORT_GOOGLE_CLIENT_ID_INVALID');
  }
}

export function createWorkReportGoogleBrowserLogin(options: BrowserLoginOptions) {
  const { clientId, openSystemBrowser } = options;
  assertWorkReportGoogleClientId(clientId);

  let inProgress = false;
  return async (workspace: WorkspaceLoginLifetime): Promise<WorkReportGoogleBrowserResult> => {
    if (inProgress) return { status: 'alreadyInProgress' };

    inProgress = true;
    try {
      return await receiveAuthorizationCode({ clientId, openSystemBrowser }, workspace);
    } finally {
      inProgress = false;
    }
  };
}

function receiveAuthorizationCode(
  options: BrowserLoginOptions,
  workspace: WorkspaceLoginLifetime,
): Promise<WorkReportGoogleBrowserResult> {
  const expiresAt = performance.now() + browserDeadlineMs;
  const failure = () => readLifetimeFailure(workspace, expiresAt);
  const unavailable = failure();
  if (unavailable !== undefined) return Promise.resolve({ status: unavailable });

  const state = randomBytes(32).toString('base64url');
  const nonce = randomBytes(32).toString('base64url');
  const codeVerifier = randomBytes(32).toString('base64url');

  return new Promise(resolve => {
    const sockets = new Set<Socket>();
    let listener: { port: number; redirectUri: string } | undefined;
    let finished = false;

    const server = createServer({
      maxHeaderSize: maxRequestBytes,
      headersTimeout: requestDeadlineMs,
      requestTimeout: requestDeadlineMs,
      connectionsCheckingInterval: 250,
    }, (request, response) => {
      const unavailable = failure();
      if (unavailable !== undefined) {
        finish({ status: unavailable }, response);
        return;
      }
      if (listener === undefined) {
        respond(response, 400, 'Kirjautumispaluu hylättiin.');
        return;
      }
      const callback = readCallback(request, listener.port, state);
      if (callback === undefined) {
        respond(response, 400, 'Kirjautumispaluu hylättiin.');
      } else if (callback.status === 'providerRejected') {
        finish(callback, response);
      } else {
        finish({
          status: 'codeReceived',
          authorizationCode: callback.code,
          clientId: options.clientId,
          codeVerifier,
          nonce,
          redirectUri: listener.redirectUri,
        }, response);
      }
    });

    const cancel = () => finish({ status: 'cancelled' });
    const deadline = setTimeout(() => finish({ status: 'expired' }), browserDeadlineMs);

    function finish(result: WorkReportGoogleBrowserResult, response?: ServerResponse): void {
      if (finished) {
        if (response !== undefined) respond(response, 400, 'Kirjautumispaluu hylättiin.');
        return;
      }
      finished = true;
      clearTimeout(deadline);
      workspace.signal.removeEventListener('abort', cancel);

      server.close(() => {
        const unavailable = failure();
        resolve(Object.freeze(unavailable === undefined ? result : { status: unavailable }));
      });
      for (const socket of sockets) {
        if (socket !== response?.socket) socket.destroy();
      }

      if (response !== undefined) {
        respond(response, result.status === 'codeReceived' ? 200 : 400,
          'Palaa EKY-sovellukseen. Voit sulkea tämän välilehden.');
      }
    }

    server.maxConnections = maxConnections;
    server.maxRequestsPerSocket = 1;
    server.on('connection', socket => {
      sockets.add(socket);
      // The absolute socket budget also bounds peers sending headers in fragments.
      const deadline = setTimeout(() => socket.destroy(), requestDeadlineMs);
      socket.once('close', () => {
        clearTimeout(deadline);
        sockets.delete(socket);
      });
    });
    server.on('checkContinue', (_request, response) => respond(response, 400, 'Kirjautumispaluu hylättiin.'));
    server.on('checkExpectation', (_request, response) => respond(response, 400, 'Kirjautumispaluu hylättiin.'));
    server.on('clientError', (_error, socket) => socket.destroy());
    server.on('upgrade', (_request, socket) => socket.destroy());
    server.on('connect', (_request, socket) => socket.destroy());
    server.on('error', () => finish({ status: 'listenerUnavailable' }));
    workspace.signal.addEventListener('abort', cancel, { once: true });

    server.listen({ host: callbackHost, port: 0, exclusive: true }, () => {
      const address = server.address();
      const unavailable = failure();
      if (address === null || typeof address === 'string' || address.address !== callbackHost
        || unavailable !== undefined) {
        finish({ status: unavailable ?? 'listenerUnavailable' });
        return;
      }

      listener = {
        port: address.port,
        redirectUri: `http://${callbackHost}:${address.port}${callbackPath}`,
      };
      const url = new URL(authorizationEndpoint);
      url.search = new URLSearchParams({
        client_id: options.clientId,
        response_type: 'code',
        scope: 'openid email',
        prompt: 'select_account',
        redirect_uri: listener.redirectUri,
        state,
        nonce,
        code_challenge: createHash('sha256').update(codeVerifier, 'ascii').digest('base64url'),
        code_challenge_method: 'S256',
      }).toString();
      try {
        void options.openSystemBrowser(url.href).catch(() => finish({ status: 'browserUnavailable' }));
      } catch {
        finish({ status: 'browserUnavailable' });
      }
    });
  });
}

function readLifetimeFailure(workspace: WorkspaceLoginLifetime, expiresAt: number): FailureStatus | undefined {
  if (workspace.signal.aborted) return 'cancelled';
  if (performance.now() >= expiresAt) return 'expired';
  try {
    if (workspace.isCurrent()) return undefined;
  } catch {
    // A lost runtime cannot authorize an exchange.
  }
  return 'workspaceChanged';
}

function readCallback(request: IncomingMessage, port: number, state: string):
  { status: 'code'; code: string } | { status: 'providerRejected' } | undefined {
  const { headersDistinct: headers, socket, url } = request;
  if (request.method !== 'GET' || socket.localAddress !== callbackHost || socket.remoteAddress !== callbackHost
    || socket.localPort !== port || headers.host?.length !== 1 || headers.host[0] !== `${callbackHost}:${port}`
    || headers['content-length'] !== undefined || headers['transfer-encoding'] !== undefined
    || url === undefined || !url.startsWith(`${callbackPath}?`)
    || Buffer.byteLength(url, 'latin1') > maxRequestBytes || /[#\u0000-\u0020\u007f-\uffff]/u.test(url)) {
    return undefined;
  }

  const query = url.slice(callbackPath.length + 1);
  try {
    decodeURIComponent(query);
  } catch {
    return undefined;
  }

  const parameters = new Map<string, string>();
  for (const [name, value] of new URLSearchParams(query)) {
    if (!/^[a-zA-Z_][a-zA-Z0-9_.-]{0,63}$/u.test(name) || parameters.has(name)
      || parameters.size >= maxCallbackParameters || Buffer.byteLength(value) > maxParameterBytes
      || /[\u0000-\u001f\u007f]/u.test(value)) {
      return undefined;
    }
    parameters.set(name, value);
  }

  const returnedState = parameters.get('state');
  const issuer = parameters.get('iss');
  if (returnedState === undefined || !/^[A-Za-z0-9_-]{43}$/u.test(returnedState)
    || !timingSafeEqual(Buffer.from(returnedState, 'ascii'), Buffer.from(state, 'ascii'))
    || (issuer !== undefined && issuer !== googleIssuer)
    || parameters.has('id_token') || parameters.has('access_token') || parameters.has('refresh_token')) {
    return undefined;
  }

  const code = parameters.get('code');
  const error = parameters.get('error');
  if (code === undefined && error !== undefined && /^[a-zA-Z0-9_.-]{1,64}$/u.test(error)) {
    return { status: 'providerRejected' };
  }
  if (error !== undefined || code === undefined || !/^[\u0021-\u007e]+$/u.test(code)) return undefined;
  return { status: 'code', code };
}

function respond(response: ServerResponse, status: number, message: string): void {
  response.writeHead(status, {
    'Cache-Control': 'no-store',
    Connection: 'close',
    'Content-Length': Buffer.byteLength(message),
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; form-action 'none'",
    'Content-Type': 'text/plain; charset=utf-8',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
  });
  response.end(message);
}
