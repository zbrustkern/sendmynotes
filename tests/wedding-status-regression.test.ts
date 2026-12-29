import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

async function main() {
  Object.assign(process.env, { NODE_ENV: "test" });
  process.env.SMN_TEST_DATA_DIR ||= mkdtempSync(join(tmpdir(), "wedding-status-"));
  delete process.env.FIREBASE_PROJECT_ID;
  process.env.HANDWRYTTEN_WEBHOOK_SECRET = "synthetic-secret";
  const { firestoreDb: db, isFirestoreMock } = await import("../lib/firebase-admin");
  assert(isFirestoreMock);
  const { syncWeddingDeliveryStatuses } = await import("../lib/wedding/dispatch");
  const { POST } = await import("../app/api/webhooks/handwrytten/route");
  const { NextRequest } = await import("next/server");
  const seed = async (id: string, state = "accepted") => {
    const ref = db.collection("weddingBatches").doc(id);
    await ref.set({ projectId: id, dispatchStatus: "complete" });
    await ref.collection("deliveries").doc("H001").set({ householdId: "H001", state, status: state,
      stateVersion: 1, supplierOrderId: `hw_${id}` });
    await db.collection("weddingProjects").doc(id).collection("households").doc("H001").set({
      paidBatchId: id, handwryttenOrderId: `hw_${id}`, dispatchStatus: state });
    return ref;
  };
  const clear = async () => {
    for (const col of [db.collectionGroup("deliveries"), db.collection("weddingBatches"),
      db.collection("studioStatusQueue"), db.collection("studioStatusControl"), db.collection("orders")]) {
      for (const doc of (await col.get()).docs) await doc.ref.delete();
    }
  };
  const event = async (id: string) => {
    const response = await POST(new NextRequest("http://localhost/api/webhooks/handwrytten", {
      method: "POST", headers: { "content-type": "application/json", "x-webhook-token": "synthetic-secret" },
      body: JSON.stringify({ order_id: id, status: "mailed" }),
    }));
    assert.equal(response.status, 200);
    return response.json();
  };
  const failures: string[] = [];
  const check = async (name: string, run: () => Promise<void>) => {
    await clear();
    try { await run(); console.log(`PASS ${name}`); }
    catch (error) { failures.push(name); console.error(`FAIL ${name}:`, String(error)); }
  };
  await check("A1 legacy single and personal multi-send positive controls", async () => {
    await db.collection("orders").doc("single").set({ id: "single", handwryttenOrderId: "hw_single",
      status: "PROCESSING_HANDWRYTTEN", createdAt: Date.now() });
    assert.equal((await event("hw_single")).status, "MAILED");
    const parent = db.collection("orders").doc("personal_multi");
    await parent.set({ id: parent.id });
    await parent.collection("deliveries").doc("R001").set({ parentOrderId: parent.id,
      recipientId: "R001", supplierOrderId: "hw_multi", state: "ACCEPTED" });
    assert.equal((await event("hw_multi")).status, "MAILED");
  });
  await check("A1 unique studio webhook is routed without parent warning", async () => {
    await seed("studio");
    assert.equal((await event("hw_studio")).warning, undefined);
  });
  await check("A1 accepted sixteenth parent progresses behind mailed history", async () => {
    for (let i = 0; i < 21; i++) await seed(`a_${String(i).padStart(2, "0")}`, "mailed");
    const ref = await seed("z_healthy");
    let calls = 0;
    for (let i = 0; i < 3; i++) await syncWeddingDeliveryStatuses({}, {
      fetchStatus: async () => { calls++; return { success: true, status: "mailed" }; },
    });
    assert.equal(calls, 1);
    assert.equal((await ref.collection("deliveries").doc("H001").get()).data()?.state, "mailed");
  });
  await check("A1 fifteen failures cannot monopolize later polling passes", async () => {
    for (let i = 0; i < 15; i++) await seed(`a_fail_${String(i).padStart(2, "0")}`);
    const ref = await seed("z_healthy");
    const calls: string[] = [];
    for (let i = 0; i < 3; i++) await syncWeddingDeliveryStatuses({}, {
      fetchStatus: async id => { calls.push(id); return id.includes("healthy")
        ? { success: true, status: "mailed" } : { success: false, error: "synthetic failure" }; },
    });
    assert(calls.includes("hw_z_healthy"), `healthy omitted from ${calls.length} attempts`);
    assert.equal((await ref.collection("deliveries").doc("H001").get()).data()?.state, "mailed");
  });
  assert.deepEqual(failures, []);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
