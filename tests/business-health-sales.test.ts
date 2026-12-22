import assert from "node:assert/strict";
import { test } from "node:test";
import type { Firestore } from "firebase-admin/firestore";
import { parseRange, socialReport } from "../lib/stats/social-report";
import { businessPeriod, type SalesParent, type SalesFact, type SalesInputs, type Allocation } from "../lib/stats/business-health-report";
import { readBusinessPeriod } from "../lib/stats/business-health-source";
import { resolveFamilyDecision } from "../lib/stats/family-policy";

const date = "2026-12-07";
const range = parseRange(new URLSearchParams({ since: date, until: date }))!;
const t = range.start + 10_000;
const asOf = new Date("2026-12-09T00:00:00Z");
const one: SalesParent = { id: "single42", kind: "order", createdAt: t, amountInCents: 900, stripePaymentId: "pi_one",
  attribution: { utmMedium:"organic_social", utmSource:"instagram", utmCampaign:"canary-private-name" } };
const batch: SalesParent = { id:"wb_b", kind:"batch", founderTest:false, sampleBatch:false, createdAt:t, quote:{ count:3,totalCents:2700 },
  capturedCents:2700, studioProfile:"corporate", paymentIntentId:"pi_group" };
function capture(parent: SalesParent): SalesFact {
  const pi = (parent.stripePaymentId ?? parent.paymentIntentId)!;
  return { factType:"capture", provider:"stripe", providerObjectId: pi, docId:"fact_cap_"+pi,
    orderId:parent.kind==="order"?parent.id:"", operationId:parent.id, commercialKind:"paid_customer",
    amountCents:(parent.amountInCents??parent.capturedCents)!,currency:"usd",livemode:true,occurredAt:t };
}
const a = capture(one), b = capture(batch);
function refund(f:SalesFact, id:string, amountCents=900): SalesFact {
  return { ...f, factType:"refund", docId:"fact_ref_"+id, providerObjectId:id, paymentIntentId:f.providerObjectId,
    providerRelationshipStatus:"linked",amountCents,providerRefundStatus:"succeeded",occurredAt:range.end+100 };
}
const dispute = { ...refund(a,"dp_one",200), factType:"dispute" };
const map = (...rows:SalesParent[]) => new Map(rows.map(p=>[p.id,p]));
const input = (overrides:Partial<SalesInputs>={}):SalesInputs => ({
  parents:map(one),captures:[a],changes:[],costs:[],checkoutStarts:null,paymentFailures:0,checkoutFailure:"pre_cutover",...overrides,
});
const run = (opts:Partial<SalesInputs>={}) => businessPeriod(range, asOf, input(opts));

test("late adjustments restate original verified parent purchases and both mixes", () => {
  const changes = [refund(b,"re_1"),refund(b,"re_1")];
  const data = {parents:map(one,batch),captures:[a,b],changes};
  const {period:p} = run(data);
  assert.deepEqual([p.captured_orders,p.paid_orders,p.cards_purchased,p.gross_cents,p.refunded_orders,p.refund_cents,p.net_sales_cents,p.gross_aov_cents],
    [2,2,4,3600,1,900,2700,1800]);
  assert.equal(p.by_product.find(x=>x.product==="group")!.cards_purchased,3);
  assert.equal(p.by_purchase_channel.find(x=>x.purchase_channel==="social_referral")!.paid_orders,1);
  assert(!JSON.stringify(p).includes("canary"));
  changes.push(refund(b,"re_2"),refund(b,"re_3"),dispute);
  const late = run(data).period;
  assert.deepEqual([late.paid_orders,late.refund_cents,late.refunded_orders,late.dispute_cents,late.net_sales_cents,late.cards_purchased],[1,2700,1,200,700,4]);
  for (const mix of [late.by_product,late.by_purchase_channel]) {
    for (const k of ["captured_orders","paid_orders","gross_cents","cards_purchased","net_sales_cents","dispute_cents","refund_cents","refunded_orders"] as const) {
      assert.equal(mix.reduce((sum,r)=>sum+(r[k]??0),0),late[k]);
    }
  }
  const marked = run({...data,parents:map(one,{...batch,family:true})}).period;
  assert.deepEqual([marked.gross_cents,marked.excluded_friends_family_orders,marked.refund_cents,marked.net_sales_cents],[900,1,0,700]);
  const undo = resolveFamilyDecision({kind:"batch",id:batch.id,environment:"staging",revision:1,marked:false,decidedAt:t},
    {revision:1,orderId:batch.id,classification:"friends_family",decidedAt:new Date(t).toISOString()});
  assert.equal(undo,false);
  assert.deepEqual(run({...data,parents:map(one,{...batch,family:undo})}).period,late);
});

