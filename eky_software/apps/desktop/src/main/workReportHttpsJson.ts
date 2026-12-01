import { request } from 'node:https';
import type { IncomingMessage } from 'node:http';

export async function postWorkReportHttpsJson(url: URL | string, body: string, contentType: string, signal: AbortSignal,
  maxResponseBytes: number, authorization?: string) {
  const response = await postWorkReportHttpsJsonResponse(url, body, contentType, signal, maxResponseBytes, authorization);
  return response.body;
}

export async function postWorkReportHttpsJsonResponse(url: URL | string, body: string, contentType: string, signal: AbortSignal,
  maxResponseBytes: number, authorization?: string, acceptBadRequest = false) {
  signal.throwIfAborted();
  // One native HTTPS request. Node neither follows Location nor retries a rejected POST.
  const response = await new Promise<IncomingMessage>((resolve, reject) => {
    const outbound = request(url, {
      method: 'POST', signal, agent: false, headers: {
        ...(authorization === undefined ? {} : { Authorization: authorization }),
        Accept: 'application/json', 'Accept-Encoding': 'identity', 'Content-Type': contentType,
        'Content-Length': Buffer.byteLength(body),
      },
    }, resolve);
    outbound.once('error', reject);
    outbound.end(body);
  });
  try {
    const length = response.headers['content-length'];
    if ((response.statusCode !== 200 && !(acceptBadRequest && response.statusCode === 400)) ||
        response.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !== 'application/json' ||
        (response.headers['content-encoding'] ?? 'identity') !== 'identity' ||
        (length !== undefined && (!/^\d+$/u.test(length) || Number(length) > maxResponseBytes))) {
      throw Error('TOKEN_RESPONSE_REJECTED');
    }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of response) {
      signal.throwIfAborted();
      size += chunk.length;
      if (size > maxResponseBytes) throw Error('TOKEN_RESPONSE_REJECTED');
      chunks.push(chunk);
    }
    if (!response.complete || (length !== undefined && Number(length) !== size)) throw Error('TOKEN_RESPONSE_REJECTED');
    const parsed: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, size)));
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw Error('TOKEN_RESPONSE_REJECTED');
    return { status: response.statusCode, body: parsed as Record<string, unknown> };
  } finally {
    response.destroy();
  }
}
