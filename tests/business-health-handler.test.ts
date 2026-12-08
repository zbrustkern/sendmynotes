import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import type { Firestore } from "firebase-admin/firestore";
import { businessHealthHandler } from "../lib/stats/business-health-handler";
import { reportConfigPath, reportLimitPath } from "../lib/stats/business-health-limiter";
import { businessWindows } from "../lib/stats/business-health-range";
import { socialHandler } from "../lib/stats/social-handler";

const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const token = "a".repeat(43), muse = "b".repeat(43), replacement = "c".repeat(43);
const now = Date.parse("2026-12-09T05:30:00Z"); // Still December 8 in Chicago.
const project = "sendmynotes-staging";
const env = {
  NODE_ENV: "production", K_SERVICE: project, FIREBASE_PROJECT_ID: project, DOT_REPORT_ENABLED: "true",
  DOT_REPORT_KEY_SHA256: digest(token), MUSE_SOCIAL_KEY_SHA256: digest(muse), SOCIAL_READER_ENABLED: "true",
};
const canary = "private-test-name@example.invalid";
const host = "https://staging.sendmynotes.com";
const query = "since=2026-12-08&until=2026-12-08";
function request({ method = "GET", key = token, q = query, origin = host, headers = {} } = {} as {
  method?: string; key?: string; q?: string; origin?: string; headers?: Record<string, string>;
}) {
  return new Request(origin + "/api/stats/business-health?" + q, {
    method, headers: { ...(key ? { Authorization: "Bearer " + key } : {}), ...headers },
  });
}

// Each transaction sees the latest committed state, like Firestore's server-side lock.
class Store {
  projectId = project;
  clock = now;
  settings: Record<string, unknown> | undefined = { disabled: false, expiresAt: now + 600_000 };
  bucket?: { acceptedAt: number[]; expiresAt: Date };
  transactions = 0;
  writes = 0;
  fail = false;
  private serial = Promise.resolve();
  doc(path: string) { return path; }
  runTransaction(fn: (tx: unknown) => Promise<boolean>) {
    const pending = this.serial.then(async () => {
      this.transactions++;
      if (this.fail) throw Error(canary);
      return fn({
        getAll: async (...paths: string[]) => {
          assert.deepEqual(paths, ["system_config/dot_reporting", "business_health_limits/staging_dot_business_health"]);
          return [
            { data: () => this.settings },
            { exists: !!this.bucket, data: () => this.bucket, readTime: { toMillis: () => this.clock } },
          ];
        },
        set: (path: string, value: NonNullable<Store["bucket"]>) => {
          assert.equal(path, reportLimitPath);
          assert.notEqual(path, reportConfigPath);
          assert.deepEqual(Object.keys(value).sort(), ["acceptedAt", "expiresAt"]);
          assert(value.acceptedAt.length <= 20);
          assert(value.expiresAt instanceof Date);
          this.bucket = structuredClone(value);
          this.writes++;
        },
      });
    });
    this.serial = pending.then(() => {}, () => {});
    return pending;
  }
}
function setup() {
  const db = new Store();
  const state = { loads: 0, reads: 0, clock: now, projectId: project, isMock: false };
  const deps = {
    env: { ...env }, clock: () => state.clock,
    loadStore: async () => {
      state.loads++;
      return { db: db as unknown as Firestore, projectId: state.projectId, isMock: state.isMock };
    },
    build: async (_db: Firestore, since: string, until: string, asOf: Date, deadline: number) => {
      state.reads++;
      assert.equal(asOf.getTime(), state.clock);
      assert.equal(deadline, state.clock + 15_000);
      return { since, until };
    },
  };
  return { db, state, deps, first: businessHealthHandler(deps), second: businessHealthHandler(deps) };
}
async function check(response: Response, status: number) {
  assert.equal(response.status, status);
  assert.equal(response.headers.get("cache-control"), "private, no-store");
  assert(!response.headers.has("location"));
  const body = await response.text();
  const wire = JSON.stringify([...response.headers]) + body;
  for (const secret of [canary, token, muse, replacement, digest(token)]) assert(!wire.includes(secret));
  if (status === 503) assert.deepEqual(JSON.parse(body), { error: "report_unavailable" });
  if (status === 405) assert.equal(response.headers.get("allow"), "GET");
  if (status === 429) assert.equal(response.headers.get("retry-after"), "60");
}

test("authenticate before reading or parsing query, isolate Muse and support backend rotation", async () => {
  const f = setup();
  for (const key of ["", muse, replacement, token + ", Bearer " + token, "short"]) {
    await check(await f.first(request({ key, q: "bad" })), 401);
  }
  for (const method of ["POST", "HEAD", "OPTIONS", "PATCH", "DELETE", "PUT"]) {
    await check(await f.first(request({ method })), 405);
  }
  assert.equal(f.state.loads, 0);
  f.deps.env.DOT_REPORT_KEY_SHA256 = digest(replacement);
  await check(await f.first(request()), 401);
  await check(await f.second(request({ key: replacement })), 200);
  f.deps.env.DOT_REPORT_KEY_SHA256 = digest(muse);
  await check(await f.first(request({ key: muse })), 503);
  assert.equal(f.state.reads, 1);
});

