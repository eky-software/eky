import { readFile } from 'node:fs/promises';

import { net, protocol } from 'electron';

import { readBoundedBody } from './readBoundedBody.js';

import { createDesktopOperationalEvent } from '../observability/createDesktopOperationalEvent.js';
import type { DesktopOperationalIdentity } from '../observability/desktopOperationalEvent.js';
import type { DesktopOperationalLogger } from '../observability/desktopOperationalLogger.js';
import {
  createBackendRequestHeaders,
  createBackendResponseHeaders,
  getStaticContentType,
  getWorkReportFetchRequestLimit,
  getWorkReportReadResponseLimit,
  getWorkReportSaveRequestLimit,
  isAllowedBackendRequest,
  isCanonicalWorkReportUuid,
  maximumBackendRequestBodyBytes,
  resolveStaticResourcePath,
  workReportSaveResponseLimit,
} from './protocolPolicy.js';
import {
  readSmtpTestPreparationConfirmation,
  type SmtpTestPreparationConfirmation,
} from './smtpTestConfirmation.js';
import {
  matchesInvoiceEmailPreparationRequest,
  readInvoiceEmailPreparationConfirmation,
  type InvoiceEmailPreparationConfirmation,
} from './invoiceEmailConfirmation.js';
import type { BackendRequestAdmission } from './backendRequestQuiescence.js';
import { proxyWorkReportRequest, workReportTransportError, workReportViewContextHeaderName } from './workReportReadProtocol.js';
import type { CaptureWorkReportViewContext } from './workReportViewContext.js';

const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join('; ');

interface BusinessApplicationProtocolOptions {
  mode?: 'business';
  backendOrigin: string;
  backendRequestAdmission?: BackendRequestAdmission;
  captureWorkReportViewContext?: CaptureWorkReportViewContext;
  captureWorkReportFetchSignal?: (viewContext: string) => AbortSignal | undefined;
  captureWorkReportOpeningDocument?: (viewContext: string) => string | undefined;
  workReportReadDiagnostics?: {
    identity: DesktopOperationalIdentity;
    logger: DesktopOperationalLogger;
  };
  confirmSmtpTestPreparation?(
    preparation: SmtpTestPreparationConfirmation,
  ): Promise<boolean>;
  confirmInvoiceEmailPreparation?(
    preparation: InvoiceEmailPreparationConfirmation,
  ): Promise<boolean>;
  runtimeSessionSecret: string;
  webRoot: string;
}

export type RegisterApplicationProtocolOptions = BusinessApplicationProtocolOptions | Readonly<{
  mode: 'selector';
  webRoot: string;
}>;

function jsonError(status: number, message: string): Response {
  return Response.json({ error: message }, { status });
}

