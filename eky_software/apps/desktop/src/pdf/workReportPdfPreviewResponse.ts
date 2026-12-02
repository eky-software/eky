export interface WorkReportPreviewResource {
  readonly url: string;
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly closed?: AbortSignal;
  readonly isCurrent: () => boolean;
}

export function showWorkReportPreview(resource: WorkReportPreviewResource | undefined, request: Request): Response {
  const headers = new Headers({ 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  if (!resource || request.url !== resource.url || !resource.isCurrent() || request.signal.aborted) {
    return new Response(null, { status: 404, headers });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, { status: 405, headers });
  const size = resource.bytes.length;
  const range = request.headers.get('range');
  let start = 0;
  let end = size - 1;
  if (range !== null) {
    const parts = /^bytes=(\d{0,8})-(\d{0,8})$/u.exec(range);
    if (parts?.[1]) {
      start = Number(parts[1]);
      if (parts[2]) end = Math.min(end, Number(parts[2]));
    } else if (parts?.[2] && Number(parts[2]) > 0) start = Math.max(0, size - Number(parts[2]));
    else start = size;
    if (start > end) {
      headers.set('content-range', 'bytes */' + size);
      return new Response(null, { status: 416, headers });
    }
    headers.set('content-range', `bytes ${start}-${end}/${size}`);
  }
  headers.set('content-type', 'application/pdf');
  headers.set('content-disposition', 'inline; filename="Tyoraportti.pdf"');
  headers.set('content-length', String(end - start + 1));
  headers.set('accept-ranges', 'bytes');
  const body = request.method === 'HEAD' ? null : rangeBody(resource, start, end, request.signal);
  return new Response(body, { status: range === null ? 200 : 206, headers });
}

function rangeBody(
  resource: WorkReportPreviewResource, start: number, end: number, cancelled: AbortSignal,
): ReadableStream<Uint8Array> {
  const lifetime = resource.closed === undefined ? cancelled : AbortSignal.any([cancelled, resource.closed]);
  let source: WorkReportPreviewResource | undefined = resource;
  let revoke: (() => void) | undefined;
  const release = () => {
    if (revoke) lifetime.removeEventListener('abort', revoke);
    source = undefined;
  };
  return new ReadableStream<Uint8Array>({
    start(controller) {
      revoke = () => {
        release();
        controller.error(new Error('PDF_VIEW_CLOSED'));
      };
      if (lifetime.aborted) revoke();
      else lifetime.addEventListener('abort', revoke, { once: true });
    },
    pull(controller) {
      if (!source?.isCurrent() || lifetime.aborted) { revoke?.(); return; }
      const next = Math.min(start + 64 * 1024, end + 1);
      controller.enqueue(source.bytes.subarray(start, next));
      start = next;
      if (next > end) { release(); controller.close(); }
    },
    cancel: release,
  }, { highWaterMark: 0 });
}
