// Local UI fixtures only. All API calls stay inside Playwright.
const {chromium}=require("playwright");
const assert=require("node:assert/strict");
const host="http://127.0.0.1:" + (process.env.PORT || 3488);
async function run(){
  const browser=await chromium.launch({channel:"chrome"});
  try {
    const page=await browser.newPage({serviceWorkers:"block"});
    const issues=[];
    page.on("pageerror",e=>issues.push(e.message));
    const createdAt=Date.now()-60000;
    const row={id:"local-a",severity:"warning",type:"SYSTEM",summary:"Group · Proof image failed to load",
      resolved:false,createdAt,occurrenceCount:3,lastSeenAt:Date.now(),
      metadata:{browser:"Instagram",issue:"proof_image",build:"build-fixture",action:"Check image delivery."}};
    let result=null;
    await page.route("**/*",route=>{
      const url=new URL(route.request().url());
      if(url.origin!==host||url.pathname==="/favicon.ico")return route.abort();
      if(url.pathname==="/api/admin/auth")return route.fulfill({json:{authenticated:true}});
      if(url.pathname==="/api/admin/incidents")return result ? route.fulfill({json:result}):route.fulfill({status:503});
      if(url.pathname==="/api/admin/metrics")return route.fulfill({json:{totalOrders:0,funnel:{totalSessions:0},orders:[]}});
      if(url.pathname.startsWith("/api/"))return route.fulfill({json:{}});
      return route.continue();
    });
    await page.goto(host+"/admin?tab=incidents",{waitUntil:"domcontentloaded",timeout:90000});
    const retry=page.getByRole("button",{name:"Retry",exact:true});
    const empty=page.getByText("0 Open Alerts",{exact:true});
    const unknown=async label=>{
      await retry.waitFor({timeout:12000});
      assert.equal(await empty.count(),0);
      assert.equal(await page.getByText("No Unresolved Errors").count(),0);
      assert.ok(await page.getByText(label,{exact:true}).count()>=2);
    };
    await unknown("Alerts unavailable");
    result={incidents:[{...row,id:"local-b",occurrenceCount:1,createdAt:createdAt+1000,lastSeenAt:createdAt+1000,summary:"Earlier warning"},row]};
    await retry.click();
    await page.getByText(/3 attempts · Instagram/).first().waitFor();
    assert.match(await page.locator("body").innerText(),/Check image delivery/);
    const feed=await page.locator("body").innerText();
    assert.ok(feed.indexOf(row.summary)<feed.indexOf("Earlier warning"));
    const refresh=page.getByTitle("Refresh data");
    result={malformed:true};
    await refresh.click();
    await unknown("Stale alerts");
    assert.equal(await page.getByText(/3 attempts · Instagram/).count(),1);
    result={incidents:[]};
    await retry.click();
    await empty.waitFor();
    assert.deepEqual(issues,[]);
    console.log("PASS Admin read failure, retry, grouped context, stale refresh, valid empty");
  } finally {await browser.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
