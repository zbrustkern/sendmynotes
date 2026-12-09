const issuer = "https://staging.sendmynotes.com", resource = issuer + "/mcp";
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createDotOAuth, clientId, redirectUri } from '../lib/stats/dot-oauth';
import type { ProbeStore } from '../lib/stats/dot-probe';
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const env = { NODE_ENV: 'production', FIREBASE_PROJECT_ID: 'sendmynotes-staging', K_SERVICE: 'sendmynotes-staging', DOT_REPORT_ENABLED: 'true', DOT_MCP_ENABLED: 'true' };
let now = 1000000;
const subject = hash('synthetic@example.invalid');
const records = new Map<string, any>([['system_config/dot_reporting', { disabled: false, expiresAt: now + 86400000, founderHash: subject, grantEpoch: 1 }]]);
let tail = Promise.resolve();
let lastReadOnly = false;
const db = { projectId: 'sendmynotes-staging', doc: (path: string) => ({ path }), runTransaction: async (fn: any, opts: {readOnly: boolean}) => {
  lastReadOnly = opts.readOnly;
  const task = tail.then(async () => {
    const pending: (() => void)[] = [];
    const result = await fn({ get: async (ref: any) => ({ data: () => records.get(ref.path) }), create: (ref: any, value: any) => pending.push(() => { assert(!records.has(ref.path)); records.set(ref.path, value); }), update: (ref: any, value: any) => pending.push(() => records.set(ref.path, { ...records.get(ref.path), ...value })) });
    pending.forEach(f => f()); return result;
  }); tail = task.then(() => {}, () => {}); return task;
} };
const oauth = createDotOAuth(async () => ({ db, projectId: db.projectId, isMock: false } as unknown as ProbeStore), env, () => now);
const request = (data: Record<string, string>, path = 'token') => new Request(issuer + '/api/dot/oauth/' + path, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(data) });
const verifier = 'a'.repeat(43);
const challenge = createHash('sha256').update(verifier).digest('base64url');
const codeRequest = (code: string, extra = {}) => request({ grant_type: 'authorization_code', client_id: clientId, resource, redirect_uri: redirectUri, code, code_verifier: verifier, ...extra });
const refreshRequest = (token: string) => request({ grant_type: 'refresh_token', client_id: clientId, resource, refresh_token: token });
async function grant() { const code = await oauth.issueCode(challenge, subject); const res = await oauth.token(codeRequest(code)); assert.equal(res.status, 200); assert.equal(res.headers.get('cache-control'), 'private, no-store'); return res.json(); }
async function main() {
  await assert.rejects(oauth.issueCode(challenge, hash('other')));
  await assert.rejects(oauth.issueCode('bad', subject));
  let code = await oauth.issueCode(challenge, subject);
  assert.equal((await oauth.token(codeRequest(code, { code_verifier: 'b'.repeat(43) }))).status, 400);
  assert.equal((await oauth.token(codeRequest(code, { resource: issuer + '/other' }))).status, 400);
  let res = await oauth.token(codeRequest(code)); let tokens = await res.json();
  assert(await oauth.verifyAccess(tokens.access_token));
  assert.equal(lastReadOnly, true);
  assert.equal(tokens.expires_in, 240);
  const docs = [...records.values()].filter(r => r.kind);
  assert.deepEqual(docs.map(r => r.kind).sort(), ["access", "code", "family", "refresh"]);
  for (const doc of docs) {
    assert(doc.ttlAt instanceof Date);
    assert.equal(doc.ttlAt.getTime(), doc.expiresAt + 3600000);
  }
  assert.equal((await oauth.token(codeRequest(code))).status, 400);
  now += 240001; assert.equal(await oauth.verifyAccess(tokens.access_token), false);
  res = await oauth.token(refreshRequest(tokens.refresh_token)); const rotated = await res.json(); assert.equal(res.status, 200); assert.equal(lastReadOnly, false); assert(await oauth.verifyAccess(rotated.access_token));
  assert.equal((await oauth.token(refreshRequest(tokens.refresh_token))).status, 400);
  assert.equal(await oauth.verifyAccess(rotated.access_token), false);
  assert.equal((await oauth.token(refreshRequest(rotated.refresh_token))).status, 400);
  tokens = await grant();
  assert.equal((await oauth.revoke(request({ client_id: clientId, token: tokens.refresh_token }, 'revoke'))).status, 200);
  assert.equal(await oauth.verifyAccess(tokens.access_token), false);
  tokens = await grant(); records.get('system_config/dot_reporting').grantEpoch++;
  assert.equal(await oauth.verifyAccess(tokens.access_token), false);
  assert.equal((await oauth.token(refreshRequest(tokens.refresh_token))).status, 400);
  const replacement = await grant();
  assert(await oauth.verifyAccess(replacement.access_token));
  assert.equal(await oauth.verifyAccess(tokens.access_token), false);
  assert.equal((await oauth.token(refreshRequest(tokens.refresh_token))).status, 400);
  const config = records.get('system_config/dot_reporting');
  const second = hash('second-account@example.invalid');
  await assert.rejects(oauth.issueCode(challenge, second), { code: 'access_denied' });
  config.founderHash = second;
  assert.equal(await oauth.verifyAccess(replacement.access_token), false);
  assert.equal((await oauth.token(refreshRequest(replacement.refresh_token))).status, 400);
  config.founderHash = subject;
  for (const field of ['audience', 'client', 'scope', 'subject']) {
    const record = records.get('dot_reporting_oauth/' + hash(replacement.access_token));
    const original = record[field];
    record[field] = 'wrong';
    assert.equal(await oauth.verifyAccess(replacement.access_token), false);
    record[field] = original;
  }
  tokens = await grant(); records.get('system_config/dot_reporting').disabled = true;
  assert.equal(await oauth.verifyAccess(tokens.access_token), false);
  assert.equal((await oauth.token(refreshRequest(tokens.refresh_token))).status, 503);
  records.get('system_config/dot_reporting').disabled = false;
  tokens = await grant();
  const results = await Promise.all([oauth.token(refreshRequest(tokens.refresh_token)), oauth.token(refreshRequest(tokens.refresh_token))]);
  assert.deepEqual(results.map(r => r.status), [200, 400]);
  assert.equal(await oauth.verifyAccess((await results[0].json()).access_token), false);
  records.get('system_config/dot_reporting').expiresAt = now;
  assert.equal(await oauth.verifyAccess(tokens.access_token), false);
  assert.equal(JSON.stringify([...records]).includes(tokens.access_token), false);
  const disabled = createDotOAuth(async () => { throw Error('must not initialize'); }, { ...env, FIREBASE_PROJECT_ID: 'production' }, () => now);
  assert.equal(await disabled.verifyAccess(tokens.access_token), false);
  console.log('dot-oauth: lifecycle, PKCE, scope, expiry, replay, concurrency, revocation and runtime checks passed');
}
main().catch(e => { console.error(e); process.exitCode = 1; });
