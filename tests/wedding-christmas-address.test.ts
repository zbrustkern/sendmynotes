import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

async function main() {
  assert.equal(process.env.NODE_ENV, 'test');
  assert.ok(process.env.SMN_TEST_DATA_DIR, 'Use the isolated environment from scripts/wedding/test.mjs.');
  // No HTTP transport is needed: exercise the actual handlers directly.
  globalThis.fetch = async () => { throw new Error('Unexpected network request'); };
  const { isFirestoreMock } = await import('../lib/firebase-admin');
  assert.ok(isFirestoreMock, 'These fixtures must never use cloud Firestore.');
  const P = await import('../lib/wedding/project');
  const S = await import('../lib/wedding/server');
  const A = await import('../app/api/wedding/address/route');
  const Project = await import('../app/api/wedding/project/route');
  const { studioProfileFromPath } = await import('../lib/wedding/profiles');
  const { weddingRowReady } = await import('../lib/wedding/domain');
  const path = '/send/group/christmas-thank-you/address';
  const profile = studioProfileFromPath(path);
  assert.equal(profile, 'corporate');
  const request = (endpoint: string, body?: unknown, cookie = '') => new Request(`https://address.test/api/wedding/${endpoint}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { host: 'address.test', origin: 'https://address.test', 'x-smn-studio': profile, cookie, 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const post = (body: unknown, cookie = '') => A.POST(request('address', body, cookie));
  async function expectError(response: Response, status: number, code: string) {
    assert.equal(response.status, status);
    assert.equal((await response.json()).code, code);
  }
  async function privateBody(response: Response, submitted: boolean) {
    assert.equal(response.status, 200);
    assert.match(response.headers.get('cache-control')!, /private.*no-store/);
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
    const body = await response.json();
    assert.deepEqual(Object.keys(body).sort(), ['expiresAt', 'submitted']);
    assert.equal(body.submitted, submitted);
    return body;
  }
  async function setup(device: string) {
    const created = await P.createWeddingProject(device, false, { profile, occasion: 'christmas-thank-you' });
    const cookie = `${S.studioCookieName(profile)}=${created.token}`;
    return { ...created, cookie, actor: await S.requireWeddingActor(request('project', undefined, cookie)) };
  }
  const owner = await setup('christmas-address-owner');
  const other = await setup('christmas-address-other');
  const first = (await P.saveWeddingHousehold(owner.actor, { patch: {
    envelopeName: 'Robin Example', insideName: 'Robin', identityConfirmed: true, insideNameConfirmed: true,
    bodyOverride: 'Thank you for the thoughtful Christmas gift.',
  } })).householdId;
  const second = (await P.saveWeddingHousehold(owner.actor, { patch: { envelopeName: 'Taylor Example' } })).householdId;
  const state = () => P.weddingState(owner.actor);
  const row = async () => (await state()).households.find(h => h.id === first)!;
  const invite = () => P.inviteWeddingMember(owner.actor, { kind: 'address', householdId: first });
  const tokenOf = (link: string) => new URLSearchParams(new URL(link, 'https://address.test').hash.slice(1)).get('address')!;

  const { marketingUrlIsPrivate } = await import('../lib/marketing-policy');
  for (const base of ['/thank-you/wedding','/thank-you/kids-birthday','/send/group','/send/group/christmas-thank-you']) {
    assert.ok(marketingUrlIsPrivate(new URL(base+'/address', 'https://address.test')));
    assert.equal(marketingUrlIsPrivate(new URL(base, 'https://address.test')), false);
  }
  const issued = await invite();
  const url = new URL(issued.link, 'https://address.test');
  assert.equal(url.pathname, path);
  assert.ok(marketingUrlIsPrivate(url));
  assert.equal(url.search, '');
  assert.match(url.hash, /^#address=[a-f0-9]{64}$/);
  const page = readFileSync(`app${url.pathname}/page.tsx`, 'utf8');
  assert.match(page, /export\s*\{\s*default\s*\}\s*from\s*['"]@\/app\/thank-you\/wedding\/address\/page['"]/);
  assert.match(page, /import ['"]@\/app\/thank-you\/wedding\.css['"]/);
  await assert.rejects(() => P.inviteWeddingMember(other.actor, { kind: 'address', householdId: first }), { code: 'not_found' });
  const partnerInvite = await P.inviteWeddingMember(owner.actor, { kind: 'partner' });
  const partner = await P.redeemWeddingInvite(partnerInvite.link.split('#wedding=')[1]);
  const editor = await S.requireWeddingActor(request('project', undefined, `${S.studioCookieName(profile)}=${partner.token}`));
  await assert.rejects(() => P.inviteWeddingMember(editor, { kind: 'address', householdId: first }), { code: 'owner_required' });
  console.log('PASS Christmas fragment URL, shared form/styles, and owner-only invitation scope');

  const token = tokenOf(issued.link);
  await expectError(await Project.POST(request('project', { action: 'redeem', token })), 400, 'address_link');
  const redeemed = await post({ action: 'redeem', token });
  const session = await privateBody(redeemed, false);
  const setCookie = redeemed.headers.get('set-cookie')!;
  assert.match(setCookie, /^smn_corporate_address=/);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=lax/i);
  const cookie = setCookie.split(';')[0];
  await expectError(await Project.GET(request('project', undefined, cookie)), 401, 'unauthorized');
  await expectError(await Project.POST(request('project', { action: 'acceptAddress', id: first, revision: 1 }, cookie)), 401, 'unauthorized');
  await expectError(await post({ action: 'submit', address: {} }, owner.cookie), 401, 'unauthorized');
  await privateBody(await A.GET(request('address', undefined, cookie)), false);
  console.log('PASS recipient cookie has no project access; responses expose only submission status/expiry');

  // The original invite is single-use. Refreshing the clean URL resumes the bound session.
  await expectError(await post({ action: 'redeem', token }, cookie), 410, 'link_expired');
  await privateBody(await A.GET(request('address', undefined, cookie)), false);
  console.log('PASS replay blocked, refresh with the bound cookie succeeds');

  const before = await state();
  const original = await row();
  const address = { address1: '12 Example Avenue', address2: '', city: 'Chicago', state: 'IL', zip: '60601', country: 'US' };
  await expectError(await post({ action: 'submit', address: { ...address, ownerId: 'not-an-address-field' } }, cookie), 400, 'forbidden_field');
  await privateBody(await post({ action: 'submit', address, householdId: second, bodyOverride: 'Must not replace the note', addressConfirmed: true }, cookie), true);
  const pending = await row();
  assert.deepEqual(pending.address, original.address);
  assert.equal(pending.addressConfirmed, false);
  assert.deepEqual(pending.pendingAddress!.address, address);
  assert.equal(pending.bodyOverride, original.bodyOverride);
  assert.equal(weddingRowReady((await state()).project, pending), false);
  assert.deepEqual((await state()).households.find(h => h.id === second), before.households.find(h => h.id === second));
  assert.deepEqual((await state()).project, before.project);
  await expectError(await post({ action: 'submit', address: { ...address, city: 'Changed' } }, cookie), 409, 'already_submitted');
  await privateBody(await A.GET(request('address', undefined, cookie)), true);
  await assert.rejects(() => P.acceptWeddingAddress(other.actor, { id: first, revision: pending.revision }), { code: 'not_found' });
  await assert.rejects(() => P.acceptWeddingAddress(owner.actor, { id: first, revision: original.revision }), { code: 'revision_conflict' });
  await P.acceptWeddingAddress(owner.actor, { id: first, revision: pending.revision });
  const accepted = await row();
  assert.deepEqual(accepted.address, address);
  assert.equal(accepted.addressConfirmed, true);
  assert.equal(accepted.pendingAddress, null);
  assert.equal(accepted.bodyOverride, original.bodyOverride);
  console.log('PASS recipient changes only its pending address; sender review, stale revisions and submission replay enforced');

  const expiring = await invite();
  const now = Date.now;
  try {
    Date.now = () => session.expiresAt;
    await expectError(await A.GET(request('address', undefined, cookie)), 410, 'link_expired');
    await expectError(await post({ action: 'submit', address }, cookie), 410, 'link_expired');
    Date.now = () => expiring.expiresAt;
    await expectError(await post({ action: 'redeem', token: tokenOf(expiring.link) }), 410, 'link_expired');
  } finally { Date.now = now; }
  await P.revokeWeddingInvite(owner.actor, issued.inviteId);
  await expectError(await A.GET(request('address', undefined, cookie)), 410, 'link_expired');
  console.log('PASS invitation/session expiry and revocation; no network or fulfillment');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
