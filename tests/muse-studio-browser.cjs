// Local development server with a fresh mock database. No outbound requests.
const { chromium, webkit, devices } = require("playwright");
const assert = require("node:assert/strict");
const host = "http://127.0.0.1:" + (process.env.PORT || 3276);
const paths = ["/send/group/christmas-thank-you", "/send/group", "/thank-you/kids-birthday", "/thank-you/wedding"];
async function run() {
  const browser = process.env.WEBKIT ? await webkit.launch() : await chromium.launch({channel:"chrome"});
  try {
    for (const path of paths) {
      const page = await browser.newPage({...devices["iPhone 13"], serviceWorkers:"block"});
      page.setDefaultTimeout(20000);
      const errors = [];
      let locked = false, statusReads = 0, snapshot;
      const studio = path.includes("group") ? "corporate" : path.includes("kids") ? "kids" : "wedding";
      page.on("pageerror", e => errors.push(e.message));
      await page.route("**/*", async route => {
        const url = new URL(route.request().url());
        if (url.origin !== host) return route.abort();
        if (locked && url.pathname === "/api/wedding/checkout") {
          assert.equal(route.request().postDataJSON().action,"status");
          statusReads++;
          return route.fulfill({json:{status:"awaiting_payment",batchId:"wb_fixture",paymentMode:"stripe_test",
            quote:{count:5,baseCents:4500,totalCents:4500,mailingCents:0,lines:[],bands:[]}}});
        }
        if (locked && url.pathname === "/api/wedding/project") {
          if (url.searchParams.has("checkoutStatus")) return route.fulfill({json:{
            active:route.request().headers()["x-smn-studio"] === studio, christmas:path===paths[0]}});
          return route.fulfill({json:{...snapshot,project:{...snapshot.project,activeBatchId:"wb_fixture"}}});
        }
        if (url.pathname.startsWith("/api/") && url.pathname !== "/api/wedding/project") return route.abort();
        return route.continue();
      });
      await page.goto(host+path, {timeout:90000, waitUntil:"domcontentloaded"});
      await page.locator(".wed-landing .wed-quiet-btn").first().click();
      if (path === paths[0]) assert.match(await page.locator(".wed-tour-controls").innerText(), /Start my own project/);
      const created=page.waitForResponse(r=>r.url()===host+"/api/wedding/project" && r.status()===201);
      await page.getByRole("button",{name:"Start my own project",exact:true}).click();
      snapshot = await (await created).json();
      const steps = page.locator(".wed-steps button");
      const active = n => steps.nth(n).locator('xpath=self::*[@aria-current="step"]').waitFor();
      await active(0);
      await steps.nth(1).click(); await active(1);
      await steps.nth(3).click(); await active(3);
      await page.goBack(); await active(1);
      await page.goBack(); await active(0);
      await page.goForward(); await active(1);
      await page.waitForLoadState("networkidle");
      locked = true;
      await page.goto(host+"/thank-you",{waitUntil:"domcontentloaded"});
      const resume=page.locator(".wed-notice a").first();
      await resume.waitFor();
      assert.equal(await resume.getAttribute("href"),path);
      await resume.click();
      await page.locator("#wed-locked-review").waitFor();
      await page.waitForFunction(()=>history.state?.smnStudioPayment===true);
      await page.goBack();
      await page.waitForFunction(()=>!history.state?.smnStudioPayment);
      assert.equal(new URL(page.url()).pathname,path);
      await page.locator("#wed-locked-review").waitFor();
      await page.goForward();
      await page.waitForFunction(()=>history.state?.smnStudioPayment===true);
      assert.ok(statusReads>0);
      assert.deepEqual(errors, []);
      console.log("PASS",path,"fresh sample → new project → review → Back twice → Forward, chooser and locked checkout history");
      await page.unrouteAll({behavior:"wait"});
      await page.close();
    }
  } finally { await browser.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
