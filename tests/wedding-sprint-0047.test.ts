import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {NextRequest} from 'next/server';
import {firestoreDb as db,isFirestoreMock} from '../lib/firebase-admin';
import {createWeddingProject,saveWeddingProject,saveWeddingHousehold,weddingState,inviteWeddingMember,redeemWeddingInvite} from '../lib/wedding/project';
import {transferWeddingDraft} from '../lib/wedding/transfer';
import {weddingHash} from '../lib/wedding/hash';
import {GET,POST} from '../app/api/wedding/project/route';
import {WEDDING_DEVICE_COOKIE,studioCookieName} from '../lib/wedding/server';
import {multiSendCheckoutRef} from '../lib/multi-send/checkout';
import type {WeddingActor} from '../lib/wedding/domain';
assert.ok(isFirestoreMock && process.env.SMN_TEST_DATA_DIR && process.env.NODE_ENV==='test');
process.env.SOCIAL_CAPTURE_ENABLED='true';
const socialAttribution={state:'tagged',last:{utmSource:'instagram',utmMedium:'organic_social',utmCampaign:'s47',utmContent:'fixture',landingPath:'/thank-you/wedding',observedAt:Date.now()}};
const note={revision:1,patch:{sharedBody:'Thank you for the thoughtful afternoon.'},socialAttribution};
const create=async(device:string=randomUUID())=>({...await createWeddingProject(device,false,{socialAttribution}),role:'owner',verified:false,pilot:false} as WeddingActor & {token:string});
const project=(a:WeddingActor)=>db.collection('weddingProjects').doc(a.projectId);
const receipt=(a:WeddingActor)=>db.collection('social_project_starts').doc(a.projectId);
function draft(){return {paymentAttempted:false,socialAttribution,draft:{selectedDesign:{source:'preset',presetId:'preset-thankyou-botanical'},note:{text:'Thank you.',salutation:'Dear friend,',signOff:'Love',style:'hwDavid'},sender:{},multiSend:{version:1,checkoutId:randomUUID(),recipients:[{id:'r1',address:{name:'Fixture'},greeting:{mode:'custom',text:'Hello,'}}]}}};}
async function main(){
  // T01: a transfer and ordinary writes compete for the same final device unit.
  const device='a'.repeat(64),quota=db.collection('weddingStartLimits').doc('active_'+weddingHash(device));
  await quota.set({count:4,expiresAt:Date.now()+86400000});
  const a=await create(device),b=await create(device),body=draft();
  const results=await Promise.allSettled([
    saveWeddingProject(a,note),saveWeddingHousehold(b,{patch:{envelopeName:'Fixture'},socialAttribution}),
    transferWeddingDraft(new NextRequest('http://localhost/api/wedding/transfer',{method:'POST',headers:{origin:'http://localhost',host:'localhost',cookie:WEDDING_DEVICE_COOKIE+'='+device}}),body),
  ]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
  assert.equal((await quota.get()).data()?.count,5);
  const refused=results[2].status==='rejected';
  if(refused)assert.equal((await multiSendCheckoutRef(body.draft.multiSend.checkoutId).get()).exists,false);
  // T03: receipt conflict and write failure cannot reject committed work.
  const conflict=await create();await receipt(conflict).set({sentinel:'keep'});
  await saveWeddingProject(conflict,note);assert.equal((await weddingState(conflict)).project.revision,2);
  assert.deepEqual((await receipt(conflict).get()).data(),{sentinel:'keep'});
  const failed=await create(),original=db.runTransaction.bind(db);
  (db as any).runTransaction=(work:any,...args:any[])=>original(async(tx:any)=>{
    const originalCreate=tx.create.bind(tx);tx.create=(ref:any,data:any)=>{if(ref.path.startsWith('social_project_starts/'))throw new Error('fixture');return originalCreate(ref,data);};
    return work(tx);
  },...args);
  try{await saveWeddingProject(failed,note);}finally{(db as any).runTransaction=original;}
  assert.equal((await weddingState(failed)).project.sharedBody,note.patch.sharedBody);
  assert.equal((await receipt(failed).get()).exists,false);
  const raced=await create(),race=await Promise.allSettled([saveWeddingProject(raced,note),saveWeddingHousehold(raced,{patch:{envelopeName:'Fixture'},socialAttribution})]);
  assert.ok(race.some(r=>r.status==='fulfilled'));assert.equal((await receipt(raced).get()).exists,true);
  // T09: editor evidence, missing evidence, denial and test flags never restore owner tags.
  for(const mode of ['editor','missing','denied','test']){
    const owner=await create();let actor:WeddingActor=owner;
    if(mode==='editor'){
      const invite=await inviteWeddingMember(owner,{kind:'partner'}),redeemed=await redeemWeddingInvite(invite.link.split('=')[1]);
      actor={...owner,actorId:redeemed.actorId,sessionId:weddingHash(redeemed.token!),role:'editor'};
    }
    await saveWeddingProject(actor,{...note,socialAttribution:mode==='missing'?undefined:mode==='denied'?{state:'unknown',restricted:true}:socialAttribution,startTest:mode==='test'});
    assert.equal((await receipt(owner).get()).exists,false,mode);
    await project(owner).update({unexpectedPrivateField:'never expose'});
    assert.ok(!JSON.stringify(await weddingState(owner)).includes('unexpectedPrivateField'));
  }
  // T04: persisted sample saturation cannot consume ordinary deployment capacity.
  const hour=Math.floor(Date.now()/3600000);
  await db.collection('weddingStartLimits').doc(`deployment_sample_${hour}_s0`).set({used:150,expiresAt:Date.now()+3600000});
  await assert.rejects(createWeddingProject('sample',true,{shard:0}),{code:'project_intake_busy'});
  await createWeddingProject('ordinary',false,{shard:0});
  // T07: anonymous chooser performs no reads; real hints require matching unexpired batches.
  const collection=db.collection.bind(db);let reads=0;
  (db as any).collection=(...args:any[])=>{reads++;return collection(args[0]);};
  try{const response=await GET(new Request('http://localhost/api/wedding/project?checkoutStatus=all'));assert.equal(response.status,200);assert.deepEqual(await response.json(),{links:[]});assert.equal(reads,0);}finally{(db as any).collection=collection;}
  const payer=await create(),batchId='wb_'+randomUUID();
  await project(payer).update({activeBatchId:batchId,checkoutActorId:payer.actorId});
  const batch=db.collection('weddingBatches').doc(batchId);
  await batch.set({projectId:payer.projectId,actorId:payer.actorId,status:'ready',expiresAt:Date.now()+60000});
  const hint=async(cookie=studioCookieName('wedding')+'='+payer.token)=>(await GET(new Request('http://localhost/api/wedding/project?checkoutStatus=all',{headers:{cookie}}))).json();
  assert.equal((await hint()).links.length,1);
  await batch.update({expiresAt:1});assert.equal((await hint()).links.length,0);
  await batch.update({expiresAt:Date.now()+60000});await project(payer).update({paymentReconciliationRequired:true});assert.equal((await hint()).links.length,0);
  await project(payer).update({paymentReconciliationRequired:false});
  const backup=studioCookieName('wedding')+'_saved_'+payer.projectId+'='+payer.token;
  const kid=await createWeddingProject(randomUUID(),false,{profile:"kids"});
  const kidBatch="wb_"+randomUUID();
  await db.collection("weddingProjects").doc(kid.projectId).update({activeBatchId:kidBatch,checkoutActorId:kid.actorId});
  await db.collection("weddingBatches").doc(kidBatch).set({projectId:kid.projectId,actorId:kid.actorId,status:"ready",expiresAt:Date.now()+60000});
  const crowded=[...Array.from({length:12},()=>studioCookieName('corporate')+'_saved_wp_'+randomUUID()+'='+'b'.repeat(64)),
    studioCookieName('kids')+'_saved_'+kid.projectId+'='+kid.token,backup].join('; ');
  assert.deepEqual((await hint(crowded)).links.map((l:any)=>l.path),['/thank-you/kids-birthday','/thank-you/wedding']);
  const [link]=(await hint(backup)).links;
  assert.deepEqual(Object.keys(link).sort(),['backup','label','path']);
  const restore=(path:string)=>POST(new Request('http://localhost/api/wedding/project',{method:'POST',
    headers:{origin:'http://localhost',host:'localhost',cookie:backup},body:JSON.stringify({action:'restoreCheckout',path})}));
  assert.equal((await restore('/send/group')).status,404);
  assert.equal((await restore(link.path)).status,200);
  await project(payer).update({checkoutRevocationRequestedFor:payer.actorId});
  assert.equal((await restore(link.path)).status,404);
  await project(payer).update({checkoutRevocationRequestedFor:null});
  const invitation=await inviteWeddingMember(payer,{kind:'partner'}),editor=await redeemWeddingInvite(invitation.link.split('=')[1]);
  await project(payer).update({checkoutActorId:editor.actorId});await batch.update({actorId:editor.actorId});
  const editorCookie=studioCookieName('wedding')+'='+editor.token;
  assert.equal((await hint(editorCookie)).links.length,0);
  await project(payer).collection('members').doc(editor.actorId).update({canPay:true});
  assert.equal((await hint(editorCookie)).links.length,0,'pay permission alone cannot replace verified editor identity');
  // T05: twelve definitively stale backups are cleared at their original path.
  const current=await create();const cookie=[studioCookieName('wedding')+'='+current.token,...Array.from({length:12},()=>studioCookieName('wedding')+'_saved_wp_'+randomUUID()+'='+'b'.repeat(64))].join('; ');
  const response=await POST(new Request('http://localhost/api/wedding/project',{method:'POST',headers:{origin:'http://localhost',host:'localhost',cookie},body:JSON.stringify({action:'create',new:true,keepCurrent:true,previousProjectId:current.projectId})}));
  assert.equal(response.status,201);assert.equal(response.cookies.getAll().filter(c=>c.maxAge===0&&c.path==='/api/wedding/project').length,12);
  const valid=[studioCookieName('wedding')+'='+current.token];
  for(let i=0;i<12;i++){
    const saved=await create();
    await saveWeddingProject(saved,note);
    valid.push(studioCookieName('wedding')+'_saved_'+saved.projectId+'='+saved.token);
  }
  const switchRequest=(action:string)=>POST(new Request('http://localhost/api/wedding/project',{method:'POST',
    headers:{origin:'http://localhost',host:'localhost',cookie:valid.join('; ')},
    body:JSON.stringify({action,new:true,keepCurrent:true,previousProjectId:current.projectId})}));
  const blocked=await switchRequest('create');
  assert.equal(blocked.status,409);
  assert.equal((await blocked.json()).code,'device_full');
  assert.equal((await (await switchRequest('savedProjects')).json()).saved.length,12);
  console.log('PASS S47 T01/T03/T04/T05/T07/T09 targeted offline fixtures; T06 route regression in marketing suite; T08 browser execution remains owner-run.');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
