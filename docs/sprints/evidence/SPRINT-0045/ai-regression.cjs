// Run with Playwright against a mock Next server on 127.0.0.1:3143.
// Only local project creation reaches Next. No provider, account or cloud storage.
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { readFileSync } = require("node:fs");
const origin = "http://127.0.0.1:3143";
const asset = key => {
  const assetId = "art_" + key.repeat(64);
  return { assetId, url: "/api/wedding/artwork?id=" + assetId, orientation: "portrait" };
};
const generated = asset("a"), proof = asset("b");
const fixture = readFileSync("public/presets/thank-you-botanical.jpg");

(async () => {
  const browser = await chromium.launch({channel:"chrome",headless:true});
  try {
    const page = await browser.newPage({ viewport: {width:390,height:844} });
    page.setDefaultTimeout(12000);
    let snapshot, composed, saved;
    await page.route("**/*", async route => {
      const request = route.request(), url = new URL(request.url());
      if (url.origin !== origin) return route.abort();
      const get = request.method() === "GET";
      if (url.pathname === "/api/wedding/ai") {
        return route.fulfill({json: get ? {provider:"fixture",available:true,remaining:{images:1}} : generated});
      }
      if (url.pathname === "/api/wedding/artwork") {
        if (get) return route.fulfill({body:fixture,contentType:"image/jpeg"});
        composed = request.postDataJSON();
        return route.fulfill({json:proof,status:201});
      }
      if (url.pathname === "/api/wedding/project") {
        if (get) return snapshot ? route.fulfill({json:snapshot}) : route.continue();
        const body = request.postDataJSON();
        if (body.action === "create") {
          const created = await route.fetch();
          snapshot = await created.json();
          snapshot.actor.verified = true;
          return route.fulfill({response:created,json:snapshot});
        }
        if (body.action === "saveProject" && body.patch.cover) {
          saved = body.patch.cover;
          snapshot.project.cover = saved;
          snapshot.project.revision++;
          return route.fulfill({json:snapshot});
        }
      }
      return get ? route.continue() : route.abort();
    });
    const button = name => page.getByRole("button",{name,exact:true}).filter({visible:true}).first();
    await page.goto(origin + "/thank-you/kids-birthday", {waitUntil:"domcontentloaded",timeout:60000});
    await button("Start birthday thank-yous").click();
    const editor = page.locator(".wed-cover-editor");
    await editor.locator("summary").filter({hasText:"Create a custom cover with AI"}).click();
    await editor.getByLabel("Describe your design or photo treatment").fill("A sunny meadow");
    await editor.getByLabel(/Share this description/).check();
    await button("Generate artwork").click();
    await editor.locator(".wed-live-front img").waitFor();
    // No other edits. The first action must prepare the generated artwork.
    const primary = editor.locator("button.wed-primary").first();
    assert.equal(await primary.innerText(),"Review card proof");
    await button("Your people").click();
    await editor.getByText(/Tap “Review card proof”/).waitFor();
    await primary.click();
    await editor.locator(".wed-face-tabs").waitFor();
    assert.equal(composed.action,"compose");
    assert.equal(composed.assetId,generated.assetId);
    assert.equal(saved,undefined);
    await button("Your people").click();
    await editor.getByText(/Tap “Save card and add guests”/).waitFor();
    await button("Save card and add guests").click();
    await editor.waitFor({state:"hidden"});
    assert.equal(saved.kind,"upload");
    assert.equal(saved.id,proof.assetId);
    assert.equal(saved.orientation,"portrait");
    console.log("PASS unedited AI generation → prepared proof → saved upload → next step");
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
