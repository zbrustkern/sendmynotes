import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { test } from "node:test";
import type { Firestore } from "firebase-admin/firestore";
import {
  DOT_PROBE_DOCUMENT, DOT_PROBE_PROJECT, dotProbeHandler, probeRange, stagingRuntime,
} from "../lib/stats/dot-probe";

// Invented test tokens only; no environment secrets or credentials are loaded.
const token = "a".repeat(43);
const replacement = "b".repeat(43);
const pepper = createHash("sha256").update(token).digest("hex");
const now = Date.parse("2026-12-08T18:00:00Z");
const env = {
  NODE_ENV: "production", K_SERVICE: "sendmynotes-staging",
  FIREBASE_PROJECT_ID: DOT_PROBE_PROJECT, DOT_PROBE_ENABLED: "true", DOT_PROBE_KEY_SHA256: pepper,
};
const canary = "PRIVATE_CANARY_DO_NOT_EMIT";
function config() {
  return { disabled: false, expiresAt: now + 600_000, activeDigest: pepper,
    nonce: 0, acceptedAt: [] as number[], privateText: canary };
}

// Optimistic transaction fake: concurrent callbacks retry on changed versions;
// pending writes apply only at commit. No SDK, disk store or network is involved.
class Store {
  data: Record<string, any> | undefined = config();
  version = 0;
  reads = 0;
  writes = 0;
  attempts = 0;
  fail = false;
  beforeCommit?: () => void;
  projectId = DOT_PROBE_PROJECT;
  doc(path: string) { assert.equal(path, DOT_PROBE_DOCUMENT); return path; }
  async runTransaction(callback: (tx: any) => Promise<any>) {
    for (let attempt = 0; attempt < 100; attempt++) {
      this.attempts++;
      const version = this.version;
      const snapshot = structuredClone(this.data);
      let pending: Record<string, unknown> | undefined;
      const result = await callback({
        get: async (ref: string) => {
          assert.equal(ref, DOT_PROBE_DOCUMENT);
          this.reads++;
          if (this.fail) throw new Error(canary);
          return { exists: snapshot !== undefined, data: () => snapshot };
        },
        update: (ref: string, values: Record<string, unknown>) => {
          assert.equal(ref, DOT_PROBE_DOCUMENT);
          assert.deepEqual(Object.keys(values).sort(), ["acceptedAt", "nonce"]);
          pending = values;
        },
      });
      const hook = this.beforeCommit;
      this.beforeCommit = undefined;
      hook?.();
      if (version !== this.version) continue;
      if (pending) {
        this.data = { ...this.data, ...pending };
        this.version++;
        this.writes++;
      }
      return result;
    }
    throw new Error("test_retry_exhausted");
  }
}
function fixture(overrides: Record<string, string | undefined> = {}) {
  const store = new Store();
  let time = now;
  let loads = 0;
  const load = async () => {
    loads++;
    return { db: store as unknown as Firestore, projectId: DOT_PROBE_PROJECT, isMock: false };
  };
  return { store, handler: dotProbeHandler(load, { ...env, ...overrides }, () => time),
    second: () => dotProbeHandler(load, { ...env, ...overrides }, () => time),
    time: (value: number) => { time = value; }, loads: () => loads };
}
function request(query = "since=2026-12-08&until=2026-12-08", key: string | null = token, method = "GET", ip = "1") {
  return new Request(`https://staging.sendmynotes.com/api/stats/business-health?${query}`, {
    method, headers: { ...(key === null ? {} : { Authorization: `Bearer ${key}` }), "x-fah-client-ip": ip },
  });
}
async function check(response: Response, status: number) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert.equal(response.headers.get("location"), null);
  const body = await response.text();
  for (const privateValue of [canary, pepper, token, replacement]) assert.ok(!body.includes(privateValue));
  return JSON.parse(body);
}

test("minimal synthetic response; nonce increments without echoing config", async () => {
  const f = fixture();
  assert.deepEqual(await check(await f.handler(request()), 200), {
    schema_version: 0, environment: "staging", synthetic: true, timezone: "America/Chicago",
    since: "2026-12-08", until: "2026-12-08", nonce: 1,
    paid_orders: 2, cards_purchased: 4, gross_cents: 3600,
  });
  assert.equal((await check(await f.handler(request()), 200)).nonce, 2);
  assert.equal(f.store.writes, 2);
  assert.equal(f.store.data!.activeDigest, pepper);
});

