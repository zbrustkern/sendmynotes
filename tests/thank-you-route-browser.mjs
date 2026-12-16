// Read-only route probe. Reports paths only, never cookies or query strings.
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)(process.env.SMN_PLAYWRIGHT_MODULE || process.env.PLAYWRIGHT_PATH || "playwright");
const origin = new URL(process.argv[2] || "http://localhost:3000").origin;
const browser = await chromium.launch({ headless: true, executablePath: process.env.SMN_CHROMIUM_EXECUTABLE });
try {
  await Promise.all([390, 1440].map(async width => {
    const page = await browser.newPage({ viewport: { width, height: width === 390 ? 844 : 900 } });
    const pending = new Map();
    const requests = new Map();
    page.on("request", request => {
      const url = new URL(request.url());
      const path = url.host + url.pathname;
      pending.set(request, path);
      requests.set(path, (requests.get(path) || 0) + 1);
    });
    for (const event of ["requestfinished", "requestfailed"]) {
      page.on(event, request => pending.delete(request));
    }
    for (const pass of ["cold", "warm", "hub"]) {
      requests.clear();
      if (pass === "hub") {
        await page.goto(origin + "/thank-you", { waitUntil: "domcontentloaded" });
        const link = page.locator('a[href="/send/thank-you"]').first();
        if (!(await link.count())) {
          console.log({ width, pass, directLinkRemoved: true });
          continue;
        }
        await link.click();
        await page.waitForURL(origin + "/send/thank-you");
      } else {
        await page.goto(origin + "/send/thank-you", { waitUntil: "domcontentloaded" });
      }
      await page.locator('a[href^="/send/thank-you/"]').first().waitFor({ state: "visible" });
      const timing = await page.evaluate(() => ({
        domReadyMs: Math.round(performance.getEntriesByType("navigation")[0]?.domContentLoadedEventEnd || 0),
        contentVisibleMs: Math.round(performance.now()),
      }));
      const idle = await page.waitForLoadState("networkidle", {timeout: 30000}).then(() => true, () => false);
      console.log({ width, pass, ...timing, idle, pending: [...pending.values()].slice(0, 8), repeated: [...requests].filter(([, count]) => count > 2).slice(0, 8) });
    }
    await page.close();
  }));
} finally {
  await browser.close();
}
