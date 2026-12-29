import { Timestamp, type Firestore, type Query, type DocumentSnapshot, type Transaction } from "firebase-admin/firestore";

// Open-state scans avoid historical drafts and completed batches. Firestore's snapshot cursor includes the document
// path as a tie breaker, including when many studios have the same dueAt.
export const OPERATION_CAPS = { orders: 2000, batches: 2000, deliveries: 4000, refunds: 2000, outbox: 2000, incidents: 2000 };
const orderStatuses = ["PAYMENT_RECEIVED", "AWAITING_RECIPIENT_ADDRESS", "DISPATCHING", "DISPATCH_UNCERTAIN", "PROCESSING_HANDWRYTTEN", "QUEUED_FOR_FULFILLMENT", "PAYMENT_VERIFICATION_FAILED", "FAILED"];
const multiStatuses = ["MULTI_SEND_PRICING_HOLD", "MULTI_SEND_HELD", "MULTI_SEND_PREPARATION_UNCERTAIN", "MULTI_SEND_READY", "MULTI_SEND_CHECKING", "MULTI_SEND_PARTIAL"];
const batchStatuses = ["pricing_hold", "awaiting_release", "queued", "dispatching", "paused", "checking", "partial", "held"];
const openStates = ["PENDING", "DISPATCHING", "DISPATCH_UNCERTAIN", "REJECTED", "REFUND_PENDING", "held", "pending", "dispatching", "retry", "quarantined", "rejected"];
const sharedFields = ["pricingHold.until", "pricingHold.count", "status", "paymentMode", "isTest", "isFounderTest", "founderTest", "createdAt", "updatedAt", "completedAt", "dueAt", "isComp"];
const orderFields = [...sharedFields, "scheduledSendDate", "dispatchStartedAt", "fulfillmentStatus", "adminCompLifecycle", "isInternationalPreview",
  "multiSend.kind", "multiSend.version", "multiSend.manifestComplete", "purchaseMeasurement.itemCount"];
const batchFields = [...sharedFields, "preparationState", "isInternationalPreview", "fulfillmentStatus", "adminCompLifecycle", "dispatchStatus", "dispatchEligibleAt", "capturedCents", "settledAt", "completedCount", "quote.count"];
const childFields = ["statusReadState", "refundConflict", "lateAcceptedOrderId", "status", "state", "createdAt", "updatedAt", "dispatchStartedAt", "leaseExpiresAt", "dueAt", "holdReason"];
const states = ["rejected", "uncertain", "refund_pending", "missing_manifest", "authorized_hold", "awaiting_address", "scheduled", "overdue", "active"] as const;
type State = typeof states[number];
type Data = FirebaseFirestore.DocumentData;
type Rows = Map<string, Data>;
type Reason = "cap" | "deadline" | "missing_index" | "read_failed" | "unlinked" | "missing_count" | "count_mismatch" | "missing_probe" | "stale";
class Gap extends Error { constructor(readonly reason: Reason) { super(reason); } }
function reason(e: unknown): Reason {
  if (e instanceof Gap) return e.reason;
  const code = (e as {code?:unknown})?.code;
  if (code === 9 || code === "failed-precondition") return "missing_index";
  if (code === 4 || code === "deadline-exceeded") return "deadline";
  return "read_failed";
}

