import { sendWeddingPurchaseConversion } from "../lib/wedding/attribution";
import { GOOGLE_ADS_CONVERSION_LABEL, GOOGLE_ADS_ID } from "../lib/google-ads";
import {quoteAfterReview} from "./support/wedding-selection";
import assert from 'node:assert/strict';
import { CHRISTMAS_PATH, studioProfileFromPath } from '../lib/wedding/profiles';
import { NextRequest } from 'next/server';
import { harness } from './support/wedding-attribution-browser';
import { firestoreDb, isFirestoreMock } from '../lib/firebase-admin';
import { createWeddingProject, sanitizeWeddingAttribution, weddingState, inviteWeddingMember, redeemWeddingInvite } from '../lib/wedding/project';
import { requireWeddingActor, studioCookieName } from '../lib/wedding/server';
import { newWeddingHousehold, weddingApprovalFingerprint } from '../lib/wedding/domain';
import { advanceWeddingPreparation, issueWeddingIntent, settleWeddingIntent, getWeddingBatch } from '../lib/wedding/checkout';
import { setStripeClientFactoryForTests } from '../lib/stripe';
import { weddingReceiptSummary } from '../lib/wedding/receipt';
import { sanitizeSocialAttribution } from '../lib/stats/social-touch';
import { POST as transfer } from '../app/api/wedding/transfer/route';
import type Stripe from 'stripe';

assert.ok(process.env.NODE_ENV==='test' && process.env.SMN_TEST_DATA_DIR && isFirestoreMock);
Object.assign(process.env,{STRIPE_SECRET_KEY:'sk_test_local_attribution_fixture',STRIPE_PUBLISHABLE_KEY:'pk_test_local_attribution_fixture',SOCIAL_CAPTURE_ENABLED:'true'});
const intents = new Map<string,Stripe.PaymentIntent>();
setStripeClientFactoryForTests(()=>({paymentIntents:{create:async (p:any)=>{
  const id='pi_synthetic_'+intents.size;
  const pi={id,client_secret:'synthetic-only',amount:p.amount,amount_received:p.amount,currency:p.currency,metadata:p.metadata,status:'succeeded',livemode:false} as Stripe.PaymentIntent;
  intents.set(id,pi);return pi;
}}}) as any);
const address={address1:'11 Example Lane',address2:'',city:'Chicago',state:'IL',zip:'60601',country:'US'};
const first={utmSource:'instagram',utmMedium:'organic_social',utmCampaign:'spring_notes',utmContent:'first_post',landingPath:'/thank-you/wedding',observedAt:Date.now()-1000};
const last={...first,utmSource:'facebook',utmContent:'second_post',observedAt:Date.now()};
const social={state:'tagged',first,last};
const v2={schemaVersion:2,classifierVersion:'2',persistence:'persistent',
  firstObservedTouch:{touchId:'touch_first',source:'google',medium:'organic',provenance:'external_referrer',referrerHost:'google.com'},
  currentSessionTouch:{touchId:'touch_paid',source:'google',medium:'cpc',provenance:'click_id'},privateExtra:'omit'};
