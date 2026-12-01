import assert from "node:assert/strict";
import { NextRequest } from "next/server";
import { POST as collect } from "../app/api/telemetry/route";
import { GET as readAdminReport } from "../app/api/admin/wedding/report/route";
import { firestoreDb, isFirestoreMock } from "../lib/firebase-admin";
import { recordPaymentCaptureFact, recordPaymentRefundFact } from "../lib/financial-ledger";
import { TELEMETRY_V2_COLLECTION } from "../lib/telemetry-v2";
import { isPrivateStudioEntry, STUDIO_MEASUREMENT_VERSION } from "../lib/wedding/measurement";
import { createWeddingProject, saveWeddingHousehold, saveWeddingProject, approveWeddingHouseholds, weddingState } from "../lib/wedding/project";
import type { WeddingActor } from "../lib/wedding/domain";
import { buildStudioMeasurementReport, studioReportRange } from "../lib/wedding/measurement-report";
import { STUDIO_PROFILES, type StudioProfileId } from "../lib/wedding/profiles";

const referral = { utmSource: "asterandblanche", utmMedium: "referral", utmCampaign: "card_back" };

async function main() {
  assert.ok(isFirestoreMock);
  assert.equal(isPrivateStudioEntry("/thank-you/batch-receipt", new URLSearchParams()), true);
  assert.equal(isPrivateStudioEntry("/send/group", new URLSearchParams("return=payment")), true);
  assert.equal(isPrivateStudioEntry("/thank-you/kids-birthday", new URLSearchParams(), "#wedding=fixture"), true);
  assert.equal(isPrivateStudioEntry("/thank-you/wedding", new URLSearchParams("utm_source=asterandblanche")), false);

  const project = await createWeddingProject("first-milestones", false, { profile: "kids" });
  const actor: WeddingActor = { ...project, role: "owner", verified: false, pilot: false };
  const projectDoc = (await weddingState(actor)).project;
  const front = { kind: projectDoc.cover.kind, id: projectDoc.cover.id, url: projectDoc.cover.url };
  assert.equal((await saveWeddingProject(actor, { revision: projectDoc.revision, patch: { cover: front } })).frontSaved, true);
  assert.equal((await saveWeddingProject(actor, { revision: projectDoc.revision + 1, patch: { cover: front } })).frontSaved, false);
  const householdId = "wh_manual_fixture";
  const patch = {
    envelopeName: "Fictional Recipient",
    firstName: "Fictional",
    lastName: "Recipient",
    insideName: "Fictional",
    identityConfirmed: true,
    insideNameConfirmed: true,
    address: { address1: "1 Fixture Lane", address2: "", city: "Boston", state: "MA", zip: "02108", country: "US" },
  };
  assert.equal((await saveWeddingHousehold(actor, { id: householdId, patch })).recipientMethod, null);
  assert.equal((await saveWeddingHousehold(actor, { id: householdId, revision: 1, patch: { ...patch, addressConfirmed: true } })).recipientMethod, "manual");
  assert.equal((await saveWeddingHousehold(actor, { id: householdId, revision: 2, patch: { ...patch, addressConfirmed: true } })).recipientMethod, null);
  assert.equal((await approveWeddingHouseholds(actor, { ids: [householdId], revisions: [3], mode: "individual" })).approvedRealNote, true);
  assert.equal((await approveWeddingHouseholds(actor, { ids: [householdId], revisions: [4], mode: "individual" })).approvedRealNote, false);
  const stage = process.env.STAGING_REVIEW_ONLY;
  delete process.env.STAGING_REVIEW_ONLY;
  const now = Date.now();
  const today = new Date(now).toISOString().slice(0, 10);
  const range = studioReportRange(today, today);
  assert.ok(range);
  assert.equal(studioReportRange("2026-11-31", "2026-12-01"), null);
  assert.equal(studioReportRange("2026-01-01", "2026-12-01"), null);
  assert.equal((await readAdminReport(new NextRequest(`http://localhost/api/admin/wedding/report?from=${today}&through=${today}`))).status, 403);

  let count = 0;
  async function emit(
    studio: StudioProfileId,
    eventName: string,
    properties: Record<string, unknown> = {},
    context: { actor?: string; consent?: string; gpc?: boolean; eventId?: string } = {},
  ) {
    const response = await collect(new NextRequest("http://localhost/api/telemetry", {
      method: "POST",
      headers: {
        "user-agent": "Mozilla/5.0 Mobile Safari",
        "x-forwarded-for": "192.0.2.100",
        "Content-Type": "application/json",
        ...(context.gpc ? { "sec-gpc": "1" } : {}),
      },
      body: JSON.stringify({
        event_name: eventName,
        schema_version: "v2.0",
        event_id: context.eventId || `event_fixture_${++count}`,
        session_id: context.actor || `session_${studio}`,
        route_template: STUDIO_PROFILES[studio].path + "?ignored=private#wedding=private",
        consent_state: context.consent || "granted",
        properties: { studio, measurementVersion: STUDIO_MEASUREMENT_VERSION, ...properties },
      }),
    }));
    assert.equal(response.status, 200, await response.clone().text());
    return response.json();
  }

  async function capture(studio: StudioProfileId | undefined, id: string, cents: number, test = false) {
    const batchId = "wb_" + id;
    const projectId = "wp_" + id;
    const paymentIntentId = "pi_" + id;
    const batchRef = firestoreDb.collection("weddingBatches").doc(batchId);
    await firestoreDb.collection("weddingProjects").doc(projectId).set({ id: projectId, profile: "wedding" });
    await batchRef.set({
      id: batchId,
      projectId,
      ...(studio === undefined ? {} : { studioProfile: studio, founderTest: test }),
      createdAt: now,
      settledAt: now,
      status: "held",
      paymentIntentId,
      capturedCents: cents,
      paymentMode: test ? "stripe_test" : "live",
      quote: { count: 1, lines: [{ householdId: "wh_fixture" }] },
      ...(id === "corporate" ? { asterBlancheReferral: true } : {}),
    });
    const args = {
      operationId: batchId,
      paymentIntentId,
      amountCents: cents,
      livemode: !test,
      occurredAt: now,
      ...(id === "corporate" ? { stripeFeeCents: 56, supplierCostCents: 488 } : {}),
    };
    assert.equal((await recordPaymentCaptureFact(args)).duplicate, false);
    assert.equal((await recordPaymentCaptureFact(args)).duplicate, true);
    return { batchRef, batchId, paymentIntentId };
  }

  for (const studio of ["wedding", "kids", "corporate"] as const) {
    const info = await capture(studio, studio, 900);
    const projectId = "wp_" + studio;
    const landingProperties = studio === "corporate" ? referral : {};
    await emit(studio, "wedding_landing_viewed", landingProperties);
    await emit(studio, "wedding_landing_viewed", landingProperties);
    await emit(studio, "wedding_project_started", { projectId });
    await emit(studio, "wedding_cover_saved", { projectId });
    await emit(studio, "wedding_recipient_saved", {
      projectId,
      recipientMethod: studio === "kids" ? "manual" : "import",
      artwork: "/private/photo.png",
      note: "Synthetic note text",
      recipientAddress: "Synthetic private street",
    });
    await emit(studio, "wedding_note_approved", { projectId });
    await emit(studio, "wedding_checkout_started", { batchId: info.batchId });
    await emit(studio, "wedding_purchase_completed", { batchId: info.batchId, totalCents: 900, currency: "usd", count: 1 });
    await emit(studio, "wedding_purchase_completed", { batchId: info.batchId, totalCents: 900, currency: "usd", count: 1 });
    if (studio === "corporate") {
      await info.batchRef.collection("deliveries").doc("fixture").set({ state: "rejected" });
      await recordPaymentRefundFact({
        paymentIntentId: info.paymentIntentId,
        refundId: "re_corporate",
        amountCents: 300,
        livemode: true,
        providerRefundStatus: "succeeded",
        occurredAt: now,
      });
    }
  }
  assert.equal((await emit("wedding", "wedding_landing_viewed", referral, { actor: "denied", consent: "denied" })).suppressed, true);
  assert.equal((await emit("wedding", "wedding_landing_viewed", referral, { actor: "gpc", gpc: true })).suppressed, true);
  await emit("kids", "wedding_sample_started", { sample: true, projectId: "wp_demo" });
  await emit("kids", "wedding_landing_viewed", { testActivity: true }, { actor: "founder" });
  await emit("kids", "wedding_landing_viewed", { hasExistingProject: true }, { actor: "resume" });
  await emit("kids", "wedding_checkout_started", { batchId: "wb_canceled" });
  await firestoreDb.collection("weddingBatches").doc("wb_canceled").set({
    studioProfile: "kids", createdAt: now, status: "canceled", capturedCents: 0,
  });
  await capture("wedding", "test", 900, true);
  await capture(undefined, "old_wedding", 1800);
  await recordPaymentCaptureFact({ paymentIntentId: "pi_missing", operationId: "wb_missing", amountCents: 4500, livemode: true, occurredAt: now });
  await firestoreDb.collection("weddingBatches").doc("wb_missing_fact").set({
    projectId: "wp_missing",
    createdAt: now,
    settledAt: now,
    paymentIntentId: "pi_missing_fact",
    capturedCents: 2000,
  });

  const savedEvents = await firestoreDb.collection(TELEMETRY_V2_COLLECTION).get();
  const saved = JSON.stringify(savedEvents.docs.map(doc => doc.data()));
  for (const privateText of ["ignored=", "#wedding", "private/photo", "Synthetic note", "Synthetic private street", '"session_id":"denied"', '"session_id":"gpc"']) {
    assert.ok(!saved.includes(privateText), privateText);
  }
  const report = await buildStudioMeasurementReport(range);
  const [wedding, group, kids, unknown] = report.rows;
  assert.deepEqual(report.period, { from: today, through: today, timeZone: "UTC" });
  for (const studio of [wedding, group, kids]) {
    assert.equal(studio.eligibleSessions, 1);
    assert.equal(studio.projectStarts, 1);
    assert.equal(studio.covers, 1);
    assert.equal(studio.recipients, 1);
    assert.equal(studio.notes, 1);
    assert.equal(studio.independentBatches, 1);
    assert.equal(studio.independentCents, 900);
    assert.equal(studio.browserPurchases, 1);
    assert.equal(studio.matchedBrowserPurchases, 1);
  }
  assert.equal(group.refundedCents, 300);
  assert.equal(group.stripeFeeFacts, 1);
  assert.equal(group.stripeFeeCents, 56);
  assert.equal(group.supplierCostFacts, 1);
  assert.equal(group.supplierCostCents, 488);
  assert.equal(group.fulfillmentFailureEnvelopes, 1);
  assert.equal(group.asterBlanchePaidCents, 900);
  assert.equal(group.asterBlancheSessions, 1);
  assert.equal(kids.recipientMethods.manual, 1);
  assert.equal(kids.demoProjects, 1);
  assert.equal(kids.testSessions, 1);
  assert.equal(kids.checkoutStarts, 2);
  assert.equal(kids.canceledBatches, 1);
  assert.equal(wedding.testCents, 900);
  assert.equal(wedding.legacyPaidCents, 1800);
  assert.equal(wedding.capturedCents, 3600);
  assert.equal(unknown.unmatchedCaptureCents, 4500);
  assert.equal(unknown.missingCaptureFacts, 1);
  assert.equal(unknown.missingCaptureCents, 2000);
  assert.ok(report.coverage.firstVersionedEventAt);
  if (stage !== undefined) process.env.STAGING_REVIEW_ONLY = stage;
  console.log("Studio funnel, privacy, UTM tags, settlement controls, and financial report passed.");
}

void main();
