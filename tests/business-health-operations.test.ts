import assert from "node:assert/strict";
import { test } from "node:test";
import type { Firestore } from "firebase-admin/firestore";
import { readBusinessOperations, OPERATION_CAPS } from "../lib/stats/business-health-operations";

const date = new Date("2026-12-08T17:00:00.000Z");
const now = date.getTime(), old = now - 45 * 86400000;
type Data = Record<string, any>;
const canary = "private-data-canary";
function fixture(rows: Data, fail?: string) {
  const reads: string[] = [], masks: string[][] = [];
  function doc(path:string) {
    return {ref:{path}, exists:!!rows[path], data:()=>rows[path]};
  }
  class Query {
    match = (_row: Data) => true;
    max = Infinity;
    cursor = "";
    fields: string[] = [];
    constructor(public path: string, public group = false) {}
    where(field:string,op:string,value:any) {
      const copy = new Query(this.path,this.group);
      copy.match = row=>this.match(row) && (op === "in" ? value.includes(row[field]) : op === "==" ? value === row[field] : row[field] > value);
      return copy;
    }
    select(...names:string[]) { this.fields = names; return this; }
    startAfter(d:ReturnType<typeof doc>) { this.cursor = d.ref.path; return this; }
    limit(n:number) { this.max = n; return this; }
  }
  let readOnly = false;
  const db = {
    collection: (path:string)=>new Query(path),
    collectionGroup: (path:string)=>new Query(path,true),
    doc: (path:string)=>path,
    runTransaction: async (fn:any, opts:any)=>{
      readOnly = opts.readOnly && opts.readTime.toMillis() === now;
      return fn({
        getAll: (...items:any[])=>{
          masks.push(items.pop().fieldMask);
          reads.push(...items);
          return items.map(doc);
        },
        get: async (q: Query) => {
          if (q.path === fail) throw Object.assign(new Error(canary), {code:9});
          if (!q.fields.length || q.max > 200) throw Error("unbounded query or projection");
          masks.push(q.fields);
          const paths = Object.keys(rows).sort().filter(p=>
            (q.group ? p.split("/").at(-2) === q.path : p.slice(0,p.lastIndexOf("/")) === q.path) &&
            p > q.cursor && q.match(rows[p])).slice(0,q.max);
          reads.push(...paths);
          return {docs:paths.map(doc),size:paths.length};
        }
      });
    }
  } as unknown as Firestore;
  return {reads,masks,readOnly:()=>readOnly, db, run:()=>readBusinessOperations(db,date,Date.now()+10000)};
}

test("all-age snapshot catches terminal-parent exceptions, reconciles refunds and filters outbox before paging", async()=>{
  const rows:Data = {
    "orders/a":{paymentMode:"live",status:"QUEUED_FOR_FULFILLMENT",fulfillmentStatus:"MULTI_SEND_COMPLETE",
      createdAt:old, multiSend:{kind:"parent",manifestComplete:true,recipients:[canary]},fulfillmentError:canary},
    "orders/a/deliveries/b":{state:"REJECTED",error:canary,updatedAt:old},
    "orders/a/deliveries/c":{state:"MAILED"},
    "orders/hidden":{paymentMode:"live",status:"MAILED",fulfillmentStatus:"MULTI_SEND_COMPLETE",createdAt:old},
    "orders/hidden/deliveries/r":{state:"REFUND_PENDING",updatedAt:old},
    "weddingBatches/w":{paymentMode:"live",status:"held",dispatchStatus:"complete",createdAt:old},
    "weddingBatches/w/deliveries/h":{state:"held",holdReason:"awaiting_release"},
    "weddingRefunds/j":{batchId:"w",householdId:"h",createdAt:old,status:"pending"},
    "transactional_outbox/z":{status:"dead_letter"},
    "system_incidents/a":{resolved:false,severity:"error",summary:canary,technicalDetails:canary},
    "system_incidents/b":{resolved:true,severity:"error"},
    "system_incidents/c":{resolved:false,severity:canary},
    "other/ignored/deliveries/a":{state:"REJECTED"},
    "orders/a/subtree/item/deliveries/d":{state:"REJECTED"}
  };
  for(let i=0;i<2050;i++) rows["transactional_outbox/completed"+i]={status:"completed"};
  const f=fixture(rows), result=await f.run(), o=result.operations_now;
  assert(f.readOnly());
  assert.deepEqual(o.obligations?.rejected,{parents:1,cards:1});
  assert.deepEqual(o.obligations?.refund_pending,{parents:2,cards:2});
  assert.equal(o.obligations?.active.parents,0);
  assert.equal(o.obligations?.authorized_hold.parents,0);
  assert.equal(o.oldest_actionable_age_seconds,45*86400);
  assert.deepEqual(o.refunds,{pending:1,reserved:0});
  assert.equal(o.outbox?.dead_letter,1);
  assert.equal(o.incidents?.error,1);
  assert.equal(o.incidents?.unknown,1);
  assert.equal(o.probe.status,"unknown");
  assert.equal(result.coverage.probe.reason,"missing_probe");
  assert.equal(result.coverage.obligations.status,"complete");
  assert(f.reads.includes("orders/hidden"));
  assert(!f.reads.some(p=>p.includes("completed")));
  assert(!f.masks.flat().some(p=>["multiSend","quote","fulfillmentError","error","summary","technicalDetails"].includes(p) || p.includes("recipients")));
  assert(!JSON.stringify(result).includes(canary));
});