test("deployment binding, disabled access and wrong SDK project fail closed", async () => {
  for (const override of [{ DOT_REPORT_ENABLED: "false" }, { DOT_REPORT_KEY_SHA256: "bad" },
    { FIREBASE_PROJECT_ID: "production" }, { K_SERVICE: "other" }]) {
    const f = setup();
    Object.assign(f.deps.env, override);
    await check(await f.first(request()), 503);
    assert.equal(f.state.loads, 0);
  }
  for (const mode of ["mock", "sdk", "db"]) {
    const f = setup();
    if (mode === "mock") f.state.isMock = true;
    if (mode === "sdk") f.state.projectId = "other";
    if (mode === "db") f.db.projectId = "other";
    await check(await f.first(request()), 503);
    assert.equal(f.db.transactions, 0);
  }
  const f = setup();
  for (const origin of ["http://localhost", "https://other.invalid"]) {
    await check(await f.first(request({ origin })), 400);
  }
  await check(await f.first(request({ origin: "http://localhost", headers: {
    "x-forwarded-host": "staging.sendmynotes.com", "x-forwarded-proto": "https",
  } })), 200);
});

test("strict Chicago windows, no future business reports and unchanged future Muse reports", async () => {
  const f = setup();
  const future = "since=2027-02-01&until=2027-02-07";
  for (const q of [future, "since=2026-12-09&until=2026-12-09", "since=2026-02-30&until=2026-03-03",
    "since=2026-12-08&until=2026-12-07", query + "&until=2026-12-08", query + "&extra=1",
    "since=2026-11-07&until=2026-12-08", "since=2026-12-08", "since=12-08&until=12-08"]) {
    await check(await f.first(request({ q })), 400);
  }
  assert.equal(f.state.loads, 0);
  await check(await f.first(request({ q: "since=2026-11-08&until=2026-12-08" })), 200);
  const social = socialHandler(async () => ({ parents: [], facts: [], landings: [], cutovers: {} }), env);
  const socialRequest = (key: string) => new Request(host + "/api/stats/social?" + future, {
    headers: { authorization: "Bearer " + key },
  });
  await check(await social(socialRequest(token)), 401);
  await check(await social(socialRequest(muse)), 200);

  const today = businessWindows("2026-12-08", "2026-12-08", new Date(now));
  assert.equal(today.previous, null);
  assert.equal(today.current.in_progress, true);
  assert.equal(today.current.end, now);
  for (const [date, hours] of [["2026-03-08", 23], ["2026-11-01", 25]] as const) {
    const { current, previous } = businessWindows(date, date, new Date(now));
    assert.equal(current.end - current.start, 3600000 * hours);
    assert.equal(previous!.end, current.start);
    assert.equal(previous!.end - previous!.start, 86400000);
  }
  const january = businessWindows("2026-01-01", "2026-01-07", new Date(now));
  assert.equal(january.previous!.since, "2025-12-25");
  assert.equal(january.previous!.until, "2025-12-31");
});

test("two instances share 20 admissions, independent of IP, across concurrent calls and exact expiry", async () => {
  const f = setup();
  const results = await Promise.all(Array.from({ length: 21 }, (_, i) =>
    (i % 2 ? f.first : f.second)(request({ headers: { "x-fah-client-ip": "192.0.2." + i } }))));
  for (const [index, result] of results.entries()) await check(result, index < 20 ? 200 : 429);
  assert.equal(f.state.reads, 20);
  assert.equal(f.db.transactions, 21);
  assert.equal(f.db.writes, 20);
  assert.equal(f.db.bucket!.acceptedAt.length, 20);
  assert.equal(f.db.bucket!.expiresAt.getTime(), now + 120_000);
  f.state.clock = f.db.clock = now + 59_999;
  await check(await f.first(request()), 429);
  f.state.clock = f.db.clock = now + 60_000;
  await check(await f.second(request()), 200);
  assert.deepEqual(f.db.bucket!.acceptedAt, [now + 60_000]);
});

test("missing or unsafe config, corrupt counter and limiter failures do not start any report", async () => {
  const f = setup();
  const valid = f.db.settings;
  for (const settings of [undefined, {}, { disabled: true, expiresAt: now + 1000 }, { disabled: false, expiresAt: now }]) {
    f.db.settings = settings;
    await check(await f.first(request()), 503);
  }
  f.db.settings = valid;
  for (const acceptedAt of [[now + 1], [-1], [NaN], Array(21).fill(now)]) {
    f.db.bucket = { acceptedAt, expiresAt: new Date(now + 60_000) };
    await check(await f.first(request()), 503);
  }
  f.db.fail = true;
  await check(await f.first(request()), 503);
  assert.equal(f.state.reads, 0);
  assert.equal(f.db.writes, 0);
});

test("timeouts, canary exceptions and serialization failures stay private", async () => {
  const f = setup();
  for (const build of [async () => { throw Error(canary); }, async () => ({ toJSON() { throw Error(canary); } }),
    async () => new Promise<object>(() => {})]) {
    const run = businessHealthHandler({ ...f.deps, build, timeoutMs: 50 });
    await check(await run(request()), 503);
  }
  const slow = businessHealthHandler({ ...f.deps, timeoutMs: 20, loadStore: () => new Promise(() => {}) });
  await check(await slow(request()), 503);
  assert.equal(f.db.transactions, 3);
});
