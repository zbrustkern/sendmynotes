import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { POST as postPromotions } from "../app/api/admin/promotions/route";
import { ADMIN_COOKIE_NAME, generateAdminSessionToken } from "../lib/admin-auth";
import { firestoreDb, isFirestoreMock } from "../lib/firebase-admin";
import { offerAllowanceFits, offerBalance, offerBalanceRef, offerCutoverRef } from "../lib/offer-balances";
import {
  buildSyntheticPromotionBasket,
  EMPTY_PROMOTION_BALANCE,
  evaluatePromotion,
  PROMOTION_SELECTION,
  type PromotionPolicy,
} from "../lib/promotions-v2";
import {
  maximumPromotionOrderSubsidy,
  parsePromotionPolicy,
  policyNeedsBudget,
  verifyPromotionPayableDomain,
} from "../lib/promotions-v2-policy";
import { priceWeddingSelection } from "../lib/wedding/finance";
import { finalizeWeddingPromotion, prepareWeddingPromotion } from "../lib/wedding/promotion";
import { WeddingError } from "../lib/wedding/server";
import { WEDDING_PRICE_VERSION, LEGACY_WEDDING_PRICE_VERSION } from "../lib/wedding-pricing";
import { withSafeTestHarness } from "../lib/testing/safe-harness";
import { BespokeOfferEditor } from "../components/admin/BespokeOfferEditor";

const NOW = Date.UTC(2026, 11, 2, 12, 0, 0);
const RUN_SUFFIX = Math.random().toString(36).slice(2, 8).toUpperCase();
const PROJECT_ID = `synthetic-wedding-rate-lock-${RUN_SUFFIX}`;
const RATE_LOCK_CODE = `LOCK650_${RUN_SUFFIX}`;
const ACTOR_EMAIL = "synthetic-rate-lock-admin@example.invalid";

function makeRateLockPolicy(overrides: Partial<PromotionPolicy> = {}): PromotionPolicy {
  return {
    id: "policy-rate-lock-r1",
    campaignId: "campaign-rate-lock",
    workflow: "wedding",
    scheduleVersion: WEDDING_PRICE_VERSION,
    countryCodes: ["US", "CA"],
    match: "matching",
    minimumQuantity: 1,
    audience: "project",
    projectId: PROJECT_ID,
    chargeTypes: ["card_base"],
    benefit: { type: "locked_unit_rate", unitCents: 650 },
    maxUnitsPerProject: 100,
    payableFloor: "reject",
    selectionStrategy: PROMOTION_SELECTION,
    ...overrides,
  };
}