test("controls, release, retry, test filtering, free sends, reconciliation, legacy manifests and stale leases",async()=>{
  const rows:Data={
    "orders/verification":{status:"PAYMENT_VERIFICATION_FAILED"},
    "orders/test":{status:"FAILED",paymentMode:"stripe_test"},
    "orders/review":{status:"PAYMENT_RECEIVED",fulfillmentStatus:"ADMIN_COMP_REVIEW_HOLD"},
    "orders/comp":{status:"FAILED",isComp:true,createdAt:old},
    "orders/address":{status:"AWAITING_RECIPIENT_ADDRESS"},
    "orders/scheduled":{status:"PAYMENT_RECEIVED",scheduledSendDate:"2026-12-09"},
    "orders/uncertain":{status:"DISPATCHING",dispatchStartedAt:old},
    "orders/queued":{status:"QUEUED_FOR_FULFILLMENT",fulfillmentStatus:"MULTI_SEND_READY",purchaseMeasurement:{itemCount:3},multiSend:{kind:"parent",manifestComplete:false}},
    "orders/queued/deliveries/a":{state:"ACCEPTED"},
    "orders/queued/deliveries/b":{state:"PENDING"},
    "weddingBatches/m":{status:"held",paymentMode:"live",quote:{count:3},dispatchStatus:"partial"},
    "weddingBatches/m/deliveries/h":{state:"retry",dueAt:now+5000},
    "weddingBatches/m/deliveries/b":{state:"retry",dueAt:old},
    "weddingBatches/m/deliveries/c":{state:"quarantined",updatedAt:old},
    "weddingBatches/legacy":{status:"held",quote:{count:1}},
    "weddingBatches/legacy/deliveries/d":{status:"held",holdReason:"awaiting_release"},
    "weddingBatches/draft":{status:"awaiting_payment",dueAt:old,capturedCents:0},
    "weddingBatches/done":{status:"held",dispatchStatus:"complete",quote:{count:4}},
    "weddingBatches/test":{status:"held",paymentMode:"stripe_test",quote:{count:3}},
    "weddingRefunds/test":{batchId:"test",householdId:"h",status:"pending"},
    "reliability_checks/synthetic":{checkedAt:now,succeededAt:now-1000,coverage:1,errorRate:0}
  };
  const out=(await fixture(rows).run()).operations_now;
  assert.equal(out.payment_verification_failed,1);
  assert.equal(out.refunds?.pending,0);
  assert.equal(out.probe.status,"healthy");
  const s=out.obligations!;
  assert.deepEqual(s.rejected,{parents:1,cards:1});
  assert.deepEqual(s.uncertain,{parents:2,cards:2});
  assert.deepEqual(s.authorized_hold,{parents:1,cards:1});
  assert.deepEqual(s.scheduled,{parents:2,cards:2});
  assert.deepEqual(s.missing_manifest,{parents:1,cards:1});
  assert.deepEqual(s.active,{parents:1,cards:1});
  assert.deepEqual(s.overdue,{parents:1,cards:1});
  assert.deepEqual(s.awaiting_address,{parents:1,cards:1});
  rows["operational_controls/wedding_dispatch"]={paused:true};
  rows["system_config/operational_controls"]={fulfillment:{paused:true}};
  const paused=(await fixture(rows).run()).operations_now;
  assert.equal(paused.obligations?.overdue.parents,0);
  assert.equal(paused.obligations?.authorized_hold.parents,4);
  assert.equal(paused.obligations?.authorized_hold.cards,5);
});

