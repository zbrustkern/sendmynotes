const {chromium}=require('playwright')
const host='http://127.0.0.1:3177',assert=require('node:assert/strict')
const btn=(p,name)=>p.getByRole('button',{name}).first()
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
async function profile(b){
 const c=await b.newContext({viewport:{width:390,height:844},serviceWorkers:'block'})
 c.setDefaultTimeout(45000)
 await c.route('**/*',route=>{
 const r=route.request(),u=new URL(r.url())
 if(u.origin!==host)return route.abort()
 if(r.method()==='GET')return route.continue()
 if(r.method()!=='POST')return route.abort()
 if(u.pathname==='/api/wedding/import'&&u.searchParams.get('format')==='tsv')return route.continue()
 if(u.pathname==='/api/wedding/project'&&['create','saveProject','saveHousehold','approve','importHouseholds','rememberSelection'].includes(r.postDataJSON().action))return route.continue()
 if(u.pathname==='/api/wedding/checkout'&&r.postDataJSON().action==='quote')return route.continue()
 if(u.pathname==='/api/discount/validate'&&r.postDataJSON().action==='price')return route.continue()
 return route.abort()})
 return c
}
async function projects(b){
 for(const path of ['/thank-you/kids-birthday']){
 const c=await profile(b),p=await c.newPage();p.on('pageerror',e=>console.log('page error',e.message.slice(0,150)))
 const read=async()=>{let res=await c.request.get(host+'/api/wedding/project',{headers:{'x-smn-studio':'kids'}});assert(res.ok());return res.json()}
 let create=0,dialogs=0
 p.on('dialog',async d=>{dialogs++;await d.dismiss()})
 p.on('response',async r=>{const u=new URL(r.url());if(u.pathname==='/api/wedding/project'&&r.request().method()==='POST'){let a=r.request().postDataJSON().action;if(a==='create')create++;console.log(a,r.status())}})
 const go=async path=>p.goto(host+path,{waitUntil:'domcontentloaded'})
 const primary=p.locator('.wed-landing .wed-primary').first()
 const steps=p.locator('.wed-steps'),tab=i=>steps.locator('button').nth(i)
 await go(path)
 await primary.click()
 await steps.waitFor()
 console.log('Clean',path,create,'workspace',await steps.isVisible())
 const pr=await read();assert.equal(pr.households.length,0)
 const sender={firstName:'Alex',lastName:'Sample',address1:'900 Example Lane',address2:'',city:'Chicago',state:'IL',zip:'60601',country:'US'}
 const response=await c.request.post(host+'/api/wedding/project',{headers:{origin:host,'x-smn-studio':'kids'},data:{action:'saveProject',revision:pr.project.revision,patch:{sharedBody:'Thank you for being there!',signOff:'With love, Alex',returnAddress:sender}}})
 assert(response.ok());await p.reload({waitUntil:'domcontentloaded'})
 await tab(1).click()
 await btn(p,/Paste from spreadsheet/).click()
 await p.getByPlaceholder(/Paste rows/).fill("Name\tStreet\tCity\tState\tZip\tGift\nHannah & Sam Brooks\t123 Example St\tSpringfield\tIL\t62704\tScarf\nAunt Clara Jenkins\t456 Example St\tSpringfield\tIL\t62704\tBook\nMr. & Mrs. David Rivera\t789 Example St\tSpringfield\tIL\t62704\tVase")
 await btn(p,/Check pasted list/).click()
 await btn(p,/Confirm and add 3/).click()
 await btn(p,/Confirm and add/).waitFor({state:"detached"})
 await tab(2).click()
 await btn(p,/Review shared notes/).click()
 await btn(p,/Approve 3 and continue/).click()
 await btn(p,/Select all 3 ready/).click()
 await sleep(1500)
 const check=async page=>page.locator('.wed-selection input:checked').count()
 const second=await c.newPage()
 await second.goto(host+path,{waitUntil:'domcontentloaded'})
 await second.locator('.wed-steps button').nth(3).click()
 await btn(second,/Clear selection/).waitFor()
 assert.equal(await check(second),3)
 assert.equal((await read()).reviewSelection.length,3)
 console.log('Tab B before clear', await check(second), 'Server before clear',(await read()).reviewSelection.length)
 const clearDone=second.waitForResponse(r=>r.url().includes('wedding/project')&&r.request().method()==='POST'&&r.request().postDataJSON().action==='rememberSelection')
 await btn(second,/Clear selection/).click()
 console.log('Clear request',(await clearDone).status(),'Server after clear',(await read()).reviewSelection.length)
 await sleep(1200)
 await p.waitForFunction(()=>document.querySelector(".wed-selection") && document.querySelectorAll(".wed-selection input:checked").length===0)
 assert.equal((await read()).reviewSelection.length,0)
 assert.equal(await check(second),0)
 console.log('PASS both tabs cleared before reload')
 await second.close();await p.bringToFront()
 const quote=p.waitForResponse(r=>r.url().includes('wedding/checkout')&&r.request().method()==='POST'&&r.request().postDataJSON().action==='quote',{timeout:6000}).catch(()=>null)
 await p.reload({waitUntil:'domcontentloaded'});await btn(p,/Select all 3 ready/).waitFor()
 const r=await quote
 assert.equal(await check(p),0);assert(!r?.ok())
 console.log('Tab A restored count',await check(p),'Saved on server',(await read()).reviewSelection.length,'Requote',r?.status(),r?.ok()?(await r.json()).quote.totalCents:'no quote')
 await tab(2).click()
 const note=p.getByLabel('Your shared note',{exact:true}),old=await note.inputValue(),changed='Thank you for celebrating with us on Saturday.'
 await note.fill(changed);await sleep(1500)
 assert.equal(await note.inputValue(),changed)
 await btn(p,/^Discard changes$/).click();assert.equal(await note.inputValue(),old)
 await note.fill(changed);await btn(p,/^Save wording$/).click()
 await p.getByText(/0 of 3 notes approved/).first().waitFor()
 await p.reload({waitUntil:'domcontentloaded'});await tab(2).click()
 assert.equal(await note.inputValue(),changed)
 const personal=async()=>{
   await btn(p,/^Personal notes$/).click()
   await p.getByLabel('Personal sign-off',{exact:true}).waitFor()
 }
 await personal()
 const closing='With gratitude,\nSam Test'
 const saved=p.waitForResponse(r=>r.url().includes('wedding/project')&&r.request().method()==='POST'&&r.request().postDataJSON().action==='saveHousehold')
 await p.getByLabel('Personal sign-off',{exact:true}).fill(closing)
 await p.getByText('Personalized note',{exact:true}).first().waitFor()
 assert.equal((await saved).status(),200)
 const customized=(await read()).households.filter(r=>r.signOffOverride===closing)
 assert.equal(customized.length,1)
 assert.equal(customized[0].bodyOverride,null)
 await p.reload({waitUntil:'domcontentloaded'});await tab(2).click();await personal()
 await p.locator('.wed-note select').first().selectOption(customized[0].id)
 await p.getByText('Personalized note',{exact:true}).first().waitFor()
 assert.equal(await p.getByLabel('Personal sign-off',{exact:true}).inputValue(),closing)
 console.log('PASS multiline personal closing, unchanged shared body and badge after reload')
 await p.getByRole('button',{name:/^Start new$/}).filter({visible:true}).first().click()
 await btn(p,/Keep current project/).click()
 assert.equal((await read()).project.id,pr.project.id)
 await p.getByRole('button',{name:/^Start new$/}).filter({visible:true}).first().click()
 await btn(p,/^Yes, start new$/).click()
 await p.locator('.wed-cover-editor').waitFor()
 assert.notEqual((await read()).project.id,pr.project.id)
 assert.equal(dialogs,0)
 console.log("PASS form, project, stale tab, approval, discard, saved edit and start new")
 await c.close()
 }}