test("dispute exposure is released only for a matching reviewed resolution", () => {
  const full = {...dispute,amountCents:900};
  const raw = run({changes:[full]});
  assert.deepEqual([raw.period.paid_orders,raw.period.net_sales_cents,raw.period.dispute_cents],[0,0,900]);
  assert(raw.attention_codes.includes("dispute_exposure"));
  const resolution = {disputeId:"dp_one",outcome:"won" as const,resolvedAt:range.end+200,netLossCents:0};
  const reviewed:SalesParent = {...one,reviewedDispute:true,review:{revision:1,orderId:one.id,paymentIntentId:a.providerObjectId,
    classification:"independent_customer",decidedAt:asOf.toISOString(),repeatBuyer:{disputeResolutions:[resolution,resolution]}}};
  const won = run({parents:map(reviewed),changes:[full,full]}).period;
  assert.deepEqual([won.net_sales_cents,won.dispute_cents],[900,0]);
  assert.equal(run({changes:[full,refund(a,"overlap")]}).period.unresolved_orders,1);
  for (const [owner, changes] of [
    [one,[full]], [reviewed,[full,full]], [one,[dispute]], [one,[dispute,refund(a,"mixed",700)]],
    [one,[full,refund(a,"overlap")]],
  ] as const) {
    const period = run({parents:map(owner),changes:[...changes]}).period;
    const row = socialReport(range, {cutovers:{orders:range.start}, parents:[owner], landings:[],
      facts:[a,...changes],asOf:asOf.getTime()}).rows[0];
    assert.equal(Reflect.get(row,"paid_orders"),period.paid_orders);
    assert.equal(Reflect.get(row,"unresolved_orders"),period.unresolved_orders);
    assert.equal(Reflect.get(row,"revenue_usd")*100,period.net_sales_cents);
  }
});

test("one malformed or unmatched capture never suppresses verified sales", () => {
  for (const bad of [{...b,docId:"malformed"}, {...b,operationId:"wb_missing"}, {...b,providerObjectId:{} as string}, {...b,livemode:undefined as unknown as boolean}]) {
    const r=run({parents:map(one,batch),captures:[a,bad]});
    assert.deepEqual([r.period.gross_cents,r.period.paid_orders,r.period.unresolved_orders,r.coverage.sales.status],[900,1,1,"partial"]);
    assert.deepEqual(r.attention_codes,["unresolved_orders"]);
  }
  const none=run({captures:[{...a,docId:"bad"},{...a,providerObjectId:"pi_extra"}]});
  assert.deepEqual([none.period.unresolved_orders,none.period.gross_cents,none.period.gross_aov_cents],[1,0,null]);
  assert.equal(run({changes:[refund(a,"same"),refund(a,"same",100)]}).period.unresolved_orders,1);
  assert.equal(run({changes:[{...refund(a,"pending"),providerRefundStatus:"pending"}]}).period.net_sales_cents,900);
});