test("missing group index, cap, deadline and untrusted probes fail closed without discarding unaffected sources",async()=>{
  const rows:Data={"transactional_outbox/a":{status:"dead_letter"}};
  const failed=await fixture(rows,"deliveries").run();
  assert.equal(failed.coverage.deliveries.reason,"missing_index");
  assert.equal(failed.operations_now.obligations,null);
  assert.equal(failed.operations_now.outbox?.dead_letter,1);
  assert(!JSON.stringify(failed).includes(canary));
  for(const probe of [{checkedAt:now,succeededAt:old},{checkedAt:now,succeededAt:now+1},{checkedAt:now,succeededAt:now,errorRate:1},{checkedAt:now,succeededAt:now,coverage:0}]){
    const r=await fixture({"reliability_checks/synthetic":{coverage:1,errorRate:0,...probe}}).run();
    assert.equal(r.operations_now.probe.status,"unknown");
    assert.equal(r.coverage.probe.reason,"stale");
  }
  const f=fixture(rows);
  for(let i=1;i<OPERATION_CAPS.outbox;i++) rows["transactional_outbox/"+i]={status:"pending"};
  const exact=await f.run();
  assert.equal(exact.operations_now.outbox?.pending,OPERATION_CAPS.outbox-1);
  rows["transactional_outbox/overflow"]={status:"failed"};
  const overflow=await f.run();
  assert.equal(overflow.coverage.outbox.reason,"cap");
  assert.equal(overflow.operations_now.outbox,null);
  assert.equal(overflow.operations_now.obligations?.active.cards,0);
  const timeout=await readBusinessOperations(f.db,date,Date.now()-1);
  assert.equal(timeout.coverage.obligations.reason,"deadline");
  assert.equal(timeout.operations_now.outbox,null);
});

test("refund job counts remain independent while each delivery has one primary state",async()=>{
  const rows:Data={
    "weddingBatches/w":{status:"held",dispatchStatus:"partial",quote:{count:3},createdAt:old},
    "weddingBatches/w/deliveries/a":{state:"rejected",updatedAt:old},
    "weddingBatches/w/deliveries/b":{state:"pending",dueAt:now+10000},
    "weddingBatches/w/deliveries/c":{state:"mailed"},
    "weddingRefunds/1":{batchId:"w",householdId:"a",createdAt:old,status:"pending"},
    "weddingRefunds/2":{batchId:"w",householdId:"b",createdAt:old,status:"reserved"},
    "weddingRefunds/3":{batchId:"w",householdId:"c",createdAt:old,status:"pending"}
  };
  const report=await fixture(rows).run();
  assert.deepEqual(report.operations_now.refunds,{pending:2,reserved:1});
  assert.deepEqual(report.operations_now.obligations?.rejected,{parents:1,cards:1});
  assert.deepEqual(report.operations_now.obligations?.refund_pending,{parents:1,cards:2});
  assert.equal(report.operations_now.obligations?.scheduled.cards,0);
  assert.equal(report.operations_now.obligations?.missing_manifest.parents,0);
  const orphan=await fixture({"orders/orphan/deliveries/d":{state:"REJECTED"}}).run();
  assert.equal(orphan.operations_now.obligations,null);
  assert.equal(orphan.coverage.obligations.reason,"unlinked");
  assert(orphan.attention_codes.includes("operations_incomplete"));
});

test("timeout interrupts an outstanding source read",async()=>{
  const db={runTransaction:()=>new Promise(()=>{})} as unknown as Firestore;
  const result=await readBusinessOperations(db,date,Date.now()+10);
  assert.equal(result.coverage.deliveries.reason,"deadline");
  assert.equal(result.operations_now.obligations,null);
});

test("closed studio history cannot exhaust the open backlog cap", async () => {
  const rows:Data = {
    "weddingBatches/unstarted":{status:"held", completedCount:0, quote:{count:3}, createdAt:old},
    "weddingBatches/legacy":{status:"held", completedCount:1, quote:{count:1}, createdAt:old},
    "weddingBatches/legacy/deliveries/one":{status:"held",holdReason:"awaiting_release"},
    "weddingBatches/finished":{status:"held",dispatchStatus:"complete",completedCount:1},
    "weddingBatches/finished/deliveries/bad":{state:"rejected",updatedAt:old},
  };
  for (let i=0; i<OPERATION_CAPS.batches+10; i++) {
    rows["weddingBatches/history"+i] = {status:"held",dispatchStatus:"complete",completedCount:1,dueAt:old};
    rows["weddingBatches/draft"+i] = {status:"awaiting_payment",completedCount:0,dueAt:old};
  }
  const f = fixture(rows), r = await f.run();
  assert(!f.reads.some(path => /history|draft/.test(path)));
  assert.equal(r.coverage.batches.status,"complete");
  assert.equal(r.operations_now.obligations?.missing_manifest.cards,3);
  assert.equal(r.operations_now.obligations?.authorized_hold.cards,1);
  assert.equal(r.operations_now.obligations?.rejected.cards,1);
});

