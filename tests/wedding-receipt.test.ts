import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { NextRequest } from "next/server";
import { GET, POST } from "../app/thank-you/batch-receipt/route";
import { firestoreDb } from "../lib/firebase-admin";
import { withSafeTestHarness } from "../lib/testing/safe-harness";
import { WEDDING_DAY } from "../lib/wedding/domain";
import { sendWeddingBatchConfirmationEmail } from "../lib/wedding/email";
import { revokeLegacyWeddingReceiptInvite } from "../lib/wedding/legacy-receipt-invites";
import { createWeddingProject, inviteWeddingMember, redeemWeddingInvite } from "../lib/wedding/project";
import {
  readWeddingReceipt,
  revokeWeddingReceipt,
  WEDDING_RECEIPT_PATH,
  weddingReceiptHash,
} from "../lib/wedding/receipt";
import { newWeddingSecret, requireWeddingActor, studioCookieName } from "../lib/wedding/server";

const origin = "https://sendmynotes.com";
const tokenSecret = "test-only-wedding-receipt-key";
const receiptRequest = (code: string, site = "same-origin") =>
  new NextRequest(origin + WEDDING_RECEIPT_PATH, {
    method: "POST",
    headers: {
      "sec-fetch-site": site,
      "content-type": "application/x-www-form-urlencoded",
      origin: "null",
    },
    body: new URLSearchParams({ code }),
  });

