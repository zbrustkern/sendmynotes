import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import type { Firestore } from "firebase-admin/firestore";
import { NextRequest } from "next/server";
import { ADMIN_COOKIE_NAME, generateAdminSessionToken } from "@/lib/admin-auth";
import { POST } from "@/app/api/admin/friends-family/route";
import { classification } from "@/lib/admin-measurement-report";
import { REPORT_PRIVATE_COLLECTION_PATH } from "@/lib/admin-measurement-reconciliation";
import { familyState, readFamilyEvidence } from "@/lib/stats/family-decisions";
import { type FamilyDecision, type FamilyParent, resolveFamilyDecision, validFamilyParent } from "@/lib/stats/family-policy";

class Ref {
  constructor(readonly path: string) {}
  collection(key: string) { return new Ref(this.path + "/" + key); }
  doc(key: string) { return new Ref(this.path + "/" + key); }
}
class Fixture {
  records = new Map<string, any>();
  collection(key: string) { return new Ref(key); }
  async getAll(...args: (Ref | {fieldMask: string[]})[]) {
    const mask = args.pop() as {fieldMask: string[]};
    assert(mask.fieldMask.includes("classification") && !mask.fieldMask.includes("actor"));
    const refs = args as Ref[];
    assert(refs.length <= 200);
    return refs.map(r => ({ data: () => this.records.get(r.path) }));
  }
  async runTransaction<T>(fn: (tx: unknown) => Promise<T>) {
    const pending = new Map<string, unknown>();
    const result = await fn({
      getAll: this.getAll.bind(this),
      create: (ref: Ref, value: unknown) => { assert(!this.records.has(ref.path)); pending.set(ref.path, value); },
      set: (ref: Ref, value: unknown) => pending.set(ref.path, value),
    });
    for (const [path, value] of pending) this.records.set(path, value);
    return result;
  }
}
const db = new Fixture();
const store = { db: db as unknown as Firestore, environment: "production" as const };
const actor = "fixture-admin";
const order = { id: "ord_01", kind: "order" as const };
const batch = { id: "wb_02", kind: "batch" as const };
const legacyPath = (id: string) => REPORT_PRIVATE_COLLECTION_PATH + "/report_production/current/" +
  createHash("sha256").update("production:" + id).digest("hex");
const legacy = {
  orderId: order.id, classification: "friends_family" as const, revision: 1,
  environment: "production", projectId: "sendmynotes-2a417", decidedAt: "2020-01-01T00:00:00Z",
};

async function exerciseStore() {
  db.records.set(legacyPath(order.id), legacy);
  db.records.set("orders/" + order.id, { id: order.id });
  db.records.set("weddingBatches/" + batch.id, { id: batch.id });
  const before = await familyState(order, undefined, store);
  assert.equal(before.marked, true);
  const undo = await familyState(order, { version: before.version, actor, marked: false }, store);
  assert.equal(undo.marked, false);
  assert.equal((await readFamilyEvidence([order], store)).get(order.id)?.family, false);
  await assert.rejects(familyState(order, { version: before.version, actor, marked: true }, store), /changed/);
  db.records.set(legacyPath(order.id), { ...legacy, revision: 2 });
  assert.equal((await familyState(order, undefined, store)).marked, false, "older manifest replay");
  await assert.rejects(familyState(order, { version: undo.version, actor, marked: true }, store), /changed/);
  for (const p of [order, batch]) {
    const prior = await familyState(p, undefined, store);
    const marked = await familyState(p, { version: prior.version, actor, marked: true }, store);
    assert.equal((await readFamilyEvidence([p], store)).get(p.id)?.family, true);
    const restored = await familyState(p, { version: marked.version, actor, marked: false }, store);
    assert.equal(restored.marked, false);
  }
  const history = [...db.records.entries()].filter(([k]) => k.includes("/revisions/"));
  assert.equal(history.length, 5);
  assert(history.every(([, value]) => value.actor === actor && value.before !== value.after && value.decidedAt > 0));
  assert.equal(db.records.get(legacyPath(order.id)).revision, 2, "legacy manifest is immutable from admin");
  const many: FamilyParent[] = Array.from({length: 101}, (_, i) => ({ kind: "order", id: "ord_bulk_" + i }));
  for (const p of many) {
    db.records.set("orders/" + p.id, { id: p.id });
    const { version } = await familyState(p, undefined, store);
    await familyState(p, { version, actor, marked: true }, store);
  }
  const all = await readFamilyEvidence(many, store);
  assert.equal(all.size, 101);
  assert([...all.values()].every(r => r.family));
  assert.equal([...db.records.keys()].filter(k => k.includes("/current/")).length, 1);
  assert.equal(validFamilyParent("order", batch.id), false);
  assert.equal(validFamilyParent("batch", order.id), false);
  assert.equal(validFamilyParent("order", "foo/bar"), false);
  await assert.rejects(familyState({kind:"order", id:"missing"}, undefined, store), /not found/);
  db.records.set("orders/" + order.id, { environment: "production" });
  await assert.rejects(familyState(order, undefined, { ...store, environment: "staging" }), /not found/);
  db.records.set(legacyPath(order.id), { ...legacy, projectId: "sendmynotes-staging" });
  await assert.rejects(readFamilyEvidence([order], store), /Mismatched/);
}