function testSplitBatch100CardWedding() {
  const policy = makeRateLockPolicy();

  // Batch 1: 1 card at $9.00 -> locked at $6.50, saves $2.50, 99 remaining
  const batch1 = evaluatePromotion(
    policy,
    buildSyntheticPromotionBasket(policy, { countryCode: "US", count: 1, previouslyPurchased: 0 }),
    NOW,
    { project: { ...EMPTY_PROMOTION_BALANCE } },
  );
  assert.equal(batch1.eligible, true);
  assert.equal(batch1.reason, "applied");
  assert.equal(batch1.grossCents, 900);
  assert.equal(batch1.discountCents, 250);
  assert.equal(batch1.netCents, 650);
  assert.equal(batch1.selectedUnits, 1);
  assert.equal(batch1.remainingProjectUnits, 99);

  // Batch 2: 60 cards at $430 -> locked at $6.50, saves $40.00, 39 remaining
  const batch2 = evaluatePromotion(
    policy,
    buildSyntheticPromotionBasket(policy, { countryCode: "US", count: 60, previouslyPurchased: 1 }),
    NOW,
    { project: { ...EMPTY_PROMOTION_BALANCE, spentUses: 1, spentCents: 250, spentUnits: 1 } },
  );
  assert.equal(batch2.eligible, true);
  assert.equal(batch2.grossCents, 43000);
  assert.equal(batch2.discountCents, 4000);
  assert.equal(batch2.netCents, 60 * 650);
  assert.equal(batch2.selectedUnits, 60);
  assert.equal(batch2.remainingProjectUnits, 39);
  assert.ok(batch2.lines.every((line) => line.netCents === 650 && [66,67].includes(line.discountCents)));

  // Batch 3: 39 cards at $283 -> locked at $6.50, saves $29.50, 0 remaining
  const batch3 = evaluatePromotion(
    policy,
    buildSyntheticPromotionBasket(policy, { countryCode: "US", count: 39, previouslyPurchased: 61 }),
    NOW,
    { project: { ...EMPTY_PROMOTION_BALANCE, spentUses: 2, spentCents: 4250, spentUnits: 61 } },
  );
  assert.equal(batch3.eligible, true);
  assert.equal(batch3.grossCents, 28300);
  assert.equal(batch3.discountCents, 2950);
  assert.equal(batch3.netCents, 39 * 650);
  assert.equal(batch3.selectedUnits, 39);
  assert.equal(batch3.remainingProjectUnits, 0);

  // Batch 4: 101st card rejected with project_limit
  const batch4 = evaluatePromotion(
    policy,
    buildSyntheticPromotionBasket(policy, { countryCode: "US", count: 1, previouslyPurchased: 100 }),
    NOW,
    { project: { ...EMPTY_PROMOTION_BALANCE, spentUses: 3, spentCents: 7200, spentUnits: 100 } },
  );
  assert.equal(batch4.eligible, false);
  assert.equal(batch4.reason, "project_limit");
  assert.equal(batch4.discountCents, 0);
  assert.equal(batch4.netCents, 900);
  assert.equal(batch4.remainingProjectUnits, 0);
}

function testPartialCapBoundaryAndCodeMaxUnits() {
  const policy = makeRateLockPolicy({ maxUnitsPerProject: 100 });

  // 5 remaining project units on a 12-card checkout ($94 ordinary total):
  // ONLY the first 5 cards (by ordinal) lock at $6.50, other 7 keep their allocated base.
  const partialProject = evaluatePromotion(
    policy,
    buildSyntheticPromotionBasket(policy, { countryCode: "US", count: 12, previouslyPurchased: 95 }),
    NOW,
    { project: { ...EMPTY_PROMOTION_BALANCE, spentUses: 2, spentUnits: 95, spentCents: 5000 } },
  );
  assert.equal(partialProject.eligible, true);
  assert.equal(partialProject.grossCents, 9400);
  assert.equal(partialProject.discountCents, 4 * 134 + 133);
  assert.equal(partialProject.netCents, 5 * 650 + 7 * 783);
  assert.equal(partialProject.eligibleUnits, 12);
  assert.equal(partialProject.selectedUnits, 5);
  assert.equal(partialProject.remainingProjectUnits, 0);
  assert.deepEqual(
    partialProject.lines.map((line) => line.netCents),
    [650, 650, 650, 650, 650, 783, 783, 783, 783, 783, 783, 783],
  );

  // Also test code.maxUnits and campaign.maxUnits capping and exhaustion.
  const partialByCodeUnits = evaluatePromotion(
    policy,
    buildSyntheticPromotionBasket(policy, { countryCode: "US", count: 12, previouslyPurchased: 0 }),
    NOW,
    {
      project: { ...EMPTY_PROMOTION_BALANCE },
      code: { ...EMPTY_PROMOTION_BALANCE, spentUnits: 97, maxUnits: 100 },
    },
  );
  assert.equal(partialByCodeUnits.eligible, true);
  assert.equal(partialByCodeUnits.selectedUnits, 3);
  assert.equal(partialByCodeUnits.discountCents, 3 * 134);
  assert.equal(partialByCodeUnits.netCents, 3 * 650 + 784 + 8 * 783);

  const exhaustedByCampaignUnits = evaluatePromotion(
    policy,
    buildSyntheticPromotionBasket(policy, { countryCode: "US", count: 1, previouslyPurchased: 0 }),
    NOW,
    {
      project: { ...EMPTY_PROMOTION_BALANCE },
      campaign: { ...EMPTY_PROMOTION_BALANCE, spentUnits: 100, maxUnits: 100 },
    },
  );
  assert.equal(exhaustedByCampaignUnits.eligible, false);
  assert.equal(exhaustedByCampaignUnits.reason, "use_limit");
}

