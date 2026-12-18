// Run with Playwright and a local development server using mock Firestore.
// AI status and verified membership are fixtures. Never call a provider.
const { webkit, devices } = require("playwright");
const assert = require("node:assert/strict");
const host = "http://127.0.0.1:" + (process.env.PORT || "3000");
const paths = ["/send/group/christmas-thank-you", "/send/group", "/thank-you/wedding", "/thank-you/kids-birthday"];

async function studio(browser, path, {verified = false, images = 3, stepUp = false} = {}) {
  const page = await browser.newPage({ ...devices["iPhone 13"], serviceWorkers: "block" });
  page.setDefaultTimeout(30000);
  let offline = path === "/thank-you/wedding";
  const posts = [];
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", async route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.origin !== host) return route.abort();
    if (url.pathname === "/api/wedding/ai") {
      if (request.method() === "GET") {
        if (offline) return route.fulfill({status: 503, json: {error: "Unavailable"}});
        return route.fulfill({ json: {
          provider: "Test", model: "mock", available: true,
          imageStepUpRequired: stepUp,
          features: { image: !stepUp, draft: verified, map: verified },
          remaining: { images, drafts: 100, maps: 4 },
          nextResetAt: { image: images ? null : Date.now() + 120000 },
        } });
      }
      posts.push(request.postDataJSON());
      if (!images || verified) {
        images = 0;
        return route.fulfill({status: 429, json: {code:"project_quota", error:"Project allowance used."}});
      }
      images--;
      const assetId = "art_" + String(posts.length).repeat(64);
      return route.fulfill({ json: {assetId, url: "/api/wedding/artwork?id=" + assetId} });
    }
    if (url.pathname === "/api/wedding/artwork" && request.method() === "GET") {
      return route.fulfill({path:"public/presets/thank-you-botanical.jpg",contentType:"image/jpeg"});
    }
    if (request.method() === "GET") return route.continue();
    if (url.pathname === "/api/wedding/project" && request.postDataJSON().action === "create") {
      const response = await route.fetch(path === "/send/group" ?
        { postData: { ...request.postDataJSON(), sample: true } } : {});
      const data = await response.json();
      if (data.actor) data.actor.verified = verified;
      return route.fulfill({ response, json: data });
    }
    if (url.pathname === "/api/wedding/import" && url.searchParams.get("format") === "txt") return route.continue();
    return route.abort();
  });
  try {
    await page.goto(host + path, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.locator(".wed-landing .wed-primary").first().tap();
    const panel = page.locator("details").filter({has: page.getByText("Create a custom cover with AI", {exact:true})}).last();
    await panel.locator("summary").tap();
    const input = panel.locator("textarea");
    const prompt = "A snowy garden with blue lights";
    await input.tap();
    await page.keyboard.type(prompt);
    assert.equal(await input.inputValue(), prompt);
    assert.equal(await panel.getByRole("checkbox").count(), 0);
    assert.equal(posts.length, 0);
    if (offline) {
      await panel.getByText(/AI help is temporarily unavailable/).waitFor();
      offline = false;
      await panel.getByRole("button", {name:"Check again"}).tap();
      assert.equal(await input.inputValue(), prompt);
    }
    if (!images) {
      await panel.getByText(/No more artwork requests/).waitFor();
      console.log("PASS exhausted allowance");
      assert.equal(await panel.getByRole("button", {name:/Sign in/}).count(), 0);
    } else if (stepUp) {
      await panel.getByText(/3 artwork requests remaining/).waitFor();
      await panel.getByRole("button", {name:/Sign in/}).tap();
      await page.getByRole("button", {name:"Close sign in"}).tap();
      assert.equal(await input.inputValue(), prompt);
      assert.equal(posts.length, 0);
    } else if (verified) {
      await panel.getByRole("button", {name:"Generate cover"}).tap();
      await panel.getByText(/No more artwork requests/).waitFor();
      await panel.getByText(/More available/).waitFor();
      assert.ok(await page.getByRole("button", {name:/Save card and/}).isEnabled());
      assert.equal(posts.length, 1);
      assert.equal(posts[0].consent, true);
      assert.equal(posts[0].prompt, prompt);
      assert.equal(posts[0].assetId, undefined);
      assert.equal(await input.inputValue(), prompt);
    } else {
      const generate = panel.getByRole("button", {name:"Generate cover"});
      await panel.getByText(/3 artwork requests remaining/).waitFor();
      assert.equal(await panel.getByRole("button", {name:/Sign in/}).count(), 0);
      assert.ok(await generate.isEnabled());
      if (path === paths[0]) {
        for (let i = 1; i <= 3; i++) {
          await generate.tap();
          if (i < 3) {
            await panel.getByText(new RegExp((3-i) + " artwork requests? remaining")).waitFor();
            await panel.getByText(/selected image and description/).waitFor();
          } else {
            await panel.getByText(/No more artwork requests/).waitFor();
            assert.equal(await generate.count(), 0);
          }
          assert.equal(posts.length, i);
          assert.equal(posts[i-1].consent, true);
          assert.equal(posts[i-1].prompt, prompt);
          assert.equal(posts[i-1].assetId, i === 1 ? undefined : "art_" + String(i-1).repeat(64));
        }
        assert.equal(new Set(posts.map(p => p.idempotencyKey)).size, 3);
        assert.ok(await page.getByRole("button", {name:"Review card proof"}).isEnabled());
      }
    }
    if (path === "/send/group") {
      const steps = page.locator(".wed-steps button");
      const tap = name => page.getByRole("button", { name }).first().tap();
      await steps.nth(1).tap();
      await tap(/Paste from spreadsheet/);
      await page.locator(".wed-list-import").getByLabel("Format").selectOption("txt");
      await page.getByLabel("List contents").fill("Alex brought a vase");
      await tap(/Check pasted list/);
      await page.getByRole("combobox", {name:/^Passage/}).selectOption("0");
      await page.getByText("Get help with this passage").tap();
      const excerpt = page.getByLabel("Select a short excerpt to share");
      await excerpt.fill("Alex brought a vase");
      await tap(/Sign in to use AI/);
      await tap("Close sign in");
      assert.equal(await excerpt.inputValue(), "Alex brought a vase");
      await steps.nth(2).tap();
      await tap(/Select .* shown/);
      await tap(/Draft personal note ideas/);
      const tone = page.getByRole("combobox", {name:/^Tone/});
      await tone.selectOption("short");
      await tap(/Sign in to use AI/);
      await tap("Close sign in");
      assert.equal(await tone.inputValue(), "short");
      assert.equal(posts.length, 0);
      console.log("PASS guest excerpt and note tone");
    }
    assert.deepEqual(errors, []);
    console.log("PASS", path, verified ? "verified share" : "guest editing", posts.length, "AI submissions");
  } catch (e) {
    console.error(path, (await page.locator("body").innerText()).slice(0,1400));
    throw e;
  } finally { await page.close(); }
}

(async () => {
  const browser = await webkit.launch({executablePath: process.env.WEBKIT_EXECUTABLE_PATH});
  try {
    for (const path of ["/new", "/?v3=0"]) {
      const page = await browser.newPage({ ...devices["iPhone 13"] });
      await page.route("**/*", route => {
        const req = route.request();
        return new URL(req.url()).origin === host && req.method() === "GET" ? route.continue() : route.abort();
      });
      await page.goto(host + path, { waitUntil: "load" });
      if (path === "/new") await page.getByRole("button", {name:/Create custom artwork/}).tap();
      const field = page.getByPlaceholder(/A favorite place|Whimsical watercolor/);
      await field.tap();
      await field.fill("Winter garden", {timeout:9000});
      assert.equal(await field.inputValue(), "Winter garden");
      await page.close();
      console.log("PASS single card editing", path);
    }
    for (const path of paths) await studio(browser, path);
    await studio(browser, paths[0], {images:0});
    await studio(browser, paths[0], {stepUp:true});
    await studio(browser, paths[0], {verified:true});
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