test("only completed free ordinary and studio parents count. Test classification wins", () => {
  const comp = {...one, id:"promo", completedAt:t, amountInCents:0,paymentMethod:"PROMO_CODE"};
  const free = {...batch,id:"wb_free",capturedCents:0,quote:{count:2,totalCents:0},settledAt:t,status:"held"};
  const p = run({parents:map(comp,free,{...free,id:"wb_sample",sampleBatch:true},
    {...free,id:"wb_draft",status:"awaiting_payment",settledAt:undefined},
    {...comp,id:"founder",isFounderTest:true},{...one,origin:"ADMIN_COMP"}),captures:[a]}).period;
  assert.deepEqual([p.excluded_free_orders,p.excluded_test_orders,p.excluded_other_orders,p.unresolved_orders,p.captured_orders],[2,2,1,0,0]);
});

test("manifest verification preserves money and only sums verified cards", () => {
  const multi = {...one,multiSend:{version:1,kind:"parent",manifestComplete:true},purchaseMeasurement:{itemCount:3},deliveryCount:3};
  assert.equal(run({parents:map(multi)}).period.cards_purchased,3);
  for (const p of [{...multi,purchaseMeasurement:undefined},{...multi,deliveryCount:2}]) {
    const result = run({parents:map(p)});
    assert.deepEqual([result.period.gross_cents,result.period.cards_purchased,result.coverage.cards_purchased.status],[900,null,"partial"]);
    assert.equal(run({parents:map(p,batch),captures:[a,b]}).period.cards_purchased,3);
  }
  for (const [studioProfile,project,expected] of [[undefined,{},"wedding"],[undefined,undefined,"unknown"],["kids",undefined,"kids"]] as const) {
    assert.equal(run({parents:map({...batch,studioProfile,project}),captures:[b]}).period.by_product.find(x=>x.product===expected)!.paid_orders,1);
  }
});

test("actual costs deduplicate by invoice and never infer missing fees", () => {
  const c:Allocation = {orderId:one.id,invoiceId:"invoice",isEstimate:false,currency:"USD",totalSupplierCostCents:488,allocatedAt:t,importedAt:t};
  const captures=[{...a,stripeFeeCents:56}];
  const p=run({captures,costs:[c,c]}).period;
  assert.deepEqual([p.contribution_cents,p.contribution_margin_bps],[356,3956]);
  assert.equal(run({costs:[c]}).period.contribution_cents,null);
  assert.equal(run({captures,costs:[{...c,isEstimate:true}]}).period.supplier_cost_cents,null);
  for(const duplicate of [{...c,invoiceId:"second"},{...c,totalSupplierCostCents:100}]) {
    const r=run({captures,costs:[c,duplicate]});
    assert.equal(r.period.contribution_cents,null);
    assert.equal(r.coverage.supplier_cost_cents.reason,"duplicate_cost");
  }
});

test("ambiguous and consent-restricted attribution stays unknown", () => {
  for (const [utmSource,utmMedium,utmCampaign,expected] of [
    ["google","cpc","test","paid"],["google","organic","test","organic_search"],["newsletter","email","test","email_other"],
    ["direct","none","(direct/organic)","direct_observed"],["direct","none","other","unknown"],
  ] as const) {
    const customer={...one,attribution:{utmSource,utmMedium,utmCampaign}};
    for(const gpc of [true,false]) {
      const report=run({parents:map({...customer,attribution:{...customer.attribution,gpc}})});
      assert.equal(report.period.by_purchase_channel.find(r=>r.purchase_channel===(gpc?"unknown":expected))!.captured_orders,1);
    }
  }
});