function testInternationalSurchargePreserved() {
  const policy = makeRateLockPolicy({ maxUnitsPerProject: 100 });

  // Single Canadian envelope: $9.00 base -> $6.50 locked base + $5.00 untouched surcharge = $11.50
  const intlSingle = evaluatePromotion(
    policy,
    buildSyntheticPromotionBasket(policy, { countryCode: "CA", count: 1 }),
    NOW,
  );
  assert.equal(intlSingle.eligible, true);
  assert.equal(intlSingle.cardBaseCents, 900);
  assert.equal(intlSingle.surchargeCents, 500);
  assert.equal(intlSingle.grossCents, 1400);
  assert.equal(intlSingle.discountCents, 250);
  assert.equal(intlSingle.netCents, 1150);
  const [line] = intlSingle.lines;
  const basePart = line.components.find((c) => c.chargeType === "card_base")!;
  const mailingPart = line.components.find((c) => c.chargeType === "destination_surcharge")!;
  assert.equal(basePart.discountCents, 250);
  assert.equal(basePart.netCents, 650);
  assert.equal(mailingPart.discountCents, 0);
  assert.equal(mailingPart.netCents, 500);

  // Mixed US + CA 15-card batch ($115 base): total base savings $17.50; CA cards still pay +$5.00 mailing.
  const mixed = evaluatePromotion(
    policy,
    buildSyntheticPromotionBasket(policy, {
      countryCode: "US",
      count: 15,
      countryCodes: [...Array(12).fill("US"), "CA", "CA", "CA"],
    }),
    NOW,
  );
  assert.equal(mixed.eligible, true);
  assert.equal(mixed.discountCents, 1750);
  assert.equal(mixed.netCents, 15 * 650 + 3 * 500);
  assert.deepEqual(
    mixed.lines.slice(12).map((item) => item.netCents),
    [1150, 1150, 1150],
  );
}

function testAlreadyAtOrBelowRateReturnsNoSavings() {
  const lock710 = makeRateLockPolicy({ benefit: { type: "locked_unit_rate", unitCents: 710 } });

  // 100 cards averaging $7.10 with a $7.10 lock -> no_savings
  const hundred = evaluatePromotion(
    lock710,
    buildSyntheticPromotionBasket(lock710, { countryCode: "US", count: 100 }),
    NOW,
  );
  assert.equal(hundred.eligible, false);
  assert.equal(hundred.reason, "no_savings");
  assert.equal(hundred.discountCents, 0);
  assert.equal(hundred.netCents, 100 * 710);
  assert.equal(hundred.remainingProjectUnits, 100, "no_savings does not consume project units");

  // 30 cards at $220 with a $7.50 lock -> no_savings (never increases price!)
  const lock750 = makeRateLockPolicy({ benefit: { type: "locked_unit_rate", unitCents: 750 } });
  const thirty = evaluatePromotion(
    lock750,
    buildSyntheticPromotionBasket(lock750, { countryCode: "US", count: 30 }),
    NOW,
  );
  assert.equal(thirty.eligible, false);
  assert.equal(thirty.reason, "no_savings");
  assert.equal(thirty.discountCents, 0);
  assert.equal(thirty.netCents, 22000);
}