async function proxyBackendRequest(
  request: Request,
  runtimeSessionSecret: string,
  targetUrl: URL,
  confirmSmtpTestPreparation?: (
    preparation: SmtpTestPreparationConfirmation,
  ) => Promise<boolean>,
  confirmInvoiceEmailPreparation?: (
    preparation: InvoiceEmailPreparationConfirmation,
  ) => Promise<boolean>,
): Promise<Response> {
  const customerPreparation = targetUrl.pathname.endsWith(
    '/email/smtp/prepare',
  );
  if (customerPreparation && confirmInvoiceEmailPreparation === undefined) {
    return jsonError(502, 'Sähköpostilähetystä ei voitu vahvistaa.');
  }
  const contentLength = Number(request.headers.get('content-length') ?? '0');

  if (
    !Number.isFinite(contentLength) ||
    contentLength < 0 ||
    contentLength > maximumBackendRequestBodyBytes
  ) {
    void request.body?.cancel().catch(() => undefined);
    return jsonError(413, 'Pyyntö on liian suuri.');
  }

  const requestOptions: RequestInit = {
    cache: 'no-store',
    headers: createBackendRequestHeaders(
      request.headers,
      runtimeSessionSecret,
    ),
    method: request.method,
  };

  let requestBody: Uint8Array<ArrayBuffer> | undefined;
  if (request.body !== null && !['GET', 'HEAD'].includes(request.method.toUpperCase())) {
    const body = await readBoundedBody(request.body, maximumBackendRequestBodyBytes, () => !request.signal.aborted, request.signal);
    if (body === 'oversized') return jsonError(413, 'Pyyntö on liian suuri.');
    if (body === undefined) return jsonError(400, 'Pyyntö keskeytyi.');
    if (body.byteLength > 0) {
      requestBody = body;
      requestOptions.body = body;
    }
  }

  try {
    const backendResponse = await net.fetch(targetUrl.toString(), requestOptions);

    if (
      backendResponse.ok &&
      targetUrl.pathname.endsWith('/email/smtp-test/prepare') &&
      confirmSmtpTestPreparation !== undefined
    ) {
      let responseBody: unknown;

      try {
        responseBody = await backendResponse.clone().json();
      } catch {
        return jsonError(502, 'SMTP-testin valmistelua ei voitu vahvistaa.');
      }

      const confirmation = readSmtpTestPreparationConfirmation(responseBody);

      if (confirmation === undefined) {
        return jsonError(502, 'SMTP-testin valmistelua ei voitu vahvistaa.');
      }

      if (!(await confirmSmtpTestPreparation(confirmation))) {
        return jsonError(409, 'SMTP-testilähetys peruutettiin.');
      }
    }

    if (
      backendResponse.ok &&
      customerPreparation &&
      confirmInvoiceEmailPreparation !== undefined
    ) {
      let responseBody: unknown;

      try {
        responseBody = await backendResponse.clone().json();
      } catch {
        return jsonError(502, 'Sähköpostilähetystä ei voitu vahvistaa.');
      }

      const confirmation = readInvoiceEmailPreparationConfirmation(responseBody);

      const expectedInvoiceId = targetUrl.pathname.split('/')[2];
      let requested: unknown;
      try {
        requested = JSON.parse(new TextDecoder().decode(requestBody));
      } catch {
        return jsonError(502, 'Sähköpostilähetystä ei voitu vahvistaa.');
      }
      if (
        confirmation === undefined ||
        !matchesInvoiceEmailPreparationRequest(
          confirmation,
          requested,
          expectedInvoiceId,
        )
      ) {
        return jsonError(502, 'Sähköpostilähetystä ei voitu vahvistaa.');
      }

      if (!(await confirmInvoiceEmailPreparation(confirmation))) {
        return jsonError(409, 'Sähköpostilähetys peruutettiin.');
      }
    }

    return new Response(backendResponse.body, {
      headers: createBackendResponseHeaders(backendResponse.headers),
      status: backendResponse.status,
      statusText: backendResponse.statusText,
    });
  } catch {
    return jsonError(502, 'Paikallinen palvelu ei vastaa.');
  }
}

async function serveStaticResource(
  webRoot: string,
  pathname: string,
): Promise<Response> {
  const resourcePath = resolveStaticResourcePath(webRoot, pathname);

  if (resourcePath === undefined) {
    return new Response('Not found', { status: 404 });
  }

  try {
    const content = await readFile(resourcePath);

    return new Response(new Uint8Array(content), {
      headers: {
        'cache-control': pathname === '/index.html' ? 'no-store' : 'public, max-age=31536000',
        'content-security-policy': contentSecurityPolicy,
        'content-type': getStaticContentType(resourcePath),
        'cross-origin-opener-policy': 'same-origin',
        'referrer-policy': 'no-referrer',
        'x-content-type-options': 'nosniff',
        'x-frame-options': 'DENY',
      },
      status: 200,
    });
  } catch {
    return new Response('Not found', { status: 404 });
  }
}

