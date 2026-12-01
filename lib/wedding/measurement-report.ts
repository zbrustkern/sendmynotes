import { firestoreDb } from "../firebase-admin";
import { FINANCIAL_FACTS_COLLECTION } from "../financial-ledger";
import { TELEMETRY_V2_COLLECTION } from "../telemetry-v2";
import type { EventV2Envelope, FinancialFactRecord } from "../contracts/admin-overhaul";
import {
  isAsterBlancheReferral,
  isStudioFunnelEvent,
  measuredStudio,
  measuredStudioFromPath,
  resolveWeddingBatchStudio,
  STUDIO_MEASUREMENT_VERSION,
  type MeasuredStudio,
} from "./measurement";

const DAY = 86_400_000;
const SAFE_ID = /^[\w-]{1,160}$/;
const STUDIOS = ["wedding", "corporate", "kids", "unknown"] as const;
const BROWSER_LIMIT = 50_000;
const FINANCE_LIMIT = 20_000;
type ReportBatch = {
  studioProfile?: unknown;
  projectId?: string;
  paymentIntentId?: string;
  paymentMode?: string;
  status?: string;
  capturedCents?: number;
  founderTest?: boolean;
  asterBlancheReferral?: boolean;
  quote?: { count?: number; lines?: { householdId?: string }[] };
  attribution?: Record<string, unknown> | null;
};
type ReportProject = { profile?: unknown; attribution?: Record<string, unknown> };
type Range = { from: string; through: string; start: number; end: number };

function dateStart(value: string | null): number {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const time = Date.parse(value + "T00:00:00.000Z");
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time : NaN;
}

export function studioReportRange(from: string | null, through: string | null): Range | null {
  const start = dateStart(from);
  const lastDay = dateStart(through);
  if (!from || !through || !Number.isFinite(start) || !Number.isFinite(lastDay) ||
    lastDay < start || (lastDay - start) / DAY >= 93) return null;
  return { from, through, start, end: lastDay + DAY };
}

function emptyStudio() {
  return {
    eligibleSessions: new Set<string>(),
    projectStarts: new Set<string>(),
    demoProjects: new Set<string>(),
    testSessions: new Set<string>(),
    botSessions: new Set<string>(),
    legacyBrowserEvents: 0,
    covers: new Set<string>(),
    recipients: new Map<string, "manual" | "import" | "recipient_link">(),
    notes: new Set<string>(),
    checkoutSessions: new Set<string>(),
    checkoutStarts: new Set<string>(),
    canceledBatches: 0,
    capturedBatches: 0,
    capturedCents: 0,
    capturedEnvelopes: 0,
    stripeFeeFacts: 0,
    stripeFeeCents: 0,
    supplierCostFacts: 0,
    supplierCostCents: 0,
    independentBatches: 0,
    independentCents: 0,
    legacyPaidBatches: 0,
    legacyPaidCents: 0,
    testBatches: 0,
    testCents: 0,
    demoBatches: 0,
    otherBatches: 0,
    otherCents: 0,
    refundedBatches: new Set<string>(),
    refundedCents: 0,
    fulfillmentFailureBatches: 0,
    fulfillmentFailureEnvelopes: 0,
    deliveryReviewBatches: 0,
    asterBlancheSessions: new Set<string>(),
    asterBlanchePaidBatches: 0,
    asterBlanchePaidCents: 0,
    browserPurchases: new Set<string>(),
    matchedBrowserPurchases: new Set<string>(),
    missingCaptureFacts: 0,
    missingCaptureCents: 0,
    unmatchedCaptureFacts: 0,
    unmatchedCaptureCents: 0,
  };
}
type Summary = ReturnType<typeof emptyStudio>;
function publicSummary(studio: MeasuredStudio, data: Summary) {
  return {
    studio,
    ...data,
    eligibleSessions: data.eligibleSessions.size,
    projectStarts: data.projectStarts.size,
    demoProjects: data.demoProjects.size,
    testSessions: data.testSessions.size,
    botSessions: data.botSessions.size,
    covers: data.covers.size,
    recipients: data.recipients.size,
    recipientMethods: {
      manual: Array.from(data.recipients.values()).filter(method => method === "manual").length,
      import: Array.from(data.recipients.values()).filter(method => method === "import").length,
      recipientLink: Array.from(data.recipients.values()).filter(method => method === "recipient_link").length,
    },
    notes: data.notes.size,
    checkoutSessions: data.checkoutSessions.size,
    checkoutStarts: data.checkoutStarts.size,
    refundedBatches: data.refundedBatches.size,
    asterBlancheSessions: data.asterBlancheSessions.size,
    browserPurchases: data.browserPurchases.size,
    matchedBrowserPurchases: data.matchedBrowserPurchases.size,
  };
}

