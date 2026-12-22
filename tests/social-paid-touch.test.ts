import assert from "node:assert/strict";
import { captureAttributionSnapshotV2 } from "../lib/attribution-capture";
import { getOrCreateJourneyIdentity } from "../lib/journey-identity";
import { socialEntry, SOCIAL_WINDOW_MS, type SocialAttribution } from "../lib/stats/social-touch";
import { checkoutMeasurement } from "../lib/stats/social-checkout";
import { socialReport, parseRange } from "../lib/stats/social-report";
import { businessPeriod, type SalesParent, type SalesFact } from "../lib/stats/business-health-report";

const range = parseRange(new URLSearchParams({ since: "2026-12-26", until: "2026-12-26" }))!;
const start = range.start + 60_000;
const origin = "https://example.invalid";
const pathname = "/send/group/christmas-thank-you";
const organic = "utm_source=instagram&utm_medium=organic_social&utm_campaign=winter_thanks&utm_content=g04_reel";
const meta = "utm_source=facebook&utm_medium=paid_social&fbclid=private-meta";
const search = "utm_source=google&utm_medium=cpc&gclid=private-google";
const original = socialEntry(new URL(pathname+"?"+organic,origin), {state:"unknown"}, start)!.snapshot;
process.env.SOCIAL_CAPTURE_ENABLED = "true";

async function scenario(first: string, second: string, minutes: number, expected: string, retry = false) {
  const data = new Map<string,string>();
  const storage = {getItem:(k:string)=>data.get(k)??null, setItem:(k:string,v:string)=>data.set(k,v),
    removeItem:(k:string)=>data.delete(k)};
  async function enter(query:string, nowMs:number, prior:SocialAttribution) {
    const url = new URL(pathname+"?"+query, origin);
    const v2 = await captureAttributionSnapshotV2({
      url:url.href,origin,pathname,nowMs,storage,storagePersistent:true,consentState:"granted",documentEntry:true,
      identityResolver:()=>getOrCreateJourneyIdentity({storage,nowMs}),
    });
    const touch = socialEntry(url,prior,nowMs)!;
    return {v2,touch};
  }
  const a = await enter(first,start,{state:"unknown"});
  const time = start + minutes*60_000;
  const {v2,touch} = await enter(second,time,a.touch.snapshot);
  assert.equal(v2.firstObservedTouch?.touchId,a.v2.firstObservedTouch?.touchId);
  assert.equal(v2.currentSessionTouch?.sessionId === a.v2.currentSessionTouch?.sessionId, minutes < 30);
  const prior = retry ? checkoutMeasurement({key:"first",now:start,raw:a.touch.snapshot,restricted:false}) : null;
  const measured = checkoutMeasurement({key:"second",now:time,raw:touch.snapshot,restricted:false,prior});
  const p: SalesParent = {id:"wb_purchase",kind:"batch",createdAt:time,...measured,
    studioProfile:"corporate",studioOccasion:"christmas-thank-you",quote:{count:5,totalCents:4500},
    founderTest:false,paymentMode:"live",paymentIntentId:"pi_fixture",capturedCents:4500,attribution:{attributionV2:{...v2,currentSessionTouch:{...v2.currentSessionTouch}}}};
  const f: SalesFact = {docId:"fact_cap_pi_fixture",factType:"capture",provider:"stripe",providerObjectId:"pi_fixture",
    operationId:p.id,commercialKind:"paid_customer",amountCents:4500,currency:"usd",livemode:true,occurredAt:time};
  const parents = prior ? [{...p,...prior,createdAt:start,id:"wb_canceled",paymentIntentId:"pi_old"},p] : [p];
  const report = socialReport(range,{asOf:range.end,landings:[],parents,facts:[f],
    cutovers:{orders:start-1-86400000,checkout_starts:start-1-86400000}});
  const paid = report.paid_attributed_orders;
  const isPaid = expected==="paid";
  assert.equal(paid.length,Number(isPaid),second);
  if(isPaid){
    assert.equal(touch.landing,undefined);
    assert.equal(paid[0].studio,"christmas_thank_you");
    assert.equal(paid[0].batch_5plus,1);
    assert.equal(paid[0].paid_orders,1);
  }
  assert.equal(report.rows.reduce((n,r)=>n+(Number(Reflect.get(r,"paid_orders"))||0),0),Number(second===organic));
  if(retry){
    assert.equal(report.rows[0].utm_content,"g04_reel");
    assert.equal(report.rows[0].checkout_starts,1);
  }
  assert.doesNotMatch(JSON.stringify([measured,report]),/private-|pi_fixture/);
  const health = businessPeriod(range,new Date(range.end),{parents:new Map([[p.id,p]]),captures:[f],changes:[],
    costs:[],checkoutStarts:null,paymentFailures:0});
  assert.equal(health.period.by_purchase_channel.find(r=>r.purchase_channel===expected)?.paid_orders,1,second);
  for(const restricted of [{isRedacted:true},{attribution:{optOut:true}},{attribution:{gpc:true}},
    {attribution:{attributionV2:{consentState:"denied"}}},{paymentMode:"stripe_test"},{founderTest:true},
    {socialAttribution:checkoutMeasurement({key:"blocked",now:time,raw:touch.snapshot,restricted:true}).socialAttribution}]){
    assert.equal(socialReport(range,{asOf:range.end,parents:[{...p,...restricted}],landings:[],facts:[f],
      cutovers:{orders:start-86400000}}).paid_attributed_orders.length,0);
  }
}
async function main(){
  for(const next of [meta,search,"gclid=private-google","wbraid=private-google","gbraid=private-google"]){
    await scenario(organic,next,15,"paid");
    await scenario(organic,next,35,"paid");
  }
  await scenario(organic,meta,15,"paid",true);
  await scenario(search,organic,15,"social_referral");
  await scenario(search,"utm_source=newsletter&utm_medium=email",15,"email_other");
  await scenario(search,"fbclid=private-meta",15,"social_referral");
  await scenario(organic,search+"&fbclid=private-meta",15,"unknown");
  await scenario(organic,meta+"&utm_medium=email",15,"unknown");
  const tagged = socialEntry(new URL(pathname+"?"+meta,origin),original,start+1)!.snapshot;
  assert.equal(checkoutMeasurement({key:"expired",now:start+1+SOCIAL_WINDOW_MS,raw:tagged,restricted:false}).socialAttribution?.state,"unknown");
  console.log("PASS paid purchase after organic entry, reverse, retry, privacy, expiry, paid/organic separation and business health");
}
main().catch(e=>{console.error(e);process.exitCode=1;});
