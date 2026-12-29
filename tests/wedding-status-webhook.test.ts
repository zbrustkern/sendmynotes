import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

async function main() {
  Object.assign(process.env, { NODE_ENV: "test", HANDWRYTTEN_WEBHOOK_SECRET: "synthetic-secret" });
  process.env.SMN_TEST_DATA_DIR ||= mkdtempSync(join(tmpdir(), "wedding-webhook-"));
  delete process.env.FIREBASE_PROJECT_ID;
  const { firestoreDb: db, isFirestoreMock } = await import("../lib/firebase-admin");
  assert(isFirestoreMock);
  const { syncWeddingDeliveryStatuses: sync } = await import("../lib/wedding/dispatch");
  const { markAcceptedStatusDue, statusQueueRef } = await import("../lib/wedding/status-queue");
  const { weddingReceiptSummaryWithRefunds } = await import("../lib/wedding/receipt");
  const { POST } = await import("../app/api/webhooks/handwrytten/route");
  const { NextRequest } = await import("next/server");
  let clock = Date.now(); const now = () => clock;
  const originalNow = Date.now; Date.now = now;
  const seed = async (batchId: string, marker = true) => {
    const parent = db.collection("weddingBatches").doc(batchId);
    await parent.set({ status: "held", projectId: batchId, dispatchStatus: "complete", capturedCents: 900,
      quote: { count: 1 }, paymentMode: "live", settledAt: clock });
    const delivery = parent.collection("deliveries").doc("H001");
    const supplierOrderId = `hw_${batchId}`;
    await delivery.set({ householdId: "H001", state: "accepted", status: "accepted", stateVersion: 4,
      dispatchAttemptId: "attempt_original", fence: 1, supplierOrderId });
    const household = db.collection("weddingProjects").doc(batchId).collection("households").doc("H001");
    await household.set({ paidBatchId: batchId, handwryttenOrderId: supplierOrderId, dispatchStatus: "accepted" });
    if (marker) await db.runTransaction(async tx => markAcceptedStatusDue(tx, db, batchId, batchId, "H001", supplierOrderId, clock));
    return { parent, delivery, household, supplierOrderId, queue: statusQueueRef(db, batchId, "H001") };
  };
  const event = async (id: string, status = "mailed", token = "synthetic-secret", eventId = "event_1") => {
    const res = await POST(new NextRequest("http://localhost/api/webhooks/handwrytten", { method: "POST",
      headers: { "content-type": "application/json", "x-webhook-token": token },
      body: JSON.stringify({ order_id: id, status, event_id: eventId, tracking_number: "UNTRUSTED", mailed_date: "2026-12-01" }),
    }));
    return { code: res.status, body: await res.json() };
  };
  let cases = 0;
  const check = async (name: string, run: () => Promise<void>) => {
    for (const col of [db.collectionGroup("deliveries"), db.collection("weddingBatches"),
      db.collection("studioStatusQueue"), db.collection("studioStatusControl"), db.collection("orders")]) {
      for (const doc of (await col.get()).docs) await doc.ref.delete();
    }
    await run(); cases++; console.log(`PASS ${name}`);
  };
  try {
    await check("A4 missing/invalid auth and ambiguous owners cannot schedule or mutate", async () => {
      const f = await seed("auth", false); const before = (await f.delivery.get()).data();
      assert.equal((await event(f.supplierOrderId, "mailed", "wrong")).code, 401);
      delete process.env.HANDWRYTTEN_WEBHOOK_SECRET;
      assert.equal((await event(f.supplierOrderId)).code, 503);
      process.env.HANDWRYTTEN_WEBHOOK_SECRET = "synthetic-secret";
      await db.collection("orders").doc("duplicate").set({ handwryttenOrderId: f.supplierOrderId });
      assert.match((await event(f.supplierOrderId)).body.warning, /Ambiguous/);
      assert.deepEqual((await f.delivery.get()).data(), before); assert.equal((await f.queue.get()).exists, false);
      const result = await sync({}, { now, fetchStatus: async () => { throw Error("ambiguous lookup must not start"); } });
      assert.equal(result.checked, 0); assert.equal(result.conflicts, 1);
      assert.equal((await f.delivery.get()).data()?.state, "accepted");
    });
    await check("A4 early and unknown events recover only when acceptance is recorded", async () => {
      assert.match((await event("hw_early")).body.warning, /No matching/);
      assert.equal((await db.collection("studioStatusQueue").get()).size, 0);
      const f = await seed("early");
      const result = await sync({}, { now, fetchStatus: async () => ({ success: true, status: "mailed" }) });
      assert.equal(result.mailed, 1); assert.equal((await f.household.get()).data()?.dispatchStatus, "mailed");
    });
    await check("A4 repeated/reordered hints deduplicate and never supply mailing or tracking evidence", async () => {
      const f = await seed("hints"); let calls = 0;
      await sync({}, { now, fetchStatus: async () => { calls++; return { success: true, status: "processing" }; } });
      assert.equal((await event(f.supplierOrderId)).body.status, "status_lookup_queued");
      const queued = (await f.queue.get()).data();
      await event(f.supplierOrderId); await event(f.supplierOrderId, "written", "synthetic-secret", "reordered");
      assert.deepEqual((await f.queue.get()).data(), queued);
      assert.equal((await f.delivery.get()).data()?.state, "accepted");
      assert.equal((await f.delivery.get()).data()?.trackingNumber, undefined);
      await sync({}, { now, fetchStatus: async () => { calls++; return { success: true, status: "processing" }; } });
      await event(f.supplierOrderId);
      assert.equal((await sync({}, { now, fetchStatus: async () => { throw Error("duplicate hint must not poll"); } })).checked, 0);
      assert.equal(calls, 2);
    });
    await check("A4 a hint during an active read survives successful completion", async () => {
      const f = await seed("active_hint");
      await sync({}, { now, fetchStatus: async () => {
        await event(f.supplierOrderId); return { success: true, status: "processing" };
      } });
      assert.equal((await f.queue.get()).data()?.nextCheckAt, clock);
      assert.equal((await sync({}, { now, fetchStatus: async () => ({ success: true, status: "mailed" }) })).mailed, 1);
    });
    await check("A4 generic completion and negative substrings never mark any order mailed", async () => {
      const f = await seed("vocabulary");
      for (const status of ["complete", "completed", "done", "delivered", "not mailed", "not shipped", "unsent"]) {
        await sync({ batchId: f.parent.id }, { now, fetchStatus: async () => ({ success: true, status }) });
        assert.equal((await f.delivery.get()).data()?.state, "accepted");
        await db.collection("orders").doc("single").set({ id: "single", status: "PROCESSING_HANDWRYTTEN", handwryttenOrderId: "single_id" });
        await event("single_id", status);
        assert.equal((await db.collection("orders").doc("single").get()).data()?.status, "PROCESSING_HANDWRYTTEN");
        const parent = db.collection("orders").doc("multi"); await parent.set({ id: parent.id });
        await parent.collection("deliveries").doc("R1").set({ parentOrderId: parent.id, state: "ACCEPTED", supplierOrderId: "multi_id" });
        await event("multi_id", status);
        assert.equal((await parent.collection("deliveries").doc("R1").get()).data()?.state, "ACCEPTED");
      }
    });
    await check("A4 polling recovers missing events and preserves mailed timestamps on replay", async () => {
      const f = await seed("missing");
      await f.delivery.update({ mailedAt: clock - 100, dateSent: "2026-12-01" });
      await f.household.update({ mailedAt: clock - 90 });
      const result = await sync({}, { now, fetchStatus: async () => ({ success: true, status: "mailed", dateSent: "2026-12-02" }) });
      assert.equal(result.mailed, 1);
      const after = (await f.delivery.get()).data()!;
      assert.equal(after.mailedAt, clock - 100); assert.equal(after.dateSent, "2026-12-01");
      assert.equal((await f.household.get()).data()?.mailedAt, clock - 90);
      await event(f.supplierOrderId); await event(f.supplierOrderId, "processing");
      assert.equal((await sync({ batchId: f.parent.id }, { now })).checked, 0);
      assert.deepEqual((await f.delivery.get()).data(), after);
      const receipt = await weddingReceiptSummaryWithRefunds(f.parent.id, (await f.parent.get()).data()!, "wedding", db);
      assert.equal(receipt?.mailingStatus, "All cards marked mailed");
    });
    await check("A4 stale results cannot cross a changed version, attempt, project, household or refund", async () => {
      for (const mutation of ["version", "attempt", "fence", "supplier", "project", "household", "refund", "new_owner"]) {
        const f = await seed(`race_${mutation}`);
        const result = await sync({ batchId: f.parent.id }, { now, fetchStatus: async () => {
          if (mutation === "version") await f.delivery.update({ stateVersion: 99 });
          if (mutation === "attempt") await f.delivery.update({ dispatchAttemptId: "newer_attempt" });
          if (mutation === "fence") await f.delivery.update({ fence: 99 });
          if (mutation === "supplier") await f.delivery.update({ supplierOrderId: "replacement_id" });
          if (mutation === "project") await f.parent.update({ projectId: "newer_project" });
          if (mutation === "household") await f.household.update({ paidBatchId: "newer_batch" });
          if (mutation === "refund") await f.parent.collection("cards").doc("H001").set({ refundStatus: "reserved" });
          if (mutation === "new_owner") await db.collection("orders").doc("new_owner").set({ handwryttenOrderId: f.supplierOrderId });
          return { success: true, status: "mailed" };
        } });
        assert.equal(result.mailed, 0, mutation); assert.equal(result.conflicts, 1, mutation);
        const d = (await f.delivery.get()).data()!;
        assert.equal(d.state, "accepted", mutation); assert.equal(d.statusReadState, "conflict", mutation);
        assert.equal(d.lastStatusObservation.applied, false, mutation);
        assert.equal((await f.household.get()).data()?.dispatchStatus, "accepted", mutation);
        assert.equal((await db.collection("weddingFulfillmentReviews").doc(f.parent.id).get()).data()?.dirty, true);
      }
    });
    await check("A4 an expired worker cannot overwrite a newer successful read", async () => {
      const f = await seed("expired"); let newer = false;
      const old = await sync({}, { now, fetchStatus: async () => {
        clock += 30_001;
        const next = await sync({ batchId: f.parent.id }, { now,
          fetchStatus: async () => ({ success: true, status: "mailed", trackingNumber: "NEWER" }) });
        newer = next.mailed === 1;
        return { success: true, status: "processing", trackingNumber: "OLD" };
      } });
      assert(newer); assert.equal(old.mailed, 0);
      const d = (await f.delivery.get()).data()!;
      assert.equal(d.state, "mailed"); assert.equal(d.trackingNumber, "NEWER"); assert.equal(d.stateVersion, 5);
    });
    await check("A4 existing holds, refund flags and late evidence survive verified mailing", async () => {
      for (const condition of ["held", "refundConflict", "lateAcceptedOrderId", "statusReadState"]) {
        const f = await seed(`preserve_${condition}`);
        if (condition === "held") await f.parent.update({ dispatchStatus: "held", dispatchEligibleAt: null });
        else await f.delivery.update({ [condition]: condition === "refundConflict" ? true : condition === "statusReadState" ? "conflict" : "late_id" });
        await sync({ batchId: f.parent.id }, { now, fetchStatus: async () => ({ success: true, status: "mailed" }) });
        assert.equal((await f.delivery.get()).data()?.state, "mailed");
        const parent = (await f.parent.get()).data()!;
        assert.equal(parent.dispatchStatus, condition === "held" ? "held" : "checking");
        const receipt = await weddingReceiptSummaryWithRefunds(f.parent.id, parent, "wedding", db);
        assert.equal(receipt?.mailingStatus, condition === "held" ? "Mailing on hold" : "Checking mailing status");
        if (condition !== "held") assert((await f.delivery.get()).data()?.[condition]);
      }
    });
    for (const name of ["financial_facts", "transactional_outbox", "weddingRefunds", "studioReissueQueue", "handwrytten_queue"]) {
      assert.equal((await db.collection(name).get()).size, 0, `${name}: status-only work must not create buyer or submission side effects`);
    }
    console.log(`Passed ${cases} A4 offline cases; no supplier submissions, financial facts, receipts or refunds created.`);
  } finally { Date.now = originalNow; }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