test("disabled, malformed config, non-staging and conflicting runtime fail before loading SDK", async () => {
  for (const override of [
    { DOT_PROBE_ENABLED: undefined }, { DOT_PROBE_ENABLED: "false" },
    { DOT_PROBE_KEY_SHA256: "invalid" }, { NODE_ENV: "test" }, { NODE_ENV: "development" },
    { FIREBASE_PROJECT_ID: "sendmynotes-2a417" }, { K_SERVICE: undefined },
    { K_SERVICE: "production-staging" }, { GOOGLE_CLOUD_PROJECT: "production" },
    { GCLOUD_PROJECT: "production" }, { NEXT_PUBLIC_FIREBASE_PROJECT_ID: "production" },
    { FIREBASE_CONFIG: "{}" }, { FIREBASE_CONFIG: "invalid" },
    { FIREBASE_CONFIG: JSON.stringify({ projectId: "production" }) },
    { FIRESTORE_EMULATOR_HOST: "localhost:8080" },
  ]) {
    const f = fixture(override);
    await check(await f.handler(request()), 503);
    assert.equal(f.loads(), 0);
  }
  assert.equal(stagingRuntime({ ...env, FIREBASE_CONFIG: JSON.stringify({ projectId: DOT_PROBE_PROJECT }) }), true);
});

test("actual admin project, Firestore project and mock checks fail closed", async () => {
  for (const mismatch of ["admin", "firestore", "mock"]) {
    const store = new Store();
    if (mismatch === "firestore") store.projectId = "production";
    const handler = dotProbeHandler(async () => ({
      db: store as unknown as Firestore,
      projectId: mismatch === "admin" ? "production" : DOT_PROBE_PROJECT,
      isMock: mismatch === "mock",
    }), env, () => now);
    await check(await handler(request()), 503);
    assert.equal(store.reads, 0);
  }
});

test("missing and malformed auth avoid reads; incorrect bearer never writes", async () => {
  const f = fixture();
  for (const key of [null, "short", `${token}, Bearer ${token}`, `${token} extra`]) {
    await check(await f.handler(request(undefined, key)), 401);
  }
  assert.equal(f.loads(), 0);
  await check(await f.handler(request(undefined, replacement)), 401);
  await check(await f.handler(request("since=bad", replacement)), 401);
  assert.equal(f.store.writes, 0);
});

test("config-only HMAC rotation immediately revokes old token across handlers", async () => {
  const f = fixture();
  const second = f.second();
  await check(await f.handler(request()), 200);
  f.store.data!.activeDigest = createHmac("sha256", pepper).update(replacement).digest("hex");
  for (const handler of [f.handler, second]) {
    await check(await handler(request()), 401);
    await check(await handler(request(undefined, replacement)), 200);
  }
  // Neither a replacement plain SHA nor a hex-decoded pepper satisfies the contract.
  for (const digest of [createHash("sha256").update(replacement).digest("hex"),
    createHmac("sha256", Buffer.from(pepper, "hex")).update(replacement).digest("hex")]) {
    f.store.data!.activeDigest = digest;
    await check(await second(request(undefined, replacement)), 401);
  }
  assert.equal(f.store.data!.nonce, 3);
});

test("kill switch, expiry, absent and malformed records never write or disclose values", async () => {
  const invalid: Record<string, unknown>[] = [
    { disabled: true }, { disabled: undefined }, { disabled: "false" },
    { expiresAt: now }, { expiresAt: now - 1 }, { expiresAt: "tomorrow" },
    { activeDigest: undefined }, { activeDigest: canary },
    { nonce: -1 }, { nonce: 1.5 }, { nonce: Number.MAX_SAFE_INTEGER }, { nonce: undefined },
    { acceptedAt: undefined }, { acceptedAt: [now + 1] }, { acceptedAt: [canary] },
    { acceptedAt: Array(21).fill(now) },
  ];
  for (const fields of invalid) {
    const f = fixture();
    Object.assign(f.store.data!, fields);
    await check(await f.handler(request()), 503);
    assert.equal(f.store.writes, 0);
  }
  const f = fixture();
  f.store.data = undefined;
  await check(await f.handler(request()), 503);
  assert.equal(f.store.writes, 0);
});