function coverage(count: number | null, issue: Reason | null = null, at: string | null = null) {
  return { scope: "all_age" as const, status: !issue ? "complete" : count === null ? "unavailable" : "partial",
    reason: issue, evidence_at: at, reliable_since: null, covered: count, required: issue ? null : count };
}
type Coverage = ReturnType<typeof coverage>;
const validTime = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= 253402300799999;
const count = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= 100000;
function multiSend(p: Data) {
  return p.multiSend?.kind === "parent" || (typeof p.fulfillmentStatus === "string" && p.fulfillmentStatus.startsWith("MULTI_SEND_"));
}
function ignored(p: Data, studio = false) {
  // A founder purchase can still put physical mail into production. This
  // snapshot uses only the paid parent projection, never for authorizing work.
  const founder = p.isFounderTest === true || p.founderTest === true;
  const paidStudio = studio && p.paymentMode === "live" && Number.isSafeInteger(p.capturedCents) &&
    p.capturedCents > 0 && validTime(p.settledAt);
  return p.isTest === true || (founder && !paidStudio) || p.isInternationalPreview === true ||
    ["stripe_test", "local_mock", "test"].includes(p.paymentMode) || p.dispatchStatus === "staging_review" ||
    p.adminCompLifecycle === "review_only_held" || ["STAGING_TEST_PAYMENT_HELD", "ADMIN_COMP_REVIEW_HOLD", "INTERNATIONAL_PREVIEW_HOLD"].includes(p.fulfillmentStatus);
}
function childParent(path: string) {
  return /^(orders\/[^/]+|weddingBatches\/[^/]+)\/deliveries\/[^/]+$/.exec(path)?.[1];
}
function refundChild(job: Data) {
  const safe = (id: unknown) => typeof id === "string" && /^[^/]{1,1500}$/.test(id) && id !== "." && id !== "..";
  return safe(job.batchId) && safe(job.householdId) ? "weddingBatches/" + job.batchId + "/deliveries/" + job.householdId : null;
}
const chicago = new Intl.DateTimeFormat("en-CA", {timeZone:"America/Chicago", year:"numeric", month:"2-digit", day:"2-digit"});
function pricingDeadline(p: Data) {
  const timed = p.fulfillmentStatus === "MULTI_SEND_PRICING_HOLD" || p.dispatchStatus === "pricing_hold";
  return timed && validTime(p.pricingHold?.until) ? p.pricingHold.until as number : null;
}
function classify(p: Data, d: Data, refund: boolean, paused: boolean, now: number, today: string): State {
  if (d.statusReadState === "conflict" || d.refundConflict === true || d.lateAcceptedOrderId) return "uncertain";
  const state = d.state ?? d.status;
  if (state === "REJECTED" || state === "rejected" || p.status === "FAILED" || p.fulfillmentStatus === "MULTI_SEND_PREPARATION_REJECTED") return "rejected";
  const dispatching = state === "DISPATCHING" || state === "dispatching" || p.status === "DISPATCHING";
  const started = d.dispatchStartedAt ?? p.dispatchStartedAt;
  const expired = validTime(d.leaseExpiresAt) ? d.leaseExpiresAt <= now : !validTime(started) || now - started > 300000;
  if (["DISPATCH_UNCERTAIN", "quarantined"].includes(state) || ["DISPATCH_UNCERTAIN", "reconciliation"].includes(p.status) ||
      (p.preparationState === "uncertain" && ["held", "pending", "retry"].includes(state)) ||
      d.holdReason === "destination_review" || (dispatching && expired) ||
      ["MULTI_SEND_PREPARATION_UNCERTAIN", "CONTACT_RECOVERY_REQUIRED", "OFFER_RECONCILIATION_REQUIRED", "PRICE_RECONFIRMATION_REQUIRED"].includes(p.fulfillmentStatus)) return "uncertain";
  if (refund || state === "REFUND_PENDING") return "refund_pending";
  if (dispatching) return "active";
  if ((paused && !["PROCESSING_HANDWRYTTEN", "AWAITING_RECIPIENT_ADDRESS"].includes(p.status)) ||
      (state === "held" && d.holdReason !== "awaiting_enqueue") || ["held", "paused", "awaiting_release"].includes(p.dispatchStatus) ||
      p.fulfillmentStatus === "MULTI_SEND_HELD") return "authorized_hold";
  if (p.status === "AWAITING_RECIPIENT_ADDRESS") return "awaiting_address";
  const release = pricingDeadline(p);
  if (release !== null) return release > now ? "scheduled" : "overdue";
  const schedule = p.scheduledSendDate;
  const dated = typeof schedule === "string" && /^\d{4}-\d{2}-\d{2}$/.test(schedule) &&
    Number.isFinite(Date.parse(schedule)) && new Date(schedule).toISOString().slice(0,10) === schedule;
  const due = Math.max(...[d.dueAt, p.dispatchEligibleAt, p.dueAt].filter(validTime), 0);
  if (due > now || (dated && schedule > today)) return "scheduled";
  // No inferred SLA for undated work, provider processing, or a hold awaiting explicit release.
  if (p.status !== "PROCESSING_HANDWRYTTEN" && ((due > 0 && due < now) || (dated && schedule < today))) return "overdue";
  return "active";
}

