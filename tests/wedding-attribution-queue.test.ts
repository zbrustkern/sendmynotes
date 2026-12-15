import assert from 'node:assert/strict';
import * as google from '../lib/google-ads';
import { safeSocialPath } from '../lib/stats/social-touch';
import { harness } from './support/wedding-attribution-browser';

const params={batchId:'wb_synthetic',studioProfile:'wedding',totalCents:1800,count:2,currency:'usd'};
const h=harness();
assert.equal(h.fire(params).reason,'pending');
assert.equal(h.fire(params).reason,'pending');
assert.equal(h.pending(),3);
h.advance(500);h.attach();h.advance(500);
assert.equal(h.calls.length,3);
for(const destination of ['conversion','purchase']) {
  const call=h.calls.find(c=>c.destination===destination)!;
  assert.equal(call.args.transaction_id,params.batchId);assert.equal(call.args.value,18);assert.equal(call.args.currency,'USD');
  assert.equal(call.args.send_to,destination==='conversion'?`${google.GOOGLE_ADS_ID}/${google.GOOGLE_ADS_CONVERSION_LABEL}`:google.GA4_MEASUREMENT_ID);
}
assert.equal(h.calls.find(c=>c.destination==='purchase')!.args.items[0].quantity,2);
assert.equal(h.calls.find(c=>c.destination==='purchase')!.args.items[0].price,9);
assert.equal(h.fire(params).reason,'duplicate_suppressed');h.advance(60000);assert.equal(h.calls.length,3);
const reload=harness(h.data);reload.attach();assert.equal(reload.fire(params).fired,false);assert.equal(reload.calls.length,0);
for(const failure of ['conversion','purchase','meta']) {
  const part=harness();part.attach(failure);part.fire(params);assert.equal(part.calls.length,2);
  const restarted=harness(part.data);restarted.attach();restarted.fire(params);assert.equal(restarted.calls.length,1);assert.equal(restarted.calls[0].destination,failure);
  part.attach();part.advance(1000);assert.equal(part.calls.length,2,'Other-tab completion is rechecked');
}
const absent=harness();absent.fire(params);absent.advance(60000);
assert.equal(absent.fire(params).reason,'exhausted');assert.equal(absent.pending(),0);assert.equal(absent.data.size,0);
for(const consent of ['denied','gpc_restricted']) {
  const denied=harness();denied.fire(params);denied.state.consent=consent;denied.attach();denied.advance(60000);
  assert.equal(denied.calls.length,0);assert.equal(denied.pending(),0);
}
for(const flags of [{stagingReviewOnly:true},{founderTest:true},{sampleBatch:true},{measurementRestricted:true},{totalCents:0}]) {
  const suppressed=harness();suppressed.attach();assert.equal(suppressed.fire({...params,...flags}).fired,false);assert.equal(suppressed.calls.length,0);
}
for(const path of ['/thank-you/wedding?return=payment&payment_intent_client_secret=synthetic-secret', '/thank-you/wedding#wedding=synthetic-private', '/thank-you/batch-receipt', '/order/synthetic', '/send/occasion/unlisted', '/send/group?promo=synthetic', '/send/group?return=x&return=payment']) {
  const restricted=harness();restricted.win.location=new URL(path,'https://sendmynotes.com');restricted.attach();
  assert.equal(restricted.fire(params).fired,false);assert.equal(restricted.calls.length,0);
}
const moved=harness();moved.fire(params);moved.win.location=new URL('https://sendmynotes.com/thank-you/wedding?token=synthetic');moved.attach();moved.advance(60000);assert.equal(moved.calls.length,0);
const stage=harness();stage.win.location.hostname='staging.example.invalid';stage.attach();assert.equal(stage.fire(params).reason,'non_production');
const founder=harness();founder.state.founder=true;founder.attach();assert.equal(founder.fire(params).reason,'non_customer');
for(const key of ['smn_wedding_purchase_wb_synthetic','smn_studio_purchase_wb_synthetic']) {
  const legacy=harness(new Map([[key,'1']]));legacy.attach();assert.equal(legacy.fire(params).reason,'duplicate_suppressed');assert.equal(legacy.calls.length,0);
}
const blocked=harness();blocked.state.blocked=true;blocked.attach();blocked.fire(params);blocked.fire(params);assert.equal(blocked.calls.length,3);
const legacyMeta=harness(new Map([['meta_conv_wb_synthetic','true']]));legacyMeta.attach();legacyMeta.fire(params);
assert.deepEqual(legacyMeta.calls.map(c=>c.destination),['conversion','purchase'],'Legacy Meta marker does not suppress Google');
const revoked=harness();revoked.fire(params);revoked.fire({...params,measurementRestricted:true});revoked.attach();revoked.advance(60000);
assert.equal(revoked.calls.length,0);assert.equal(revoked.pending(),0);
// Current payer data only; no project argument or owner fallback exists.
for(const id of ['gclid','wbraid','gbraid']) {
  const capture=harness();capture.state.stored={[id]:' Valid-click_1.~- ',utmTerm:'thank-you',landingPath:'/thank-you',referrer:'https://example.invalid',googleClientId:'1.2',capturedAt:Date.now(),attributionV2:{schemaVersion:2,privateExtra:'omit'}};
  const payload=capture.read();assert.equal(payload[id],'Valid-click_1.~-');assert.equal(payload.utmTerm,'thank-you');
  for(const key of ['referrer','googleClientId','capturedAt'])assert.equal(payload[key],undefined);
  assert.equal(payload.attributionV2.privateExtra,undefined);
  capture.state.stored[id]='bad click@invalid';assert.equal(capture.read()[id],undefined);
}
assert.equal(harness().read(),null,'New device does not inherit owner IDs');
for(const consent of ['denied','gpc_restricted']) {
  const capture=harness();capture.state.consent=consent;capture.state.stored={gclid:'owner-id'};
  assert.deepEqual(JSON.parse(JSON.stringify(capture.read())),consent==='denied'?{optOut:true}:{gpc:true});assert.equal(capture.state.reads,0);
}
for(const path of ['/','/new','/send','/thank-you','/thank-you/wedding','/thank-you/kids-birthday','/send/group'])assert.equal(safeSocialPath(path),path);
assert.equal(safeSocialPath('/send/thank-you/unlisted'),null);
console.log('Attribution queue: late tags, per-destination retries, reload, exhaustion, consent, privacy, deduplication and payer payload passed.');

