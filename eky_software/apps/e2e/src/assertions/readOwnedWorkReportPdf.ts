import type { ElectronApplication } from '@playwright/test';

const previewUrl = /^eky:\/\/work-report-pdf\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.pdf$/u;
const maxPdfBytes = 10 * 1024 * 1024;
export const workReportPdfPrefixLength = 32;

export async function pinOwnedWorkReportPdf(app: ElectronApplication) {
  if (process.env.EKY_E2E !== '1') throw new Error('WR_PDF_E2E_REQUIRED');
  const owner = await app.evaluateHandle(({ BrowserWindow, session }, urlPattern) => {
    if (process.env.EKY_E2E !== '1' || !process.env.EKY_ELECTRON_E2E_CONFIG) {
      throw new Error('WR_PDF_E2E_REQUIRED');
    }
    const windows = BrowserWindow.getAllWindows();
    const business = windows.find(window => /^eky:\/\/app(?:\/|$)/u.test(window.webContents.getURL()));
    const preview = windows.find(window => window !== business);
    if (windows.length !== 2 || !business || !preview || preview.getParentWindow() !== business ||
        !preview.isVisible() || preview.webContents.isLoadingMainFrame()) {
      throw new Error('WR_PDF_E2E_EXPECTED_ONE_PREVIEW');
    }
    const url = preview.webContents.getURL();
    const selected = preview.webContents.session;
    if (!new RegExp(urlPattern, 'u').test(url) || selected === business.webContents.session ||
        selected.isPersistent() || selected.storagePath !== null ||
        selected !== session.fromPartition('eky-work-report-pdf', { cache: false })) {
      throw new Error('WR_PDF_E2E_PREVIEW_SESSION');
    }
    return { preview, url, session: selected };
  }, previewUrl.source);

  let metadata: { id: number; url: string; title: string };
  try {
    metadata = await owner.evaluate(({ preview, url }) => ({ id: preview.id, url, title: preview.getTitle() }));
  } catch (error) {
    await owner.dispose();
    throw error;
  }
  return {
    ...metadata,
    async read(part: 'full' | 'prefix' = 'full'): Promise<Buffer> {
      const encoded = await owner.evaluate(async ({ session, url }, { limit, prefixLength }) => {
        const range = prefixLength === undefined ? undefined : `bytes=0-${prefixLength - 1}`;
        const response = await session.fetch(url, { redirect: 'error', signal: AbortSignal.timeout(5_000),
          ...(range === undefined ? {} : { headers: { range } }) });
        const size = response.headers.get('content-length') ?? '';
        const length = Number(size);
        const contentRange = response.headers.get('content-range');
        const total = contentRange === null ? NaN : Number(contentRange.split('/')[1]);
        if (response.status !== (range === undefined ? 200 : 206) || response.headers.get('content-type') !== 'application/pdf' ||
            response.headers.get('cache-control') !== 'no-store' ||
            !/^[1-9][0-9]{0,7}$/u.test(size) || length < 12 || length > limit || !response.body ||
            (prefixLength !== undefined && (length !== prefixLength || !Number.isSafeInteger(total) ||
              total < prefixLength || total > limit || contentRange !== `bytes 0-${prefixLength - 1}/${total}`))) {
          await response.body?.cancel();
          throw new Error('WR_PDF_E2E_PREVIEW_RESPONSE');
        }
        const reader = response.body.getReader();
        const bytes = Buffer.alloc(length);
        let offset = 0;
        let complete = false;
        try {
          for (;;) {
            const chunk = await reader.read();
            if (chunk.done) { complete = true; break; }
            if (chunk.value.byteLength > length - offset) throw new Error('WR_PDF_E2E_PREVIEW_LENGTH');
            bytes.set(chunk.value, offset);
            offset += chunk.value.byteLength;
          }
        } finally {
          try { if (!complete) await reader.cancel(); }
          catch { /* Keep the original read error. */ }
          finally { reader.releaseLock(); }
        }
        if (offset !== length || !/^%PDF-[0-9]\.[0-9]/u.test(bytes.toString('ascii', 0, 8)) ||
            (range === undefined && !/%%EOF[\r\n]*$/u.test(bytes.toString('ascii', length - 12)))) {
          throw new Error('WR_PDF_E2E_PREVIEW_BYTES');
        }
        return bytes.toString('base64');
      }, { limit: maxPdfBytes, prefixLength: part === 'prefix' ? workReportPdfPrefixLength : undefined });
      return Buffer.from(encoded, 'base64');
    },
    isRevoked(url = metadata.url, part: 'full' | 'prefix' = 'full'): Promise<boolean> {
      if (!previewUrl.test(url)) throw new Error('WR_PDF_E2E_PREVIEW_ADDRESS');
      return owner.evaluate(async ({ session }, { address, prefixLength }) => {
        // Use default caching so a stale cached 200 would fail this probe.
        try {
          const response = await session.fetch(address, { redirect: 'error', signal: AbortSignal.timeout(5_000),
            ...(prefixLength === undefined ? {} : { headers: { range: `bytes=0-${prefixLength - 1}` } }) });
          const mime = response.headers.get('content-type');
          await response.body?.cancel();
          return (response.status === 404 || response.status === 410) && !mime?.startsWith('application/pdf');
        } catch (error) {
          // The preview's webRequest guard can cancel before the protocol handler.
          if (error instanceof Error && error.message === 'net::ERR_BLOCKED_BY_CLIENT') return true;
          throw error;
        }
      }, { address: url, prefixLength: part === 'prefix' ? workReportPdfPrefixLength : undefined });
    },
    close(): Promise<void> {
      return owner.evaluate(({ preview, url }) => {
        if (preview.isDestroyed() || preview.webContents.getURL() !== url) {
          throw new Error('WR_PDF_E2E_PREVIEW_GONE');
        }
        preview.close();
      });
    },
    dispose: () => owner.dispose(),
  };
}
