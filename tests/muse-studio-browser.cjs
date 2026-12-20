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
      const errors = [], reports = [];
      let failedChecks = 0, full = false, late = false, checked = 0, locked = false, failSave = 0, statusReads = 0, snapshot;
      const studio = path.includes("group") ? "corporate" : path.includes("kids") ? "kids" : "wedding";
      page.on("pageerror", e => errors.push(e.message));
      await page.route("**/*", async route => {
        const url = new URL(route.request().url());
        if (url.origin !== host || url.pathname === "/favicon.ico") return route.abort();
        if (url.pathname === "/api/wedding/diagnostic") {
          reports.push(route.request().postDataJSON());
          return route.fulfill({status:503});
        }
        if (failSave && url.pathname === "/api/wedding/project" && route.request().method() === "POST" &&
          route.request().postDataJSON()?.action === "saveProject") {
          return route.fulfill({status:failSave,json:{error:"Temporary QA save failure"}});
        }
        if (full && url.pathname === "/api/wedding/project" && route.request().method()==="POST") {
          const action=route.request().postDataJSON().action;
          if(action==="create") return route.fulfill({status:409,json:{code:"device_full",error:"12 saved projects"}});
          if(action==="savedProjects") return route.fulfill({json:{saved:Array.from({length:12},(_,i)=>({
            id:"wp_saved_"+i,count:i+1,updatedAt:Date.now(),occasion:snapshot.project.occasion}))}});
        }
        if (locked && url.pathname === "/api/wedding/checkout") {
          if(late){
            const action=route.request().postDataJSON().action;
            assert.ok(["status","confirm"].includes(action));
            assert.equal(route.request().postDataJSON().batchId,"wb_fixture");
            if(action==="status" && failedChecks<2) {
              failedChecks++;
              return route.fulfill({status:503,json:{error:"Temporary test interruption"}});
            }
            if(action==="confirm"){
              checked++;
              if(checked===1) return route.fulfill({status:503,json:{error:"Confirm interrupted"}});
              return route.fulfill({json:{status:"held",batchId:"wb_fixture",paymentMode:"stripe_test",
                quote:{count:5,baseCents:4500,totalCents:4500,mailingCents:0,lines:[],bands:[]}}});
            }
            return route.fulfill({json:{status:"reconciliation",paymentCheckOnly:true,batchId:"wb_fixture",paymentMode:"stripe_test",
              quote:{count:5,baseCents:4500,totalCents:4500,mailingCents:0,lines:[],bands:[]}}});
          }
          if (route.request().postDataJSON().action === "cancel") {
            locked = false;
            return route.fulfill({json:{status:path===paths[3] ? "held" : "canceled",batchId:"wb_fixture",
              paymentMode:"stripe_test",capturedCents:4500,quote:{count:5,baseCents:4500,totalCents:4500,mailingCents:0,lines:[],bands:[]}}});
          }
          assert.equal(route.request().postDataJSON().action,"status");
          statusReads++;
          return route.fulfill({json:{status:"awaiting_payment",batchId:"wb_fixture",paymentMode:"stripe_test",
            quote:{count:5,baseCents:4500,totalCents:4500,mailingCents:0,lines:[],bands:[]}}});
        }
        if (locked && url.pathname === "/api/wedding/project") {
          if (url.searchParams.has("checkoutStatus")) return route.fulfill({json:{
            links:[{label:"Studio",path}]}});
          return route.fulfill({json:{...snapshot,canResumeCheckout:!late,project:{...snapshot.project,activeBatchId:"wb_fixture"}}});
        }
        if (url.pathname.startsWith("/api/") && url.pathname !== "/api/wedding/project") return route.abort();
        return route.continue();
      });
      await page.goto(host+path, {timeout:90000, waitUntil:"domcontentloaded"});
      await page.locator(".wed-landing .wed-quiet-btn").first().click();
      if (path === paths[0]) assert.match(await page.locator(".wed-tour-controls").innerText(), /Start my own project/);
      await page.goBack();
      await page.locator('.wed-landing').first().waitFor();
      await page.locator('.wed-landing .wed-quiet-btn').first().click();
      await page.getByRole('button',{name:'Back to studio',exact:true}).waitFor();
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
      if (path===paths[0]) {
        await steps.nth(0).click(); await active(0);
        await page.locator('#wed-return-address summary').click();
        const sender = page.getByPlaceholder(/Alex Rivera or The Rivera Family/);
        for(const status of [429,500]) {
          failSave = status;
          const failed = page.waitForResponse(r=>r.status()===status && r.url()===host+"/api/wedding/project");
          await sender.fill("Test Sender "+status);
          await page.goBack();
          await failed;
          await page.waitForFunction(()=>history.state?.smnStudioStep===0);
          await active(0);
          assert.equal(await sender.inputValue(),"Test Sender "+status);
        }
        failSave = 0;
        await page.goBack(); await active(1);
      }
      await page.waitForLoadState("networkidle");
      if(path!==paths[1]) {
        if(path!==paths[0]){
          await page.reload({waitUntil:"domcontentloaded"});
          await active(1);
          await page.goto(host+"/thank-you",{waitUntil:"domcontentloaded"});
        }
        full=true;
        await page.goto(host+path+(path===paths[0]?"?utm_campaign=qa_s47":""),{waitUntil:"domcontentloaded"});
        const resumeSaved=page.getByRole("button",{name:"Continue saved project"});
        await resumeSaved.waitFor();
        await page.locator(".wed-landing .wed-primary").first().click();
        if(path===paths[0])await page.getByRole("button",{name:"Yes, start new"}).click();
        await page.locator("#wed-saved-projects button").filter({hasText:"12 cards"}).waitFor();
        assert.equal(await page.locator("#wed-saved-projects button").filter({hasText:/cards/}).count(),12);
        full=false;
        await resumeSaved.click();
        await active(1);
      }
      locked = true;
      late = true;
      await page.goto(host+path+"?return=payment",{waitUntil:"domcontentloaded"});
      const retry=page.locator("#wed-locked-review").getByRole("button",{name:"Check payment status",exact:true});
      const interrupted=page.waitForResponse(r=>r.url()===host+"/api/wedding/checkout" && r.request().postDataJSON().action==="confirm" && r.status()===503);
      for(let n=1;n<=2;n++){
        await retry.waitFor();
        assert.equal(failedChecks,n);
        assert.match(await page.locator("#wed-locked-review").innerText(),/Please don’t pay again/);
        assert.equal(await page.getByRole("button",{name:"Cancel checkout and keep editing"}).count(),0);
        const response=page.waitForResponse(r=>r.url()===host+"/api/wedding/checkout" && r.request().postDataJSON().action==="status");
        await retry.click();
        assert.equal((await response).status(),n===1?503:200);
      }
      await interrupted;
      await retry.waitFor();
      assert.equal(checked,1);
      assert.equal(await page.getByRole("button",{name:/Resume (test )?payment|Cancel checkout/}).count(),0);
      const recovery=page.waitForResponse(r=>r.url()===host+"/api/wedding/diagnostic" && r.request().postDataJSON().outcome==="recovered");
      await retry.click();
      await recovery;
      assert.equal(checked,2);
      assert.deepEqual(reports.map(r=>[r.issue,r.outcome]),[["payment_status","blocked"],["payment_status","recovered"]]);
      assert.equal(reports[0].operationId,reports[1].operationId);
      assert.equal(await page.evaluate(()=>performance.getEntriesByType("navigation")[0].type),"navigate");
      assert.equal(await page.getByRole("button",{name:"Cancel checkout and keep editing"}).count(),0);
      late = false;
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
      await page.getByRole("button",{name:"Cancel checkout and keep editing",exact:true}).click();
      await page.locator("#wed-locked-review").waitFor({state:"hidden"});
      await page.waitForFunction(()=>!history.state?.smnStudioPayment);
      await page.goBack();
      await page.waitForURL(host+"/thank-you");
      assert.deepEqual(errors, []);
      console.log("PASS",path,"tour, project, review, chooser, Back/Forward,",path===paths[3]?"settled during cancel":"cancel",path===paths[0]?"and 429/500 draft recovery":"");
      await page.unrouteAll({behavior:"wait"});
      await page.close();
    }
  } finally { await browser.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
