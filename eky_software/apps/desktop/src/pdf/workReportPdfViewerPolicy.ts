import type { OnBeforeRequestListenerDetails, WebContents } from 'electron';

export const workReportPdfViewerOrigin = 'chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/';

const bundledResources = new Map<string, OnBeforeRequestListenerDetails['resourceType']>([
  ['chrome://resources/css/text_defaults_md.css', 'stylesheet'],
  ['chrome://resources/js/assert.js', 'script'],
  ['chrome://resources/js/load_time_data.js', 'script'],
  ['chrome://resources/lit/v3_0/lit.rollup.js', 'script'],
  ['chrome://resources/mojo/mojo/public/js/bindings.js', 'script'],
]);

type ResourceRequest = Pick<OnBeforeRequestListenerDetails,
  'url' | 'method' | 'resourceType' | 'webContentsId' | 'frame' | 'initiatorOrigin'>;

export function isBundledWorkReportViewerRequest(details: ResourceRequest, owner: WebContents): boolean {
  const expectedType = bundledResources.get(details.url);
  if (!expectedType || details.method !== 'GET' || expectedType !== details.resourceType ||
      details.initiatorOrigin !== workReportPdfViewerOrigin.slice(0, -1)) return false;
  try {
    const frame = details.frame;
    return details.webContentsId === owner.id && !!frame &&
      frame.top === owner.mainFrame && frame.url.startsWith(workReportPdfViewerOrigin);
  } catch {
    // An outstanding request can outlive its frame during preview revocation.
    return false;
  }
}