async function main() {
  await withSafeTestHarness(async () => {
    const scenarios = [
      { profile: "wedding", path: "/thank-you/wedding", label: "Wedding thank-yous", amount: 900, count: 1 },
      { profile: "corporate", path: "/send/group", label: "Group cards", amount: 1350, count: 2, status: "awaiting_release" },
      { profile: "kids", path: "/thank-you/kids-birthday", label: "Kids’ birthday thank-yous", amount: 2500, count: 3, status: "staging_review" },
    ] as const;

    for (const scenario of scenarios) {
      const batchId = "wb_" + scenario.profile;
      const projectId = "wp_" + scenario.profile;
      const batchRef = firestoreDb.collection("weddingBatches").doc(batchId);
      await firestoreDb.collection("weddingProjects").doc(projectId).set({
        profile: scenario.profile === "corporate" ? "wedding" : scenario.profile,
        ownerId: "owner-do-not-expose",
      });
      await batchRef.set({
        status: "held",
        buyerEmail: "payer@example.invalid",
        projectId,
        ...(scenario.profile === "corporate" ? { studioProfile: scenario.profile } : {}),
        paymentMode: "stripe_test",
        capturedCents: scenario.amount,
        quote: { count: scenario.count, totalCents: 123,
          ...(scenario.profile === "kids" ? {bands: [{quantity: 3, unitCents: 900}], mailingCents: 500, promotion:{savingsCents:700}} : {}),
          lines: [{ envelopeName: "hidden-recipient" }] },
        dispatchStatus: "status" in scenario ? scenario.status : null,
      });

      let payload: { subject: string; text: string; html: string } | undefined;
      let sendCount = 0;
      const now = Date.now();
      const options = {
        now: () => now,
        appUrl: origin,
        tokenSecret,
        sendEmail: async (email: { subject: string; text: string; html: string }, options: { idempotencyKey: string }) => {
          sendCount++;
          payload = email;
          assert.equal(options.idempotencyKey, "wedding-batch-receipt/" + batchId);
          return { data: { id: "fixture-email-" + scenario.profile } };
        },
      };

      const sent = await Promise.all([
        sendWeddingBatchConfirmationEmail(batchId, options),
        sendWeddingBatchConfirmationEmail(batchId, options),
      ]);
      assert.equal(sent.filter((result) => result.sent).length, 1);
      assert.equal(sendCount, 1);
      assert.equal((await sendWeddingBatchConfirmationEmail(batchId, options)).skipped, "already_sent");
      assert.ok(payload);
      const code = payload.text.match(/#receipt=([a-f0-9]{64})/)?.[1];
      assert.ok(code);
      assert.ok(payload.html.includes(origin + WEDDING_RECEIPT_PATH + "#receipt=" + code));
      assert.ok(!payload.html.includes('href="' + origin + scenario.path + '"'));
      assert.ok(!payload.text.includes(origin + scenario.path));
      assert.equal((payload as { replyTo?: string }).replyTo, "support@sendmynotes.com");
      assert.ok(payload.text.includes(scenario.label));
      assert.doesNotMatch(payload.html + payload.text, /#wedding=|hidden-recipient|owner-do-not-expose|queued/i);
      assert.equal((await firestoreDb.collection("weddingInvites").get()).size, 0);
      const saved = (await batchRef.get()).data();
      assert.ok(saved);
      assert.equal(saved.confirmationReceiptHash, weddingReceiptHash(code));
      assert.doesNotMatch(JSON.stringify(saved), new RegExp(code));

      const accessPage = GET();
      const document = await accessPage.text();
      const script = document.match(/<script>([\s\S]+)<\/script>/)?.[1];
      assert.ok(script);
      assert.doesNotMatch(document, /analytics|telemetry|googletagmanager|facebook|<script src|<img/i);
      let pageUrl = WEDDING_RECEIPT_PATH + "#receipt=" + code;
      let formCode = "";
      const input = {
        value: "",
        form: { requestSubmit() { assert.equal(pageUrl, WEDDING_RECEIPT_PATH); formCode = input.value; } },
      };
      runInNewContext(script, {
        URLSearchParams,
        location: { pathname: WEDDING_RECEIPT_PATH, hash: "#receipt=" + code },
        history: { replaceState(_state: unknown, _title: string, path: string) { pageUrl = path; } },
        document: { getElementById() { return input; } },
      });
      assert.equal(formCode, code);
      const result = await POST(receiptRequest(formCode));
      assert.equal(result.status, 200);
      assert.equal(result.headers.get("set-cookie"), null);
      assert.equal(result.headers.get("referrer-policy"), "no-referrer");
      assert.match(result.headers.get("cache-control") || "", /no-store/);
      assert.match(result.headers.get("content-security-policy") || "", /default-src 'none'/);
      const html = await result.text();
      assert.ok(html.includes(scenario.label));
      if (scenario.profile === "kids") {
        for (const text of [html, payload.html, payload.text]) {
          assert.ok(text.includes("3 × $9.00 = $27.00"));
          assert.ok(text.includes("International mailing +$5.00"));
          assert.ok(text.includes("Offer savings −$7.00"));
        }
      } else assert.ok(!html.includes("<dt>Pricing</dt>"));
      assert.ok(html.includes("Test payment received"));
      assert.ok(html.includes(`<dd>${scenario.count}</dd>`));
      assert.ok(html.includes(`$${(scenario.amount / 100).toFixed(2)} USD`));
      assert.ok(!html.includes('href="' + scenario.path + '"'));
      assert.doesNotMatch(html, /hidden-recipient|owner-do-not-expose|payer@example|#receipt=|projectId|buyerEmail/);
      assert.ok(!html.includes(code));
      if (scenario.profile === "corporate") assert.match(html, /Awaiting review/);
      if (scenario.profile === "kids") assert.match(html, /Awaiting staging review/);
      if (scenario.profile === "wedding") assert.doesNotMatch(html, /queued|Awaiting|Mailed|In production/i);

      // A receipt has neither an invite nor a session even if misused as a
      // project token for every protected scope.
      await assert.rejects(() => redeemWeddingInvite(code), { code: "link_expired" });
      for (const scope of ["owner", "edit", "export", "pay"] as const) {
        await assert.rejects(() => requireWeddingActor(new Request(origin + "/api/wedding/project", {
          headers: { "x-smn-studio": scenario.profile, cookie: studioCookieName(scenario.profile) + "=" + code },
        }), scope), { code: "session_expired" });
      }
      assert.equal((await POST(receiptRequest(code, "cross-site"))).status, 403);
      await batchRef.update({ dispatchStatus: "queued" });
      assert.equal((await readWeddingReceipt(code))?.mailingStatus, "Queued for preparation");
      await batchRef.update({ refundedCents: scenario.amount });
      assert.equal((await readWeddingReceipt(code))?.mailingStatus, null);
      assert.equal((await readWeddingReceipt(code))?.refundedCents, scenario.amount);
      assert.equal(await readWeddingReceipt(code, { now: () => now + 30 * WEDDING_DAY }), null);
      assert.equal(await revokeWeddingReceipt(batchId, "operator@example.invalid"), true);
      assert.equal(await revokeWeddingReceipt(batchId, "operator@example.invalid"), false);
      assert.equal((await POST(receiptRequest(code))).status, 404);
    }

    // A provider timeout can occur after acceptance. Retrying sends the exact
    // same payload and idempotency key even after the batch state advances.
    const timeoutBatch = firestoreDb.collection("weddingBatches").doc("wb_timeout");
    await timeoutBatch.set({
      status: "held", buyerEmail: "payer@example.invalid", studioProfile: "corporate",
      capturedCents: 900, quote: { count: 1 },
    });
    let receiptAttempt: unknown;
    const initialFailure = await sendWeddingBatchConfirmationEmail(timeoutBatch.id, {
      tokenSecret,
      sendEmail: async (payload, request) => {
        receiptAttempt = { payload, request };
        throw new Error("sensitive provider error that must not persist");
      },
    });
    assert.equal(initialFailure.error, "receipt_send_failed");
    assert.equal((await timeoutBatch.get()).data()?.confirmationEmailError, "receipt_send_failed");
    await timeoutBatch.update({ dispatchStatus: "queued" });
    const retry = await sendWeddingBatchConfirmationEmail(timeoutBatch.id, {
      tokenSecret,
      sendEmail: async (payload, request) => {
        assert.deepEqual({ payload, request }, receiptAttempt);
        return { data: { id: "fixture-recovered-send" } };
      },
    });
    assert.equal(retry.sent, true);

    const start = await createWeddingProject("receipt-owner-fixture", false);
    const owner = await requireWeddingActor(new Request(origin + "/api/wedding/project", {
      headers: { cookie: "smn_wedding_session=" + start.token },
    }));
    const explicit = await inviteWeddingMember(owner, { kind: "device" });
    const legacy = newWeddingSecret();
    const createdAt = Date.now();
    const legacyRef = firestoreDb.collection("weddingInvites").doc(legacy.id);
    await legacyRef.set({
      id: legacy.id, projectId: owner.projectId, actorId: owner.actorId, kind: "device",
      householdId: null, expiresAt: createdAt + 30 * WEDDING_DAY, revoked: false, consumedAt: null, createdAt,
    });
    await assert.rejects(() => redeemWeddingInvite(legacy.token), { code: "link_expired" });
    assert.deepEqual(await revokeLegacyWeddingReceiptInvite(explicit.inviteId, "fixture-operator"), { revoked: false, revokedSession: false });
    const ownerRecovery = await redeemWeddingInvite(explicit.link.split("#wedding=")[1]);
    assert.equal(ownerRecovery.actorId, owner.actorId);

    const trace = newWeddingSecret();
    const sessionRef = firestoreDb.collection("weddingSessions").doc(trace.id);
    const consumedAt = createdAt + 1;
    await legacyRef.update({ consumedAt, consumedSessionId: trace.id, consumedActorId: owner.actorId });
    await sessionRef.set({
      projectId: owner.projectId, actorId: owner.actorId, createdAt: consumedAt, expiresAt: consumedAt + 30 * WEDDING_DAY, revoked: false,
    });
    assert.deepEqual(await revokeLegacyWeddingReceiptInvite(legacy.id, "fixture-operator"), { revoked: true, revokedSession: true });
    assert.equal((await sessionRef.get()).data()?.revoked, true);
    const stillOwner = await requireWeddingActor(new Request(origin + "/api/wedding/project", {
      headers: { cookie: "smn_wedding_session=" + ownerRecovery.token },
    }));
    assert.equal(stillOwner.actorId, owner.actorId);
    console.log("wedding receipts: three held studio fixtures, fresh-browser scope, idempotency, and scoped legacy remediation passed");
  });
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
