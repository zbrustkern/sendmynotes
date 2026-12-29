import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

async function main() {
  Object.assign(process.env, { NODE_ENV: "test", HANDWRYTTEN_API_KEY: "synthetic-status-key" });
  process.env.SMN_TEST_DATA_DIR ||= mkdtempSync(join(tmpdir(), "wedding-polling-"));
  delete process.env.FIREBASE_PROJECT_ID;
  const { fetchHandwryttenOrderStatus } = await import("../lib/handwrytten");
  const { firestoreDb: db, isFirestoreMock } = await import("../lib/firebase-admin");
  assert(isFirestoreMock);
  const { syncWeddingDeliveryStatuses: sync } = await import("../lib/wedding/dispatch");
  const { STATUS_QUEUE, STATUS_CONTROL, statusQueueRef, markAcceptedStatusDue, statusReadHealth,
    discoverStatusWork } = await import("../lib/wedding/status-queue");
  let clock = 1_800_000_000_000;
  const now = () => clock;
  const clear = async () => {
    for (const col of [db.collectionGroup("deliveries"), db.collection("weddingBatches"),
      db.collection(STATUS_QUEUE), db.collection(STATUS_CONTROL), db.collection("orders")]) {
      for (const doc of (await col.get()).docs) await doc.ref.delete();
    }
  };
  const seed = async (batchId: string, householdId = "H001", marker = true, state = "accepted") => {
    const parent = db.collection("weddingBatches").doc(batchId);
    await parent.set({ projectId: batchId, dispatchStatus: "complete" });
    const delivery = parent.collection("deliveries").doc(householdId);
    const supplierOrderId = `hw_${batchId}_${householdId}`;
    await delivery.set({ householdId, state, status: state, stateVersion: 2, fence: 1,
      dispatchAttemptId: "attempt_1", supplierOrderId });
    await db.collection("weddingProjects").doc(batchId).collection("households").doc(householdId).set({
      paidBatchId: batchId, handwryttenOrderId: supplierOrderId, dispatchStatus: state });
    if (marker) await db.runTransaction(async tx => {
      markAcceptedStatusDue(tx, db, batchId, batchId, householdId, supplierOrderId, clock);
    });
    return { parent, delivery, supplierOrderId, queue: statusQueueRef(db, batchId, householdId) };
  };
  let cases = 0;
  const check = async (name: string, run: () => Promise<void>) => {
    await clear(); await run(); cases++; console.log(`PASS ${name}`);
  };
  await check("A2 deadlines abort headers and body, including signal-ignoring adapters", async () => {
    const realSet = globalThis.setTimeout, realClear = globalThis.clearTimeout;
    const timers = new Map<number, () => void>();
    let duration = 0, id = 0;
    globalThis.setTimeout = ((fn: () => void, ms: number) => { duration = ms; timers.set(++id, fn); return id; }) as any;
    globalThis.clearTimeout = ((key: number) => { timers.delete(key); }) as any;
    try {
      for (const hang of ["headers", "body"]) {
        let signal: AbortSignal | undefined;
        const pending = fetchHandwryttenOrderStatus("fixture", (async (_url, init) => {
          assert.equal(init?.method, "GET"); signal = init?.signal as AbortSignal;
          if (hang === "headers") return new Promise(() => {});
          return { ok: true, json: () => new Promise(() => {}) } as Response;
        }) as typeof fetch, { timeoutMs: 8_000 });
        await Promise.resolve(); await Promise.resolve();
        assert.equal(duration, 5_000);
        assert.equal(signal?.aborted, false);
        [...timers.values()].forEach(fn => fn());
        assert.equal((await pending).success, false);
        assert.equal(signal?.aborted, true);
        assert.equal(timers.size, 0);
      }
    } finally { globalThis.setTimeout = realSet; globalThis.clearTimeout = realClear; }
    let calls = 0;
    const fetcher = (async () => { calls++; return Response.json({ order: { status: "mailed" } }); }) as typeof fetch;
    assert.equal((await fetchHandwryttenOrderStatus("fixture", fetcher, { timeoutMs: 0 })).success, false);
    assert.equal(calls, 0);
  });
  await check("A2 malformed, 429, 5xx and missing credentials are sanitized failed reads", async () => {
    for (const response of [new Response("SECRET", { status: 429 }), new Response("SECRET", { status: 503 }),
      new Response("invalid SECRET json"), Response.json({ status: "ok" }), Response.json({}),
      Response.json({ status: "error", message: "SECRET" }), Response.json({ data: { status: 9 } })]) {
      const result = await fetchHandwryttenOrderStatus("fixture", async () => response);
      assert.equal(result.success, false); assert(!JSON.stringify(result).includes("SECRET"));
    }
    delete process.env.HANDWRYTTEN_API_KEY;
    assert.equal((await fetchHandwryttenOrderStatus("fixture", async () => { throw Error("must not call"); })).success, false);
    process.env.HANDWRYTTEN_API_KEY = "synthetic-status-key";
    const good = await fetchHandwryttenOrderStatus("fixture", async () => Response.json({
      order: { status: "mailed", completed_at: "not-mailing-evidence", tracking_number: "TEST" },
    }));
    assert.equal(good.status, "mailed"); assert.equal(good.dateSent, undefined); assert.equal(good.trackingNumber, "TEST");
  });
  await check("A2 20-second budget clamps final read and stops new requests", async () => {
    for (let i = 0; i < 10; i++) await seed(`budget_${i}`);
    const allowances: number[] = []; const started = clock;
    const result = await sync({}, { now, fetchStatus: async (_id, _fetch, options) => {
      allowances.push(options!.timeoutMs!);
      clock += allowances.length === 1 ? 3_000 : options!.timeoutMs!;
      return { success: false, error: "fixture" };
    } });
    assert.deepEqual(allowances, [5_000, 5_000, 5_000, 5_000, 2_000]);
    assert.equal(clock - started, 20_000); assert.equal(result.budgetExhausted, true);
    assert.equal(result.checked, 5); assert.equal(result.errors, 5);
    for (const doc of (await db.collectionGroup("deliveries").get()).docs) assert.equal(doc.data().state, "accepted");
  });
  await check("A2 attempts, successful reads, bounded backoff and computed stale age stay separate", async () => {
    const { delivery, queue } = await seed("backoff");
    const deps = { now, fetchStatus: async () => ({ success: false, error: "SECRET" }) };
    await sync({}, deps);
    let d = (await delivery.get()).data()!;
    assert.equal(d.lastStatusAttemptAt, clock); assert.equal(d.lastStatusSuccessAt, undefined);
    assert.equal(d.statusReadState, "stale"); assert.equal(d.state, "accepted");
    assert.equal(statusReadHealth(d, clock).stale, true);
    assert.equal((await sync({}, deps)).checked, 0);
    for (let i = 0; i < 9; i++) {
      clock = Number((await queue.get()).data()!.nextCheckAt);
      await sync({}, deps); d = (await delivery.get()).data()!;
      assert(d.statusNextCheckAt > clock && d.statusNextCheckAt <= clock + 3_600_000);
    }
    clock = Number((await queue.get()).data()!.nextCheckAt);
    await sync({}, { now, fetchStatus: async () => ({ success: true, status: "processing" }) });
    d = (await delivery.get()).data()!;
    assert.equal(d.statusReadFailures, 0); assert.equal(d.lastStatusSuccessAt, clock);
    assert.equal(statusReadHealth(d, clock).stale, false);
    assert.equal(statusReadHealth(d, clock + 3_600_000).stale, true);
    assert(!JSON.stringify(d).includes("SECRET"));
  });
  await check("A3 stable timestamp ties and overlapping scans claim each order once", async () => {
    for (let i = 0; i < 16; i++) await seed(`ties_${i}`);
    let release!: () => void; const blocked = new Promise<void>(resolve => { release = resolve; });
    let entered!: () => void; const started = new Promise<void>(resolve => { entered = resolve; });
    const calls: string[] = [];
    const first = sync({ limit: 1 }, { now, fetchStatus: async id => {
      calls.push(id); entered(); await blocked; return { success: true, status: "mailed" };
    } });
    await started;
    await sync({ limit: 30 }, { now, fetchStatus: async id => { calls.push(id); return { success: true, status: "mailed" }; } });
    release(); await first;
    assert.equal(calls.length, 16); assert.equal(new Set(calls).size, 16);
    assert.equal((await db.collection(STATUS_QUEUE).get()).size, 0);
  });
  await check("A3 fifteen failing reads yield the next pass to the healthy sixteenth", async () => {
    for (let i = 0; i < 15; i++) {
      const f = await seed(`fail_${i}`); await f.queue.update({ nextCheckAt: clock - 1_000 });
    }
    await seed("healthy_sixteenth");
    const deps = { now, fetchStatus: async (id: string) => id.includes("healthy")
      ? { success: true, status: "mailed" } : { success: false } };
    const first = await sync({}, deps); assert.equal(first.checked, 15); assert.equal(first.errors, 15);
    const second = await sync({}, deps); assert.equal(second.checked, 1); assert.equal(second.mailed, 1);
  });
  await check("A3 candidate snapshots cannot claim a replacement acceptance", async () => {
    const f = await seed("replacement");
    await discoverStatusWork(db, now, clock + 20_000);
    const transaction = db.runTransaction.bind(db);
    let attempts = 0;
    (db as any).runTransaction = async (fn: any) => {
      // First call observes the completed discovery checkpoint. Replace the
      // acceptance after candidate selection, immediately before its claim.
      if (++attempts === 2) await transaction(async tx => {
        tx.update(f.delivery, { supplierOrderId: "replacement_supplier", stateVersion: 3 });
        tx.update(db.collection("weddingProjects").doc("replacement").collection("households").doc("H001"),
          { handwryttenOrderId: "replacement_supplier" });
        markAcceptedStatusDue(tx, db, "replacement", "replacement", "H001", "replacement_supplier", clock);
      });
      return transaction(fn);
    };
    try {
      assert.equal((await sync({}, { now, fetchStatus: async () => { throw Error("stale candidate must not start"); } })).checked, 0);
    } finally { (db as any).runTransaction = transaction; }
    assert.equal((await sync({}, { now, fetchStatus: async id => {
      assert.equal(id, "replacement_supplier"); return { success: true, status: "mailed" };
    } })).mailed, 1);
  });
  await check("A3 restartable child cursor, missing work and residual recovered acceptance", async () => {
    for (let i = 0; i < 70; i++) await seed("large", `H${String(i).padStart(3, "0")}`, false);
    await discoverStatusWork(db, now, clock + 20_000);
    const checkpoint = (await db.collection(STATUS_CONTROL).doc("discovery").get()).data()!;
    assert.equal(checkpoint.resumeBatch, true); assert.equal(checkpoint.childCursor, "H063");
    assert.equal((await db.collection(STATUS_QUEUE).get()).size, 64);
    // Replay after process restart uses persisted cursors and does not reset a lease.
    const first = statusQueueRef(db, "large", "H000");
    await first.update({ nextCheckAt: clock + 10_000, leaseUntil: clock + 10_000, claim: "existing" });
    await discoverStatusWork(db, now, clock + 20_000);
    assert.equal((await db.collection(STATUS_QUEUE).get()).size, 70);
    assert.equal((await first.get()).data()?.claim, "existing");
    assert((await db.collection(STATUS_CONTROL).doc("discovery").get()).data()?.lastCompletedAt);
    await seed("recovered", "H001", false);
    await statusQueueRef(db, "large", "H069").delete();
    clock += 3_600_001;
    await discoverStatusWork(db, now, clock + 20_000);
    await discoverStatusWork(db, now, clock + 20_000);
    assert.equal((await db.collection(STATUS_QUEUE).get()).size, 71);
  });
  await check("A3 historical parents leave due work and discovery rotates with visible incomplete coverage", async () => {
    for (let i = 0; i < 45; i++) await seed(`history_${String(i).padStart(2, "0")}`, "H001", false, "mailed");
    const recovered = await seed("z_recovered", "H001", false);
    const deps = { now, fetchStatus: async () => ({ success: true, status: "mailed" }) };
    const first = await sync({}, deps); assert.equal(first.checked, 0); assert.equal(first.coverage.degraded, true);
    const second = await sync({}, deps); assert.equal(second.checked, 1); assert.equal(second.coverage.degraded, false);
    assert.equal((await recovered.delivery.get()).data()?.state, "mailed");
    assert.equal((await db.collection(STATUS_QUEUE).get()).size, 0);
    assert.equal((await sync({}, deps)).checked, 0);
  });
  await check("A3 missing due index fails visibly; targeted Admin lookup remains usable", async () => {
    const fixture = await seed("index");
    const collection = db.collection.bind(db);
    (db as any).collection = (path: string) => {
      const col = collection(path);
      if (path !== STATUS_QUEUE) return col;
      return new Proxy(col, { get(target, prop) {
        if (prop === "where") return (field: string, ...args: any[]) => {
          if (field === "nextCheckAt") throw Error("FAILED_PRECONDITION synthetic missing index");
          return (target.where as any)(field, ...args);
        };
        const value = (target as any)[prop]; return typeof value === "function" ? value.bind(target) : value;
      } });
    };
    try {
      await assert.rejects(sync({}, { now }), /coverage is unknown/);
      assert.equal((await db.collection(STATUS_CONTROL).doc("polling").get()).data()?.coverage.degraded, true);
      assert.equal((await sync({ batchId: fixture.parent.id }, { now,
        fetchStatus: async () => ({ success: true, status: "mailed" }) })).mailed, 1);
      assert.equal((await db.collection(STATUS_CONTROL).doc("polling").get()).data()?.coverage.degraded, true,
        "Targeted fallback must not clear the routine index fault");
    } finally { (db as any).collection = collection; }
    const indexes = JSON.parse(readFileSync("firestore.indexes.json", "utf8"));
    assert(!indexes.fieldOverrides.some((i: any) => i.collectionGroup === STATUS_QUEUE), "automatic single-field index must not be exempted");
  });
  await check("A3 interrupted discovery reports degraded coverage and replays uncheckpointed rows", async () => {
    await seed("restart", "H001", false);
    const transaction = db.runTransaction.bind(db);
    let calls = 0;
    (db as any).runTransaction = (fn: any) => {
      if (++calls === 3) return Promise.reject(Error("fixture checkpoint interruption"));
      return transaction(fn);
    };
    try { await assert.rejects(sync({}, { now }), /coverage is unknown/); }
    finally { (db as any).runTransaction = transaction; }
    assert((await db.collection(STATUS_CONTROL).doc("discovery").get()).data()?.error);
    const result = await sync({}, { now, fetchStatus: async () => ({ success: true, status: "mailed" }) });
    assert.equal(result.mailed, 1); assert.equal(result.coverage.degraded, false);
  });
  for (const name of ["financial_facts", "transactional_outbox", "weddingRefunds", "studioReissueQueue", "handwrytten_queue"]) {
    assert.equal((await db.collection(name).get()).size, 0, `${name}: status-only work must not create buyer or submission side effects`);
  }
  console.log(`Passed ${cases} A2/A3 offline status cases; supplier writes, captures, receipts and refunds: 0.`);
}
main().catch(error => { console.error(error); process.exitCode = 1; });
