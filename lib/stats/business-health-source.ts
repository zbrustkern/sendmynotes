import type { Firestore, Query, QueryDocumentSnapshot, DocumentSnapshot } from "firebase-admin/firestore";
import { readFamilyEvidence } from "./family-decisions";
import { validFamilyParent } from "./family-policy";
import { eventTime, parseRange, testParent } from "./social-report";
import { applyFamilyEvidence, factFields, parentFields } from "./social-source";
import { businessPeriod, captureParent, type Allocation, type SalesFact, type SalesInputs,
  type SalesParent, type SourceFailure } from "./business-health-report";

const factsMask = [...factFields, "recordedAt", "providerStatusObservedAt", "stripeFeeCents"];
const selected = [
  ...parentFields.filter(field => !["socialAttribution","attribution.utmContent","attribution.landingPath"].includes(field)),
  "attribution.gclid", "attribution.gbraid", "attribution.wbraid", "attribution.fbclid", "attribution.emailClickId",
  "attribution.attributionV2.schemaVersion", "attribution.attributionV2.firstObservedMissingReason",
  "attribution.attributionV2.currentSessionMissingReason",
  ...["source","medium","campaign","provenance","reason","referrerHost"].map(k=>"attribution.attributionV2.currentSessionTouch."+k),
  "attribution.attributionV2.consentState", "socialAttribution.restricted",
  "socialAttribution.last.observedAt", "socialAttribution.last.landingPath", "socialAttribution.last.external",
  "socialAttribution.state", "socialAttribution.last.utmSource", "socialAttribution.last.utmMedium",
  "isRedacted", "settledAt", "multiSend.version", "multiSend.kind", "multiSend.manifestComplete",
  "purchaseMeasurement.itemCount", "studioProfile", "projectId", "quote.count", "quote.totalCents",
];
const purchaseLimit = 1200;
const factLimit = 4000;
const adjustmentLimit = 2400;
const costLimit = 2400;
const manifestLimit = 120;
const kind = (id: string) => id.startsWith("wb_") ? "batch" : "order";
const collection = (id: string) => kind(id) === "batch" ? "weddingBatches" : "orders";
export const failureReason = (e: unknown): SourceFailure => {
  if (e instanceof Error && (e.message === "cap" || e.message === "deadline")) return e.message;
  const code = (e as {code?: unknown} | null)?.code;
  return code === 9 || code === "failed-precondition" ? "missing_index" : "read_failed";
};

