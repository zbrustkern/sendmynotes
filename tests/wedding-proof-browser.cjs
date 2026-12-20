// Local mock server only. Exercise the iOS layout with three browser labels.
// The server recovery contract is tested separately in wedding-artwork.test.ts.
const {webkit, devices} = require("playwright");
const assert = require("node:assert/strict");
const host = "http://127.0.0.1:" + Number(process.env.PORT || 3477);
const studio = "/send/group/christmas-thank-you";
const phone = devices["iPhone 13"];
const mobile = phone.userAgent.split(" Version/")[0];
const profiles = {Safari:phone.userAgent, Instagram:mobile+" Mobile/15E148 Instagram 350.0", Facebook:mobile+" Mobile/15E148 [FBAN/FBIOS;FBAV/490.0]"};

async function check(browser, label, userAgent) {
  const page = await browser.newPage({...phone,userAgent,serviceWorkers:"block"});
  page.setDefaultTimeout(15000);
  const errors = [];
  const calls = [], reports = [];
  const broken = label === "Facebook";
  const assetId = "art_"+"a".repeat(64);
  const url = "/api/wedding/artwork?id="+assetId;
  let deny = false;
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
    const req = route.request(), target = new URL(req.url());
    if (target.origin !== host || target.pathname==="/favicon.ico") return route.abort();
    if (target.pathname==="/api/wedding/diagnostic") {
      assert.equal(req.headers()["x-smn-browser"],label);
      reports.push(req.postDataJSON());
      return route.fulfill({status:204});
    }
    if (target.pathname==="/api/wedding/artwork") {
      if (req.method()==="GET") {
        assert.equal(target.searchParams.get("id"),assetId);
        if (broken) return route.fulfill({status:502});
        return route.fulfill({path:"public/presets/holiday-tree.jpg",contentType:"image/jpeg"});
      }
      const body = req.postDataJSON();
      calls.push(body);
      if (deny) return route.fulfill({status:403,json:{code:"access_revoked",error:"Project access changed."}});
      if (body.action==="compose") return route.fulfill({status:502,contentType:"text/html",body:"Bad Gateway"});
      if (calls.length===2) return route.fulfill({status:202,json:{pending:true}});
      return route.fulfill({json:{assetId,url,orientation:"portrait",sourcePresetId:"preset-holiday-tree"}});
    }
    if (target.pathname.startsWith("/api/") && target.pathname!=="/api/wedding/project") return route.abort();
    return route.continue();
  });
  await page.goto(host+studio,{waitUntil:"domcontentloaded",timeout:90000});
  await page.locator(".wed-landing .wed-primary").first().click();
  const button = name=>page.getByRole("button",{name,exact:true});
  await button("Browse designs").click();
  await button("The Heirloom Tree").click();
  const font=page.locator('.wed-font-swatch[aria-checked="false"]').first();
  await font.click();
  const report = page.waitForResponse(r=>r.url()===host+"/api/wedding/diagnostic");
  await button("Review card proof").click();
  await report;
  const accept = page.getByRole("button",{name:/Accept proof and add recipients/i});
  await accept.waitFor();
  if (broken) {
    await page.getByText(/The front could not load/).first().waitFor();
    assert.deepEqual(reports,[{issue:"proof_image",operationId:calls[0].requestId,outcome:"blocked"}]);
    assert.equal(await accept.isEnabled(),false);
    console.log("PASS",label,"broken proof, warning only");
    await page.close();
    return;
  }
  assert.deepEqual(reports,[{issue:"proof_timeout",operationId:calls[0].requestId,outcome:"recovered"}]);
  await page.waitForFunction(()=>[...document.querySelectorAll("button")].some(b=>b.textContent.includes("Accept proof")&&!b.disabled));
  assert.equal(await page.locator('.wed-cover-editor [role="alert"]').count(),0);
  assert.deepEqual(calls.map(x=>x.action),["compose","proofStatus","proofStatus"]);
  assert.equal(calls[0].presetId,"preset-holiday-tree");
  assert.equal(calls[0].fit,"contain");
  for (const call of calls.slice(1)) assert.deepEqual(call,{...calls[0],action:"proofStatus"});
  deny=true;
  await button("Crop").click();
  await page.getByRole("button",{name:/Fill card/}).click();
  await button("Review card proof").click();
  await page.getByText("Project access changed.",{exact:true}).waitFor();
  assert.equal(calls.length,4);
  assert.equal(reports.length,1);
  assert.equal(await accept.count(),0);
  assert.deepEqual(errors,[]);
  console.log("PASS",label,"WebKit emulation, 502 → pending → exact proof, one compose, explicit acceptance, denial preserved");
  await page.close();
}

(async()=>{
  const browser = await webkit.launch();
  try { for(const [label,userAgent] of Object.entries(profiles)) await check(browser,label,userAgent); }
  finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
