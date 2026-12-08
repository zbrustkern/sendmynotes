import { createHash, randomBytes } from 'node:crypto';
import type { Transaction } from 'firebase-admin/firestore';
import { DOT_PROBE_DOCUMENT, DOT_PROBE_PROJECT, probeStoreProject, stagingRuntime, type ProbeStore } from './dot-probe';
import { loadDotProbeStore } from './dot-probe-store';
export const issuer = 'https://staging.sendmynotes.com';
export const resource = issuer + '/mcp';
export const clientId = 'https://chatgpt.com/oauth/client.json';
export const redirectUri = 'https://chatgpt.com/connector_platform_oauth_redirect';
export const scope = 'business_health.read';
// App Hosting can reconstruct Request.url with the internal Next.js hostname.
// Only compare the forwarded authority to the fixed issuer. Never build a redirect from it.
export function isStagingIssuer(req: Request): boolean {
  const url = new URL(req.url);
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? url.host;
  const scheme = req.headers.get("x-forwarded-proto") ?? url.protocol.slice(0, -1);
  return scheme === "https" && host.toLowerCase() === new URL(issuer).host &&
    !url.username && !url.password && !url.hash;
}

const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const opaque = () => randomBytes(32).toString('base64url');
const valid = (s: unknown): s is string => typeof s === 'string' && /^[A-Za-z0-9_-]{43}$/.test(s) && Buffer.from(s, 'base64url').toString('base64url') === s;
const hex = (s: unknown): s is string => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
class Failure extends Error { constructor(public code: string, public status = 400) { super(code); } }
const response = (status: number, data: object) => Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store', Pragma: 'no-cache', 'X-Content-Type-Options': 'nosniff' } });
export const rejectOAuthMethod = () => response(405, { error: 'method_not_allowed' });