test("pricing waits defer personal manifests only until release and preserve studio exceptions", async () => {
  const order = {
    status: "QUEUED_FOR_FULFILLMENT", fulfillmentStatus: "MULTI_SEND_PRICING_HOLD",
    multiSend: {kind: "parent", manifestComplete: false}, createdAt: old,
    pricingHold: {until: now + 1, count: 11},
  };
  const f = fixture({
    "orders/pricing": order,
    "weddingBatches/pricing": {dispatchStatus: "pricing_hold", quote: {count: 2}, pricingHold: {until: now + 1000}},
    "weddingBatches/pricing/deliveries/a": {state: "pending"},
    "weddingBatches/pricing/deliveries/b": {state: "pending"},
  });
  const result = await f.run();
  assert.ok(f.masks.flat().includes("pricingHold.until"));
  assert.ok(f.masks.flat().includes("pricingHold.count"));
  assert.deepEqual(result.operations_now.obligations?.scheduled, {parents: 2, cards: 13});
  assert.equal(result.operations_now.oldest_actionable_age_seconds, null);
  assert.equal(result.operations_now.obligations?.missing_manifest.parents, 0);
  assert.equal(result.coverage.obligations.status, "complete");
  const late = await fixture({
    "orders/pricing": {...order, pricingHold: {until: now - 60000}, purchaseMeasurement: {itemCount: 11}},
  }).run();
  assert.deepEqual(late.operations_now.obligations?.missing_manifest, {parents: 1, cards: 11});
  assert.equal(late.operations_now.oldest_actionable_age_seconds, 60);
  const broken = await fixture({
    "orders/pricing": order, "orders/pricing/deliveries/x": {state:"REJECTED", updatedAt:old},
  }).run();
  assert.equal(broken.operations_now.obligations?.rejected.cards, 1);
  assert.equal(broken.operations_now.obligations?.missing_manifest.cards, 10);
});

test("paid founder studios remain physical obligations, including jobs with only a parent reference", async () => {
  const paid = {status:"held", founderTest:true, paymentMode:"live", capturedCents:2700, settledAt:old,
    dispatchStatus:"checking", quote:{count:3}};
  const data:Data = {
    "orders/ordinary":{status:"FAILED",founderTest:true},
    "weddingBatches/live":paid,
    "weddingBatches/live/deliveries/a":{state:"accepted"},
    "weddingBatches/live/deliveries/b":{state:"quarantined",updatedAt:old},
    "weddingBatches/live/deliveries/c":{status:"quarantined",updatedAt:old},
    "weddingRefunds/r":{batchId:"live",householdId:"a",status:"pending",createdAt:old},
  };
  for (const [i,change] of [{paymentMode:"stripe_test"},{paymentMode:"local_mock"},{dispatchStatus:"staging_review"},
    {isTest:true},{settledAt:0},{capturedCents:0},{isInternationalPreview:true}].entries()) {
    data["weddingBatches/x"+i]={...paid,...change};
    data["weddingBatches/x"+i+"/deliveries/b"]={state:"quarantined"};
    data["weddingRefunds/x"+i]={status:"pending",batchId:"x"+i,householdId:"b"};
  }
  const result = await fixture(data).run();
  const o = result.operations_now;
  assert.deepEqual(o.obligations?.uncertain,{parents:1,cards:2});
  assert.deepEqual(o.obligations?.rejected,{parents:0,cards:0});
  assert.deepEqual(o.refunds,{reserved:0,pending:1});
  assert.equal(o.oldest_actionable_age_seconds,45*86400);
  assert.equal(result.coverage.obligations.status,"complete");
});

test("accepted and mailed studio cards with conflicts remain uncertain once per envelope", async()=>{
  const f = fixture({
    "weddingBatches/review":{status:"held",paymentMode:"live",dispatchStatus:"checking",settledAt:old,
      founderTest:true,capturedCents:2700,quote:{count:3}},
    "weddingBatches/review/deliveries/a":{state:"accepted",updatedAt:old},
    "weddingBatches/review/deliveries/b":{state:"accepted",refundConflict:true,updatedAt:old},
    "weddingBatches/review/deliveries/c":{state:"mailed",lateAcceptedOrderId:canary,updatedAt:old},
  });
  const out = await f.run();
  assert.deepEqual(out.operations_now.obligations?.uncertain,{parents:1,cards:2});
  assert.equal(out.coverage.obligations.status,"complete");
  assert(f.masks.flat().includes("refundConflict") && f.masks.flat().includes("lateAcceptedOrderId"));
  assert(!JSON.stringify(out).includes(canary));
});