test("strict 1–31 calendar days, Chicago today, DST and year rollover", async () => {
  const f = fixture();
  for (const query of ["", "since=2026-12-08", "since=2026-12-08&since=2026-12-08",
    "since=2026-12-08&until=2026-12-08&extra=1",
    "since=2026-12-08&until=2026-12-08&until=2026-12-08",
    "since=2026-2-01&until=2026-02-01", "since=2026-02-30&until=2026-03-01",
    "since=2026-12-08&until=2026-12-07", "since=2027-02-01&until=2027-02-07",
    "since=2026-11-07&until=2026-12-08", "since=2026-12-08&until=2026-12-09"]) {
    await check(await f.handler(request(query)), 400);
  }
  assert.equal(f.store.writes, 0);
  await check(await f.handler(request("since=2026-11-08&until=2026-12-08")), 200);
  const range = (since: string, until: string, clock = now) => probeRange(new URLSearchParams({ since, until }), clock);
  for (const day of ["2026-03-08", "2026-11-01"]) assert.ok(range(day, day));
  assert.ok(range("2025-12-15", "2026-01-14"));
  assert.equal(range("2025-12-14", "2026-01-14"), null);
  assert.ok(range("2024-02-29", "2024-02-29"));
  assert.equal(range("2026-12-08", "2026-12-08", Date.parse("2026-12-08T05:59:59Z")), null);
  assert.ok(range("2026-12-08", "2026-12-08", Date.parse("2026-12-08T06:00:00Z")));
});

test("shared rolling limiter and atomic unique nonce across concurrent instances/IPs", async () => {
  const f = fixture();
  const second = f.second();
  const responses = await Promise.all(Array.from({ length: 21 }, (_, i) =>
    (i % 2 ? f.handler : second)(request(undefined, token, "GET", String(i)))));
  const successes = responses.filter((r) => r.status === 200);
  assert.equal(successes.length, 20);
  const nonces = await Promise.all(successes.map(async (r) => (await check(r, 200)).nonce));
  assert.deepEqual(nonces.sort((a, b) => a - b), Array.from({ length: 20 }, (_, i) => i + 1));
  await check(responses.find((r) => r.status === 429)!, 429);
  assert.equal(f.store.data!.acceptedAt.length, 20);
  assert.equal(f.store.writes, 20);
  assert.ok(f.store.attempts > 21);
  f.time(now + 59_999);
  await check(await second(request()), 429);
  f.time(now + 60_000);
  assert.equal((await check(await second(request()), 200)).nonce, 21);
  assert.deepEqual(f.store.data!.acceptedAt, [now + 60_000]);
});

test("transaction retries recheck revocation and expiration before committing nonce", async () => {
  for (const mode of ["disable", "rotate", "expire"]) {
    const f = fixture();
    f.store.beforeCommit = () => {
      if (mode === "disable") f.store.data!.disabled = true;
      if (mode === "rotate") f.store.data!.activeDigest = createHmac("sha256", pepper).update(replacement).digest("hex");
      if (mode === "expire") f.time(f.store.data!.expiresAt);
      f.store.version++;
    };
    await check(await f.handler(request()), mode === "rotate" ? 401 : 503);
    assert.equal(f.store.writes, 0);
    assert.equal(f.store.data!.nonce, 0);
  }
});

test("generic failures and method/URL restrictions preserve privacy and no-store", async () => {
  const f = fixture();
  for (const method of ["HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"]) {
    const response = await f.handler(request(undefined, token, method));
    assert.equal(response.headers.get("allow"), "GET");
    await check(response, 405);
  }
  for (const url of ["http://staging.sendmynotes.com/api/stats/business-health",
    "https://staging.sendmynotes.com/api/stats/social", "https://staging.sendmynotes.com/api/stats/business-health#secret"]) {
    await check(await f.handler(new Request(url, { headers: { Authorization: `Bearer ${token}` } })), 400);
  }
  assert.equal(f.loads(), 0);
  f.store.fail = true;
  await check(await f.handler(request()), 503);
  assert.equal(f.store.writes, 0);
  const broken = dotProbeHandler(async () => { throw new Error(canary); }, env, () => now);
  await check(await broken(request()), 503);
});

test("route exports GET and explicit private method rejection without initializing Admin", async () => {
  const route = await import("../app/api/stats/business-health/route");
  assert.equal(route.dynamic, "force-dynamic");
  assert.equal(route.runtime, "nodejs");
  for (const method of ["HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"] as const) {
    await check(route[method](), 405);
  }
});

test("real store adapter rejects an already-initialized wrong Admin project before reads", async () => {
  const { initializeApp, deleteApp } = await import("firebase-admin/app");
  const { loadDotProbeStore } = await import("../lib/stats/dot-probe-store");
  const app = initializeApp({ projectId: "synthetic-wrong-project", credential: {
    getAccessToken: async () => { throw new Error("credentials_must_not_be_used"); },
  } });
  try { await assert.rejects(loadDotProbeStore, /unsafe_runtime/); }
  finally { await deleteApp(app); }
});