function testPolicyValidationAndDomainBounds() {
  const validRaw = {
    workflow: "wedding",
    scheduleVersion: WEDDING_PRICE_VERSION,
    countryCodes: ["US", "CA"],
    match: "matching",
    minimumQuantity: 1,
    audience: "project",
    projectId: PROJECT_ID,
    chargeTypes: ["card_base"],
    benefit: { type: "locked_unit_rate", unitCents: 650 },
    maxUnitsPerProject: 100,
    payableFloor: "reject",
  };

  // Valid policy parses cleanly and passes payable domain & subsidy check
  const parsed = parsePromotionPolicy(validRaw, "camp-1", "camp-1_r1");
  assert.deepEqual(parsed.benefit, { type: "locked_unit_rate", unitCents: 650 });
  assert.equal(policyNeedsBudget(parsed, "public"), true, "locked_unit_rate always requires finite budget");
  verifyPromotionPayableDomain(parsed);
  // Maximum single-order subsidy for $6.50 lock: 100 cards averaging $7.10 save $60.00
  assert.equal(maximumPromotionOrderSubsidy(parsed), 6000);

  // Open-ended rate-lock (no maxUnitsPerProject, no maxUnitsPerOrder + maxUses) rejected
  assert.throws(
    () => parsePromotionPolicy({ ...validRaw, maxUnitsPerProject: undefined }, "camp-1", "camp-1_r1"),
    /finite card cap/i,
  );

  // maxUnitsPerOrder alone without maxUses is still open-ended -> rejected
  assert.throws(
    () => parsePromotionPolicy({ ...validRaw, maxUnitsPerProject: undefined, maxUnitsPerOrder: 25 }, "camp-1", "camp-1_r1"),
    /finite card cap/i,
  );

  // maxUnitsPerOrder + maxUses bounded -> accepted
  const boundedByOrderAndUses = parsePromotionPolicy(
    { ...validRaw, maxUnitsPerProject: undefined, maxUnitsPerOrder: 25 },
    "camp-1",
    "camp-1_r1",
    { maxUses: 4 },
  );
  assert.equal(boundedByOrderAndUses.maxUnitsPerOrder, 25);

  // maxUnitsPerProject > 250 rejected
  assert.throws(
    () => parsePromotionPolicy({ ...validRaw, maxUnitsPerProject: 251 }, "camp-1", "camp-1_r1"),
    /between 1 and 250/i,
  );

  // destination_surcharge in chargeTypes rejected (both alone and combined)
  assert.throws(
    () => parsePromotionPolicy({ ...validRaw, chargeTypes: ["destination_surcharge"] }, "camp-1", "camp-1_r1"),
    /card_base/i,
  );
  assert.throws(
    () => parsePromotionPolicy({ ...validRaw, chargeTypes: ["card_base", "destination_surcharge"] }, "camp-1", "camp-1_r1"),
    /card_base/i,
  );

  // Runtime fail-closed if a malformed locked_unit_rate policy with destination_surcharge reaches evaluatePromotion
  const malformedRuntime = makeRateLockPolicy({ chargeTypes: ["card_base", "destination_surcharge"] });
  const malformedEval = evaluatePromotion(
    malformedRuntime,
    buildSyntheticPromotionBasket(malformedRuntime, { countryCode: "CA", count: 1 }),
    NOW,
  );
  assert.equal(malformedEval.eligible, false);
  assert.equal(malformedEval.reason, "unavailable");

  // Non-wedding workflow rejected
  assert.throws(
    () => parsePromotionPolicy(
      {
        ...validRaw,
        workflow: "single",
        scheduleVersion: "base900-international500-v1",
        audience: "any",
        projectId: undefined,
        maxUnitsPerProject: undefined,
        maxUnitsPerOrder: 1,
      },
      "camp-1",
      "camp-1_r1",
      { maxUses: 5 },
    ),
    /multi-card studio/i,
  );

  // unitCents bounds (50..899 strictly below $9.00 base)
  assert.throws(
    () => parsePromotionPolicy({ ...validRaw, benefit: { type: "locked_unit_rate", unitCents: 49 } }, "camp-1", "camp-1_r1"),
    /between 50 and 899/i,
  );
  assert.throws(
    () => parsePromotionPolicy({ ...validRaw, benefit: { type: "locked_unit_rate", unitCents: 900 } }, "camp-1", "camp-1_r1"),
    /between 50 and 899/i,
  );

  // offerAllowanceFits enforces maxUnits independently
  const projectCounter = {
    ref: { id: "proj-counter" } as any,
    kind: "project" as const,
    data: offerBalance({ spentUnits: 95, heldUnits: 0, spentCents: 5000, heldCents: 0 }),
    maxUnits: 100,
    maxCents: 25000,
  };
  assert.equal(
    offerAllowanceFits(projectCounter, { id: "proj-counter", kind: "project", uses: 1, cents: 500, units: 5 }),
    true,
  );
  assert.equal(
    offerAllowanceFits(projectCounter, { id: "proj-counter", kind: "project", uses: 1, cents: 600, units: 6 }),
    false,
  );
}

