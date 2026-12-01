// Hosted smoke for a fresh, anonymous browser. It never creates a reservation, payment or order.
import assert from 'node:assert/strict';
import sharp from 'sharp';
import https from 'node:https';

const origins = {
  production: 'https://sendmynotes.com',
  staging: 'https://staging.sendmynotes.com',
};
const environment = process.argv[2];
const origin = origins[environment];
if (!origin || process.argv.length !== 3) {
  console.error('Usage: node scripts/wedding/check-studios.mjs staging|production');
  process.exit(2);
}
const deep = environment === 'staging';
const studios = [
  {id:'corporate',path:'/send/group',title:'Group cards',sample:50,font:'hwDavid'},
  {id:'wedding',path:'/thank-you/wedding',title:'Wedding Thank-You',sample:100,font:'hwAnita'},
  {id:'kids',path:'/thank-you/kids-birthday',title:'Kids’ birthday',sample:12,font:'hwKate'},
];
const jar = new Map();
const established = new Map();
const results = [];
function remember(response) {
  for (const cookie of response.headers.getSetCookie()) {
    const pair = cookie.split(';',1)[0];
    const eq = pair.indexOf('=');
    if (eq>0) jar.set(pair.slice(0,eq),pair.slice(eq+1));
  }
}
async function call(studio,path,{body,headers={},profile=true,method=body?'POST':'GET'}={}) {
  const url = new URL(path,origin);
  assert.equal(url.origin,origin);
  const requestHeaders = {Origin:origin,Referer:origin+studio.path,Cookie:[...jar].map(([k,v])=>k+'='+v).join('; '),...headers};
  if (profile) requestHeaders['x-smn-studio']=studio.id;
  // Preserve a browser's exact Origin header. Some Node fetch versions replace
  // it with "null" when redirect handling is disabled.
  const request=new Request(url,{method,headers:requestHeaders,body});
  const payload=request.body ? Buffer.from(await request.arrayBuffer()) : undefined;
  const response=await new Promise((resolve,reject)=>{
    const outgoing=https.request(url,{method,headers:Object.fromEntries(request.headers),signal:AbortSignal.timeout(65000)},incoming=>{
      const headers=new Headers();
      for(let i=0;i<incoming.rawHeaders.length;i+=2) headers.append(incoming.rawHeaders[i],incoming.rawHeaders[i+1]);
      const status=incoming.statusCode;
      if(status>=300 && status<400){incoming.resume();reject(new Error('Unexpected hosted redirect'));return;}
      const parts=[];
      let size=0;
      incoming.on('data',part=>{size+=part.length;if(size>24*1024*1024){incoming.destroy(new Error('Hosted response exceeded fixture limit'));return;}parts.push(part);});
      incoming.on('error',reject);
      incoming.on('end',()=>resolve(new Response([204,205,304].includes(status)?null:Buffer.concat(parts),{status,headers})));
    });
    outgoing.on('error',reject);
    outgoing.end(payload);
  });
  remember(response);
  return response;
}
async function json(studio,path,options) {
  const response=await call(studio,path,options);
  const data=await response.json().catch(()=>({}));
  if (!response.ok) throw new Error(`${studio.id} ${path.split('?')[0]}: HTTP ${response.status} (${data.code||'request failed'}).`);
  return data;
}
const project=(studio,action)=>json(studio,'/api/wedding/project',action?{body:JSON.stringify(action),headers:{'Content-Type':'application/json'}}:undefined);
async function launch(studio) {
  // A server-rendered Next entry must include this studio’s own metadata.
  const page=await call(studio,studio.path,{profile:false});assert.equal(page.status,200);
  const html=await page.text();assert(html.toLowerCase().includes(studio.title.toLowerCase()),`${studio.id} metadata missing`);
  const pre=await call(studio,'/api/wedding/project');assert.equal(pre.status,401,`${studio.id} leaked another studio session`);
  const started=await project(studio,{action:'create',sample:deep});
  assert.equal(started.project.profile,studio.id);assert.equal(started.project.handwriting,studio.font);
  assert.equal(started.households.length,deep?studio.sample:0);
  assert(![...established.values()].includes(started.project.id));established.set(studio.id,started.project.id);
  const resumed=await project(studio,{action:'create'});assert.equal(resumed.project.id,started.project.id);
  const invite=await project(studio,{action:'invite',kind:'device'});const link=new URL(invite.link,origin);
  assert.equal(link.origin,origin);assert.equal(link.pathname,studio.path);
  const recoveryToken=new URLSearchParams(link.hash.slice(1)).get('wedding');assert(recoveryToken);
  assert.equal((await project(studio,{action:'redeem',token:recoveryToken})).project.id,started.project.id);
  const returned=await call(studio,studio.path+'?return=payment',{profile:false});assert.equal(returned.status,200);
  results.push({studio:studio.id,entry:'ok',sampleRows:started.households.length,recovery:'ok',returnPath:'ok'});
}
async function rehearse(studio,buffer) {
  const count = deep ? 11 : 2;
  const form=new FormData();form.append('file',new Blob([buffer],{type:'image/png'}),'synthetic-proof-front.png');
  const orientation=studio.id==='kids' ? 'portrait' : 'landscape';
  const first=await json(studio,'/api/wedding/artwork?orientation='+orientation+'&fit=contain',{body:form});assert(first.assetId);
  const art=await json(studio,'/api/wedding/artwork',{body:JSON.stringify({action:'compose',assetId:first.assetId,orientation,fit:'contain',zoom:1,x:0,y:0,lettering:'Thank you'}),headers:{'Content-Type':'application/json'}});assert.equal(art.orientation,orientation);
  // <img> has no custom studio header. Deliberately omit Referer too.
  const artUrl=new URL(art.url,origin);assert.equal(artUrl.origin,origin);artUrl.searchParams.set('studio',studio.id);
  const preview=await call(studio,artUrl.href,{profile:false,headers:{Referer:''}});assert.equal(preview.status,200);
  assert.equal(preview.headers.get('content-type'),'image/png');const meta=await sharp(Buffer.from(await preview.arrayBuffer())).metadata();assert.deepEqual([meta.width,meta.height],orientation==='landscape'?[1650,1275]:[1275,1650]);
  const wrong=studios.find(s=>s.id!==studio.id);artUrl.searchParams.set('studio',wrong.id);
  const denied=await call(wrong,artUrl.href,{profile:false,headers:{Referer:''}});assert.equal(denied.status,404);
  const headers=['Guest ID','First Name','Last Name','Envelope Name','Greeting','Street','City','State','ZIP','Country','Personal note'];
  const csv=[headers,...Array.from({length:count},(_,i)=>{
    const first='Proof'+String(i+1);return ['qa-row-'+i,first,'Example',first+' Example',first,(200+i)+' Example Lane','Chicago','IL','60601','US',i===0?'Your advice about the November project made a difference.':''];
  })].map(row=>row.join(',')).join('\r\n');
  const parsed=await json(studio,'/api/wedding/import?format=csv',{body:csv,headers:{'Content-Type':'application/octet-stream'}});
  assert.equal(parsed.rows.length,count);assert(parsed.rows.every(r=>r.street1 && r.insideNames && r.country==='US'));
  const base=await project(studio);
  const updated=await project(studio,{action:'saveProject',revision:base.project.revision,patch:{cover:{kind:'upload',id:art.assetId,url:art.url,orientation},sharedBody:'Thank you for your thoughtful note.',signOff:'Best,\nMorgan',returnAddress:{firstName:'QA',lastName:'Example',address1:'101 Example Lane',address2:'',city:'Chicago',state:'IL',zip:'60601',country:'US'}}});
  assert.equal(updated.project.cover.id,art.assetId);assert.equal(updated.project.cover.orientation,orientation);
  const imported=await project(studio,{action:'importHouseholds',importId:parsed.importId,rows:parsed.rows.map(row=>({...row,sourceRowId:row.source,addressConfirmed:true,identityConfirmed:true,insideNameConfirmed:true}))});
  const selected=imported.households.filter(row=>row.sourceHouseholdId?.startsWith('qa-row-'));
  assert.equal(selected.length,count);
  const personal = selected.find(row => row.bodyOverride);
  assert.equal(personal?.bodyOverride, 'Your advice about the November project made a difference.');
  const shared = selected.filter(row => row.bodyOverride === null);
  assert.equal(shared.length,count-1);
  const reviewed = await project(studio, {action:'approve',mode:'shared',ids:shared.map(r=>r.id),revisions:Object.fromEntries(shared.map(r=>[r.id,r.revision])),projectRevision:imported.project.revision});
  const individual = reviewed.households.find(row => row.id === personal.id);
  assert.equal(individual.bodyOverride, personal.bodyOverride);
  assert.equal(individual.approvedFingerprint, null);
  const approved = await project(studio,{action:'approve',mode:'individual',ids:[individual.id],revisions:{[individual.id]:individual.revision},projectRevision:reviewed.project.revision});
  const approvedRows=approved.households.filter(row=>row.sourceHouseholdId?.startsWith('qa-row-'));
  assert(approvedRows.every(r=>r.approvedFingerprint));
  const priced=await json(studio,'/api/wedding/checkout',{body:JSON.stringify({action:'quote',selection:approvedRows.map(({id,revision})=>({id,revision}))}),headers:{'Content-Type':'application/json'}});
  assert.equal(priced.quote.count,count);assert.equal(priced.quote.totalCents,deep?8250:1800);assert.equal(priced.stagingReviewOnly,deep);
  assert.equal(priced.checkoutEnabled,true);assert.equal(priced.paymentMode,deep?'stripe_test':'live');
  assert.equal((await project(studio)).project.activeBatchId,null);
  Object.assign(results.find(row=>row.studio===studio.id),{orientation,csvImported:count,sharedApproved:count-1,personalApproved:1,domesticTotalCents:priced.quote.totalCents,privateArt:'ok',crossProjectArt:'denied'});
}
for (const studio of studios) await launch(studio);
for (const studio of studios) assert.equal((await project(studio)).project.id,established.get(studio.id));
{
  const buffer=await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1650" height="1275"><rect width="1650" height="1275" fill="#f8f1dc"/><circle cx="165" cy="130" r="54" fill="#395542"/><text x="180" y="650" font-size="96">Synthetic group studio check</text></svg>')).png().toBuffer();
  for (const studio of studios) await rehearse(studio,buffer);
}
console.log(JSON.stringify({environment,studios:results,payments:0,mail:0},null,2));
