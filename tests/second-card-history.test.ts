import assert from "node:assert/strict";
import { NextRequest, NextResponse } from "next/server";
import { firestoreDb, getOrdersCollection, isFirestoreMock, updateOrderStatus } from "../lib/firebase-admin";
import { recordPaymentCaptureFact } from "../lib/financial-ledger";
import { getSenderKey } from "../lib/post-purchase/preferences";
import { submitPrivacyRequest } from "../lib/account/privacy-requests";
import { historyControl, historyKeys, historyRows, indexedHistoryDenies } from "../lib/second-card/history";
import { runHistoryMigration } from "../lib/second-card/history-migration";
import { legacyHistoryDecision } from "../lib/second-card/history-legacy";
import { attachSecondCardCheckoutProof, issueSecondCardSession } from "../lib/second-card/session";
import { type SourceOrder } from "../lib/second-card/policy";

async function main() {
  assert.ok(isFirestoreMock && process.env.NODE_ENV === "test");
  process.env.FIREBASE_PROJECT_ID = "sendmynotes-staging";
  process.env.STAGING_REVIEW_ONLY = "true";
  process.env.POST_PURCHASE_SENDER_HMAC_KEY = "synthetic-only-sender-key-for-fixtures";
  const scope = "staging_test";
  const orders = getOrdersCollection();
  const now = Date.now();
  const create = (n: number, email: string, extra = {}): SourceOrder => ({
    id: "order_" + n.toString(16).padStart(32, "0"), customerEmail: email, paymentMode: "stripe_test", paymentMethod: "STRIPE",
    amountInCents: 900, status: "MAILED", stripePaymentId: "pi_test_" + n, ...extra,
  } as SourceOrder);
  const save = (order: SourceOrder) => orders.doc(order.id).set(order);
  const repeat = (o: SourceOrder) => firestoreDb.runTransaction(tx => indexedHistoryDenies(tx, o, scope));
  const first = create(1, "Mixed@Example.invalid", {userId: "u1"});
  const second = create(2, "MIXED@example.invalid", {multiSend: {kind: "parent"}});
  const third = create(3, "mixed@example.invalid", {purchaseMeasurement: {verifiedAt: now, refundStatus: "fully_refunded"}});
  const oldKey = create(4, "", {postPurchaseSenderKey: getSenderKey("old@example.invalid")});
  const omitted = create(5, "leftover@example.invalid", {contactPolicyVersion: 1, contactEmailChoice: "omitted", contactEmailSyncStatus:"synced",
    postPurchaseSenderKey: getSenderKey("leftover@example.invalid"), userId:"account-only"});
  await Promise.all([first, second, third, oldKey, omitted].map(save));
  const index = historyRows(scope);
  async function census(mode: "dry-run" | "apply" | "verify") {
    const result = await runHistoryMigration(mode);
    assert.ok("orders" in result);
    return result;
  }
  const preview = await census("dry-run");
  assert.equal(preview.identities, 4);
  assert.equal(preview.unexplained, 0);
  assert.equal((await index.get()).size, 0);
  await assert.rejects(runHistoryMigration("enable"));
  await census("apply");
  assert.equal((await census("apply")).staleOrMissing, 0);
  assert.equal((await census("verify")).staleOrMissing, 0);
  await runHistoryMigration("enable");
  assert.equal(await repeat(first), true);
  assert.equal(await repeat(create(6, "old@example.invalid")), true);
  assert.equal(await repeat(create(7, "leftover@example.invalid")), false);
  assert.equal(await repeat(create(8, "", {userId:"account-only"})), true);
  assert.deepEqual((await index.doc(historyKeys(third, scope)[0]).get()).data()?.orderIds,[first.id, second.id]);
  // Three paid orders share this contact. The third must replace the first, then survive a second reversal.
  await submitPrivacyRequest({uid:"u1",email:"mixed@example.invalid", emailVerified:true}, {kind:"deletion",confirm:true,idempotencyKey:"fixture-privacy"});
  assert.deepEqual((await index.doc(historyKeys(third, scope)[0]).get()).data()?.orderIds,[second.id, third.id]);
  assert.equal((await index.doc(historyKeys(create(7,"",{userId:"u1"}), scope)[0]).get()).exists,false);
  await updateOrderStatus(second.id, {isRedacted:true});
  assert.equal(await repeat(third),false);
  await updateOrderStatus(third.id, {customerEmail:"relocated@example.invalid"});
  assert.equal((await index.doc(historyKeys(third, scope)[0]).get()).exists,false);
  assert.equal(await repeat(create(7,"relocated@example.invalid")),true);
  assert.equal((await census("verify")).unexplained, 0);

  const unpaid = create(10, "early@example.invalid", {status:"PENDING_PAYMENT"});
  await save(unpaid);
  assert.equal(await repeat(create(11, unpaid.customerEmail)), false);
  const capture = (order: SourceOrder) => recordPaymentCaptureFact({orderId:order.id,paymentIntentId:order.stripePaymentId!,
    amountCents:900, currency:"usd",livemode:false,occurredAt:now});
  await Promise.all([capture(unpaid),capture(unpaid)]);
  assert.equal(await repeat(unpaid), false);
  assert.equal(await repeat(create(11,unpaid.customerEmail)), true);
  const earlyComparison = await census("verify");
  assert.equal(earlyComparison.unexplained,0);
  assert.deepEqual((await index.doc(historyKeys(unpaid, scope)[0]).get()).data()?.orderIds, [unpaid.id]);
  assert.notDeepEqual(historyKeys(unpaid, scope), historyKeys(unpaid,"live"));
  await historyControl(scope).set({complete:false},{merge:true});
  assert.equal(await repeat(unpaid),true);
  await census("apply");
  process.env.POST_PURCHASE_SENDER_HMAC_KEY = "another-synthetic-key-for-this-fixture";
  assert.equal(await repeat(unpaid),true);
  await capture(unpaid);
  process.env.POST_PURCHASE_SENDER_HMAC_KEY = "synthetic-only-sender-key-for-fixtures";
  assert.equal(await repeat(unpaid),true, "a mismatched writer fences old revisions too");
  await census("apply");

  // Two original checkouts can reach issuance before the writer is replayed. The common account claim is atomic.
  const racingToken = "tok_" + "e".repeat(32);
  const racers = [create(12,"race-a@example.invalid"),create(13,"race-b@example.invalid")].map(order => ({
    ...order, createdAt:now, userId:"shared-account", viewToken:racingToken, recipientAddress:{country:"US"},
    purchaseMeasurement:{transactionId:order.id,eligible:false,amountInCents:900,currency:"USD",reason:"test_payment",verifiedAt:now},
  }) as SourceOrder);
  for (const order of racers) {
    await save(order);
    await firestoreDb.collection("financial_facts").doc("fact_cap_" + order.stripePaymentId).set({factType:"capture",provider:"stripe",
      orderId:order.id,providerObjectId:order.stripePaymentId,currency:"usd",amountCents:900,livemode:false,occurredAtBasis:"provider_reported",occurredAt:now});
  }
  const racingGrants = await Promise.all(racers.map(order => {
    const proof = attachSecondCardCheckoutProof(NextResponse.json({}),order.id,racingToken).cookies.getAll()[0];
    const req = new NextRequest("https://example.invalid/api/second-card/session",{headers:{cookie:proof.name+"="+proof.value}});
    return issueSecondCardSession(req,order.id,racingToken);
  }));
  assert.equal(racingGrants.filter(Boolean).length,1);
  await Promise.all([capture(racers[1]),capture(racers[0]),capture(racers[1])]);
  const accountKey = historyKeys(create(19,"",{userId:"shared-account"}),scope)[0];
  assert.deepEqual((await index.doc(accountKey).get()).data()?.orderIds, racers.map(order => order.id));

  const genuine = create(20,"prefix-first@example.invalid",{userId:"account-first"});
  const legacy = () => firestoreDb.runTransaction(tx => legacyHistoryDecision(tx,genuine,scope));
  for (let i=0;i<99;i++) await save(create(1000+i,"PRE"+i+"@example.invalid",{status:"PENDING_PAYMENT"}));
  assert.deepEqual(await legacy(),{saturated:false, repeat:false});
  await save(create(1099,"PRE99@example.invalid",{status:"PENDING_PAYMENT"}));
  assert.deepEqual(await legacy(),{saturated:true,repeat:false});
  // The shadow comparison must actually observe the corrected saturation at the measured-size bound.
  await save(genuine);
  assert.equal((await census("dry-run")).saturationCorrections,1);
  for (let i=100;i<901;i++) await save(create(1000+i,"PRE"+i+"@example.invalid",{status:"PENDING_PAYMENT"}));
  for (let i=0;i<125;i++) await save(create(3000+i,genuine.customerEmail,{status:"PENDING_PAYMENT"}));
  await assert.rejects(census("apply"),/bounded migration size/);
  // Trace actual issuance database operations at scale.
  const viewToken = "tok_" + "a".repeat(32);
  const paid = {...genuine, createdAt:now, viewToken, recipientAddress:{country:"US"}, purchaseMeasurement:{transactionId:genuine.id,
    eligible:false, amountInCents:900,currency:"USD", reason:"test_payment",verifiedAt:now}} as SourceOrder;
  await save(paid);
  await capture(paid);
  const proof = attachSecondCardCheckoutProof(NextResponse.json({}),paid.id,viewToken).cookies.getAll()[0];
  const req = new NextRequest("https://example.invalid/api/second-card/session",{headers:{cookie:proof.name+"="+proof.value}});
  const originalWhere = orders.where;
  const originalDoc = index.doc;
  let queries = 0, reads = 0;
  orders.where = function(...args: Parameters<typeof originalWhere>) { queries++; return originalWhere.apply(this,args); };
  index.doc = function(this: typeof index, id?: string) { reads++; return originalDoc.call(this,id!); } as typeof originalDoc;
  const issued = await issueSecondCardSession(req, paid.id, viewToken);
  assert.ok(issued);
  assert.equal(reads,2);
  assert.equal(queries,0);
  await historyControl(scope).set({complete:false},{merge:true});
  assert.ok(await issueSecondCardSession(req,paid.id,viewToken), "already-issued grant survives an identity-coverage fence");
  assert.equal(queries,0);
  orders.where = originalWhere;
  index.doc = originalDoc;
  await runHistoryMigration("rollback");
  const resumed = await issueSecondCardSession(req,paid.id,viewToken);
  assert.ok(resumed && resumed !== "settling");
  assert.equal(resumed.sourceOrderId, paid.id);
  console.log("Paid history migration, bounded reads, capture, rollback, privacy and correction checks passed.");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
