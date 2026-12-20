// Turns HTML into PDF with headless Chromium (D21). Playwright is loaded only when needed so the
// API and tests do not require a browser. In the worker: install Playwright's Chromium once.
export interface PdfOptions {
  landscape?: boolean;
}

export async function renderPdf(html: string, opts: PdfOptions = {}): Promise<Buffer> {
  let chromium: {
    launch: (o?: object) => Promise<{
      newPage: () => Promise<{
        setContent: (h: string, o?: object) => Promise<void>;
        pdf: (o?: object) => Promise<Buffer>;
      }>;
      close: () => Promise<void>;
    }>;
  };
  try {
    const mod = (await import(/* @vite-ignore */ "playwright" as string)) as { chromium: typeof chromium };
    chromium = mod.chromium;
  } catch {
    throw new Error(
      "PDF rendering needs Playwright: run `pnpm --filter @educore/worker exec playwright install chromium`.",
    );
  }
  // PDF_BROWSER_CHANNEL=chrome uses an installed Google Chrome instead of Playwright's own Chromium.
  const channel = process.env.PDF_BROWSER_CHANNEL;
  const browser = await chromium.launch(channel ? { channel } : undefined);
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "load" });
    return await page.pdf({
      format: "A4",
      landscape: !!opts.landscape,
      printBackground: true,
      preferCSSPageSize: true,
    });
  } finally {
    await browser.close();
  }
}