function summarize(parents: Rows, children: Rows, jobs: Rows, paused: {ordinary:boolean,studio:boolean}, date: Date) {
  const now = date.getTime();
  const today = chicago.format(date);
  const byParent = new Map<string,Rows>();
  function attach(parent: string, path: string, data: Data) {
    if (!byParent.has(parent)) byParent.set(parent, new Map());
    byParent.get(parent)!.set(path, data);
  }
  let gap: Reason | null = null;
  for (const [path,d] of children) {
    const parent = childParent(path);
    if (!parent) continue;
    if (!parents.has(parent)) gap = "unlinked";
    attach(parent,path,d);
  }
  for (const [,job] of jobs) {
    const path = refundChild(job);
    if (!path) { gap = "unlinked"; continue; }
    const parent = childParent(path)!;
    if (!parents.has(parent)) gap = "unlinked";
    const d = byParent.get(parent)?.get(path);
    attach(parent,path,{...d, refund:true, refundCreatedAt:job.createdAt});
  }
  const totals = Object.fromEntries(states.map(s=>[s,{parents:0, cards:0}])) as Record<State,{parents:number,cards:number|null}>;
  let oldest: number | null = null;
  let unknownAge = false;
  for (const [parent,p] of parents) {
    const studio = parent.startsWith("weddingBatches/");
    if (ignored(p, studio) || p.status === "PAYMENT_VERIFICATION_FAILED") continue;
    const rows = byParent.get(parent) ?? new Map<string,Data>();
    const multi = multiSend(p) || rows.size > 0;
    const complete = studio ? p.dispatchStatus === "complete" : p.fulfillmentStatus === "MULTI_SEND_COMPLETE";
    // Studio drafts also have dueAt for checkout expiration. They are not dispatch obligations.
    if (studio && !rows.size && !["held","reconciliation"].includes(p.status) && !batchStatuses.includes(p.dispatchStatus) &&
        !(p.capturedCents > 0 || p.isComp || validTime(p.settledAt))) continue;
    const seen = new Set<State>();
    function record(s: State, n: number|null, at: unknown) {
      if (!seen.has(s)) totals[s].parents++;
      seen.add(s);
      if (n === null) totals[s].cards = null;
      else if (totals[s].cards !== null) totals[s].cards += n;
      if (["rejected","uncertain","refund_pending","missing_manifest","overdue"].includes(s)) {
        if (!validTime(at) || at > now) unknownAge = true;
        else oldest = Math.min(oldest ?? at, at);
      }
    }
    const hold = studio ? paused.studio : paused.ordinary;
    const when = p.settledAt ?? p.createdAt ?? p.updatedAt;
    if (!studio && !multi) {
      const s = classify(p,{},false,hold,now,today);
      record(s,1,s === "overdue" ? p.dueAt ?? when : when);
      continue;
    }
    let manifestSize = 0;
    for (const [,d] of rows) {
      const state = d.state ?? d.status;
      // A refund job identifies a single card even if its child record is absent.
      // Flag the missing manifest separately without counting that card twice.
      if (state || d.refund) manifestSize++;
      if (!state && d.refund && !complete) {
        record("missing_manifest",0,when);
        gap = "unlinked";
      }
      if (d.holdReason === "staging_review") continue;
      if (d.statusReadState !== "conflict" && !d.refund && !d.refundConflict && !d.lateAcceptedOrderId && !openStates.includes(state)) {
        if (!["ACCEPTED","MAILED","REFUNDED","accepted","mailed","refunded"].includes(state)) gap = "unlinked";
        continue;
      }
      const s = classify(p,d,Boolean(d.refund),hold,now,today);
      record(s,1,s === "refund_pending" ? d.refundCreatedAt ?? d.updatedAt ?? when :
        s === "overdue" ? pricingDeadline(p) ?? d.dueAt ?? p.dispatchEligibleAt ?? p.dueAt ?? when : d.updatedAt ?? d.createdAt ?? when);
    }
    // Open manifests were loaded in full (including terminal children). A completed parent
    // only contributes independently discovered child exceptions or an active refund job.
    if (complete) continue;
    const expected = studio ? p.quote?.count : p.purchaseMeasurement?.itemCount ?? p.pricingHold?.count;
    // Only personal batches deliberately defer the entire manifest until release.
    // Keep partial manifests, incomplete studio batches and expired holds actionable.
    const release = pricingDeadline(p);
    if (!studio && p.status === "QUEUED_FOR_FULFILLMENT" && !manifestSize && !p.multiSend?.manifestComplete && release !== null && release > now) {
      record(hold ? "authorized_hold" : "scheduled", count(expected) ? expected : null, release);
      if (!count(expected)) gap = "missing_count";
      continue;
    }
    if (p.status === "reconciliation" && !rows.size) {
      record("uncertain",count(expected) ? expected : null,when);
      if (!count(expected)) gap = "missing_count";
      continue;
    }
    if ((count(expected) && expected !== manifestSize) || !manifestSize || (!studio && p.multiSend?.manifestComplete !== true)) {
      const missing = count(expected) && expected >= manifestSize ? expected - manifestSize : null;
      const s = classify(p,{},false,hold,now,today);
      record(s === "rejected" || s === "uncertain" ? s : "missing_manifest",missing,release !== null && release <= now ? release : when);
      if (missing === null) gap = count(expected) ? "count_mismatch" : "missing_count";
    }
  }
  if (unknownAge && !gap) gap = "stale";
  return { obligations: totals, oldest_actionable_age_seconds: oldest === null || unknownAge ? null : Math.floor((now-oldest)/1000), gap };
}