function noLeak(value:unknown) {
  const text=JSON.stringify(value);
  for(const forbidden of ['attribution','synthetic_click','synthetic-meta','first_post','second_post']) assert.equal(text.includes(forbidden),false);
}
async function main() {
  const cases=['gclid','wbraid','gbraid'].flatMap(id=>['/thank-you/wedding','/thank-you/kids-birthday','/send/group',CHRISTMAS_PATH,'/thank-you','/new'].map(path=>({id,path,payer:'same'})));
  cases.push(...['new-device','editor','denied','gpc'].map(payer=>({id:'gclid',path:'/thank-you/wedding',payer})));
  for(const {id,path,payer} of cases) {
    const profile=studioProfileFromPath(path);
    const matrix = payer === "same" && !["/new","/thank-you"].includes(path);
    const count = matrix && id === "gclid" ? 5 : matrix && id === "wbraid" ? 12 : 2;
    const total = count === 5 ? 4500 : count === 12 ? 9400 : 1800;
    const options={profile,occasion:path===CHRISTMAS_PATH?'christmas-thank-you':undefined};
    const browser=harness();browser.state.stored={ [id]:'synthetic_click_'+id,fbclid:'synthetic-meta',utmTerm:'thank-you',utmSource:'google',utmMedium:'cpc',landingPath:path,attributionV2:v2 };
    const extra={referrer:'https://example.invalid/?private=removed',googleClientId:'GA1.1.123.456',capturedAt:Date.now()};
    const payload={...browser.read(),...extra};
    // Sample and real starts share browser evidence, but receive distinct private records.
    const sample=await createWeddingProject(crypto.randomUUID(),true,{...options,attribution:payload});
    assert.deepEqual((await firestoreDb.collection('weddingProjects').doc(sample.projectId).get()).data()!.attribution,sanitizeWeddingAttribution(payload));
    let token:string, projectId:string;
    if(path==='/new') {
      const a={name:'Robin Example',addressLine1:address.address1,city:address.city,state:address.state,zip:address.zip,country:address.country};
      const response=await transfer(new NextRequest('http://localhost:3000/api/wedding/transfer',{method:'POST',headers:{origin:'http://localhost:3000',host:'localhost:3000','content-type':'application/json'},body:JSON.stringify({attribution:payload,paymentAttempted:false,draft:{selectedDesign:{source:'preset',presetId:'preset-thankyou-botanical',accepted:true},note:{salutation:'Dear Robin,',text:'Thank you for joining us.',signOff:'With thanks',style:'hwDavid'},sender:a,multiSend:{version:1,checkoutId:crypto.randomUUID(),recipients:[{id:'r1',address:a,greeting:{mode:'inherit'}}]}}})}));
      assert.equal(response.status,200);const data=await response.json();noLeak(data);projectId=data.project.id;
      token=response.headers.get('set-cookie')!.match(/smn_wedding_session=([^;,]+)/)![1];
    } else { const created=await createWeddingProject(crypto.randomUUID(),false,{...options,attribution:payload,socialAttribution:social});token=created.token;projectId=created.projectId; }
    let actor=await requireWeddingActor(new Request('http://localhost:3000/api/wedding/project',{headers:{'x-smn-studio':profile,cookie:`${studioCookieName(profile)}=${token}`}}));
    const ref=firestoreDb.collection('weddingProjects').doc(projectId);
    const project=(await ref.get()).data()!;
    assert.deepEqual(project.attribution,sanitizeWeddingAttribution(payload));noLeak(await weddingState(actor));
    Object.assign(project,{returnAddress:{...address,firstName:'Sam',lastName:'Example'},sharedBody:'Thank you for joining us.',signOff:'With thanks',householdCount:count});
    await ref.set(project);
    const selection=[];
    for(let i=0;i<count;i++){
      const row=newWeddingHousehold('real_'+i);Object.assign(row,{address,envelopeName:'Robin Example',firstName:'Robin',lastName:'Example',insideName:'Robin',addressConfirmed:true,identityConfirmed:true,insideNameConfirmed:true,addressEvidence:'sender_confirmed'});
      row.approvedFingerprint=weddingApprovalFingerprint(project as any,row);await ref.collection('households').doc(row.id).set(row);selection.push({id:row.id,revision:row.revision});
    }
    if(payer==='editor') {
      const invite=await inviteWeddingMember(actor,{kind:'partner'});
      const redeemed=await redeemWeddingInvite(invite.link.split('#wedding=')[1]);
      actor=await requireWeddingActor(new Request('http://localhost:3000/api/wedding/project',{headers:{'x-smn-studio':profile,cookie:`${studioCookieName(profile)}=${redeemed.token}`}}));
      await ref.collection('members').doc(actor.actorId).update({uid:'synthetic-editor',canPay:true});
      actor={...actor,uid:'synthetic-editor',verified:true};
      browser.state.stored={gclid:'synthetic_editor_click',utmSource:'google',utmMedium:'cpc'};
    }
    if(payer==='new-device')browser.state.stored=null;
    if(payer==='denied')browser.state.consent='denied';
    if(payer==='gpc')browser.state.consent='gpc_restricted';
    const {quote}=await quoteAfterReview(actor,selection);
    const reserved=await quoteAfterReview(actor,selection,quote.id,undefined,{attribution:browser.read() ? {...browser.read(),...extra} : null,socialAttribution:social});
    assert.ok('batchId' in reserved);
    noLeak(reserved);assert.equal(reserved.quote.totalCents,total);
    let prepared=reserved;while(prepared.status==='preparing') prepared=await advanceWeddingPreparation(actor,reserved.batchId);
    noLeak(prepared);await issueWeddingIntent(actor,reserved.batchId);
    const batchRef=firestoreDb.collection('weddingBatches').doc(reserved.batchId);
    const before=(await batchRef.get()).data()!;
    if(payer==='same') {
      assert.equal(before.studioProfile,profile);
      assert.equal(before.attribution.landingPath,path);
      assert.equal(before.attribution[id],payload[id]);assert.equal(before.attribution.utmTerm,'thank-you');assert.deepEqual(before.attribution.attributionV2,payload.attributionV2);
      assert.ok(before.attribution.attributionV2.firstObservedTouch.channel==='organic_search');
      assert.ok(before.attribution.attributionV2.currentSessionTouch.channel==='paid_search');
      assert.equal(before.socialAttribution.first.utmContent,'first_post');
      assert.equal(before.socialAttribution.last.utmContent,'second_post');
    } else if(payer==='editor')assert.equal(before.attribution.gclid,'synthetic_editor_click');
    else if(payer==='new-device')assert.equal(before.attribution,undefined);
    else assert.deepEqual(before.attribution,payer==='denied'?{optOut:true}:{gpc:true});
    if(['editor','denied','gpc'].includes(payer))assert.equal(before.socialAttribution.state,'unknown');
    for(const key of ['referrer','googleClientId','capturedAt'])assert.equal(before.attribution?.[key],undefined);
    assert.deepEqual((await ref.get()).data()!.attribution,sanitizeWeddingAttribution(payload),'Payer never overwrites owner attribution');
    await settleWeddingIntent(intents.get(before.paymentIntentId)!);
    const settled=(await batchRef.get()).data()!;assert.equal(settled.status,'held');assert.deepEqual(settled.attribution,before.attribution);
    noLeak(await getWeddingBatch(actor,reserved.batchId));noLeak(weddingReceiptSummary(reserved.batchId,settled,profile));
    if (count > 2) {
      const b = await getWeddingBatch(actor, reserved.batchId);
      assert.equal(b.capturedCents, total);
      assert.equal(b.quote.count, count);
      assert.equal(settled.studioOccasion, options.occasion ?? null);
      assert.equal(settled.internationalCount,0);
      const tags = harness();
      tags.win.location = new URL(path, "https://sendmynotes.com");
      tags.attach();
      const params = { batchId: b.batchId, studioProfile: b.studioProfile,
        currency: b.currency, totalCents: b.capturedCents, count: b.quote.count };
      assert.equal(tags.fire({...params, stagingReviewOnly:true}).fired, false);
      assert.equal(tags.calls.length, 0);
      // Exercise consented live-shaped payloads only in a sandbox with local tag sinks.
      tags.fire(params);
      tags.fire(params);
      assert.equal(tags.calls.length, 3);
      const ads = tags.calls.find(c => c.destination === "conversion")!;
      const pixel = tags.calls.find(c => c.destination === "meta")!;
      assert.equal(ads.args.send_to, GOOGLE_ADS_ID + "/" + GOOGLE_ADS_CONVERSION_LABEL);
      assert.equal(ads.args.transaction_id, b.batchId);
      assert.equal(pixel.eventID, b.batchId);
      assert.equal(pixel.eventName, "Purchase");
      for (const event of tags.calls) {
        assert.equal(event.args.value, total/100);
        assert.equal(event.args.currency, "USD");
      }
      const old = process.env.STAGING_REVIEW_ONLY;
      const oldToken = process.env.META_CONVERSIONS_API_ACCESS_TOKEN;
      let sent = 0;
      try {
        process.env.STAGING_REVIEW_ONLY = "false";
        process.env.META_CONVERSIONS_API_ACCESS_TOKEN = "fixture";
        const result = await sendWeddingPurchaseConversion({...params, capturedCents: total,
          livemode:true, fetchImpl: async (_url, init) => {
            const [event] = JSON.parse(String(init?.body)).data;
            assert.equal(event.event_id, pixel.eventID);
            assert.equal(event.event_name, pixel.eventName);
            assert.equal(event.custom_data.value, total/100);
            assert.equal(event.custom_data.currency, "USD");
            assert.equal(event.custom_data.num_items, count);
            sent++;
            return Response.json({events_received:1});
          }});
        assert.equal(result.sent, true);
        assert.equal(sent, 1);
      } finally {
        if (old === undefined) delete process.env.STAGING_REVIEW_ONLY; else process.env.STAGING_REVIEW_ONLY = old;
        if (oldToken === undefined) delete process.env.META_CONVERSIONS_API_ACCESS_TOKEN; else process.env.META_CONVERSIONS_API_ACCESS_TOKEN = oldToken;
      }
      console.log("PASS",path,count,"cards USD",total/100,"mock settlement, Google, Pixel and CAPI");
    }
    assert.equal(settled.confirmationEmailSentAt,undefined,'Staging settlement never emails');
  }
  // Server contracts intentionally differ: project-only metadata never enters a batch.
  const raw={referrer:'https://example.invalid/?private=removed',googleClientId:'GA1.1.123.456',capturedAt:Date.now()};
  const projectOnly=sanitizeWeddingAttribution(raw)!;assert.ok(projectOnly.referrer && projectOnly.googleClientId && projectOnly.capturedAt);
  const touches=sanitizeSocialAttribution(social);assert.equal(touches.first!.utmContent,'first_post');assert.equal(touches.last!.utmContent,'second_post');
  console.log('Attribution continuity: three IDs × direct/directory/transfer, sample → real → refresh → reservation → held $18/$45/$94 parents; responses and receipt privacy passed.');
}
main().catch(error=>{console.error(error);process.exitCode=1;});