async function entries(b){
 for(const path of ['/christmas','/send/group','/thank-you/wedding','/thank-you/kids-birthday']){
  const c=await profile(b),p=await c.newPage()
  let destination=path
  if(path==='/christmas'){
   const redirect=await c.request.get(host+'/christmas?utm_source=fixture',{maxRedirects:0})
   assert.equal(redirect.status(),307)
   const url=new URL(redirect.headers().location,host)
   assert.equal(url.pathname,'/send/group/christmas-thank-you')
   assert.equal(url.searchParams.get('utm_source'),'fixture')
   // Keep the dev server's loopback alias inside the browser's network allowlist.
   destination=url.pathname+url.search
  }
  const create=async button=>{
   const ready=p.waitForResponse(r=>r.url().includes('/api/wedding/project')&&r.request().method()==='POST'&&r.request().postDataJSON().action==='create')
   await button.click()
   const res=await ready
   assert.equal(res.status(),201)
   const snapshot=await res.json()
   assert.equal(snapshot.households.length,0)
   assert(snapshot.project.id)
   await p.locator('.wed-steps').waitFor()
   return snapshot.project.id
  }
  console.log('Checking',path)
  await p.goto(host+destination,{waitUntil:'domcontentloaded'})
  const first=await create(p.locator('.wed-landing .wed-primary').first())
  await p.reload({waitUntil:'domcontentloaded'})
  await p.getByRole('button',{name:/^Start new$/}).filter({visible:true}).first().click()
  const next=await create(btn(p,/^Yes, start new$/))
  assert.notEqual(first,next)
  console.log("PASS clean and restored entry",path)
  await c.close()
 }
}
async function names(b){
 const c=await profile(b),p=await c.newPage();p.on('pageerror',e=>console.log('page error',e.message.slice(0,150)))
 await p.setViewportSize({width:390,height:844})
 await p.goto(host+'/send/thank-you/kindness-and-support',{waitUntil:'domcontentloaded'})
 await p.locator('#note-message').fill('Thank you for helping me celebrate.')
 await p.locator('#note-greeting').fill('Dear Iris,')
 await btn(p,/Continue to Address/).click()
 for(const [id,val] of Object.entries({name:'Iris Park',street1:'100 Example Lane',city:'Springfield',state:'IL',zip:'62704'})){
 const el=p.locator('#shipping-'+id)
 if(id==='state')await el.selectOption(val);else await el.fill(val)}
 async function add(name){
 await btn(p,/Add another recipient/).click()
 const form=p.locator('article').filter({hasText:'New recipient'})
 for(const [key,val] of [['Recipient name',name],['Street address','100 Example Lane'],['City','Springfield'],['State','IL'],[/ZIP/,'62704']]){
 if(key==='State')await form.getByLabel(key).selectOption(val);else await form.getByLabel(key).fill(val)}
 await btn(p,/^Save recipient$/).click();await btn(p,/^Send separate cards$/).click()
 await p.getByText('Recipients (2)',{exact:true}).waitFor();await sleep(450)
 console.log('After adding',name,await p.locator('article').filter({hasText:'Inside greeting'}).evaluateAll(els=>els.map(el=>el.innerText.split('\n').filter(x=>/Park$|^Dear |Still says/.test(x)).join(' '))))}
 const row=n=>p.locator('article').filter({has:p.getByRole('heading',{name:n,exact:true})})
 await add('Nora Park')
 await btn(row('Nora Park'),/Personalize greeting/).click()
 const edit=p.getByLabel(/Inside greeting for Nora/);await edit.fill('Dear Nora,');await edit.press('Enter')
 await btn(row('Iris Park'),/^Remove$/).click();await sleep(500)
 await add('Iris Park')
 await btn(row('Nora Park'),/^Remove$/).click();await sleep(500)
 await add('Nora Park')
 for(const first of ['Nora','Iris']){
   const item=row(first+' Park')
   assert((await item.innerText()).includes('Dear '+first+',') || await item.locator('[data-testid^="multi-send-greeting-mismatch-"]').count())
 }
 console.log('PASS household reordering. Final warnings' ,await p.locator('[data-testid^="multi-send-greeting-mismatch-"]').count())
 await c.close()
}
;(async()=>{const b=await chromium.launch({channel:'chrome',headless:true});try{for(const f of [names,projects,entries]){try{await f(b)}catch(e){console.log(f.name,e.message.slice(0,370));process.exitCode=1}}}finally{await b.close()}})()
