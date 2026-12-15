// Use an isolated mock Next server on port 3143. No external requests or payment.
const {chromium}=require('playwright'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {processWeddingArtwork}=require(path.resolve('lib/wedding/artwork-processing.ts'));
const {weddingArtworkPreset,artworkComposition}=require(path.resolve('lib/wedding/artwork-policy.ts'));
const host="http://127.0.0.1:3143";
(async()=>{
const browser=await chromium.launch({channel:"chrome",headless:true});
try{
for(const [width,route,start,theme] of [
[390,"/thank-you/kids-birthday","Start birthday thank-yous","balloons"],
[320,"/send/group/christmas-thank-you","Send my thank-yous","laurel"],
[375,"/thank-you/wedding","Start my thank-you cards","botanical"],
[430,"/send/group","Start my group cards","pines"],
[1280,"/send/group","Start my group cards","pines"]]){
const p=await browser.newPage({viewport:{width,height:width===320?640:844},hasTouch:true});
p.setDefaultTimeout(12000);
let proofs=0, saves=0, master;
const btn=name=>p.getByRole("button",{name,exact:true}).filter({visible:true}).first();
const editor=p.locator('.wed-cover-editor'), img=editor.locator('img[alt^="Live preview"]');
const checkWidth=async()=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'horizontal overflow');
await p.addInitScript(()=>document.addEventListener("DOMContentLoaded",()=>{const s=document.createElement("style");s.textContent="nextjs-portal{display:none!important}";document.head.append(s)}));
p.on("pageerror",e=>console.error(e.message.slice(0,120)));
await p.route('**/*',async r=>{
 const req=r.request(),url=new URL(req.url());
 if(url.origin!==host)return r.abort();
 if(req.method()==="GET" && url.pathname==='/api/wedding/artwork' && master) return r.fulfill({contentType:'image/png',body:master});
 if(req.method()==="GET")return r.continue();
 if(url.pathname==='/api/wedding/project'){
   if(req.postDataJSON().action==='create')return r.continue();
   saves++;
 }
 if(url.pathname==='/api/wedding/artwork'){
   const data=req.postDataJSON();proofs++;
   assert.equal(data.action,'compose');assert.equal(data.orientation,'landscape');assert.equal(data.lettering.text,'Thank you!');
   // Only simulate private storage. Process the actual preset with the isolated worker.
   const file=weddingArtworkPreset(data.presetId,data.orientation);
   assert.equal(file,'/presets/landscape-'+theme+'.jpg');
   const rendered=await processWeddingArtwork(fs.readFileSync(path.join('public',file)),'image/jpeg',artworkComposition(data));
   master=rendered.master;
   const assetId='art_'+'a'.repeat(64);
   return r.fulfill({json:{assetId,url:'/api/wedding/artwork?id='+assetId,orientation:data.orientation},status:201});
 }
 return r.abort();
});
try {
await p.goto(host+route,{waitUntil:'domcontentloaded',timeout:60000});
await btn(start).click();await editor.waitFor({timeout:24000});
await btn("Format").click();
const format=name=>editor.getByRole('button',{name:new RegExp('^'+name)}).click();
await format('Landscape');
await p.waitForFunction(theme=>[...document.querySelectorAll('.wed-live-front img')].some(i=>i.src.endsWith('landscape-'+theme+'.jpg')&&i.naturalWidth===1650),theme);
await checkWidth();
await format('Portrait');await format('Landscape');await btn("Crop").click();
const surface=editor.locator('.wed-crop-surface');
await surface.waitFor();
assert.equal(await surface.evaluate(e=>getComputedStyle(e).touchAction),'none');
await surface.scrollIntoViewIfNeeded();
const box=await surface.boundingBox(),x=box.x+box.width/2,y=box.y+box.height/2;
const session=await p.context().newCDPSession(p);
const touch=(type,d)=>session.send("Input.dispatchTouchEvent",{type,touchPoints:d?[{x:x-d,y,id:1},{x:x+d,y,id:2}]:[]});
await touch('touchStart',15);await touch('touchMove',31);await touch('touchEnd');
await p.waitForFunction(()=>Number(document.querySelector('.wed-editor-controls input[type=range]')?.value)>1.5);
await btn('Fit whole photo').click();
assert.equal(await editor.locator('input[type=range]').first().inputValue(),'1');
await btn("Text").click();
const field=editor.getByLabel('Optional front lettering');
assert.equal(await field.inputValue(),'');assert.equal(await editor.locator('.wed-live-lettering,.wed-art-safe').count(),0);
await field.fill("A".repeat(41));await editor.getByRole('alert').first().waitFor();
await field.fill("Thank you!");await btn('Gentle arch').click();await btn('Playful stack').click();await btn('Classic serif').click();
await btn('Format').click();await format('Portrait');await format('Landscape');await btn('Text').click();
assert.equal(await field.inputValue(),"Thank you!");await editor.locator('.wed-live-lettering svg').waitFor();
await editor.getByLabel('Show trim guide').check();
await editor.locator('.wed-art-safe').waitFor();
assert.notEqual(await editor.locator('.wed-live-front').evaluate(e=>getComputedStyle(e).touchAction),'none');
await checkWidth();
await editor.evaluate(e=>e.scrollIntoView({block:'start'}));await p.waitForTimeout(280);
if(process.env.SMN_SCREEN_DIR)await p.screenshot({path:process.env.SMN_SCREEN_DIR+'/'+theme+width+'.png'});
await btn('Preview card').click();await editor.locator('.wed-face-tabs').waitFor();
assert.equal(await editor.locator('.wed-art-safe').count(),0);
await p.waitForFunction(()=>document.querySelector('.wed-editor-preview img')?.naturalWidth===1650);
if(process.env.SMN_SCREEN_DIR){
 await editor.evaluate(e=>e.scrollIntoView({block:'start'}));await p.waitForTimeout(250);
 await p.screenshot({path:process.env.SMN_SCREEN_DIR+'/'+theme+width+'-proof.png'});
}
await btn("Inside").click();await btn("Outside back").click();
await btn("Text").click();await btn("Preview card").click();
assert.equal(proofs,1);assert.equal(saves,0);
await p.reload({waitUntil:'domcontentloaded'});await editor.waitFor();await btn("Text").click();
assert.equal(await field.inputValue(),"Thank you!");
await btn("Cancel changes").click();await checkWidth();
await btn("Change image").click();
const input=editor.locator('.wed-file-picker input');
await input.setInputFiles({name:'test.heic',mimeType:'image/heic',buffer:Buffer.from('fictional')});
await editor.getByText(/HEIC format/).first().waitFor();
assert.equal(saves,0);
console.log('PASS',theme,width);
} catch(e){console.log('FAIL',theme,width,String(e).slice(0,400),(await p.locator('body').innerText()).slice(0,720));throw e}
finally {await p.close()}
}
} finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