function probeStatus(data: Data | undefined, now: number) {
  const checked = data?.checkedAt, success = data?.succeededAt;
  const ordered = validTime(checked) && validTime(success) && success <= checked && checked <= now;
  const healthy = ordered && now - success < 300000 && data?.coverage === 1 && data.errorRate === 0;
  return {status: healthy ? "healthy" as const : "unknown" as const,
    checked_at: ordered ? new Date(checked).toISOString() : null, last_success_at: ordered ? new Date(success).toISOString() : null};
}

type Source = keyof typeof OPERATION_CAPS;
type ReportCoverage = Record<Source | "obligations" | "probe",Coverage>;
async function snapshot(db: Firestore, tx: Transaction, asOf: Date, deadlineMs: number) {
  function check() { if (Date.now() >= deadlineMs) throw new Gap("deadline"); }
  const evidence = {} as ReportCoverage;
  async function scan(q: Query, fields: string[], limit: number, rows: Rows = new Map(), accept?: (path:string)=>boolean) {
    const query = q.select(...fields);
    let after: DocumentSnapshot | undefined;
    let fetched = 0;
    for (;;) {
      check();
      const size = Math.min(200,limit + 1 - fetched);
      const page = await tx.get((after ? query.startAfter(after) : query).limit(size));
      fetched += page.size;
      if (fetched > limit) throw new Gap("cap");
      for (const doc of page.docs) {
        const path = doc.ref.path;
        if (!accept || accept(path)) rows.set(path,doc.data());
        if (rows.size > limit) throw new Gap("cap");
      }
      if (page.size < size) return rows;
      after = page.docs.at(-1);
    }
  }
  async function source(name:Source, queries:Query[], fields:string[]) {
    const rows: Rows = new Map();
    try {
      for (const q of queries) await scan(q, fields, OPERATION_CAPS[name],rows,
        name === "deliveries" ? path=>Boolean(childParent(path)) : undefined);
      evidence[name] = coverage(rows.size);
    } catch(e) { rows.clear(); evidence[name] = coverage(null,reason(e)); }
    return rows;
  }
  async function projected(paths: string[], fields: string[]) {
    const docs: Rows = new Map();
    for(let i=0;i<paths.length;i+=100) {
      check();
      const refs = paths.slice(i,i+100).map(p=>db.doc(p));
      const result = await tx.getAll(...refs,{fieldMask: fields});
      for(const d of result) if(d.exists) docs.set(d.ref.path,d.data()!);
    }
    return docs;
  }
  const ordinary = db.collection("orders"), studios = db.collection("weddingBatches");
  const probePath = "reliability_checks/synthetic";
  const [orders,batches,children,jobs,queue,incidents,probe,controls] = await Promise.all([
    source("orders",[ordinary.where("status","in",orderStatuses),ordinary.where("fulfillmentStatus","in",multiStatuses)],orderFields),
    source("batches",[studios.where("dispatchStatus","in",batchStatuses),studios.where("status","==","reconciliation"),
      // Settlement precedes the first manifest chunk. After that, held children
      // (including legacy status-only rows) or an open dispatch state identify the batch.
      studios.where("status","==","held").where("completedCount","==",0)],batchFields),
    source("deliveries",[db.collectionGroup("deliveries").where("state","in",openStates),
      db.collectionGroup("deliveries").where("status","==","held")],childFields),
    source("refunds",[db.collection("weddingRefunds").where("status","in",["reserved","pending"])],["status","batchId","householdId","createdAt","batchFounderTest","batchPaymentMode"]),
    source("outbox",[db.collection("transactional_outbox").where("status","in",["pending","leased","failed","dead_letter"])],["status"]),
    source("incidents",[db.collection("system_incidents").where("resolved","==",false)],["severity"]),
    projected([probePath],["checkedAt","succeededAt","coverage","errorRate"]).then(docs=>{
      const data = docs.get(probePath);
      const probe = probeStatus(data,asOf.getTime());
      evidence.probe = coverage(probe.status === "healthy" ? 1 : null,data ? (probe.status === "healthy" ? null : "stale") : "missing_probe",probe.checked_at);
      return probe;
    }).catch(e=>{ evidence.probe = coverage(null,reason(e)); return probeStatus(undefined,asOf.getTime()); }),
    projected(["system_config/operational_controls","operational_controls/wedding_dispatch"],["fulfillment.paused","paused"])
      .then(docs=>({ordinary:docs.get("system_config/operational_controls")?.fulfillment?.paused === true,
        studio:docs.get("operational_controls/wedding_dispatch")?.paused === true, issue:null}))
      .catch(e=>({ordinary:false,studio:false,issue:reason(e)}))
  ]);
  const parents: Rows = new Map([...orders,...batches]);
  const required = new Set<string>();
  for(const path of children.keys()) required.add(childParent(path)!);
  for(const job of jobs.values()) {
    const path = refundChild(job);
    if (path) required.add(childParent(path)!);
  }
  for(const [name,prefix,fields,existing] of [["batches","weddingBatches/",batchFields,batches],["orders","orders/",orderFields,orders]] as const) {
    if (evidence[name].reason) continue;
    const missing = [...required].filter(p=>p.startsWith(prefix) && !parents.has(p));
    try {
      if (existing.size + missing.length > OPERATION_CAPS[name]) throw new Gap("cap");
      const extra = await projected(missing,fields);
      for(const [path,p] of extra) parents.set(path,p);
      evidence[name] = coverage(existing.size+extra.size,extra.size < missing.length ? "unlinked" : null);
    } catch (e) { evidence[name] = coverage(null, reason(e)); }
  }

  // Legacy studio children may have status without state. The independent group
  // query finds exceptions even on completed parents. Check open manifests separately
  // to account for accepted siblings and detect missing children.
  if (!evidence.deliveries.reason && evidence.orders.status !== "unavailable" && evidence.batches.status !== "unavailable") {
    try {
      let checked = 0;
      for(const [path,p] of parents) {
        const studio = path.startsWith("weddingBatches/");
        if (ignored(p, studio)) continue;
        if (studio ? p.dispatchStatus === "complete" || !(p.status === "held" || batchStatuses.includes(p.dispatchStatus) || p.capturedCents > 0 || p.isComp || validTime(p.settledAt)) :
          p.fulfillmentStatus === "MULTI_SEND_COMPLETE" || !multiSend(p)) continue;
        if (++checked > 250) throw new Gap("cap");
        await scan(db.collection(path + "/deliveries"),childFields,OPERATION_CAPS.deliveries,children);
      }
      evidence.deliveries = coverage(children.size);
    } catch (e) { evidence.deliveries = coverage(null,reason(e)); }
  }
  const refunds = evidence.refunds.reason || evidence.batches.status === "unavailable" ? null : {reserved:0,pending:0};
  if (!refunds) evidence.refunds = coverage(null,evidence.refunds.reason ?? evidence.batches.reason);
  else for (const [path,job] of jobs) {
    const child = refundChild(job);
    const parent = child && parents.get(childParent(child)!);
    if (["stripe_test","local_mock","test"].includes(job.batchPaymentMode) || (parent && ignored(job.batchFounderTest ? {...parent, founderTest:true} : parent, true))) {
      jobs.delete(path);
      continue;
    }
    if (!parent) evidence.refunds = coverage(jobs.size,"unlinked");
    if (job.status === "reserved") refunds.reserved++;
    else if (job.status === "pending") refunds.pending++;
  }
  const outbox = evidence.outbox.reason ? null : {pending:0,leased:0,failed:0,dead_letter:0};
  if (outbox) for(const {status} of queue.values()) if (Object.hasOwn(outbox,status)) outbox[status as keyof typeof outbox]++;
  const severity = evidence.incidents.reason ? null : {error:0,warning:0,info:0,critical:0,unknown:0};
  if (severity) for(const row of incidents.values()) {
    const key = typeof row.severity === "string" && Object.hasOwn(severity,row.severity) ? row.severity as keyof typeof severity : "unknown";
    severity[key]++;
  }
  const issue = controls.issue ?? [evidence.orders,evidence.batches,evidence.deliveries,evidence.refunds].find(c=>c.status !== "complete")?.reason;
  const summary = issue ? null : summarize(parents,children,jobs,controls,asOf);
  evidence.obligations = coverage(summary ? parents.size : null, issue ?? summary?.gap ?? null);
  const verification = evidence.orders.status === "unavailable" ? null : [...orders.values()].filter(o=>o.status === "PAYMENT_VERIFICATION_FAILED" && !ignored(o)).length;
  const attention_codes: string[] = [];
  if (summary) for (const s of ["rejected","uncertain","refund_pending","missing_manifest","overdue"] as const) {
    if (summary.obligations[s].parents) attention_codes.push(s);
  }
  if (refunds && refunds.pending + refunds.reserved > 0 && !attention_codes.includes("refund_pending")) attention_codes.push("refund_pending");
  if (verification) attention_codes.push("payment_verification_failed");
  if (outbox?.dead_letter) attention_codes.push("dead_letter");
  if (severity && incidents.size) attention_codes.push("open_incidents");
  if (probe.status === "unknown") attention_codes.push("probe_unknown");
  if (Object.entries(evidence).some(([k,v])=>k !== "probe" && v.status !== "complete")) attention_codes.push("operations_incomplete");
  return { operations_now: { as_of: asOf.toISOString(), obligations:summary?.obligations ?? null,
    payment_verification_failed:verification, oldest_actionable_age_seconds:summary?.oldest_actionable_age_seconds ?? null,
    refunds, outbox, incidents:severity, probe }, coverage:evidence, attention_codes };
}