function exercisePrecedence() {
  const decision: FamilyDecision = { ...order, environment: "production", revision: 1, marked: false, decidedAt: Date.parse(legacy.decidedAt) };
  assert.equal(resolveFamilyDecision(decision, legacy), false, "admin wins ties");
  assert.equal(resolveFamilyDecision({ ...decision, decidedAt: decision.decidedAt - 1 }, legacy), true, "newer CLI wins");
  const paid = { id: order.id, familyDecision: decision, paymentMethod: "STRIPE", stripePaymentId: "pi_sample",
    purchaseMeasurement: { version: 1, transactionId: order.id, verifiedAt: 1, amountInCents: 900, currency: "USD", reason: "eligible" } };
  assert.equal(classification(paid, legacy), "customer");
  assert.equal(classification({ ...paid, familyDecision: { ...decision, marked: true } }, { ...legacy, classification: "independent_customer" }), "friends_family");
  assert.equal(classification({ ...paid, isTest: true }, legacy), "founder");
  assert.equal(classification({ ...paid, isComp: true }, legacy), "comp");
  assert.equal(classification(paid, { ...legacy, classification: "unresolved" }), "unresolved");
  assert.equal(classification({id:order.id, familyDecision:decision}, legacy), "unresolved");
}

async function exerciseAuth() {
  process.env.ADMIN_AUTHORIZED_EMAILS = "tester@example.invalid";
  process.env.ADMIN_SESSION_SIGNING_KEY = "isolated-admin-fixture";
  const cookie = ADMIN_COOKIE_NAME + "=" + generateAdminSessionToken("tester@example.invalid");
  const call = (headers: Record<string,string>, body: object) => POST(new NextRequest("https://example.invalid/api/admin/friends-family", {
    method: "POST", headers: { host: "example.invalid", origin: "https://example.invalid", "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  }));
  for (const headers of [{}, { authorization: "Bearer sample" }, { cookie, origin: "https://other.invalid" }, { cookie, authorization: "Bearer sample" }]) {
    const res = await call(headers as Record<string,string>, order);
    assert.equal(res.status, 403);
    assert.equal(res.headers.get("cache-control"), "private, no-store");
  }
  assert.equal((await call({cookie}, { ...batch, kind:"order", action:"inspect" })).status, 400);
  assert.equal((await call({cookie}, { ...order, action:"mark", version:"bad", actor:"forged" })).status, 400);
}

async function main() {
  exercisePrecedence();
  await exerciseStore();
  await exerciseAuth();
  console.log("Social family classification tests passed.");
}
void main();
