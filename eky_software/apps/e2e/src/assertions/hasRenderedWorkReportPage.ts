import type { ElectronApplication } from '@playwright/test';

// The PDF stream can return 200 even when Chromium could not load its bundled viewer modules.
export function hasRenderedWorkReportPage(app: ElectronApplication, windowId: number): Promise<boolean> {
  return app.evaluate(async ({ BrowserWindow }, id) => {
    const preview = BrowserWindow.fromId(id);
    if (!preview || !preview.isVisible() || preview.webContents.session.isPersistent()) return false;
    const frame = preview.webContents.mainFrame.framesInSubtree.find(
      candidate => candidate.url.startsWith('chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/'),
    );
    if (!frame) return false;
    // documentDimensions is populated from PDFium. The tool strip alone can be visible before the page.
    const ready = await frame.executeJavaScript(`(() => {
      const viewer = document.querySelector('pdf-viewer');
      const pages = viewer?.documentDimensions?.pageDimensions?.length;
      return Number.isInteger(pages) && pages > 0 && !!viewer.shadowRoot?.querySelector('viewer-toolbar');
    })()`);
    if (ready !== true) return false;
    const screenshot = await preview.webContents.capturePage();
    const { width, height } = screenshot.getSize();
    if (width < 200 || height < 200) return false;
    const pixels = screenshot.toBitmap();
    // Sample the page body, clear of both the toolbar and the thumbnail sidebar.
    let paper = 0;
    let ink = 0;
    for (let y = Math.floor(height * 0.15); y < height * 0.85; y += 3) {
      for (let x = Math.floor(width * 0.38); x < width * 0.85; x += 3) {
        const offset = (y * width + x) * 4;
        const low = Math.min(pixels[offset]!, pixels[offset + 1]!, pixels[offset + 2]!);
        const high = Math.max(pixels[offset]!, pixels[offset + 1]!, pixels[offset + 2]!);
        if (low > 240) paper++;
        if (high < 60) ink++;
      }
    }
    return paper >= 100 && ink >= 10;
  }, windowId);
}
