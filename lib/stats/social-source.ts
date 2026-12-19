import { allocated, type Allocation } from "./business-health-report";
import type { Firestore, Query } from "firebase-admin/firestore";
import { readFamilyEvidence } from "./family-decisions";
import { validFamilyParent } from "./family-policy";
import {
  eventTime,
  parentId,
  type Evidence,
  type Fact,
  type Landing,
  type Parent,
  type Range,
  type ProjectStart,
} from "./social-report";

export const parentFields = [
  "createdAt",
  "completedAt",
  "checkoutStartedAt",
  "checkoutLineageId",
  "socialAttribution",
  "attribution.utmSource",
  "attribution.utmMedium",
  "attribution.utmCampaign",
  "attribution.utmContent",
  "attribution.capturedAt",
  "attribution.landingPath",
  "attribution.optOut",
  "attribution.gpc",
  "paymentMode",
  "isTest",
  "sampleBatch",
  "isFounderTest",
  "founderTest",
  "isComp",
  "paymentMethod",
  "origin",
  "status",
  "amountInCents",
  "finalAmountInCents",
  "stripePaymentId",
  "paymentIntentId",
  "capturedCents",
  "commercialKind",
  "purchaseMeasurement.reason",
  "purchaseMeasurement.refundStatus",
  "refundedAmountInCents",
  "refundedCents",
  "refundStatus",
  "disputeStatus",
];
export const factFields = [
  "factType",
  "provider",
  "providerObjectId",
  "paymentIntentId",
  "operationId",
  "orderId",
  "commercialKind",
  "amountCents",
  "currency",
  "livemode",
  "occurredAt",
  "providerCaptureEventAt",
  "providerRefundStatus",
  "providerRelationshipStatus",
];
const socialParentFields = [...parentFields,
  "isRedacted", "attribution.gclid", "attribution.gbraid", "attribution.wbraid", "attribution.fbclid",
  "attribution.emailClickId", "attribution.attributionV2.schemaVersion", "attribution.attributionV2.consentState",
  "attribution.attributionV2.firstObservedMissingReason", "attribution.attributionV2.currentSessionMissingReason",
  ...["source", "medium", "campaign", "provenance", "reason", "referrerHost"]
    .map(field => "attribution.attributionV2.currentSessionTouch." + field),
  "studioProfile", "studioOccasion", "projectId", "internationalCount",
  "quote.count", "quote.mailingCents", "quote.internationalSurchargeCents", "quote.totalCents",
  "multiSend.kind", "multiSend.version", "purchaseMeasurement.itemCount"];
const socialFactFields = [...factFields, "stripeFeeCents", "recordedAt", "providerStatusObservedAt"];
const SOURCE_CAP = 4000;
const PARENT_CAP = 1200;
const CORRECTION_CAP = 2400;
async function bounded(query: Query, cap = SOURCE_CAP) {
  const snap = await query.limit(cap + 1).get();
  if (snap.size > cap) throw Error("source cap");
  return snap.docs;
}
export function applyFamilyEvidence(parents: Map<string, Parent>, family: Awaited<ReturnType<typeof readFamilyEvidence>>) {
  for (const p of parents.values()) {
    const e = family.get(p.id);
    p.family = e?.family;
    p.legacy = e?.legacy?.classification;
    if (e?.legacy) {
      const rev = e.legacy;
      p.review = rev;
      if (rev.paymentIntentId && rev.paymentIntentId === (p.stripePaymentId ?? p.paymentIntentId))
        p.reviewedFeeCents = rev.repeatBuyer?.processorFeeCents;
      p.reviewedRefundStatus = rev.refundStatus;
      p.reviewedDispute = rev.disputeStatus === "disputed";
      p.refundedAmountInCents = Math.max(
        p.refundedAmountInCents ?? 0,
        rev.refundedAmountInCents ?? 0,
      );
      if (
        rev.classification === "independent_customer" &&
        ((rev.paymentIntentId &&
          rev.paymentIntentId !== (p.stripePaymentId ?? p.paymentIntentId)) ||
          (rev.amountInCents != null &&
            rev.amountInCents !==
              (p.capturedCents ?? p.finalAmountInCents ?? p.amountInCents)) ||
          rev.liveMode === false ||
          (rev.currency && rev.currency.toLowerCase() !== "usd"))
      )
        p.legacy = "unresolved";
    }
  }
}