export async function readBusinessPeriod(db: Firestore, since: string, until: string, asOf: Date, deadlineMs: number) {
  const range = parseRange(new URLSearchParams({ since, until }), { allowFuture: false, now: asOf.getTime() });
  if (!range) throw Error("invalid_date_range");
  const { start } = range;
  const end = Math.min(range.end, asOf.getTime());
  const check = () => { if (Date.now() >= deadlineMs) throw Error("deadline"); };
  const within = (name: string, field: string) => db.collection(name).where(field, ">=", start).where(field, "<", end);
  async function bounded(query: Query, cap: number): Promise<QueryDocumentSnapshot[]> {
    check();
    const snap = await query.limit(cap + 1).get();
    check();
    if (snap.size > cap) throw Error("cap");
    return snap.docs;
  }
  async function exact(ids: string[], name: (id: string) => string, fields: string[], consume: (doc: DocumentSnapshot) => void) {
    for (let i = 0; i < ids.length; i += 100) {
      check();
      const refs = ids.slice(i, i+100).map(id => db.collection(name(id)).doc(id));
      for (const doc of await db.getAll(...refs, { fieldMask: fields })) if (doc.exists) consume(doc);
    }
  }
  async function joined(name: string, field: string, keys: string[], fields: string[], cap: number) {
    const docs: QueryDocumentSnapshot[] = [];
    for (let i = 0; i < keys.length; i += 30) {
      const query = db.collection(name).where(field, "in", keys.slice(i, i + 30)).select(...fields);
      docs.push(...await bounded(query, cap - docs.length));
    }
    return docs;
  }
  const parents = new Map<string, SalesParent>();
  const data: SalesInputs = { parents, captures: [], changes: [], costs: [], checkoutStarts: null, paymentFailures: null };
  const ingest = (doc: DocumentSnapshot) => {
    if (validFamilyParent(kind(doc.id), doc.id)) {
      parents.set(doc.id, { ...doc.data(), id: doc.id, kind: kind(doc.id) } as SalesParent);
    }
  };
  async function paymentFailures() {
    try {
      // V2 is the deduplicated original. The legacy collection is a duplicate projection.
      const docs = await bounded(within("telemetry_events_v2","received_at").where("event_name","==","payment_failed")
        .select("source","classification.role","consent_state"), factLimit);
      data.paymentFailures = docs.filter(d => {
        const event = d.data();
        return event.source === "browser" && event.classification?.role === "customer" &&
          ["granted","not_required"].includes(event.consent_state);
      }).length;
    } catch (e) { data.paymentFailure = failureReason(e); }
  }
  async function starts() {
    try {
      // Only checkout completeness uses the writer's cutover. Muse reader flags do not gate sales.
      const [config] = await db.getAll(db.collection("system_config").doc("social_reporting"), {fieldMask:["checkout_starts"]});
      const cutover = config.data()?.checkout_starts;
      if (!Number.isSafeInteger(cutover) || cutover < 1 || cutover > asOf.getTime()) {
        data.checkoutFailure = "pre_cutover"; return;
      }
      data.checkoutSince = cutover;
      if (cutover > start) { data.checkoutFailure = "pre_cutover"; return; }
      const lineages = new Set<string>();
      const testLineages = new Set<string>();
      const fields = ["checkoutLineageId","isTest","sampleBatch","isFounderTest","founderTest","paymentMode",
        "commercialKind","purchaseMeasurement.reason","origin","isComp"];
      for (const name of ["orders","weddingBatches"]) {
        const docs = await bounded(within(name,"checkoutStartedAt").select(...fields), purchaseLimit);
        for (const d of docs) {
          const p = d.data() as SalesParent;
          if (testParent(p)) {
            if (p.checkoutLineageId) testLineages.add(p.checkoutLineageId);
            continue;
          }
          if (p.isComp || p.origin?.startsWith?.("ADMIN")) continue;
          if (typeof p.checkoutLineageId !== "string" || !p.checkoutLineageId) throw Error("read_failed");
          lineages.add(p.checkoutLineageId);
        }
      }
      for (const id of testLineages) lineages.delete(id);
      data.checkoutStarts = lineages.size;
    } catch (e) { data.checkoutFailure = failureReason(e); }
  }
  try {
    check();
    const [observed, provider, completed, settled, created, batches] = await Promise.all([
      bounded(within("financial_facts","occurredAt").select(...factsMask), factLimit),
      bounded(within("financial_facts","providerCaptureEventAt").select(...factsMask), factLimit),
      bounded(within("orders","completedAt").select(...selected), purchaseLimit),
      bounded(within("weddingBatches","settledAt").select(...selected), purchaseLimit),
      ...["orders","weddingBatches"].map(name => bounded(within(name,"createdAt")
        .select("createdAt","status","completedAt","settledAt","amountInCents","finalAmountInCents","capturedCents",
          "quote.totalCents","origin","isComp","paymentMethod"), purchaseLimit)),
    ]);
    // Find completed zero-dollar parents missing settlement proof without assuming a zero draft has sold.
    for (const d of [...created, ...batches]) {
      const p = d.data();
      if (!p.completedAt && !p.settledAt && (p.isComp || p.origin === "ADMIN_COMP" ||
          (p.finalAmountInCents ?? p.amountInCents ?? p.quote?.totalCents) === 0)) ingest(d);
    }
    for (const d of [...completed, ...settled]) ingest(d);
    const seen = new Set<string>();
    const ids = new Set<string>();
    const intents = new Set<string>();
    for (const doc of [...observed, ...provider]) {
      if (seen.has(doc.id)) continue;
      seen.add(doc.id);
      const fact = { ...doc.data(), docId: doc.id } as SalesFact;
      if (fact.factType !== "capture") continue;
      const at = eventTime(fact);
      if (Number.isSafeInteger(at) && (at < start || at >= end)) continue;
      data.captures.push(fact);
      const id = captureParent(fact);
      if (id && validFamilyParent(kind(id), id)) ids.add(id);
      if (typeof fact.providerObjectId === "string" && /^pi_[A-Za-z0-9_-]{1,240}$/.test(fact.providerObjectId)) intents.add(fact.providerObjectId);
    }
    if (new Set([...parents.keys(), ...ids]).size > purchaseLimit || intents.size > purchaseLimit) throw Error("cap");
    const missing = [...ids].filter(id => !parents.has(id) || (!parents.get(id)?.completedAt && !parents.get(id)?.settledAt));
    await exact(missing, collection, selected, ingest);
    const all = [...parents.values()];
    const project = (db as Firestore & { projectId?: string }).projectId;
    if (project !== "sendmynotes-staging" && project !== "sendmynotes-2a417") throw Error("read_failed");
    const environment = project === "sendmynotes-staging" ? "staging" : "production";
    const legacy = all.filter(p => p.kind === "batch" && typeof p.sampleBatch !== "boolean");
    // Older batches predate sampleBatch. Only the historical line keys establish sample status.
    if (legacy.length) await exact(legacy.map(p => p.id), collection, ["quote.lines"], d => {
      const lines = d.data()?.quote?.lines;
      if (Array.isArray(lines)) parents.get(d.id)!.sampleBatch = lines.some(line =>
        typeof line?.householdId === "string" && line.householdId.startsWith("sample_"));
    });
    async function profiles() {
      const unknown = all.filter(p => p.kind === "batch" && p.studioProfile == null &&
        typeof p.projectId === "string" && /^[A-Za-z0-9_-]{1,160}$/.test(p.projectId));
      const values = new Map<string,{profile?:unknown}>();
      try {
        await exact([...new Set(unknown.map(p => p.projectId!))], () => "weddingProjects", ["profile"],
          d => values.set(d.id, { profile: d.data()?.profile }));
        for (const p of unknown) p.project = values.get(p.projectId!);
      } catch (e) { data.projectFailure = failureReason(e); }
    }
    async function countCards() {
      const multi = all.filter(p => ids.has(p.id) && p.kind === "order" && p.multiSend?.manifestComplete === true);
      if (multi.length > manifestLimit) { data.countFailure = "cap"; return; }
      for (let i = 0; i < multi.length; i += 8) {
        await Promise.all(multi.slice(i,i+8).map(async p => {
          try {
            check();
            const count = await db.collection("orders").doc(p.id).collection("deliveries").limit(10001).count().get();
            if (count.data().count > 10000) throw Error("cap");
            p.deliveryCount = count.data().count;
          } catch (e) { data.countFailure = failureReason(e); }
        }));
      }
    }
    async function allocations() {
      try {
        data.costs = (await joined("supplier_cost_allocations","orderId",[...ids],
          ["orderId","invoiceId","totalSupplierCostCents","currency","isEstimate","importedAt","allocatedAt"], costLimit))
          .map(d => d.data() as Allocation);
      } catch (e) { data.costFailure = failureReason(e); }
    }
    check();
    const [corrections, decisions] = await Promise.all([
      joined("financial_facts", "paymentIntentId", [...intents], factsMask, adjustmentLimit),
      readFamilyEvidence(all.map(({kind,id}) => ({kind,id})), { db, environment }, true),
      profiles(), countCards(), allocations(), starts(), paymentFailures(),
    ]);
    data.changes = corrections.filter(d => d.data().factType !== "capture")
      .map(d => ({ ...d.data(), docId: d.id } as SalesFact));
    applyFamilyEvidence(parents, decisions);
    for (const p of all) p.review = decisions.get(p.id)?.legacy;
    check();
    return businessPeriod(range, asOf, data);
  } catch (e) { throw Error(failureReason(e)); }
}