export function unavailableOperations(asOf: Date, issue: Reason = "read_failed") {
  const sources = [...Object.keys(OPERATION_CAPS),"obligations","probe"];
  return {operations_now:{as_of:asOf.toISOString(),obligations:null,payment_verification_failed:null,
    oldest_actionable_age_seconds:null,refunds:null,outbox:null,incidents:null,probe:probeStatus(undefined,asOf.getTime())},
    coverage:Object.fromEntries(sources.map(s=>[s,coverage(null,issue)])) as ReportCoverage,
    attention_codes:["operations_incomplete","probe_unknown"]};
}

/** Share one read timestamp across all queries and joins. No worker code or business writes. */
export async function readBusinessOperations(db: Firestore, asOf: Date, deadlineMs: number) {
  const remaining = deadlineMs - Date.now();
  if (!Number.isFinite(remaining) || remaining <= 0) return unavailableOperations(asOf,"deadline");
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      db.runTransaction(tx=>snapshot(db,tx,asOf,deadlineMs),{readOnly:true,readTime:Timestamp.fromDate(asOf)}),
      new Promise<never>((_,reject)=>{timer = setTimeout(()=>reject(new Gap("deadline")),remaining);})
    ]);
  } catch(e) { return unavailableOperations(asOf,reason(e)); }
  finally { clearTimeout(timer); }
}
