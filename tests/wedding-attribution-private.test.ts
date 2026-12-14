import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { GET, POST } from '../app/api/wedding/project/route';
import { POST as transfer } from '../app/api/wedding/transfer/route';
import { firestoreDb, isFirestoreMock } from '../lib/firebase-admin';
import { sanitizeWeddingAttribution } from '../lib/wedding/project';

assert.ok(process.env.NODE_ENV === 'test' && process.env.SMN_TEST_DATA_DIR && isFirestoreMock);
const attribution = {
  gclid: 'synthetic-google-click', wbraid: 'synthetic-web-braid', gbraid: 'synthetic-app-braid',
  fbclid: 'synthetic-meta-click', fbp: 'fb.1.1700000000000.synthetic', fbc: 'fb.1.1700000000000.synthetic-click',
  utmSource: ' google ', utmTerm: 'thank-you', landingPath: '/thank-you/wedding?secret=excluded',
  referrer: 'https://example.invalid/?secret=excluded', googleClientId: 'GA1.1.12345.67890', capturedAt: Date.now(),
  privateExtra: 'excluded-private-value',
};
function request(body?: unknown, cookie = '') {
  return new NextRequest('http://localhost:3000/api/wedding/project', {method: body ? 'POST' : 'GET',
    headers: {origin:'http://localhost:3000', host:'localhost:3000', 'content-type':'application/json', cookie},
    ...(body ? {body:JSON.stringify(body)} : {})});
}
function cookies(response: Response) {
  return (response.headers.get('set-cookie') || '').split(/, (?=smn_)/).map(s => s.split(';')[0]).join('; ');
}
function privateResponse(body: any) {
  assert.equal(Object.hasOwn(body.project, 'attribution'), false);
  assert.equal(Object.hasOwn(body.project, 'socialAttribution'), false);
  assert.equal(Object.hasOwn(body.project, 'pendingSocialCheckout'), false);
  const json = JSON.stringify(body);
  for (const value of [attribution.gclid, attribution.wbraid, attribution.gbraid, attribution.fbclid, attribution.fbp, attribution.fbc, attribution.privateExtra]) {
    assert.equal(json.includes(value), false, 'Private attribution must not be serialized');
  }
}
async function post(body: unknown, cookie = '') {
  const response = await POST(request(body, cookie));
  assert.ok(response.ok, `Unexpected response status ${response.status}`);
  const data = await response.json(); privateResponse(data);
  return {data, cookie: cookies(response)};
}
async function main() {
  const owner = await post({action:'create', attribution});
  const ref = firestoreDb.collection('weddingProjects').doc(owner.data.project.id);
  assert.deepEqual((await ref.get()).data()!.attribution, sanitizeWeddingAttribution(attribution));
  for (const cookie of [owner.cookie]) privateResponse(await (await GET(request(undefined, cookie))).json());
  await post({action:'create', attribution:{gclid:'must-not-replace-owner'}}, owner.cookie);
  const saved = await post({action:'saveProject', revision:owner.data.project.revision, patch:{sharedBody:'Thank you for joining us.'}}, owner.cookie);
  for (const kind of ['partner', 'device']) {
    const invite = await post({action:'invite', kind}, owner.cookie);
    const redeemed = await post({action:'redeem', token:invite.data.link.split('#wedding=')[1]});
    assert.equal(redeemed.data.actor.role, kind === 'partner' ? 'editor' : 'owner');
    privateResponse(await (await GET(request(undefined, redeemed.cookie))).json());
    if (kind === 'partner') await post({action:'saveProject', revision:saved.data.project.revision, patch:{signOff:'With thanks'}}, redeemed.cookie);
    await post({action:'create'}, redeemed.cookie);
  }
  assert.deepEqual((await ref.get()).data()!.attribution, sanitizeWeddingAttribution(attribution));
  const address = {name:'Robin Example',addressLine1:'11 Example Lane',city:'Chicago',state:'IL',zip:'60601',country:'US'};
  const payload = {attribution, paymentAttempted:false, draft:{
    selectedDesign:{source:'preset',presetId:'preset-thankyou-botanical',accepted:true},
    note:{salutation:'Dear Robin,',text:'Thank you for being there.',signOff:'With thanks',style:'hwDavid'}, sender:address,
    multiSend:{version:1,checkoutId:crypto.randomUUID(),recipients:[{id:'r1',address,greeting:{mode:'inherit'}}]},
  }};
  const response = await transfer(request(payload));
  assert.equal(response.status,200);
  const transferred = await response.json(); privateResponse(transferred);
  assert.deepEqual((await firestoreDb.collection('weddingProjects').doc(transferred.project.id).get()).data()!.attribution, sanitizeWeddingAttribution(attribution));
  const audit = await ref.collection('audit').get();
  assert.equal(JSON.stringify(audit.docs.map(d => d.data())).includes(attribution.gclid), false);
  console.log('Private attribution: create, GET, save, editor/device redeem, resume and transfer passed.');
}
main().catch(() => { console.error('Private attribution regression failed'); process.exitCode = 1; });