// Query double records the requests and applies the actual Firestore filter and cap semantics.
function memoryDB(count = 31, overflow = false) {
  type Row = Record<string, unknown>;
  const rows: Record<string,Record<string,Row>> = {
    financial_facts:{},orders:{},weddingBatches:{},weddingProjects:{legacy:{}},supplier_cost_allocations:{},
    system_config:{social_reporting:{checkout_starts:range.start}},
    telemetry_events_v2:{failed:{event_name:"payment_failed",source:"browser",classification:{role:"customer"},consent_state:"granted",received_at:t}},
  };
  for(let i=0;i<count;i++) {
    const id="id_"+i;
    const order:SalesParent={...one,id,createdAt:t-86400000,stripePaymentId:"pi_"+id,checkoutStartedAt:t,checkoutLineageId:"same",
      ...(i===0?{multiSend:{version:1,kind:"parent",manifestComplete:true},purchaseMeasurement:{itemCount:3}}:{})};
    rows.orders[id]={...order,customerEmail:"canary-email"};
    const cap=capture(order);
    rows.financial_facts[cap.docId]={...cap};
  }
  rows.weddingBatches[batch.id]={...batch,studioProfile:undefined,projectId:"legacy"};
  rows.financial_facts[b.docId]={...b};
  rows.financial_facts.late={...refund(b,"re_group")};
  const masks:string[][]=[];
  const joins:Record<string,number[]>={};
  function document(path:string,id:string,data?:Row) {
    return {id,exists:!!data,data:()=>data,ref:{path:path+"/"+id}};
  }
  function collection(path:string) {
    const filters:Array<(row:Row)=>boolean>=[];
    let limit=Infinity;
    const query={
      where(field:string,op:string,v:number|string|string[]) {
        if(Array.isArray(v)) (joins[path]??=[]).push(v.length);
        filters.push(row=>{
          const n=row[field] as number;
          if(op==="in") return (v as string[]).includes(row[field] as string);
          if(op==="==") return row[field]===v;
          return op==="<"?n<(v as number):n>=(v as number);
        });
        return query;
      },
      select(...fields:string[]) {masks.push(fields);return query;},
      limit(n:number) {limit=n;return query;},
      count(){return {get:async()=>({data:()=>({count:3})})};},
      doc(id:string){return {id,path,collection:(name:string)=>collection(path+"/"+id+"/"+name)};},
      async get() {
        assert(Number.isFinite(limit));
        const docs=Object.entries(rows[path]??{}).filter(([,r])=>filters.every(f=>f(r))).slice(0,limit)
          .map(([id,r])=>document(path,id,r));
        return {docs,size:overflow && path==="financial_facts"?limit:docs.length};
      },
    };
    return query;
  }
  const db={projectId:"sendmynotes-staging",collection,
    async getAll(...args:Array<{id:string;path:string;fieldMask?:string[]}>) {
      masks.push(args.pop()!.fieldMask!);
      return args.map(({path,id})=>document(path,id,rows[path]?.[id]));
    },
  } as unknown as Firestore;
  return {db,masks,joins};
}

test("bounded source projects safe fields, deduplicates lineages and joins 30+1 IDs",async()=>{
  const {db,masks,joins}=memoryDB(30);
  const r=await readBusinessPeriod(db,date,date,asOf,Date.now()+10000);
  assert.deepEqual(joins.supplier_cost_allocations,[30,1]);
  assert.deepEqual(joins.financial_facts,[30,1]);
  assert.deepEqual([r.period.captured_orders,r.period.cards_purchased,r.period.gross_cents,r.period.refund_cents,r.period.checkout_starts,r.period.payment_failed_events],[31,35,29700,900,1,1]);
  assert.equal(r.period.by_product.find(p=>p.product==="wedding")!.captured_orders,1);
  assert(masks.some(fields=>fields.length===1 && fields[0]==="profile"));
  const purchaseMasks = masks.filter(fields=>fields.includes("socialAttribution.state"));
  assert(purchaseMasks.length > 0);
  for (const fields of purchaseMasks) {
    for (const field of ["socialAttribution.last.external","socialAttribution.last.observedAt",
      "socialAttribution.last.landingPath","attribution.attributionV2.consentState"]) assert(fields.includes(field),field);
    assert(!fields.includes("socialAttribution"));
  }
  assert(!masks.flat().some(k=>["quote","multiSend","multiSend.recipients","customerEmail","buyerEmail","sessionId"].includes(k)));
  assert(!JSON.stringify(r).includes("canary"));
  await assert.rejects(readBusinessPeriod(memoryDB(0,true).db,date,date,asOf,Date.now()+10000),/cap/);
  await assert.rejects(readBusinessPeriod(db,date,date,asOf,Date.now()-1),/deadline/);
});
