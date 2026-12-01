import type { OnBeforeRequestListenerDetails, WebContents, WebFrameMain } from 'electron';
import { describe, expect, it } from 'vitest';

import { isBundledWorkReportViewerRequest, workReportPdfViewerOrigin } from './workReportPdfViewerPolicy.js';

const top = {} as WebFrameMain;
const frame = { url: workReportPdfViewerOrigin + 'index.html', top } as WebFrameMain;
const owner = { id: 17, mainFrame: top } as WebContents;
const request = { url: 'chrome://resources/js/assert.js', method: 'GET', resourceType: 'script' as const,
  webContentsId: owner.id, frame, initiatorOrigin: workReportPdfViewerOrigin.slice(0, -1) };

describe('bundled Chromium work-report viewer resources', () => {
  it.each([
    ['css/text_defaults_md.css', 'stylesheet'], ['js/assert.js', 'script'], ['js/load_time_data.js', 'script'],
    ['lit/v3_0/lit.rollup.js', 'script'], ['mojo/mojo/public/js/bindings.js', 'script'],
  ] as const)('admits the named %s resource for the current viewer frame', (path, resourceType) => {
    expect(isBundledWorkReportViewerRequest({ ...request, url: 'chrome://resources/' + path, resourceType }, owner)).toBe(true);
  });

  it.each([
    { method: 'POST' }, { resourceType: 'mainFrame' }, { resourceType: 'stylesheet' }, { webContentsId: 18 },
    { frame: null }, { frame: { ...frame, top: {} } as WebFrameMain },
    { frame: { ...frame, url: 'eky://app/' } as WebFrameMain },
    { initiatorOrigin: 'eky://app' }, { initiatorOrigin: 'null' },
    { initiatorOrigin: workReportPdfViewerOrigin.slice(0, -1) + '.other' },
    { url: 'chrome://resources/js/other.js' }, { url: request.url + '?x' },
    { url: 'chrome://settings/' }, { url: 'chrome-extension://other/js/assert.js' },
    { url: 'file:///assert.js' }, { url: 'https://example.invalid/js/assert.js' },
  ] satisfies Partial<OnBeforeRequestListenerDetails>[])('rejects changes to scope or resource', override => {
    expect(isBundledWorkReportViewerRequest({ ...request, ...override }, owner)).toBe(false);
  });
  it('denies a request whose frame disappeared', () => {
    const gone = { get top(): WebFrameMain { throw new Error('disposed'); } } as WebFrameMain;
    expect(isBundledWorkReportViewerRequest({ ...request, frame: gone }, owner)).toBe(false);
  });
});