export function registerApplicationProtocol(
  options: RegisterApplicationProtocolOptions,
): void {
  protocol.handle('eky', async (request) => {
    const requestUrl = new URL(request.url);

    if (requestUrl.hostname !== 'app') {
      return new Response('Not found', { status: 404 });
    }

    if (isAllowedBackendRequest(request.method, requestUrl.pathname)) {
      if (options.mode === 'selector') {
        return jsonError(503, 'Avaa yritys ennen tämän toiminnon käyttämistä.');
      }
      const workReportReadLimit = getWorkReportReadResponseLimit(request.method, requestUrl.pathname);
      const workReportSaveLimit = getWorkReportSaveRequestLimit(request.method, requestUrl.pathname);
      const fetchLimit = getWorkReportFetchRequestLimit(request.method, requestUrl.pathname);
      const boundedBodyLimit = workReportSaveLimit ?? fetchLimit;
      const workReportResponseLimit = workReportReadLimit ??
        (boundedBodyLimit === undefined ? undefined : workReportSaveResponseLimit);
      let fetchContextSignal: AbortSignal | undefined;
      let openingDocument: string | undefined;
      let isWorkReportContextCurrent: (() => boolean) | undefined;
      if (workReportResponseLimit !== undefined) {
        if (requestUrl.protocol !== 'eky:' || requestUrl.host !== 'app' || requestUrl.username || requestUrl.password) {
          return new Response('Not found', { status: 404 });
        }
        // Fetch coalesces duplicate headers; the joined value cannot be a canonical UUID.
        const viewContext = request.headers.get(workReportViewContextHeaderName);
        if (!isCanonicalWorkReportUuid(viewContext)) return workReportTransportError('WR_INVALID_REQUEST');
        isWorkReportContextCurrent = options.captureWorkReportViewContext?.(viewContext);
        if (isWorkReportContextCurrent === undefined) return workReportTransportError('WR_CONTEXT_CHANGED');
        if (fetchLimit !== undefined) {
          fetchContextSignal = options.captureWorkReportFetchSignal?.(viewContext);
          if (!fetchContextSignal || fetchContextSignal.aborted) return workReportTransportError('WR_CONTEXT_CHANGED');
        }
        if (request.method === 'POST' && requestUrl.pathname === '/work-report-fetches') {
          openingDocument = options.captureWorkReportOpeningDocument?.(viewContext);
        }
        if (boundedBodyLimit !== undefined && (requestUrl.href.includes('?') || requestUrl.href.includes('#'))) {
          return workReportTransportError('WR_INVALID_REQUEST');
        }
      }
      const requestLease = options.backendRequestAdmission?.begin(
        request.method,
      );
      if (
        options.backendRequestAdmission !== undefined &&
        requestLease === undefined
      ) {
        if (fetchLimit !== undefined) {
          return workReportTransportError(fetchLimit > 0 ? 'WR_FETCH_UNAVAILABLE' : 'WR_FETCH_STATUS_UNAVAILABLE');
        }
        if (workReportSaveLimit !== undefined && request.method !== 'GET') {
          return workReportTransportError('WR_WRITE_UNAVAILABLE');
        }
        return jsonError(503, 'Paikallinen palvelu valmistautuu vaihtoon.');
      }
      const targetUrl = new URL(
        `${requestUrl.pathname}${requestUrl.search}`,
        options.backendOrigin,
      );

      try {
        if (workReportResponseLimit !== undefined && isWorkReportContextCurrent !== undefined) {
          const { response, failure } = await proxyWorkReportRequest(
            request, options.runtimeSessionSecret, targetUrl, workReportResponseLimit, isWorkReportContextCurrent,
            boundedBodyLimit, openingDocument, fetchContextSignal,
          );
          if (!isWorkReportContextCurrent() || fetchContextSignal?.aborted) {
            void response.body?.cancel().catch(() => undefined);
            return workReportTransportError('WR_CONTEXT_CHANGED');
          }
          const diagnostics = options.workReportReadDiagnostics;
          if (failure !== undefined && !request.signal.aborted && diagnostics !== undefined) {
            try {
              diagnostics.logger.write(createDesktopOperationalEvent({
                eventName: 'workReportRead.transportFailed', ...failure,
              }, diagnostics.identity));
            } catch {
              // Diagnostics must not replace the response or affect request admission.
            }
          }
          return response;
        }
        return await proxyBackendRequest(
          request,
          options.runtimeSessionSecret,
          targetUrl,
          options.confirmSmtpTestPreparation,
          options.confirmInvoiceEmailPreparation,
        );
      } finally {
        requestLease?.release();
      }
    }

    if (request.method !== 'GET') {
      return new Response('Method not allowed', { status: 405 });
    }

    return serveStaticResource(options.webRoot, requestUrl.pathname);
  });
}