export async function loadSocialEvidence(range: Range): Promise<Evidence> {
  const { assertSafeRuntime } = await import("../admin-measurement-source");
  const { firestoreDb } = await import("../firebase-admin");
  assertSafeRuntime();
  return readEvidence(range, firestoreDb, readFamilyEvidence);
}
export async function readEvidence(
  range: Range,
  db: Firestore,
  decisions: typeof readFamilyEvidence,
  asOf = Date.now(),
): Promise<Evidence> {
  const invalid = new Map<string, number>();
  const deadline = Date.now() + 12000;
  const check = () => {
    if (Date.now() > deadline) throw Error("deadline");
  };
  // Four shared workers cap outstanding RPCs. Re-check the remaining budget on
  // completion too, since siblings can have been dispatched against the same cap.
  async function chunks<T>(items: T[], size: number, read: (part: T[]) => Promise<void>) {
    let offset = 0;
    async function worker() {
      while (offset < items.length) {
        check();
        const part = items.slice(offset, offset + size);
        offset += size;
        await read(part);
        check();
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, Math.ceil(items.length / size)) }, worker));
  }
  const period = (collection: string, field: string) =>
    db
      .collection(collection)
      .where(field, ">=", range.start)
      .where(field, "<", range.end);
  const parents = new Map<string, Parent>();
  const facts = new Map<string, Fact>();
  const config = await db
    .collection("system_config")
    .doc("social_reporting")
    .get();
  if (config.data()?.disabled === true) throw Error("disabled");
  const cutovers = config.data() ?? {};
  const [visits, observed, verified, orders, batches, completed, legacy, projects] =
    await Promise.all([
      bounded(
        period("social_landing_sessions", "receivedAt").select(
          "receivedAt",
          "utmSource",
          "utmMedium",
          "utmCampaign",
          "utmContent",
          "landingPath",
        ),
      ),
      bounded(period("financial_facts", "occurredAt").select(...socialFactFields)),
      bounded(
        period("financial_facts", "providerCaptureEventAt").select(
          ...socialFactFields,
        ),
      ),
      bounded(
        period("orders", "checkoutStartedAt").select(...socialParentFields),
        PARENT_CAP,
      ),
      bounded(
        period("weddingBatches", "checkoutStartedAt").select(...socialParentFields),
        PARENT_CAP,
      ),
      bounded(
        period("orders", "completedAt").select(...socialParentFields),
        PARENT_CAP,
      ),
      !cutovers.orders || range.start < cutovers.orders
        ? bounded(
            period("orders", "createdAt").select(...socialParentFields),
            PARENT_CAP,
          )
        : [],
      bounded(period("social_project_starts", "startedAt")
        .select("startedAt", "profile", "occasion", "socialAttribution")),
    ]);
  for (const d of [...orders, ...completed, ...legacy])
    parents.set(d.id, { ...d.data(), kind: "order", id: d.id } as Parent);
  for (const d of batches)
    parents.set(d.id, { ...d.data(), kind: "batch", id: d.id } as Parent);
  const intents = new Set<string>();
  const missing = new Set<string>();
  for (const d of [...observed, ...verified]) {
    const f = d.data() as Fact;
    if (
      f.factType !== "capture" ||
      eventTime(f) < range.start ||
      eventTime(f) >= range.end
    )
      continue;
    if (typeof f.providerObjectId !== "string" || !f.providerObjectId ||
        d.id !== "fact_cap_" + f.providerObjectId || !Number.isSafeInteger(eventTime(f)) ||
        (f.orderId != null && typeof f.orderId !== "string") ||
        (f.operationId != null && typeof f.operationId !== "string")) {
      invalid.set(d.id, Number.isSafeInteger(eventTime(f)) ? eventTime(f) : f.occurredAt);
      continue;
    }
    facts.set(d.id, f);
    intents.add(f.providerObjectId);
    const id = parentId(f);
    if (
      id &&
      !parents.has(id) &&
      validFamilyParent(id.startsWith("wb_") ? "batch" : "order", id)
    )
      missing.add(id);
  }
  if (parents.size + missing.size > PARENT_CAP || intents.size > PARENT_CAP)
    throw Error("parent cap");
  // Capture may be days after checkout. Fetch exact parents outside the start window.
  const ids = [...missing];
  await chunks(ids, 100, async part => {
    check();
    const refs = part
      .map((id) =>
        db
          .collection(id.startsWith("wb_") ? "weddingBatches" : "orders")
          .doc(id),
      );
    for (const d of await db.getAll(...refs, { fieldMask: socialParentFields })) {
      if (d.exists)
        parents.set(d.id, {
          ...d.data(),
          id: d.id,
          kind: d.id.startsWith("wb_") ? "batch" : "order",
        } as Parent);
    }
  });
  // Materialize only the sample flag for old studio records, including those
  // fetched by capture outside the checkout window. Never retain quote data.
  const legacyBatches = [...parents.values()].filter(
    (p) => p.kind === "batch" && typeof p.sampleBatch !== "boolean",
  );
  await chunks(legacyBatches, 30, async part => {
    check();
    const refs = part
      .map((p) => db.collection("weddingBatches").doc(p.id));
    for (const doc of await db.getAll(...refs, {
      fieldMask: ["quote.lines"],
    })) {
      const parent = parents.get(doc.id);
      if (!parent || !doc.exists) throw Error("missing legacy batch");
      const lines = doc.data()?.quote?.lines;
      if (Array.isArray(lines) && lines.length) {
        parent.sampleBatch = lines.some(
          (line) =>
            typeof line?.householdId === "string" &&
            line.householdId.startsWith("sample_"),
        );
      }
    }
  });
  // Older corporate batches used one profile for Group and Christmas.
  const lookup = [...parents.values()].filter(p => p.kind === "batch" &&
    (p.studioProfile == null || (p.studioProfile === "corporate" && p.studioOccasion === undefined)) &&
    typeof p.projectId === "string" && /^wp_[a-zA-Z0-9_-]{1,160}$/.test(p.projectId));
  const projectIds = [...new Set(lookup.map(p => p.projectId!))];
  const profiles = new Map<string, {profile?: unknown; occasion?: unknown}>();
  await chunks(projectIds, 100, async part => {
    check();
    const refs = part.map(id => db.collection("weddingProjects").doc(id));
    for (const doc of await db.getAll(...refs, {fieldMask:["profile","occasion"]})) {
      if (doc.exists) profiles.set(doc.id, doc.data()!);
    }
  });
  for (const p of lookup) {
    const project = profiles.get(p.projectId!);
    if (!project) continue;
    p.studioProfile ??= project.profile ?? "wedding";
    if (project.profile === p.studioProfile) p.studioOccasion = project.occasion ?? null;
  }
  const keys = [...intents];
  let remaining = CORRECTION_CAP;
  await chunks(keys, 30, async part => {
    check();
    // No date predicate here. Refunds and disputes restate the earlier capture.
    const changes = await bounded(
      db
        .collection("financial_facts")
        .where("paymentIntentId", "in", part)
        .select(...socialFactFields),
      remaining,
    );
    remaining -= changes.length;
    if (remaining < 0) throw Error("source cap");
    for (const d of changes) facts.set(d.id, d.data() as Fact);
  });
  // Only invoice-backed allocations with unambiguous totals qualify.
  const sales = [...new Set([...facts.values()].filter(f => f.factType === "capture")
    .map(parentId).filter((id): id is string => !!id && parents.has(id)))];
  let budget = CORRECTION_CAP;
  await chunks(sales, 30, async part => {
    check();
    const docs = await bounded(db.collection("supplier_cost_allocations")
      .where("orderId", "in", part)
      .select("orderId","invoiceId","totalSupplierCostCents","currency","isEstimate","importedAt","allocatedAt"), budget);
    budget -= docs.length;
    if (budget < 0) throw Error("source cap");
    const costs = docs.map(d => d.data() as Allocation);
    for (const id of part) {
      const matching = costs.filter(c => c.orderId === id);
      const cents = allocated(matching, asOf);
      const parent = parents.get(id)!;
      parent.allocationStatus = typeof cents === "number" ? "verified" : matching.length ? "conflict" : "missing";
      if (typeof cents === "number") parent.allocatedCostCents = cents;
    }
  });
  check();
  const family = await decisions(
    [...parents.values()].map(({ kind, id }) => ({ kind, id })), undefined, true,
  );
  applyFamilyEvidence(parents, family);
  return {
    invalidCaptures: [...invalid.values()], asOf,
    parents: [...parents.values()],
    facts: [...facts.values()],
    projects: projects.map(d => d.data() as ProjectStart),
    landings: visits.map((d) => d.data() as Landing),
    cutovers: {
      project_starts: cutovers.project_starts,
      sessions: cutovers.sessions,
      checkout_starts: cutovers.checkout_starts,
      orders: cutovers.orders,
    },
  };
}
