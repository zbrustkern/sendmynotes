import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

async function main() {
  const host = process.env.WEDDING_STATUS_EMULATOR_HOST;
  if (!host) { console.log("SKIP native status concurrency: set WEDDING_STATUS_EMULATOR_HOST to a local Firestore emulator."); return; }
  assert(/^127\.0\.0\.1:\d+$/.test(host), "Only an explicitly selected loopback emulator is allowed.");
  Object.assign(process.env, { NODE_ENV: "test", FIRESTORE_EMULATOR_HOST: host });
  process.env.SMN_TEST_DATA_DIR ||= mkdtempSync(join(tmpdir(), "wedding-status-emulator-"));
  delete process.env.FIREBASE_PROJECT_ID;
  const { Firestore } = await import("firebase-admin/firestore");
  const { syncWeddingDeliveryStatuses: sync } = await import("../lib/wedding/dispatch");
  const { markAcceptedStatusDue } = await import("../lib/wedding/status-queue");
  const db = new Firestore({ projectId: `demo-studio-status-${Date.now().toString(36)}` });
  let clock = Date.now(); const now = () => clock;
  const seed = async (id: string) => {
    const parent = db.collection("weddingBatches").doc(id);
    const delivery = parent.collection("deliveries").doc("H001");
    const household = db.collection("weddingProjects").doc(id).collection("households").doc("H001");
    await db.runTransaction(async tx => {
      tx.set(parent, { projectId: id, dispatchStatus: "complete" });
      tx.set(delivery, { householdId: "H001", state: "accepted", status: "accepted", stateVersion: 1,
        supplierOrderId: `hw_${id}`, dispatchAttemptId: "first", fence: 1 });
      tx.set(household, { paidBatchId: id, handwryttenOrderId: `hw_${id}`, dispatchStatus: "accepted" });
      markAcceptedStatusDue(tx, db, id, id, "H001", `hw_${id}`, clock);
    });
    return { parent, delivery, household };
  };
  try {
    for (let i = 0; i < 16; i++) await seed(`equal_${String(i).padStart(2, "0")}`);
    let release!: () => void, entered!: () => void;
    const blocked = new Promise<void>(resolve => { release = resolve; });
    const started = new Promise<void>(resolve => { entered = resolve; });
    const calls: string[] = [];
    const first = sync({ limit: 1 }, { db, now, fetchStatus: async id => {
      calls.push(id); entered(); await blocked; return { success: true, status: "mailed" };
    } });
    await started;
    const second = await sync({ limit: 30 }, { db, now, fetchStatus: async id => {
      calls.push(id); return { success: true, status: "mailed" };
    } });
    release(); const firstResult = await first;
    assert.equal(firstResult.mailed + second.mailed, 16);
    assert.equal(calls.length, 16); assert.equal(new Set(calls).size, 16);
    assert.equal((await db.collection("studioStatusQueue").get()).size, 0);
    console.log("PASS native Firestore overlapping readers: 16 tied due rows, 16 lookups, 16 transitions");

    const f = await seed("expired");
    const old = await sync({ batchId: "expired" }, { db, now, fetchStatus: async () => {
      clock += 30_001;
      assert.equal((await sync({ batchId: "expired" }, { db, now,
        fetchStatus: async () => ({ success: true, status: "mailed", trackingNumber: "NEW" }) })).mailed, 1);
      return { success: true, status: "processing", trackingNumber: "STALE" };
    } });
    assert.equal(old.mailed, 0); assert.equal((await f.delivery.get()).data()?.trackingNumber, "NEW");
    assert.equal((await f.delivery.get()).data()?.stateVersion, 2);
    console.log("PASS native Firestore expired lease: replacement worker wins; stale worker preserves evidence");

    const refunded = await seed("refund");
    const result = await sync({ batchId: "refund" }, { db, now, fetchStatus: async () => {
      await refunded.parent.collection("cards").doc("H001").set({ refundStatus: "reserved" });
      return { success: true, status: "mailed" };
    } });
    assert.equal(result.mailed, 0); assert.equal(result.conflicts, 1);
    assert.equal((await refunded.delivery.get()).data()?.state, "accepted");
    assert.equal((await refunded.household.get()).data()?.dispatchStatus, "accepted");
    assert.equal((await refunded.delivery.get()).data()?.lastStatusObservation.applied, false);
    for (const name of ["financial_facts", "transactional_outbox", "weddingRefunds"]) {
      assert.equal((await db.collection(name).get()).size, 0);
    }
    console.log("PASS native Firestore refund race: fenced result; zero buyer side effects");
  } finally { await db.terminate(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