async function testTransactionalHoldReleaseConsumeAndNoStacking() {
  await withSafeTestHarness(async () => {
    assert(isFirestoreMock, "Rate-lock integration tests must run on the isolated local Firestore mock.");
    (process.env as Record<string, string>).NODE_ENV = "test";
    process.env.ADMIN_AUTHORIZED_EMAILS = ACTOR_EMAIL;
    process.env.PROMOTION_PRIVATE_KEY = "synthetic-rate-lock-key-sprint-0038-phase2a";
    process.env.WEDDING_CHECKOUT_ENABLED = "true";
    process.env.PROMOTION_WEDDING_CHECKOUT_READY = "true";
    process.env.STAGING_REVIEW_ONLY = "true";
    process.env.STRIPE_SECRET_KEY = "sk_test_rate_lock_fixture";
    process.env.SMN_TEST_DATA_DIR = process.env.SMN_TEST_DATA_DIR || path.join(os.tmpdir(), "smn-rate-lock-test");
    await offerCutoverRef().set({ state: "active", cutoverAt: Date.now() - 1_000 });

    const adminPost = async (body: Record<string, unknown>) => {
      const response = await postPromotions(new NextRequest("http://localhost:3000/api/admin/promotions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: `${ADMIN_COOKIE_NAME}=${generateAdminSessionToken(ACTOR_EMAIL)}`,
        },
        body: JSON.stringify(body),
      }));
      return { status: response.status, data: await response.json() };
    };

    // 1. Save, preview, and publish a capped $6.50/card rate lock up to 100 cards via admin API
    const save = await adminPost({
      action: "draft-save",
      name: "Wedding $6.50 rate lock (100 cards)",
      distribution: "private",
      code: RATE_LOCK_CODE,
      budgetCents: 25000,
      policy: {
        workflow: "wedding",
        scheduleVersion: WEDDING_PRICE_VERSION,
        countryCodes: ["US", "CA"],
        match: "matching",
        minimumQuantity: 1,
        audience: "project",
        projectId: PROJECT_ID,
        chargeTypes: ["card_base"],
        benefit: { type: "locked_unit_rate", unitCents: 650 },
        maxUnitsPerProject: 100,
        payableFloor: "reject",
      },
    });
    assert.equal(save.status, 200, JSON.stringify(save.data));
    const campaignId = save.data.campaign.id as string;

    const preview = await adminPost({
      action: "draft-preview",
      campaignId,
      revision: 1,
      scenario: { countryCode: "US", count: 12, previouslyUsedUnits: 95 },
    });
    assert.equal(preview.status, 200, JSON.stringify(preview.data));
    assert.equal(preview.data.publicationAvailable, true, JSON.stringify(preview.data));
    assert.equal(preview.data.maximumOrderSubsidyCents, 6000);
    // countryCodes sorts alphabetically to ["CA", "US"], so qualifying previews 1 CA card ($6.50 base + $5.00 mailing = $11.50).
    assert.equal(preview.data.previews.qualifying.discountCents, 250);
    assert.equal(preview.data.previews.qualifying.netCents, 1150);
    assert.equal(preview.data.previews.qualifying.remainingProjectUnits, 99);
    assert.equal(preview.data.previews.largest.reason, "applied");
    assert.equal(preview.data.previews.custom.selectedUnits, 5);
    assert.equal(preview.data.previews.custom.netCents, 5 * 650 + 7 * 783);

    const published = await adminPost({
      action: "draft-publish",
      campaignId,
      revision: 1,
      previewToken: preview.data.previewToken,
      reason: "Sprint 0038 rate-lock verification",
    });
    assert.equal(published.status, 200, JSON.stringify(published.data));
    const code = published.data.issued.code as string;
    assert.equal(code, RATE_LOCK_CODE);

    const actor = {
      projectId: PROJECT_ID,
      actorId: "owner-1",
      role: "owner" as const,
      uid: "owner-uid-1",
      verified: true,
      pilot: false,
      canPay: true,
    };

    const makeRows = (count: number, offset = 0, country = "US") =>
      Array.from({ length: count }, (_, idx) => ({
        id: `hh-${offset + idx + 1}`,
        country,
        region: country === "US" ? "IL" : "ON",
        postal: country === "US" ? "60045" : "M5V 2T6",
        contentHash: `hash-${offset + idx + 1}`,
        revision: 1,
      }));

    // Existing offers keep their authorized project, cap, benefit and balance IDs.
    const { PROMOTION_POLICIES, readPromotionForCode } = await import("../lib/promotions-v2-store");
    const active = await readPromotionForCode(code);
    assert.ok(active);
    const policyRef = firestoreDb.collection(PROMOTION_POLICIES).doc(active.policy.id);
    await policyRef.update({scheduleVersion: LEGACY_WEDDING_PRICE_VERSION});
    const legacyOffer = await firestoreDb.runTransaction(tx =>
      prepareWeddingPromotion(tx, actor, priceWeddingSelection(PROJECT_ID,0,makeRows(12)),code));
    assert.equal(legacyOffer.quote.totalCents,7800);
    assert.equal(legacyOffer.quote.promotion?.policyVersionId,active.policy.id);
    await assert.rejects(firestoreDb.runTransaction(tx =>
      prepareWeddingPromotion(tx, actor, priceWeddingSelection(PROJECT_ID,0,makeRows(101)),code)),/unavailable/);
    await policyRef.update({scheduleVersion: WEDDING_PRICE_VERSION});

    // 2. Stacking guard: quote with savedPlan (pricePlan) fails closed with offer_unavailable
    const plannedQuote = priceWeddingSelection(
      PROJECT_ID,
      0,
      makeRows(10),
      undefined,
      { revision: 1, unitCents: 650, expiresAt: Date.now() + 86_400_000 },
    );
    await assert.rejects(
      () => firestoreDb.runTransaction((tx) => prepareWeddingPromotion(tx, actor, plannedQuote, code)),
      (err: unknown) => err instanceof WeddingError && err.code === "offer_unavailable",
      "Promo code must fail closed when a saved pricePlan is present",
    );

    // Also fail closed if savedPlan metadata was stripped from a non-ordinary-rate quote
    const { savedPlan: _stripped, ...strippedQuote } = plannedQuote;
    await assert.rejects(
      () => firestoreDb.runTransaction((tx) => prepareWeddingPromotion(tx, actor, strippedQuote as any, code)),
      (err: unknown) => err instanceof WeddingError && err.code === "offer_unavailable",
      "Promo code must fail closed if quote line baseCents diverge from ordinary flat-volume rate",
    );

    const projectBalanceRef = offerBalanceRef("project", campaignId, PROJECT_ID);

    // 3. Hold -> Release (cancel) restores unit allowance completely
    const cancelBase = priceWeddingSelection(PROJECT_ID, 0, makeRows(10));
    const heldForCancel = await firestoreDb.runTransaction(async (tx) => {
      const prepared = await prepareWeddingPromotion(tx, actor, cancelBase, code);
      prepared.reserve();
      return prepared;
    });
    assert.equal(heldForCancel.quote.totalCents, 10 * 650);
    assert.equal(heldForCancel.quote.promotion?.remainingProjectUnits, 90);
    assert.equal((await projectBalanceRef.get()).data()?.heldUnits, 10);
    assert.equal((await projectBalanceRef.get()).data()?.spentUnits, 0);

    await firestoreDb.runTransaction(async (tx) => {
      await finalizeWeddingPromotion(
        tx,
        { id: "wb_cancel_1", quote: heldForCancel.quote, promotionDeltas: heldForCancel.deltas },
        "release",
      );
    });
    const afterRelease = (await projectBalanceRef.get()).data();
    assert.equal(afterRelease?.heldUnits, 0, "cancel/release restores held units");
    assert.equal(afterRelease?.spentUnits, 0);
    assert.equal(afterRelease?.heldCents, 0);

    // 4. Transactional split-batch consumption: 1 -> 60 -> 39 -> 101st fails
    const consumeBatch = async (batchId: string, count: number, previouslyPurchased: number) => {
      const base = priceWeddingSelection(PROJECT_ID, previouslyPurchased, makeRows(count, previouslyPurchased));
      const held = await firestoreDb.runTransaction(async (tx) => {
        const prepared = await prepareWeddingPromotion(tx, actor, base, code);
        prepared.reserve();
        return prepared;
      });
      await firestoreDb.runTransaction(async (tx) => {
        await finalizeWeddingPromotion(
          tx,
          { id: batchId, quote: held.quote, promotionDeltas: held.deltas },
          "consume",
          `pi_${batchId}`,
        );
      });
      return held.quote;
    };

    const q1 = await consumeBatch(`wb_split_1_${RUN_SUFFIX}`, 1, 0);
    assert.equal(q1.totalCents, 650);
    assert.equal(q1.promotion?.savingsCents, 250);
    assert.equal(q1.promotion?.remainingProjectUnits, 99);

    // Confirm refund does NOT restore spent unit allowance
    const redemption1Ref = firestoreDb.collection("offer_redemptions").doc(`redemption_wb_split_1_${RUN_SUFFIX}`);
    const redemption1 = (await redemption1Ref.get()).data();
    assert.equal(redemption1?.refundRestoredUsage, false);
    await redemption1Ref.update({ refunded: true, refundAmountCents: 650, refundRestoredUsage: false });
    assert.equal((await projectBalanceRef.get()).data()?.spentUnits, 1, "refund never restores spent units");

    const q2 = await consumeBatch(`wb_split_2_${RUN_SUFFIX}`, 60, 1);
    assert.equal(q2.totalCents, 60 * 650);
    assert.equal(q2.promotion?.savingsCents, 4000);
    assert.equal(q2.promotion?.remainingProjectUnits, 39);

    const q3 = await consumeBatch(`wb_split_3_${RUN_SUFFIX}`, 39, 61);
    assert.equal(q3.totalCents, 39 * 650);
    assert.equal(q3.promotion?.savingsCents, 2950);
    assert.equal(q3.promotion?.remainingProjectUnits, 0);

    const balanceAfter100 = (await projectBalanceRef.get()).data();
    assert.equal(balanceAfter100?.spentUnits, 100);
    assert.equal(balanceAfter100?.heldUnits, 0);
    assert.equal(balanceAfter100?.spentCents, 7200);

    // 101st card fails closed with offer_unavailable
    const base101 = priceWeddingSelection(PROJECT_ID, 100, makeRows(1, 100));
    await assert.rejects(
      () => firestoreDb.runTransaction((tx) => prepareWeddingPromotion(tx, actor, base101, code)),
      (err: unknown) => err instanceof WeddingError && err.code === "offer_unavailable",
      "101st card must be rejected once 100-card cap is consumed",
    );
  });
}

function testAdminEditorRendersRateLockPreset() {
  const html = renderToStaticMarkup(React.createElement(BespokeOfferEditor));
  assert.ok(html.includes("Wedding · lock $6.50/card up to 100 cards"), "Missing rate-lock template preset button");
  assert.ok(html.includes("Locked rate per card (cents)"), "Missing locked_unit_rate benefit option");
}

async function main() {
  testSplitBatch100CardWedding();
  testPartialCapBoundaryAndCodeMaxUnits();
  testInternationalSurchargePreserved();
  testAlreadyAtOrBelowRateReturnsNoSavings();
  testPolicyValidationAndDomainBounds();
  await testTransactionalHoldReleaseConsumeAndNoStacking();
  testAdminEditorRendersRateLockPreset();
  console.log("All wedding rate-lock promotion unit and transactional integration tests passed.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
