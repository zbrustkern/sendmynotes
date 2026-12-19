import {quoteAfterReview} from "./support/wedding-selection";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type Stripe from "stripe";
import { quoteWeddingBatch, LEGACY_WEDDING_PRICE_VERSION, flatCardRate } from "../lib/wedding-pricing";
import {
  digest,
  priceWeddingSelection,
  type WeddingTaxCalculator,
} from "../lib/wedding/finance";
import {
  newWeddingHousehold,
  weddingApprovalFingerprint,
  type WeddingActor,
  type WeddingProject,
} from "../lib/wedding/domain";

async function main() {
  Object.assign(process.env, {
    NODE_ENV: "test",
    SMN_TEST_DATA_DIR:
      process.env.SMN_TEST_DATA_DIR ||
      mkdtempSync(join(tmpdir(), "wedding-finance-")),
    WEDDING_CHECKOUT_ENABLED: "true",
    PROMOTION_WEDDING_CHECKOUT_READY: "true",
    STAGING_REVIEW_ONLY: "true",
    INTERNATIONAL_MAILING_PREVIEW: "true",
    STRIPE_SECRET_KEY: "sk_test_wedding_fixture",
    STRIPE_PUBLISHABLE_KEY: "pk_test_wedding_fixture",
  });
  const { firestoreDb: db, isFirestoreMock } = await import(
    "../lib/firebase-admin"
  );
  assert.ok(isFirestoreMock, "Use the isolated Firestore fixture.");
  await db.collection("offer_migrations").doc("sprint_0033").set({ state: "active", cutoverAt: Date.now() });
  const { getStripeClient, setStripeClientFactoryForTests } = await import("../lib/stripe");
  const { NextRequest } = await import("next/server");
  const { POST: receiveStripeEvent } = await import("../app/api/webhooks/stripe/route");
  const localSecret = randomBytes(32).toString("hex");
  process.env.STRIPE_WEBHOOK_SECRET = localSecret;
  for (const bypass of [false, true]) {
    process.env.TEST_BYPASS_WEBHOOK_SIGNATURE = String(bypass);
    const event = { id: "evt_" + randomUUID(), type: "customer.created", livemode: false, data: { object: { id: "cus_fixture" } } };
    const payload = JSON.stringify(event);
    const signature = getStripeClient().webhooks.generateTestHeaderString({ payload, secret: localSecret });
    const response = await receiveStripeEvent(new NextRequest("http://localhost/api/webhooks/stripe", {
      method: "POST", body: payload, headers: bypass ? {} : { "stripe-signature": signature },
    }));
    assert.equal(response.status, 200);
    const row = (await db.collection("provider_webhook_inbox").doc("inbox_stripe_" + event.id).get()).data();
    assert.ok(row, "Stripe event must have a durable inbox receipt.");
    assert.equal(row.payloadSummary.signatureVerified, !bypass);
    assert.equal(row.payloadSummary.eventId, event.id);
    assert.equal(row.eventType, event.type);
  }
  delete process.env.TEST_BYPASS_WEBHOOK_SIGNATURE;
  const C = await import("../lib/wedding/checkout"),
    R = await import("../lib/wedding/refunds");
  const intents = new Map<string, Stripe.PaymentIntent>(),
    intentKeys = new Map<string, string>();
  const refunds = new Map<string, Stripe.Refund>();
  let paidCalls = 0,
    refundCalls = 0;
  const sdk = {
    paymentIntents: {
      create: async (
        p: Stripe.PaymentIntentCreateParams,
        r: { idempotencyKey: string },
      ) => {
        const known = intentKeys.get(r.idempotencyKey);
        if (known) return intents.get(known);
        const id = "pi_test_" + ++paidCalls;
        const pi = {
          id,
          client_secret: "simulated",
          amount: p.amount,
          currency: p.currency,
          status: "requires_payment_method",
          amount_received: 0,
          livemode: false,
          metadata: p.metadata,
        } as Stripe.PaymentIntent;
        intentKeys.set(r.idempotencyKey, id);
        intents.set(id, pi);
        return pi;
      },
      retrieve: async (id: string) => {
        assert.ok(intents.has(id));
        return intents.get(id);
      },
      cancel: async (id: string) => {
        const pi = intents.get(id)!;
        if (pi.status === "succeeded") throw Error("Already captured.");
        pi.status = "canceled";
        return pi;
      },
    },
    refunds: {
      create: async (
        p: Stripe.RefundCreateParams,
        r: { idempotencyKey: string },
      ) => {
        if (!refunds.has(r.idempotencyKey))
          refunds.set(r.idempotencyKey, {
            id: "re_test_" + ++refundCalls,
            currency: "usd",
            status: "succeeded",
            amount: p.amount,
            payment_intent: p.payment_intent,
            charge: "ch_test",
            metadata: p.metadata,
          } as Stripe.Refund);
        return refunds.get(r.idempotencyKey);
      },
      retrieve: async (id: string) =>
        [...refunds.values()].find((r) => r.id === id),
    },
  };
  setStripeClientFactoryForTests(() => sdk as unknown as Stripe);
  try {
    for (let count = 0; count <= 250; count++) {
      const expected = Math.min(count, 5)*900 + Math.max(count-5, 0)*700;
      const estimate = quoteWeddingBatch(count);
      assert.equal(estimate.subtotalCents, expected);
      assert.equal(estimate.lines.reduce((total, line) => total + line.quantity*line.unitCents, 0), expected);
    }
    for (const [count, cents] of [[5,4500],[6,5400],[10,9000],[11,8250],[12,9000],[20,15000],
      [25,18750],[26,18200],[50,35000],[99,69300],[100,65000]]) {
      assert.equal(flatCardRate(count)*count,cents);
    }
    assert.throws(() => quoteWeddingBatch(251));
    assert.equal(quoteWeddingBatch(25, 0, 750).subtotalCents, 18500);
    assert.equal(quoteWeddingBatch(25, 0, 650).subtotalCents, 16250);
    const maxPayload = Array.from({length:250}, (_, i) => ({id:String(i).padStart(160,"H"),revision:Number.MAX_SAFE_INTEGER}));
    assert.equal(C.readSelection(maxPayload).length, 250);
    assert.ok(Buffer.byteLength(JSON.stringify({action:"reserve",selection:maxPayload, quoteHash:"a".repeat(64), promotionCode:"b".repeat(128)})) < 65536);
    for (let paid = 0; paid <= 220; paid++)
      assert.equal(quoteWeddingBatch(21, paid).subtotalCents, 15700);
    assert.throws(() =>
      C.readSelection([
        { id: "x", revision: 1 },
        { id: "x", revision: 1 },
      ]),
    );
    assert.throws(() =>
      C.readSelection(
        Array.from({ length: 251 }, (_, i) => ({ id: "h" + i, revision: 1 })),
      ),
    );
    const inputs = [
      {
        id: "h",
        country: "US",
        postal: "02108",
        region: "MA",
        revision: 1,
        contentHash: "synthetic",
      },
    ];
    const dozen = Array.from({length:12}, (_, i)=>({...inputs[0],id:String(i).padStart(2,"0")}));
    const lines = priceWeddingSelection("p",0,dozen).lines;
    assert.deepEqual(lines.map(l=>l.baseCents),[784,784,784,784,783,783,783,783,783,783,783,783]);
    assert.deepEqual(priceWeddingSelection("p",0,[...dozen].reverse()).lines.reverse().map(l=>l.baseCents),lines.map(l=>l.baseCents));
    for (const mode of ["inclusive", "added"] as const) {
      const tax: WeddingTaxCalculator = {
        policy: {
          version: "synthetic",
          provider: "fixture",
          mode,
          calculation: "calculated",
        },
        calculate: (rows) =>
          rows.map((r) => ({
            includedTaxCents:
              mode === "inclusive"
                ? r.baseCents - Math.round(r.baseCents / 1.1)
                : 0,
            addedTaxCents: mode === "added" ? Math.round(r.baseCents * 0.1) : 0,
            calculationRef: "fixture",
            expiresAt: null,
          })),
      };
      const q = priceWeddingSelection("p", 0, inputs, tax);
      assert.equal(q.includedTaxCents, mode === "inclusive" ? 82 : 0);
      assert.equal(q.totalCents, mode === "inclusive" ? 900 : 990);
    }
    async function setup(count: number, mixed = false) {
      const id = "p_" + randomUUID(),
        ref = db.collection("weddingProjects").doc(id),
        sessionId = randomUUID();
      const actor: WeddingActor = {
        projectId: id,
        actorId: "owner",
        role: "owner",
        verified: false,
        pilot: true,
        sessionId,
      };
      const address = {
        address1: "11 Sample Lane",
        address2: "",
        city: "Example",
        state: "MA",
        country: "US",
        zip: "02108",
      };
      const project: WeddingProject = {
        id,
        ownerId: "owner",
        revision: 1,
        sharedBody: "Thank you for thinking of us.",
        signOff: "With love,\nSam and Alex",
        handwriting: "fixture",
        cover: { kind: "preset", id: "fixture", url: "/fixture.png" },
        returnAddress: { ...address, firstName: "Sam and Alex", lastName: "" },
        templates: [],
        purchasedCount: 0,
        activeBatchId: null,
        householdCount: count,
        writingMode: "shared",
        createdAt: Date.now(),
        updatedAt: Date.now(),
        claimedAt: null,
        expiresAt: Date.now() + 86400000,
      };
      await ref.set(project);
      await ref
        .collection("members")
        .doc("owner")
        .set({ id: "owner", uid: null, role: "owner", revoked: false });
      await db
        .collection("weddingSessions")
        .doc(sessionId)
        .set({
          projectId: id,
          actorId: "owner",
          expiresAt: Date.now() + 86400000,
          revoked: false,
        });
      const sel = [];
      for (let n = 1; n <= count; n++) {
        const hid = "H" + String(n).padStart(3, "0"),
          row = newWeddingHousehold(hid);
        Object.assign(row, {
          insideNameConfirmed: true,
          identityConfirmed: true,
          insideName: "Friend " + n,
          envelopeName: "Household " + n,
          firstName: "Household " + n,
          address:
            mixed && [1, 2, 99].includes(n)
              ? { ...address, country: "CA", state: "ON", zip: "K1A 0B1" }
              : address,
          addressConfirmed: true,
        });
        row.approvedFingerprint = weddingApprovalFingerprint(project, row);
        await ref.collection("households").doc(hid).set(row);
        sel.push({ id: hid, revision: 1 });
      }
      return { actor, ref, sel };
    }
    // Sprint 0046 B: raw production contract, without the finance review helper.
    {
      const {rememberWeddingSelection,weddingState}=await import("../lib/wedding/project");
      const {actor,ref,sel}=await setup(3);
      const save=(rows:typeof sel,version:unknown,who=actor)=>rememberWeddingSelection(who,{
        projectId:actor.projectId,projectRevision:1,expectedSelectionVersion:version,rows});
      const quote=(rows:typeof sel,version?:number,hash?:string,who=actor)=>
        C.quoteWeddingSelection(who,rows,hash,undefined,{selectionVersion:version});
      assert.equal((await weddingState(actor)).reviewSelection,null);
      await assert.rejects(quote(sel),{code:"selection_conflict"});
      await assert.rejects(save(sel,undefined),{code:"selection_conflict"});
      await save(sel,0);
      const {POST:checkoutRoute}=await import("../app/api/wedding/checkout/route");
      const {POST:projectRoute}=await import("../app/api/wedding/project/route");
      const {weddingHash}=await import("../lib/wedding/hash");
      const token="e".repeat(64);
      await db.collection("weddingSessions").doc(weddingHash(token)).set({projectId:actor.projectId,actorId:actor.actorId,expiresAt:Date.now()+86400000,revoked:false});
      const request=(body:unknown)=>new NextRequest("http://localhost/api/wedding/checkout",{method:"POST",headers:{host:"localhost",origin:"http://localhost","content-type":"application/json",cookie:"smn_wedding_session="+token},body:JSON.stringify(body)});
      const rawMissing=await checkoutRoute(request({action:"quote",selection:sel}));
      assert.equal(rawMissing.status,409,JSON.stringify(await rawMissing.clone().json()));
      const apiQuote=await checkoutRoute(request({action:"quote",selection:sel,selectionVersion:1}));
      assert.equal(apiQuote.status,200,JSON.stringify(await apiQuote.clone().json()));
      const oldWrite=await projectRoute(request({action:"rememberSelection",projectId:actor.projectId,rows:sel}));
      assert.equal(oldWrite.status,409);
      const old=await quote(sel,1);
      await save([],1); // Tab B clears three while A holds the $27 quote.
      for(const rows of [sel,sel.slice(0,1)]) {
        await assert.rejects(save(rows,1),{code:"selection_conflict"});
        await assert.rejects(quote(rows,1),{code:"selection_conflict"});
        await assert.rejects(quote(rows,1,old.quote.id),{code:"selection_conflict"});
      }
      assert.deepEqual((await weddingState(actor)).reviewSelection,[]);
      await save(sel.slice(0,1),2);
      const one=await quote(sel.slice(0,1),3);
      assert.equal(one.quote.totalCents,900);
      await save(sel.slice(1,2),3); // Same count, different person.
      await assert.rejects(quote(sel.slice(0,1),3,one.quote.id),{code:"selection_conflict"});
      await assert.rejects(quote(sel.slice(0,1),4),{code:"selection_conflict"});
      await assert.rejects(save([{...sel[1],revision:99}],4),{code:"selection_conflict"});
      const partner={...actor,actorId:"partner",role:"editor" as const,canPay:true,verified:true,uid:"partner-uid",sessionId:randomUUID()};
      await ref.collection("members").doc("partner").set({id:"partner",role:"editor",uid:"partner-uid",revoked:false,canPay:true});
      await db.collection("weddingSessions").doc(partner.sessionId!).set({projectId:actor.projectId,actorId:"partner",expiresAt:Date.now()+86400000,revoked:false});
      await assert.rejects(quote(sel.slice(1,2),4,undefined,partner),{code:"selection_conflict"});
      await save(sel.slice(2),0,partner);
      const other=await quote(sel.slice(2),1,undefined,partner);
      const reserved=await quote(sel.slice(2),1,other.quote.id,partner);
      // Gemini race: A is still in Review when B reserves. No delayed write or quote can win.
      await assert.rejects(save([],4),{code:"checkout_reserved"});
      await assert.rejects(quote(sel.slice(1,2),4),{code:"locked"});
      await assert.rejects(quote(sel.slice(1,2),4,one.quote.id));
      const retried=await C.quoteWeddingSelection(partner,sel.slice(2),other.quote.id);
      assert.ok("batchId" in reserved && "batchId" in retried);
      assert.equal(retried.batchId,reserved.batchId,
        "Frozen checkout retries remain valid even for a legacy client without a selection version");
      await C.cancelWeddingBatch(partner,reserved.batchId!);
      assert.deepEqual((await weddingState(actor)).reviewSelection,sel.slice(1,2));
      assert.deepEqual((await weddingState(partner)).reviewSelection,sel.slice(2));
      const racing=await Promise.allSettled([save(sel.slice(0,1),4),save([],4)]);
      assert.equal(racing.filter(r=>r.status==="fulfilled").length,1,"Only one same-version write can commit");
      const latest=await weddingState(actor);
      assert.equal(latest.reviewSelectionVersion,5);
      const current=latest.reviewSelection!;
      if(current.length) {
        await ref.collection("households").doc(current[0].id).update({revision:2});
        await assert.rejects(quote(current,5),/changed/);
      }
      const {id:authorizationHash,...authorizedQuote}=other.quote;
      assert.equal(authorizationHash,digest([actor.projectId,authorizedQuote]),"Selection authorization retains the frozen quote integrity format");
      console.log("PASS selection CAS, stale quote/reserve, same-count swap, reload, editor isolation, reservation lock and frozen retry");
    }
    async function reserve(
      actor: WeddingActor,
      sel: Array<{ id: string; revision: number }>,
      code?: string,
    ) {
      const { quote } = await quoteAfterReview(actor, sel, undefined, code);
      await assert.rejects(
        quoteAfterReview(actor, sel, "changed", code),
        /changed/,
      );
      const results = await Promise.all([
        quoteAfterReview(actor, sel, quote.id, code),
        quoteAfterReview(actor, sel, quote.id, code),
      ]);
      const batchId = "batchId" in results[0] ? results[0].batchId : "";
      assert.ok(batchId);
      assert.equal(results.filter(result => "reservationCreated" in result && result.reservationCreated).length, 1);
      assert.deepEqual(results.map(result => "batchId" in result && result.batchId), [batchId, batchId]);
      let result = await C.getWeddingBatch(actor, batchId),
        steps = 0;
      while (result.status === "preparing") {
        const prev = result.preparedCount;
        result = await C.advanceWeddingPreparation(actor, batchId);
        assert.ok(result.preparedCount - prev <= 20);
        steps++;
        if (sel.length === 250 && [100,240].includes(result.preparedCount)) {
          result = await C.getWeddingBatch(actor, batchId);
          assert.deepEqual(result.quote.lines.map(l=>l.householdId), sel.map(r=>r.id));
        }
      }
      assert.equal(steps, Math.ceil(sel.length / 20));
      for (let i = 0; i < 2; i++) await C.issueWeddingIntent(actor, batchId);
      assert.equal(
        [...intents.values()].filter(
          (pi) => pi.metadata.weddingBatchId === batchId,
        ).length,
        1,
      );
      const batch = (await C.weddingBatchRef(batchId).get()).data()!;
      return { quote, batchId, pi: intents.get(batch.paymentIntentId)! };
    }
    {
      const { actor, sel, ref } = await setup(1);
      const sender = (await ref.get()).data()!.returnAddress;
      await ref.update({ returnAddress: { ...sender, zip: "0210" } });
      await assert.rejects(quoteAfterReview(actor, sel), /ZIP/);
      await ref.update({ returnAddress: sender });
      const realQuote = await quoteAfterReview(actor, sel);
      await assert.rejects(
        C.quoteWeddingSelection(actor, [{ id: "sample_001", revision: 1 }]),
        { code: "sample_recipient" },
      );
      await assert.rejects(
        C.quoteWeddingSelection(actor, [...sel, { id: "sample_001", revision: 1 }], realQuote.quote.id),
        { code: "sample_recipient" },
      );
      assert.equal((await ref.get()).data()?.activeBatchId, null);
      assert.equal(paidCalls, 0);
      await ref.update({ profile: "corporate" });
      const reserved = await quoteAfterReview(actor, sel, realQuote.quote.id);
      assert.ok("batchId" in reserved);
      assert.equal(reserved.studioProfile, "corporate");
      await ref.update({ profile: "kids" });
      assert.equal((await C.getWeddingBatch(actor, reserved.batchId)).studioProfile, "corporate");
      await C.advanceWeddingPreparation(actor, reserved.batchId);
      // An older already-prepared mixed reservation cannot issue a new intent.
      const batchRef = C.weddingBatchRef(reserved.batchId);
      const batchDoc = (await batchRef.get()).data()!;
      const quote = batchDoc.quote;
      await batchRef.update({ quote: { ...quote, lines: [{ ...quote.lines[0], householdId: "sample_001" }] } });
      await assert.rejects(C.issueWeddingIntent(actor, reserved.batchId), { code: "sample_recipient" });
      assert.equal(paidCalls, 0);
      await C.cancelWeddingBatch(actor, reserved.batchId);
    }
    {
      process.env.SOCIAL_CAPTURE_ENABLED = "true";
      const { actor, sel, ref } = await setup(2);
      const link = { utmSource: "instagram", utmMedium: "organic_social", utmCampaign: "weekly", utmContent: "intro", landingPath: "/thank-you", observedAt: Date.now() };
      const options = { attribution: { ...link, landingPath: "/thank-you?token=strip" }, socialAttribution: { state: "tagged", last: link } };
      const firstSelection = sel.slice(0, 1);
      const { quote } = await quoteAfterReview(actor, firstSelection);
      const initial = await quoteAfterReview(actor, firstSelection, quote.id, undefined, options);
      assert.ok("batchId" in initial);
      const original = (await C.weddingBatchRef(initial.batchId).get()).data()!;
      assert.ok(original.checkoutLineageId);
      assert.equal(original.socialAttribution.last.utmContent, "intro");
      assert.equal(original.attribution.landingPath, "/thank-you");
      assert.equal(original.attribution.utmContent, "intro");
      await C.cancelWeddingBatch(actor, initial.batchId);
      const renewed = await quoteAfterReview(actor, firstSelection, quote.id, undefined, options);
      assert.ok("batchId" in renewed);
      const retry = (await C.weddingBatchRef(renewed.batchId).get()).data()!;
      assert.notEqual(renewed.batchId, initial.batchId);
      assert.equal(retry.checkoutLineageId, original.checkoutLineageId);
      assert.equal(retry.checkoutStartedAt, original.checkoutStartedAt);
      assert.equal(retry.sampleBatch, false);
      await C.advanceWeddingPreparation(actor, renewed.batchId);
      await C.issueWeddingIntent(actor, renewed.batchId);
      const issued = (await C.weddingBatchRef(renewed.batchId).get()).data()!;
      const pi = intents.get(issued.paymentIntentId)!;
      pi.status = "succeeded";
      pi.amount_received = pi.amount;
      await C.settleWeddingIntent(pi);
      assert.equal((await ref.get()).data()?.pendingSocialCheckout, null);
      await ref.update({ attribution: link, socialAttribution: options.socialAttribution });
      const otherSelection = sel.slice(1);
      const otherQuote = await quoteAfterReview(actor, otherSelection);
      const next = await quoteAfterReview(actor, otherSelection, otherQuote.quote.id);
      assert.ok("batchId" in next);
      const separate = (await C.weddingBatchRef(next.batchId).get()).data()!;
      assert.notEqual(separate.checkoutLineageId, original.checkoutLineageId);
      assert.equal(separate.attribution, undefined);
      assert.deepEqual(separate.socialAttribution, { state: "unknown" });
      await C.cancelWeddingBatch(actor, next.batchId);
      delete process.env.SOCIAL_CAPTURE_ENABLED;
    }
    const receipts = [];
    // A small project should complete after one scheduler pass while the larger
    // one still has work. Neither job has a live dispatcher or physical-mail path.
    {
      const large = await setup(100),
        small = await setup(1);
      const captures = await Promise.all([
        reserve(large.actor, large.sel),
        reserve(small.actor, small.sel),
      ]);
      for (const x of captures) {
        x.pi.status = "succeeded";
        x.pi.amount_received = x.pi.amount;
        await C.settleWeddingIntent(x.pi);
      }
      await C.runWeddingReconciliation();
      assert.equal(
        (await C.getWeddingBatch(small.actor, captures[1].batchId))
          .completedCount,
        1,
      );
      assert.equal(
        (await C.getWeddingBatch(large.actor, captures[0].batchId))
          .completedCount,
        20,
      );
      const scenario = captures[0],
        line = scenario.quote.lines[0];
      const card = await C.getPaidWeddingCard(
        large.actor,
        scenario.batchId,
        line.householdId,
      );
      assert.ok(card.card.note.endsWith("\n\nWith love,\nSam and Alex"));
      await large.ref.update({
        sharedBody: "Newest wording",
        cover: { kind: "preset", id: "replacement", url: "/replacement.png" },
      });
      const historic = await C.getPaidWeddingCard(
        large.actor,
        scenario.batchId,
        line.householdId,
      );
      assert.deepEqual(historic, card);
      assert.ok(!JSON.stringify(historic).includes("masterKey"));
    }
    async function seedWeddingCredit(actor: WeddingActor, code: string) {
      const { promotionCodeId } = await import("../lib/promotions-v2-store");
      const { PROMOTION_SELECTION, PROMOTION_SCHEDULES } = await import("../lib/promotions-v2");
      const id = "project_credit_" + actor.projectId;
      const codeId = promotionCodeId(code, "private")!;
      const policyId = id + "_1";
      await db.collection("promotion_campaigns").doc(id).set({ id, status: "active", policyVersionId: policyId, budgetCents: 2500 });
      await db.collection("promotion_issued_codes").doc(codeId).set({ id: codeId, campaignId: id, distribution: "private" });
      await db.collection("promotion_policy_versions").doc(policyId).set({
        id: policyId, campaignId: id, workflow: "wedding", scheduleVersion: PROMOTION_SCHEDULES.wedding, audience: "project", projectId: actor.projectId,
        countryCodes: ["US","CA"], match: "matching", chargeTypes: ["card_base"], benefit: { type: "fixed_unit", amountCents: 100 },
        maxUnitsPerProject: 25, payableFloor: "reject", selectionStrategy: PROMOTION_SELECTION,
      });
      return id;
    }
    {
      const { actor, ref, sel } = await setup(50, false);
      const code = "PROJECT-25";
      const id = await seedWeddingCredit(actor, code);
      const { promotionUsageRef } = await import("../lib/promotions-v2-store");
      const foreign = await setup(1, false);
      await assert.rejects(quoteAfterReview(foreign.actor,foreign.sel,undefined,code), /unavailable/);
      const sample = await quoteAfterReview(actor,sel,undefined,code);
      assert.equal(sample.quote.totalCents, 33500);
      const one = await reserve(actor,sel.slice(0,20),code);
      assert.equal(one.quote.totalCents,13000);
      one.pi.status="succeeded"; one.pi.amount_received=one.pi.amount;
      await C.settleWeddingIntent(one.pi);
      await C.settleWeddingIntent(one.pi);
      const two = await reserve(actor,sel.slice(20),code);
      assert.equal(two.quote.totalCents,21500);
      two.pi.status="succeeded"; two.pi.amount_received=two.pi.amount;
      await C.settleWeddingIntent(two.pi);
      assert.equal((await ref.get()).data()?.purchasedCount,50);
      const balance = (await promotionUsageRef("campaign",id).get()).data();
      assert.equal(balance?.spentCents,2500);
      assert.equal(balance?.heldCents,0);
      assert.equal(balance?.spentUnits,25);
    }
    for (const mixed of [false, true]) {
      const { actor, ref, sel } = await setup(100, mixed);
      const code = mixed ? "MIXED-25" : undefined;
      if (code) await seedWeddingCredit(actor, code);
      const first = await reserve(actor, sel.slice(0, 98),code);
      assert.equal(first.quote.totalCents, mixed ? 68100 : 69600);
      assert.equal(first.quote.includedTaxCents, null);
      first.pi.status = "succeeded";
      first.pi.amount_received = first.pi.amount;
      await assert.rejects(
        C.settleWeddingIntent({
          ...first.pi,
          amount_received: first.pi.amount - 1,
        }),
        /full/,
      );
      await Promise.all([
        C.settleWeddingIntent(first.pi),
        C.settleWeddingIntent(first.pi),
      ]);
      const second = await reserve(actor, sel.slice(98));
      assert.equal(second.quote.totalCents, mixed ? 2300 : 1800);
      assert.equal(second.quote.lines[0].totalCents, mixed ? 1400 : 900);
      second.pi.status = "succeeded";
      second.pi.amount_received = second.pi.amount;
      // Simulate closing the browser and missing the first webhook.
      await C.weddingBatchRef(second.batchId).update({ dueAt: Date.now() - 1 });
      for (let pass = 0; pass < 8; pass++) await C.runWeddingReconciliation();
      await C.confirmWeddingPayment(actor, second.batchId);
      assert.equal((await ref.get()).data()?.purchasedCount, 100);
      assert.equal(
        (await ref.collection("households").doc("H099").get()).data()
          ?.paidBatchId,
        second.batchId,
      );
      await assert.rejects(
        quoteAfterReview(actor, sel.slice(98)),
        /review/,
      );
      if (mixed) {
        const ack = await R.refundWeddingCard(
          second.batchId,
          "H099",
          "fixture-key",
          "admin",
        );
        assert.equal(ack.amountCents, 1400);
        assert.equal(ack.status, "succeeded");
        assert.equal(refundCalls, 1);
        await R.refundWeddingCard(
          second.batchId,
          "H099",
          "fixture-key",
          "admin",
        );
        await R.applyWeddingRefund([...refunds.values()][0]);
        assert.equal(refundCalls, 1);
        await assert.rejects(
          R.refundWeddingCard(second.batchId, "H099", "another-key", "admin"),
        );
        const saved = (await C.weddingBatchRef(second.batchId).get()).data()!;
        assert.equal(saved.refundedCents, 1400);
        assert.equal(saved.refundReservedCents, 0);
        assert.equal(
          first.pi.amount + second.pi.amount - saved.refundedCents,
          69000,
        );
        const { exportWeddingTracker } = await import("../lib/wedding/project");
        const verifiedOwner = { ...actor, verified: true, uid: "test-owner" };
        await ref
          .collection("members")
          .doc(actor.actorId)
          .update({ uid: verifiedOwner.uid });
        const tracker = await exportWeddingTracker(verifiedOwner);
        assert.ok(tracker.includes('"Household 99","ordered","refunded","14.00","14.00"'));
        assert.ok(
          tracker.includes('"Household 100","ordered","ordered/on hold"'),
        );
        assert.equal((await ref.get()).data()?.purchasedCount, 100);
      }
      receipts.push({
        mixed,
        first: first.pi.amount,
        second: second.pi.amount,
        paid: 100,
      });
    }
    for (const captureBeforeRevoke of [false, true]) {
      const { actor, ref, sel } = await setup(2);
      const partner: WeddingActor = {
        ...actor,
        actorId: "partner",
        role: "editor",
        verified: true,
        uid: "testUid",
        sessionId: randomUUID(),
      };
      const m = ref.collection("members").doc("partner");
      await m.set({
        id: "partner",
        role: "editor",
        uid: "testUid",
        canPay: false,
        revoked: false,
      });
      await db
        .collection("weddingSessions")
        .doc(partner.sessionId!)
        .set({
          actorId: partner.actorId,
          projectId: actor.projectId,
          expiresAt: Date.now() + 86400000,
          revoked: false,
        });
      const { quote } = await quoteAfterReview(partner, sel);
      await assert.rejects(
        quoteAfterReview(partner, sel, quote.id),
        /permission/,
      );
      await m.update({ canPay: true });
      const { batchId, pi } = await reserve(partner, sel);
      if (captureBeforeRevoke) {
        pi.status = "succeeded";
        pi.amount_received = pi.amount;
      }
      await m.update({ canPay: false });
      await ref.update({ checkoutRevocationRequestedFor: "partner" });
      await assert.rejects(
        C.issueWeddingIntent(partner, batchId),
        /permission/,
      );
      await C.reconcileWeddingRevocation(actor.projectId, partner.actorId);
      assert.equal(
        (await C.getWeddingBatch(actor, batchId)).status,
        captureBeforeRevoke ? "held" : "canceled",
      );
      assert.equal(
        (await ref.get()).data()?.purchasedCount,
        captureBeforeRevoke ? 2 : 0,
      );
    }
    {
      // Simulate an open eleven-card checkout from the prior release.
      const {actor,sel} = await setup(11);
      const {quote} = await quoteAfterReview(actor,sel);
      assert.equal(quote.totalCents,8700);
      const {id:_id,...base} = quote;
      const frozen = {...base, pricingVersion: LEGACY_WEDDING_PRICE_VERSION,
        bands:[{first:1,last:11,quantity:11,unitCents:750,subtotalCents:8250}],
        baseCents:8250,totalCents:8250,lines:base.lines.map(line=>({...line,
          components:{card:750,internationalMailing:0},baseCents:750,listedCents:750,totalCents:750}))};
      const previous = {...frozen,id:digest([actor.projectId,frozen])};
      await assert.rejects(quoteAfterReview(actor,sel,previous.id),/changed/);
      const created = await quoteAfterReview(actor,sel,quote.id);
      assert.ok("batchId" in created);
      const id = created.batchId;
      await C.weddingBatchRef(id).update({quote:previous});
      await assert.rejects(quoteAfterReview(actor,sel.slice(1),previous.id), /existing checkout/);
      assert.equal((await quoteAfterReview(actor,sel,previous.id)).quote.totalCents,8250);
      await C.advanceWeddingPreparation(actor,id);
      await C.issueWeddingIntent(actor,id);
      const stored = (await C.weddingBatchRef(id).get()).data()!;
      const pi = intents.get(stored.paymentIntentId)!;
      assert.equal(pi.amount,8250);
      pi.status="succeeded"; pi.amount_received=pi.amount;
      await C.settleWeddingIntent(pi);
      await C.confirmWeddingPayment(actor,id);
      assert.equal((await R.refundWeddingCard(id,"H011","legacy-11","admin")).amountCents,750);
    }
    {
      const {actor,sel} = await setup(12);
      const {pi,batchId} = await reserve(actor,sel);
      pi.status="succeeded"; pi.amount_received=pi.amount;
      await C.settleWeddingIntent(pi);
      await C.confirmWeddingPayment(actor,batchId);
      let refunded = 0;
      for (const {id} of sel)
        refunded += (await R.refundWeddingCard(batchId,id,"all-12-" + id,"admin")).amountCents;
      assert.equal(refunded,9400);
      assert.equal((await C.weddingBatchRef(batchId).get()).data()?.capturedCents,9400);
    }
    {
      const { createPricingHold, pricingHoldActive } = await import("../lib/large-order");
      assert.equal(createPricingHold(10,0),undefined);
      for (const quantity of [11,100,101,250]) {
        const hold = createPricingHold(quantity,0);
        assert.equal(hold?.until,86400000);
        assert.ok(pricingHoldActive(hold,86399999));
        assert.ok(!pricingHoldActive(hold,86400000));
      }
      const { actor, sel, ref } = await setup(250);
      const { pi, batchId } = await reserve(actor, sel);
      assert.equal(pi.amount,176000);
      pi.status="succeeded"; pi.amount_received=pi.amount;
      await C.settleWeddingIntent(pi);
      await C.settleWeddingIntent(pi);
      for(let i=0; i<13; i++) await C.confirmWeddingPayment(actor,batchId);
      const batch = await C.getWeddingBatch(actor,batchId);
      assert.equal(batch.completedCount,250);
      assert.ok(Buffer.byteLength(JSON.stringify((await C.weddingBatchRef(batchId).get()).data())) < 1024*1024);
      assert.equal(pi.metadata.weddingQuoteId,batch.quote.id);
      assert.equal((await ref.get()).data()?.purchasedCount,250);
      const children = await C.weddingBatchRef(batchId).collection("deliveries").get();
      assert.deepEqual(children.docs.map(d=>d.id).sort(),sel.map(r=>r.id));
      const { weddingReceiptSummary } = await import("../lib/wedding/receipt");
      assert.equal(weddingReceiptSummary(batchId,batch,"wedding")?.cardCount,250);
      assert.equal((await R.refundWeddingCard(batchId,"H250","max-250","admin")).amountCents,704);
      const {exportWeddingTracker} = await import("../lib/wedding/project");
      await assert.rejects(exportWeddingTracker(actor), {code: "export_forbidden"});
      const verifiedOwner = { ...actor, verified: true, uid: "verified-250" };
      await ref.collection("members").doc(actor.actorId).update({uid: verifiedOwner.uid});
      const tracker = await exportWeddingTracker(verifiedOwner);
      assert.ok(tracker.includes('"250","1760.00","5 × $9.00 = $45.00 · 245 × $7.00 = $1715.00"'));
      assert.ok(tracker.includes('"Household 250","ordered","refunded","7.04","7.04"'));
    }
    const planService = await import("../lib/wedding/price-plan-admin");
    for (const [quantity, nowCount] of [[50,48],[100,96]]) {
      const {actor, ref, sel} = await setup(quantity, quantity === 100);
      const rate = quantity === 100 ? 650 : 700;
      const review = await planService.inspectProjectPricePlan(actor.projectId,rate);
      const expiresAt = Date.now() + 3600000;
      await assert.rejects(planService.approveProjectPricePlan(actor.projectId,"stale",expiresAt,"operator",rate), /changed/);
      const plan = await planService.approveProjectPricePlan(actor.projectId,review.digestId,expiresAt,"operator",rate);
      assert.equal(plan.unitCents, quantity === 100 ? 650 : 700);
      await assert.rejects(quoteAfterReview(actor,sel.slice(0,1),undefined,"EXTRA"), /already have a saved/);
      const initial = await reserve(actor,sel.slice(0,nowCount));
      assert.equal(initial.quote.baseCents, quantity === 100 ? 62400 : 33600);
      assert.equal(initial.quote.savedPlan?.revision,1);
      await assert.rejects(planService.approveProjectPricePlan(actor.projectId,review.digestId,expiresAt,"operator",rate), /active checkout/);
      initial.pi.status = "succeeded"; initial.pi.amount_received = initial.pi.amount;
      await C.settleWeddingIntent(initial.pi); await C.settleWeddingIntent(initial.pi);
      assert.equal((await ref.get()).data()?.pricePlan.spentIds.length, nowCount);
      const remaining = await reserve(actor,sel.slice(nowCount));
      assert.equal(remaining.quote.baseCents, quantity === 100 ? 2600 : 1400);
      assert.equal(initial.quote.totalCents + remaining.quote.totalCents, quantity === 100 ? 66500 : 35000);
      remaining.pi.status = "succeeded"; remaining.pi.amount_received = remaining.pi.amount;
      await C.settleWeddingIntent(remaining.pi);
      assert.equal((await ref.get()).data()?.pricePlan.spentIds.length, quantity);
    }
    {
      const {actor,ref,sel} = await setup(27);
      const extra = ref.collection("households").doc(sel[26].id);
      await extra.update({excluded:true});
      const deadline = Date.now() + 600000;
      const initial = await planService.inspectProjectPricePlan(actor.projectId,700);
      await planService.approveProjectPricePlan(actor.projectId,initial.digestId,deadline,"operator",700);
      await extra.update({excluded:false});
      assert.equal((await quoteAfterReview(actor, sel.slice(-1))).quote.totalCents,900);
      await assert.rejects(quoteAfterReview(actor,[sel[0],sel[26]]), /separately/);
      const extended = await planService.inspectProjectPricePlan(actor.projectId,700);
      await planService.approveProjectPricePlan(actor.projectId,extended.digestId,deadline,"operator",700);
      assert.equal((await quoteAfterReview(actor,sel.slice(-1))).quote.totalCents,700);
      const addressRecord = ref.collection("households").doc(sel[26].id);
      const old = (await addressRecord.get()).data()!;
      await addressRecord.update({address:{...old.address,address1:"22 Example Ave"}});
      assert.equal((await quoteAfterReview(actor,sel.slice(-1))).quote.totalCents,700);
      const booked = await reserve(actor,sel.slice(-1));
      assert.equal((await ref.get()).data()?.activePricePlanCount,1);
      await C.cancelWeddingBatch(actor,booked.batchId);
      assert.equal((await ref.get()).data()?.activePricePlanCount,0);
      assert.equal((await ref.get()).data()?.pricePlan.spentIds.length,0);
      const project = (await ref.get()).data() as WeddingProject;
      const changed = {...old, firstName:"New",envelopeName:"New Person"};
      await addressRecord.update({...changed,approvedFingerprint:weddingApprovalFingerprint(project,changed as ReturnType<typeof newWeddingHousehold>)});
      assert.equal((await quoteAfterReview(actor,sel.slice(-1))).quote.totalCents,900);
      await ref.update({pricePlan: {...project.pricePlan, expiresAt: Date.now()-1}});
      assert.equal((await quoteAfterReview(actor,sel.slice(0,1))).quote.totalCents,900);
    }
    {
      const {actor,sel,ref}=await setup(1);
      const {batchId,pi}=await reserve(actor,sel);
      await C.weddingBatchRef(batchId).update({expiresAt:Date.now()-1});
      const late=await C.getWeddingBatch(actor,batchId);
      assert.ok("paymentCheckOnly" in late && late.paymentCheckOnly);
      assert.equal(late.checkoutEnabled,false);
      assert.equal("clientSecret" in late,false);
      await assert.rejects(C.issueWeddingIntent(actor,batchId));
      await ref.update({checkoutRevocationRequestedFor:actor.actorId});
      await assert.rejects(C.getWeddingBatch(actor,batchId));
      await assert.rejects(C.confirmWeddingPayment(actor,batchId));
      await ref.update({checkoutRevocationRequestedFor:null});
      // A simultaneous expiry sweep can already be checking for cancellation.
      const canceling=C.weddingBatchRef(batchId);
      await canceling.update({status:"canceling",buyerEmail:"payer@example.com"});
      const editor:WeddingActor={...actor,actorId:"other",role:"editor",verified:false,
        uid:null,canPay:false,sessionId:randomUUID()};
      const member=ref.collection("members").doc(editor.actorId);
      await member.set({id:editor.actorId,role:"editor",uid:null,canPay:false,revoked:false});
      await db.collection("weddingSessions").doc(editor.sessionId!).set({
        projectId:actor.projectId,actorId:editor.actorId,expiresAt:Date.now()+86400000,revoked:false,
      });
      await assert.rejects(C.getWeddingBatch(editor,batchId),{status:403});
      await member.update({uid:"other-uid",canPay:true});
      await assert.rejects(C.getWeddingBatch({...editor,uid:"other-uid",verified:true,canPay:true},batchId),{status:409});
      await ref.update({checkoutRevocationRequestedFor:actor.actorId});
      await canceling.update({paymentIntentId:null});
      await assert.rejects(C.getWeddingBatch(actor,batchId),{status:409});
      await ref.update({checkoutRevocationRequestedFor:null});
      await canceling.update({paymentIntentId:pi.id});
      const check=await C.getWeddingBatch(actor,batchId);
      assert.equal(check.status,"reconciliation");
      assert.ok("paymentCheckOnly" in check && check.paymentCheckOnly);
      assert.equal(check.checkoutEnabled,false);
      assert.equal(check.buyerEmail,null);
      await canceling.update({status:"awaiting_payment"});
      pi.status="succeeded";pi.amount_received=pi.amount;
      assert.equal((await C.confirmWeddingPayment(actor,batchId)).status,"held");
      assert.equal((await C.confirmWeddingPayment(actor,batchId)).status,"held");
      assert.equal((await ref.get()).data()?.purchasedCount,1);
    }
    console.log(
      "Verified frozen Stripe/Firestore fixture batches, exact refund, consented tax examples, replay, closed-browser settlement and payment revocation.",
      JSON.stringify(receipts),
    );
  } finally {
    setStripeClientFactoryForTests(null);
  }
}
main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
