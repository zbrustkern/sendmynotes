// Default to local mock Firestore. --staging-samples permits only fictional
// sample creation and reads on hosted staging. Provide Playwright via NODE_PATH.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const out = process.env.SMN_SCREEN_DIR || require('node:os').tmpdir();
const hosted = process.argv.includes("--staging-samples");
const origin = hosted ? "https://staging.sendmynotes.com" : "http://127.0.0.1:3143";
const routes = [
  ["christmas","/send/group/christmas-thank-you",5,"$45.00","Laurel",3],
  ["wedding","/thank-you/wedding",100,"$650.00","wildflowers",5],
  ["kids","/thank-you/kids-birthday",12,"$90.00","garden",3],
  ["group","/send/group",50,"$350.00","Pine",3],
];
(async()=>{
 const browser=await chromium.launch({channel:"chrome",headless:true});
 try{
 for(const width of [390,1280]) for(const [name,url,count,total,cover,pages] of routes){
  const context=await browser.newContext({viewport:{width,height:width===390?844:900}});
  const page=await context.newPage();
  page.setDefaultTimeout(10000);
  await page.addInitScript(()=>{document.addEventListener("DOMContentLoaded",()=>{
    const s=document.createElement('style');s.textContent='nextjs-portal{display:none!important}';document.head.appendChild(s);
  })});
  const snap=async label=>{await page.evaluate(()=>document.fonts.ready); await page.screenshot({path:path.join(out,`smn43-${width}-${name}-${label}.png`)});};
  const checkWidth=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  const click=async text=>page.getByRole('button',{name:text,exact:true}).first().click({timeout:8000});
  const advertising = [];
  await page.route("**/*", route => {
    const req = route.request();
    const target = new URL(req.url());
    if (target.origin !== origin) {
      if (/googletagmanager|google-analytics|facebook\.net|doubleclick/.test(target.hostname)) advertising.push(target.hostname);
      return route.abort();
    }
    if (!hosted || req.method() === "GET") return route.continue();
    if (req.method() === "POST" && target.pathname === "/api/wedding/project") {
      const body = req.postDataJSON();
      if (body.action === "create" && body.sample === true) return route.continue();
    }
    return route.abort();
  });
  page.on('pageerror',e=>console.error("Browser error",e.message.slice(0,200)));
  try{
    const response=await page.goto(origin+url,{timeout:90000,waitUntil:"domcontentloaded"});
    assert.equal(response.status(),200);
    await page.locator('.wed-example').waitFor({timeout:25000});
    await snap("landing");await checkWidth();
    assert.ok(await page.locator(".wed-example-note").evaluate(el=>el.scrollHeight<=el.clientHeight+1),"Hero note clipped");
    assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'),'https://sendmynotes.com'+url);
    if(name==='christmas')assert.match(await page.locator('meta[property="og:image"]').getAttribute('content'),/laurel-wreath/);
    assert.ok((await page.locator('.wed-pricing-bar').innerText()).includes(total));
    assert.equal(await page.getByLabel('Envelopes in your project').inputValue(),String(count));
    assert.ok(!/weddings@|rate-lock/i.test(await page.locator('.wed').innerText()));
    const created=page.waitForResponse(r=>r.url().endsWith('/api/wedding/project')&&r.request().method()==='POST');
    await click(name==='wedding'?'Preview a sample wedding':'Explore a sample project');
    const result=await created;
    assert.equal(result.status(),201);
    const data=await result.json();
    assert.equal(data.households.length,count);
    assert.ok(!('attribution' in data.project));
    await page.locator('.wed-tour').waitFor({timeout:8500});await checkWidth();await snap("front");
    await click('Open the card');
    const notes = new Set();
    for(let i=1;i<pages;i++){
      const note=await page.locator('.wed-inside-lines').innerText();
      await page.evaluate(()=>document.fonts.ready);
      if(i===1) await snap('inside');
      const clipped=await page.locator('.wed-inside-lines').evaluate(el=>el.scrollHeight-el.clientHeight);
      assert.ok(clipped<=1,"Note "+i+" clipped by "+clipped+" px");
      notes.add(note);
      if(name==='wedding') assert.match(note.replace(/\s+/g,' '),[/linen napkins/,/blue serving bowl/,/garden trowel/,/picnic blanket/][i-1]);
      await checkWidth();await click(i===pages-1?'See the envelope':'Next note');
    }
    assert.equal(notes.size,pages-1);
    assert.match(await page.locator('.wed-envelope-return').innerText(),/Example Lane/);
    assert.match(await page.locator('.wed-envelope-recipient').innerText(),/Chicago/);
    await snap('envelope');await checkWidth();
    assert.deepEqual(advertising, []);
    assert.equal(await page.evaluate(()=>Boolean(window.gtag || window.fbq)),false);
    if (hosted) {
      console.log("PASS hosted sample", width, name);
      continue;
    }
    if(width===390){
      await click('Explore the list');
      await page.getByText('Start my own project',{exact:true}).waitFor();
      await page.reload();
      await page.getByText('Start my own project',{exact:true}).waitFor();
      assert.equal(await page.locator('.wed-tour').count(),0);
      await click("Start my own project");
    }else await click(name==='christmas'?'Send my thank-yous':'Start my own project');
    await page.locator('.wed-steps').waitFor();
    await page.getByText('Your private card project is ready.',{exact:false}).waitFor({timeout:8000});
    if(name==='kids') await require('../SPRINT-0044/photo.cjs')(page);
    assert.equal(await page.evaluate(()=>Boolean(window.gtag || window.fbq)),false);
    if(name==='christmas'){
      await page.goto(origin+'/send/group');
      await page.locator('.wed-steps').waitFor();
      assert.ok(!(await page.locator('.wed').innerText()).includes('picnic by the lake'));
    }
    await page.getByRole('button',{name:/Your people/}).first().click();
    await page.getByRole('button',{name:'Add a recipient',exact:true}).first().waitFor();
    assert.equal(await page.locator('#wed-import-file').count(),name==='kids'||name==='christmas'?0:1);
    if(width===390 && name==='wedding'){
      await page.getByText('Start another project',{exact:true}).click();
      await click('Get my return link');
      await page.getByLabel('I saved my private return link.').check();
      await click('Open a fresh sample');
      await click('Explore the list');
      await page.getByRole('button',{name:/Your card/}).first().click();
      await page.locator('#wed-return-address summary').click();
      await page.getByLabel('Names on your envelope').fill("Demo edit");
      await page.getByText(/Save your return link below/).waitFor();
      assert.equal(await page.getByText("Start my own project",{exact:true}).count(),0);
      await page.reload();
      await page.locator('#wed-return-address summary').waitFor();
      assert.equal(await page.getByLabel('Names on your envelope').inputValue(),"Demo edit");
    }
    console.log('PASS',width,name);
  }catch(e){
    if(!hosted) await snap('failed');
    console.error('FAIL',width,name,String(e).slice(0,460));
    process.exitCode=1;
  }
  finally{await context.close();}
 }
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