async function loadByIds<T>(collection: FirebaseFirestore.CollectionReference, ids: Iterable<string>): Promise<Map<string, T>> {
  const unique = Array.from(new Set(ids)).filter(id => SAFE_ID.test(id));
  const data = new Map<string, T>();
  for (let i = 0; i < unique.length; i += 25) {
    const docs = await Promise.all(unique.slice(i, i + 25).map(id => collection.doc(id).get()));
    for (const doc of docs) if (doc.exists) data.set(doc.id, doc.data() as T);
  }
  return data;
}

export async function buildStudioMeasurementReport(range: Range) {
  const factsRef = firestoreDb.collection(FINANCIAL_FACTS_COLLECTION);
  const batchesRef = firestoreDb.collection("weddingBatches");
  const inRange = (ref: FirebaseFirestore.CollectionReference, field: string, max: number) =>
    ref.where(field, ">=", range.start).where(field, "<", range.end).orderBy(field).limit(max + 1).get();
  const [eventDocs, factDocs, settledDocs, reservedDocs] = await Promise.all([
    inRange(firestoreDb.collection(TELEMETRY_V2_COLLECTION), "received_at", BROWSER_LIMIT),
    inRange(factsRef, "occurredAt", FINANCE_LIMIT),
    inRange(batchesRef, "settledAt", FINANCE_LIMIT),
    inRange(batchesRef, "createdAt", FINANCE_LIMIT),
  ]);
  if (eventDocs.size > BROWSER_LIMIT || [factDocs, settledDocs, reservedDocs].some(snap => snap.size > FINANCE_LIMIT)) {
    throw new Error("This report exceeds the read limit. Choose a shorter date range.");
  }

  const allFacts = factDocs.docs.map(doc => doc.data() as FinancialFactRecord & { providerRefundStatus?: string });
  const refundFacts = allFacts.filter(fact => fact.factType === "refund" &&
    fact.provider === "stripe" && fact.providerRefundStatus === "succeeded" && fact.paymentIntentId);
  const captureFacts = allFacts.filter(fact => fact.factType === "capture" && fact.operationId?.startsWith("wb_"));
  const sameWindowFacts = new Map(captureFacts.map(fact => [fact.factId, fact]));
  const relatedCaptureFacts = await loadByIds<FinancialFactRecord>(factsRef, [
    ...refundFacts.map(fact => "fact_cap_" + fact.paymentIntentId),
    ...settledDocs.docs.flatMap(doc => {
      const intent = doc.data().paymentIntentId;
      return typeof intent === "string" && !sameWindowFacts.has("fact_cap_" + intent)
        ? ["fact_cap_" + intent] : [];
    }),
  ]);
  const captureById = new Map([...sameWindowFacts, ...relatedCaptureFacts]);
  const batchData = new Map([...settledDocs.docs, ...reservedDocs.docs].map(doc => [doc.id, doc.data() as ReportBatch]));
  const otherBatches = await loadByIds<ReportBatch>(batchesRef,
    Array.from(captureById.values()).flatMap(fact =>
      fact.operationId?.startsWith("wb_") && !batchData.has(fact.operationId) ? [fact.operationId] : [],
    ));
  for (const [id, batch] of otherBatches) batchData.set(id, batch);
  const projects = await loadByIds<ReportProject>(firestoreDb.collection("weddingProjects"),
    Array.from(batchData.values()).flatMap(batch =>
      batch.projectId && (batch.studioProfile == null || batch.asterBlancheReferral === undefined) ? [batch.projectId] : [],
    ));
  const projectFor = (batch?: ReportBatch) => batch?.projectId ? projects.get(batch.projectId) : undefined;
  const studioFor = (batch?: ReportBatch) => resolveWeddingBatchStudio(batch ?? {}, projectFor(batch));

  const buckets = { wedding: emptyStudio(), corporate: emptyStudio(), kids: emptyStudio(), unknown: emptyStudio() };
  const browserPurchaseByBatch = new Map<string, { studio: MeasuredStudio; count: unknown; cents: unknown; currency: unknown }>();
  let firstVersionedEventAt: number | null = null;
  for (const doc of eventDocs.docs) {
    const event = doc.data() as EventV2Envelope;
    if (!isStudioFunnelEvent(event.event_name)) continue;
    const properties = event.properties || {};
    if (properties.measurementVersion !== STUDIO_MEASUREMENT_VERSION) {
      buckets.unknown.legacyBrowserEvents++;
      continue;
    }
    const studio = measuredStudio(properties.studio);
    if (studio === "unknown" || studio !== measuredStudioFromPath(event.route_template || "")) continue;
    if (event.consent_state === "denied" || event.consent_state === "gpc_restricted") continue;
    const sessionId = event.session_id;
    if (!sessionId) continue;
    const data = buckets[studio];
    if (firstVersionedEventAt === null) firstVersionedEventAt = event.received_at;
    if (event.event_name === "wedding_sample_started" && typeof properties.projectId === "string") {
      data.demoProjects.add(properties.projectId);
    }
    if (event.classification?.role === "known_bot" || event.classification?.role === "synthetic") {
      data.botSessions.add(sessionId);
      continue;
    }
    if (properties.testActivity === true || event.classification?.role !== "customer") {
      data.testSessions.add(sessionId);
      continue;
    }
    if (properties.sample === true) continue;

    const projectId = typeof properties.projectId === "string" ? properties.projectId : undefined;
    const batchId = typeof properties.batchId === "string" ? properties.batchId : undefined;
    switch (event.event_name) {
      case "wedding_landing_viewed":
        if (properties.hasExistingProject !== true && !event.degraded_identity) {
          data.eligibleSessions.add(sessionId);
          if (isAsterBlancheReferral(properties)) data.asterBlancheSessions.add(sessionId);
        }
        break;
      case "wedding_project_started":
        if (projectId) data.projectStarts.add(projectId);
        break;
      case "wedding_cover_saved":
        if (projectId) data.covers.add(projectId);
        break;
      case "wedding_recipient_saved":
        if (projectId && !data.recipients.has(projectId) &&
          (properties.recipientMethod === "manual" || properties.recipientMethod === "import" || properties.recipientMethod === "recipient_link")) {
          data.recipients.set(projectId, properties.recipientMethod);
        }
        break;
      case "wedding_note_approved":
        if (projectId) data.notes.add(projectId);
        break;
      case "wedding_checkout_started":
        if (batchId) {
          data.checkoutStarts.add(batchId);
          if (!event.degraded_identity) data.checkoutSessions.add(sessionId);
        }
        break;
      case "wedding_purchase_completed":
        if (batchId) {
          data.browserPurchases.add(batchId);
          if (!browserPurchaseByBatch.has(batchId)) {
            browserPurchaseByBatch.set(batchId, {
              studio, cents: properties.totalCents, count: properties.count, currency: properties.currency,
            });
          }
        }
        break;
    }
  }

  for (const doc of reservedDocs.docs) {
    const batch = batchData.get(doc.id);
    if (batch?.status === "canceled") buckets[studioFor(batch)].canceledBatches++;
  }

  function matches(batchId: string, batch: ReportBatch | undefined, fact: FinancialFactRecord) {
    return batch && fact.provider === "stripe" && fact.factType === "capture" &&
      fact.operationId === batchId && fact.providerObjectId === batch.paymentIntentId &&
      fact.amountCents === batch.capturedCents && fact.currency === "usd" &&
      (batch.paymentMode === undefined || fact.livemode === (batch.paymentMode === "live"));
  }

  for (const doc of settledDocs.docs) {
    const batch = batchData.get(doc.id);
    if (batch?.capturedCents && !captureById.has("fact_cap_" + batch.paymentIntentId)) {
      const data = buckets[studioFor(batch)];
      data.missingCaptureFacts++;
      data.missingCaptureCents += batch.capturedCents;
    }
  }

  const countedBatches = new Set<string>();
  const matchedIds: string[] = [];
  for (const fact of captureFacts) {
    const id = fact.operationId!;
    const batch = batchData.get(id);
    const studio = studioFor(batch);
    const data = buckets[studio];
    if (!batch || !matches(id, batch, fact) || countedBatches.has(id)) {
      data.unmatchedCaptureFacts++;
      data.unmatchedCaptureCents += fact.amountCents;
      continue;
    }
    countedBatches.add(id);
    matchedIds.push(id);
    data.capturedBatches++;
    data.capturedCents += fact.amountCents;
    data.capturedEnvelopes += batch.quote?.count || 0;
    if (typeof fact.stripeFeeCents === "number") {
      data.stripeFeeFacts++;
      data.stripeFeeCents += fact.stripeFeeCents;
    }
    if (typeof fact.supplierCostCents === "number") {
      data.supplierCostFacts++;
      data.supplierCostCents += fact.supplierCostCents;
    }
    const browser = browserPurchaseByBatch.get(id);
    if (browser && browser.studio === studio && browser.cents === fact.amountCents &&
      browser.count === batch.quote?.count && browser.currency === fact.currency) {
      data.matchedBrowserPurchases.add(id);
    }
    if (batch.quote?.lines?.some(line => line.householdId?.startsWith("sample_"))) {
      data.demoBatches++;
      continue;
    }
    if (!fact.livemode || batch.founderTest || fact.commercialKind === "founder_test") {
      data.testBatches++;
      data.testCents += fact.amountCents;
      continue;
    }
    if (fact.amountCents <= 0 || !["paid_customer", "discounted_paid"].includes(fact.commercialKind)) {
      data.otherBatches++;
      data.otherCents += fact.amountCents;
      continue;
    }
    if (batch.founderTest === false) {
      data.independentBatches++;
      data.independentCents += fact.amountCents;
    } else {
      data.legacyPaidBatches++;
      data.legacyPaidCents += fact.amountCents;
    }
    const project = projectFor(batch);
    const attribution = batch.attribution;
    const referral = !attribution?.optOut && !attribution?.gpc &&
      (batch.asterBlancheReferral ?? isAsterBlancheReferral(project?.attribution ?? attribution));
    if (referral) {
      data.asterBlanchePaidBatches++;
      data.asterBlanchePaidCents += fact.amountCents;
    }
  }

  for (const refund of refundFacts) {
    const capture = captureById.get("fact_cap_" + refund.paymentIntentId);
    const id = capture?.operationId;
    if (!id || !capture || !matches(id, batchData.get(id), capture) ||
      refund.livemode !== capture.livemode || refund.currency !== capture.currency) continue;
    const data = buckets[studioFor(batchData.get(id))];
    data.refundedBatches.add(id);
    data.refundedCents += refund.amountCents;
  }

  for (let i = 0; i < matchedIds.length; i += 20) {
    await Promise.all(matchedIds.slice(i, i + 20).map(async id => {
      const deliveryDocs = await batchesRef.doc(id).collection("deliveries").get();
      const data = buckets[studioFor(batchData.get(id))];
      let rejected = 0;
      let needsReview = false;
      for (const doc of deliveryDocs.docs) {
        const delivery = doc.data();
        const state = delivery.state || delivery.status;
        if (state === "rejected") rejected++;
        if (state === "quarantined" || delivery.holdReason === "destination_review") needsReview = true;
      }
      if (rejected) data.fulfillmentFailureBatches++;
      data.fulfillmentFailureEnvelopes += rejected;
      if (needsReview) data.deliveryReviewBatches++;
    }));
  }

  return {
    period: { from: range.from, through: range.through, timeZone: "UTC" as const },
    coverage: { version: STUDIO_MEASUREMENT_VERSION, firstVersionedEventAt },
    rows: STUDIOS.map(studio => publicSummary(studio, buckets[studio])),
  };
}

export type StudioMeasurementReport = Awaited<ReturnType<typeof buildStudioMeasurementReport>>;