// Real marketing consent resolution, independent storage access/read failures.
for(const failure of ['localReadBlocked','sessionReadBlocked','localAccessBlocked','sessionAccessBlocked'] as const) {
  const allowed=harness();allowed.state[failure]=true;allowed.fire(params);allowed.attach();allowed.advance(60000);
  assert.equal(allowed.calls.length,3,failure);assert.equal(allowed.pending(),0);
  const denied=harness();denied.state[failure]=true;
  if(failure.startsWith('local')) denied.state.sessionConsent='opt_out';else denied.state.localConsent='denied';
  denied.attach();denied.fire(params);assert.equal(denied.calls.length,0);assert.equal(denied.pending(),0);
}
for(const local of ['denied','opt_out','granted']) {
  const h=harness();h.state.localConsent=local;h.state.sessionConsent=local==='granted'?'denied':'granted';
  h.attach();h.fire(params);assert.equal(h.calls.length,0);assert.equal(h.pending(),0);
}
for(const delayed of [false,true]) {
  const h=harness();if(delayed)h.fire(params);
  h.state.localAccessBlocked=true;h.state.sessionReadBlocked=true;h.attach();h.fire(params);h.advance(60000);
  assert.equal(h.calls.length,0);assert.equal(h.pending(),0);
  const gpc=harness();if(delayed)gpc.fire(params);gpc.nav.globalPrivacyControl=true;gpc.attach();gpc.fire(params);gpc.advance(60000);
  assert.equal(gpc.calls.length,0);assert.equal(gpc.pending(),0);
}