/** Disposable staging grants only. Stored records contain token digests, never tokens. */
export function createDotOAuth(load = loadDotProbeStore, env: Record<string, string | undefined> = process.env, clock = Date.now) {
  async function run<T>(fn: (tx: Transaction, store: ProbeStore, config: Record<string, any>, now: number) => Promise<T>): Promise<T> {
    if (!stagingRuntime(env) || env.DOT_PROBE_ENABLED !== 'true' || env.DOT_MCP_ENABLED !== 'true') throw new Failure('temporarily_unavailable', 503);
    const store = await load();
    if (store.isMock || store.projectId !== DOT_PROBE_PROJECT || probeStoreProject(store.db) !== DOT_PROBE_PROJECT) throw new Failure('temporarily_unavailable', 503);
    return store.db.runTransaction(async tx => {
      const config = (await tx.get(store.db.doc(DOT_PROBE_DOCUMENT))).data();
      const now = clock();
      if (!Number.isSafeInteger(now) || now < 0 || !config || config.disabled !== false || !Number.isSafeInteger(config.expiresAt) || config.expiresAt <= now || !hex(config.founderHash) || !Number.isSafeInteger(config.grantEpoch) || config.grantEpoch < 0) throw new Failure('temporarily_unavailable', 503);
      return fn(tx, store, config, now);
    });
  }
  const ref = (s: ProbeStore, key: string) => s.db.doc('dot_probe_oauth/' + key);
  const bound = (d: any, c: any, now: number) => d && d.subject === c.founderHash && d.epoch === c.grantEpoch && d.audience === resource && d.client === clientId && d.scope === scope && Number.isSafeInteger(d.expiresAt) && d.expiresAt > now;
  async function issueCode(challenge: string, subject: string) {
    if (!valid(challenge) || !hex(subject)) throw new Failure('invalid_request');
    const code = opaque();
    await run(async (tx, s, c, now) => {
      if (subject !== c.founderHash) throw new Failure('access_denied', 403);
      tx.create(ref(s, hash(code)), { kind: 'code', challenge, subject, epoch: c.grantEpoch, audience: resource, client: clientId, scope, expiresAt: Math.min(now + 120000, c.expiresAt) });
    });
    return code;
  }
  async function verifyAccess(token: string) {
    if (!valid(token)) return false;
    try { return await run(async (tx, s, c, now) => {
      const d = (await tx.get(ref(s, hash(token)))).data();
      if (!bound(d, c, now) || d!.kind !== 'access' || !hex(d!.family)) return false;
      const family = (await tx.get(ref(s, d!.family))).data();
      return Boolean(bound(family, c, now) && family!.kind === 'family' && family!.revoked === false);
    }); } catch { return false; }
  }
  async function parse(req: Request, revoke: boolean) {
    if (req.method !== 'POST') throw new Failure('method_not_allowed', 405);
    const url = new URL(req.url);
    if (!isStagingIssuer(req) || url.search || url.username || url.password || url.hash || req.headers.has('authorization') || !/^application\/x-www-form-urlencoded(?:\s*;\s*charset=utf-8)?$/i.test(req.headers.get('content-type') || '') || Number(req.headers.get('content-length') || 0) > 4096) throw new Failure('invalid_request');
    // Bound actual bytes even when Content-Length is absent or dishonest.
    const reader = req.body?.getReader();
    if (!reader) throw new Failure('invalid_request');
    const chunks: Uint8Array[] = [];
    let bytes = 0;
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > 4096) { await reader.cancel(); throw new Failure('invalid_request'); }
      chunks.push(part.value);
    }
    const body = Buffer.concat(chunks).toString('utf8');
    const p = new URLSearchParams(body);
    const keys = revoke ? ['client_id', 'token', 'token_type_hint'] : p.get('grant_type') === 'authorization_code' ? ['grant_type', 'client_id', 'resource', 'redirect_uri', 'code', 'code_verifier'] : ['grant_type', 'client_id', 'resource', 'refresh_token'];
    if ([...p.keys()].some(k => !keys.includes(k) || p.getAll(k).length !== 1) || p.get('client_id') !== clientId) throw new Failure('invalid_client');
    return p;
  }
  async function handle(req: Request, revoke = false) {
    try {
      const p = await parse(req, revoke);
      if (revoke) {
        const token = p.get('token');
        if (!valid(token) || (p.has('token_type_hint') && !['access_token', 'refresh_token'].includes(p.get('token_type_hint')!))) throw new Failure('invalid_request');
        await run(async (tx, s, c, now) => {
          const d = (await tx.get(ref(s, hash(token)))).data();
          if (!bound(d, c, now) || !['access', 'refresh'].includes(d!.kind) || !hex(d!.family)) return;
          const f = ref(s, d!.family); const family = (await tx.get(f)).data();
          if (bound(family, c, now)) tx.update(f, { revoked: true });
        });
        return response(200, {});
      }
      const codeFlow = p.get('grant_type') === 'authorization_code';
      if (!codeFlow && p.get('grant_type') !== 'refresh_token') throw new Failure('unsupported_grant_type');
      const token = p.get(codeFlow ? 'code' : 'refresh_token');
      if (!valid(token) || p.get('resource') !== resource || (codeFlow && (p.get('redirect_uri') !== redirectUri || !/^[A-Za-z0-9._~-]{43,128}$/.test(p.get('code_verifier') || '')))) throw new Failure('invalid_request');
      const access = opaque(), refresh = opaque(), newFamily = hash(opaque());
      const outcome = await run(async (tx, s, c, now) => {
        const tokenRef = ref(s, hash(token)); const d = (await tx.get(tokenRef)).data();
        if (!bound(d, c, now) || d!.kind !== (codeFlow ? 'code' : 'refresh')) throw new Failure('invalid_grant');
        const familyKey = codeFlow ? newFamily : d!.family;
        if (!hex(familyKey)) throw new Failure('invalid_grant');
        const familyRef = ref(s, familyKey);
        const family = codeFlow ? null : (await tx.get(familyRef)).data();
        if (!codeFlow && (!bound(family, c, now) || family!.kind !== 'family' || family!.revoked !== false)) throw new Failure('invalid_grant');
        if (d!.used === true) { if (!codeFlow) tx.update(familyRef, { revoked: true }); return null; }
        if (codeFlow && createHash('sha256').update(p.get('code_verifier')!).digest('base64url') !== d!.challenge) throw new Failure('invalid_grant');
        const common = { subject: c.founderHash, epoch: c.grantEpoch, audience: resource, client: clientId, scope };
        const expiresAt = Math.min(now + 240000, c.expiresAt);
        tx.update(tokenRef, { used: true });
        if (codeFlow) tx.create(familyRef, { ...common, kind: 'family', revoked: false, expiresAt: c.expiresAt });
        tx.create(ref(s, hash(access)), { ...common, kind: 'access', family: familyKey, expiresAt });
        tx.create(ref(s, hash(refresh)), { ...common, kind: 'refresh', family: familyKey, used: false, expiresAt: c.expiresAt });
        return Math.floor((expiresAt - now) / 1000);
      });
      if (outcome === null) throw new Failure('invalid_grant');
      return response(200, { access_token: access, token_type: 'Bearer', expires_in: outcome, refresh_token: refresh, scope });
    } catch (e) { return response(e instanceof Failure ? e.status : 503, { error: e instanceof Failure ? e.code : 'temporarily_unavailable' }); }
  }
  return { issueCode, verifyAccess, token: (req: Request) => handle(req), revoke: (req: Request) => handle(req, true) };
}
const oauth = createDotOAuth();
export const issueCode = oauth.issueCode;
export const verifyAccess = oauth.verifyAccess;
export const oauthToken = oauth.token;
export const oauthRevoke = oauth.revoke;
