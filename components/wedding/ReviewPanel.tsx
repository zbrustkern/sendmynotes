"use client";
import { EnvelopeProof } from "./CardFaces";
import { OrderPolicyNotice } from "@/components/OrderPolicyNotice";
import { readSocialAttribution } from "@/lib/stats/social-client";
import { useState, useEffect, useRef } from "react";
import { loadStripe } from "@stripe/stripe-js";
import {
  Elements,
  PaymentElement,
  useStripe,
  useElements,
} from "@stripe/react-stripe-js";
import { useAuth } from "@/context/AuthContext";
import { classifyPlanSelection, quoteWeddingBatch, WEDDING_PRICE_VERSION, WEDDING_PRICE_BANDS } from "@/lib/wedding-pricing";
import { isWeddingSampleHousehold, weddingAddressReady } from "@/lib/wedding/domain";
import {
  fireWeddingBrowserPurchase,
  readWeddingAttributionPayload,
  trackWeddingFunnelEvent,
  trackWeddingReservation,
} from "@/lib/wedding/attribution-client";
import {
  errorMessage,
  formatAddress,
  noteFor,
  isReady,
  dollars,
  pluralize,
  postWedding,
  safePreview,
  scopedStudioImage,
  type Person,
  type Project,
  type PanelProps,
} from "./client";
import type { MeasuredStudio } from "@/lib/wedding/measurement";
import {CardFaces} from "./CardFaces";
import type {FoldedOrientation} from "@/lib/handwrytten-text-policy";
import { ReturnAddress, returnAddressIssue, useReturnAddress } from "./ReturnAddress";
import { handFont } from "./CardPanel";
import { weddingReceiptMailingStatus, weddingReceiptPaymentStatus } from "@/lib/wedding/receipt-status";

type Quote = {
  id: string;
  count: number;
  pricingVersion?: string;
  previouslyPurchased: number;
  promotion?: {
    savingsCents: number;
    remainingProjectUnits: number | null;
    remainingProjectCents?: number | null;
  };
  baseCents: number;
  mailingCents: number;
  totalCents: number;
  bands: ReturnType<typeof quoteWeddingBatch>["lines"];
};
type Batch = {
  batchId?: string;
  status?: string;
  studioProfile?: MeasuredStudio;
  currency?: "usd";
  capturedCents?: number;
  reservationCreated?: boolean;
  founderTest?: boolean;
  sampleBatch?: boolean;
  paymentMode?: "live" | "stripe_test";
  measurementRestricted?: boolean;
  preparedCount?: number;
  count?: number;
  quote: Quote;
  checkoutEnabled?: boolean;
  clientSecret?: string;
  publishableKey?: string;
  dispatchStatus?: string | null;
};

const isSettledStatus = (status?: string) =>
  ["held", "paid", "queued", "dispatched"].includes(status || "");

export function Rates({
  selected = 0,
  purchased = 0,
  international = 0,
  plannedUnitCents,
}: {
  selected?: number;
  purchased?: number;
  international?: number;
  plannedUnitCents?: number;
}) {
  const estimate = quoteWeddingBatch(selected, purchased, plannedUnitCents);
  const nextBand =
    plannedUnitCents === undefined && selected > 0
      ? WEDDING_PRICE_BANDS.find(
          (b) =>
            b.first > selected &&
            (b.first === 100 ? b.first - selected <= 10 : b.first - selected <= 5),
        )
      : null;
  const nextBandTotalCents = nextBand ? nextBand.first * nextBand.unitCents : 0;
  const nextBandDeltaCents = nextBand ? nextBandTotalCents - estimate.subtotalCents : 0;
  const nextBandNeeded = nextBand ? nextBand.first - selected : 0;
  return (
    <>
      <div className="wed-table-wrap">
        <table>
          <caption style={{ textAlign: "left", fontWeight: 600 }}>
            Price per card, tax included
          </caption>
          <thead>
            <tr>
              <th>Quantity</th>
              <th>Per card</th>
              <th>Your batch</th>
            </tr>
          </thead>
          <tbody>
            {WEDDING_PRICE_BANDS.map((b) => {
              const l = estimate.lines.find(line => line.unitCents === b.unitCents);
              return (
                <tr key={b.first}>
                  <th>{b.last ? b.first + "–" + b.last : b.first + "+"}</th>
                  <td className="wed-price">{dollars(b.unitCents)}</td>
                  <td className="wed-price">
                    {l ? l.quantity + " × " + dollars(l.unitCents) : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p>
        Domestic mailing included. International mailing adds $5.00 per card.
        Each checkout is priced by the cards selected in that order.
      </p>
      {nextBand && (
        <p className="wed-notice">
          {nextBandDeltaCents < 0
            ? `Save ${dollars(-nextBandDeltaCents)}: adding ${pluralize(nextBandNeeded, "more card")} (${nextBand.first} total) drops your rate to ${dollars(nextBand.unitCents)} each — ${dollars(nextBandTotalCents)} base total.`
            : nextBandDeltaCents === 0
              ? `Adding ${pluralize(nextBandNeeded, "more card")} (${nextBand.first} total) drops your rate to ${dollars(nextBand.unitCents)} each for the same ${dollars(nextBandTotalCents)} base total.`
              : `Just ${pluralize(nextBandNeeded, "more card")} (${nextBand.first} total) unlocks the ${dollars(nextBand.unitCents)} per-card rate — ${dollars(nextBandTotalCents)} base total (+${dollars(nextBandDeltaCents)}).`}
        </p>
      )}
      {selected > 0 && (
        <p>
          <strong className="wed-price">
            Estimated {dollars(estimate.subtotalCents + international * 500)}
          </strong>{" "}
          for {pluralize(selected, "card")}
          {international > 0 ? `, including ${international} international` : ""}.
        </p>
      )}
    </>
  );
}

function PayForm({
  batch,
  projectId,
  busy,
  stagingReviewOnly,
  confirm,
  fail,
}: {
  batch: Batch;
  projectId: string;
  busy: boolean;
  stagingReviewOnly: boolean;
  confirm: () => Promise<void>;
  fail: (s: string) => void;
}) {
  const stripe = useStripe(),
    elements = useElements(),
    [submitting, setSubmitting] = useState(false);
  const count = batch.quote?.count ?? batch.count ?? 0;
  return (
    <form
      id="wed-payment"
      className="wed-pay-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!stripe || !elements || submitting) return;
        setSubmitting(true);
        try {
          if (batch.batchId) {
            try {
              sessionStorage.setItem("smn_studio_payment_return_" + projectId, batch.batchId);
            } catch {}
          }
          const { error } = await stripe.confirmPayment({
            elements,
            confirmParams: {
              return_url: location.origin + location.pathname + "?return=payment",
            },
            redirect: "if_required",
          });
          if (error)
            throw new Error(
              error.message || "Please review the payment details.",
            );
          await confirm();
        } catch (err) {
          fail(errorMessage(err));
        } finally {
          setSubmitting(false);
        }
      }}
    >
      <PaymentElement />
      <button
        disabled={!stripe || busy || submitting}
        className="wed-primary"
        type="submit"
      >
        {submitting
          ? "Confirming payment…"
          : stagingReviewOnly
            ? `Test payment for ${pluralize(count, "card")} — ${dollars(batch.quote.totalCents)}`
            : `Pay ${dollars(batch.quote.totalCents)} for ${pluralize(count, "card")}`}
      </button>
    </form>
  );
}

function envelopeBadge(
  r: Person,
  p: Project,
  stagingReviewOnly: boolean,
): { label: string; tone: string } {
  if (r.paidBatchId) {
    if (r.refundStatus === "refunded") {
      return { label: "Refunded", tone: "wed-pill wed-pill-neutral" };
    }
    if (r.dispatchStatus === "mailed") return { label: "Mailed", tone: "wed-pill wed-pill-ready" };
    if (r.dispatchStatus === "accepted") return { label: "In production", tone: "wed-pill wed-pill-ready" };
    return {
      label: stagingReviewOnly ? "Paid (test)" : "Paid",
      tone: "wed-pill wed-pill-ready",
    };
  }
  if (r.excluded) return {label:"Skipped",tone:"wed-pill wed-pill-neutral"};
  if (isWeddingSampleHousehold(r.id)) {
    return {
      label: isReady(p, r) ? "Sample approved" : "Fictional sample",
      tone: "wed-pill wed-pill-neutral",
    };
  }
  if (isReady(p, r)) {
    return { label: "Ready", tone: "wed-pill wed-pill-ready" };
  }
  if (!weddingAddressReady(r)) {
    return { label: "Needs address", tone: "wed-pill wed-pill-warn" };
  }
  return { label: "Needs note", tone: "wed-pill wed-pill-warn" };
}

export function ReviewPanel({
  state: { project: p, households, actor },
  refresh,
  notify,
  signIn,
  purchasingOpen,
  stagingReviewOnly = false,
  paymentReturn = false,
  fixRow,
  onAddRecipients,
  registerFlush,
  mutate,
}: PanelProps & { purchasingOpen: boolean; stagingReviewOnly?: boolean; paymentReturn?: boolean; fixRow: (row: Person) => void; onAddRecipients: () => void; registerFlush: (cb: () => Promise<boolean>) => () => void }) {
  const { user } = useAuth();
  const sender = useReturnAddress(p, mutate);
  useEffect(() => registerFlush(sender.flush), [registerFlush, sender.flush]);
  const senderIssue = returnAddressIssue(sender.value);
  const senderReady = !senderIssue && !sender.dirty;
  const senderError = sender.status === "error" || sender.status === "conflict";
  const senderSaving = !senderIssue && !senderReady && !senderError;
  const senderAction = senderError ? "Review address" : senderSaving ? "Saving address…" : "Add return address";
  function showSender() {
    const details = document.getElementById("wed-return-address") as HTMLDetailsElement | null;
    if (!details) return;
    details.open = true;
    if (senderError) {
      details.querySelector('[role="alert"]')?.scrollIntoView({ block: "center" });
      return;
    }
    details.scrollIntoView({ block: "start" });
    details.querySelector("input")?.focus({ preventScroll: true });
  }
  const isPurchasable = (row: Person) => !isWeddingSampleHousehold(row.id) && isReady(p, row);
  const ready = households.filter(isPurchasable);
  const paidCount = households.filter(
    (r) => Boolean(r.paidBatchId) && r.refundStatus !== "refunded",
  ).length;
  const refundedCount = households.filter(
    (r) => Boolean(r.paidBatchId) && r.refundStatus === "refunded",
  ).length;
  const skippedCount = households.filter(
    (r) => !r.paidBatchId && r.excluded,
  ).length;
  const sampleRows = households.filter(
    (r) => !r.paidBatchId && !r.excluded && isWeddingSampleHousehold(r.id),
  );
  const sampleApprovedCount = sampleRows.filter((r) => isReady(p, r)).length;
  const sampleWaitingCount = sampleRows.length - sampleApprovedCount;
  const waitingCount = households.filter(
    (r) => !r.paidBatchId && !r.excluded && !isWeddingSampleHousehold(r.id) && !isReady(p, r),
  ).length;
  const [statusFilter, setStatusFilter] = useState("all");
  const filteredRows = households.filter(r=>{
    if(statusFilter==="ready") return isPurchasable(r);
    if(statusFilter==="mailed") return Boolean(r.paidBatchId) && r.dispatchStatus === "mailed" && !r.refundStatus;
    if(statusFilter==="held") return !r.paidBatchId && !r.excluded && !isWeddingSampleHousehold(r.id) && !isReady(p,r);
    if(statusFilter==="sample") return !r.paidBatchId && !r.excluded && isWeddingSampleHousehold(r.id);
    if(statusFilter==="paid") return Boolean(r.paidBatchId) && r.refundStatus!=="refunded";
    if(statusFilter==="refunded") return r.refundStatus==="refunded";
    if(statusFilter==="skipped") return r.excluded && !r.paidBatchId;
    return true;
  });
  const [selection, setSelection] = useState<Set<string>>(
      () => new Set(ready.slice(0, 100).map((r) => r.id)),
    ),
    [promotionCode, setPromotionCode] = useState(""),
    [offerReference, setOfferReference] = useState(""),
    [showEmailIssue, setShowEmailIssue] = useState(false),
    [buyerEmail, setBuyerEmail] = useState(() => user?.email || ""),
    [preview, setPreview] = useState(""),
    [batch, setBatch] = useState<Batch | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const mounted = useRef(true);
  const resumedPayment = useRef(false);
  const quoteSeqRef = useRef(0);
  const active = p.activeBatchId || null;
  const [stripe, setStripe] = useState<ReturnType<typeof loadStripe> | null>(
    null,
  );
  const selected = ready.filter((r) => selection.has(r.id));
  const internationalSelected = selected.filter(
    (r) => r.address.country !== "US",
  ).length;
  const shown =
    filteredRows.find((r) => r.id === preview) || filteredRows.find(r=>selection.has(r.id)) || filteredRows[0];
  const signature = JSON.stringify(selected.map((r) => [r.id, r.revision]));
  const quoteKey = JSON.stringify({
    signature,
    promotionCode: promotionCode.trim(),
    offerReference,
    projectRevision: p.revision,
  });
  const emailReady = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(buyerEmail.trim());
  const needsSender = !batch?.batchId && !senderReady;
  const enabled =
    purchasingOpen && (batch ? batch.checkoutEnabled !== false : true);

  useEffect(() => {
    if (!buyerEmail && user?.email) {
      setBuyerEmail(user.email);
    }
  }, [buyerEmail, user?.email]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    let current = true;
    const linked = window.smnLinkedOffer;
    if (linked)
      void linked.then((reference) => {
        if (!current) return;
        if (reference) {
          setOfferReference(reference);
          setBatch(null);
        } else {
          setError(
            "This offer link is unavailable. You can still review regular pricing.",
          );
        }
      });
    else
      setPromotionCode(
        new URLSearchParams(location.search).get("discount") || "",
      );
    return () => {
      current = false;
    };
  }, []);

  const work = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      if (mounted.current) setError(errorMessage(e));
    } finally {
      if (mounted.current) setBusy(false);
    }
  };

  const api = (action: string, body: Record<string, unknown>) =>
    postWedding<Batch>("checkout", { action, ...body });

  function clearPaymentReturn(batchId?: string) {
    try {
      const key = "smn_studio_payment_return_" + p.id;
      if (sessionStorage.getItem(key) === batchId) sessionStorage.removeItem(key);
    } catch {}
  }

  async function progress(b: Batch): Promise<Batch> {
    if (!mounted.current) return b;
    setBatch(b);
    while (b.status === "preparing" && mounted.current) {
      b = await api("advance", { batchId: b.batchId });
      if (mounted.current) setBatch(b);
    }
    if (isSettledStatus(b.status)) {
      clearPaymentReturn(b.batchId);
      if (b.batchId && b.studioProfile && b.currency && b.capturedCents) {
        const testPayment = stagingReviewOnly || b.paymentMode !== "live";
        fireWeddingBrowserPurchase({
          batchId: b.batchId,
          studioProfile: b.studioProfile,
          currency: b.currency,
          totalCents: b.capturedCents,
          count: b.quote.count,
          stagingReviewOnly: testPayment,
          founderTest: b.founderTest,
          sampleBatch: b.sampleBatch,
          measurementRestricted: b.measurementRestricted,
        });
        if (!b.measurementRestricted) {
          trackWeddingFunnelEvent("wedding_purchase_completed", b.studioProfile, {
            batchId: b.batchId,
            count: b.quote.count,
            totalCents: b.capturedCents,
            currency: b.currency,
            testActivity: b.founderTest,
          }, { stagingReviewOnly: testPayment, uniqueBy: b.batchId, persistent: true });
        }
      }
      await refresh();
      notify(`${weddingReceiptPaymentStatus(stagingReviewOnly)}.`);
    }
    return b;
  }

  useEffect(() => {
    let returningBatch: string | null = null;
    if (paymentReturn && !resumedPayment.current) {
      resumedPayment.current = true;
      try {
        returningBatch = sessionStorage.getItem("smn_studio_payment_return_" + p.id);
      } catch {}
    }
    const batchId = returningBatch || active;
    if (!batchId) return;
    void work(async () => {
      let b = await api("status", { batchId });
      if (returningBatch === batchId && (b.status === "awaiting_payment" || b.status === "issuing")) {
        b = await api("confirm", { batchId }).catch(() => b);
      }
      await progress(b);
    });
  }, [active, p.id, paymentReturn]);

  // Auto-quote current selection whenever Review & send opens or selection/offer changes.
  useEffect(() => {
    const seq = ++quoteSeqRef.current;
    if (active) return;
    if (!senderReady || selected.length === 0) {
      setBatch((b) => (b?.batchId ? b : null));
      return;
    }
    const delay = promotionCode.trim() ? 300 : 40;
    const timer = setTimeout(() => {
      void api("quote", {
        selection: selected.map((r) => ({ id: r.id, revision: r.revision })),
        promotionCode: promotionCode.trim() || undefined,
        offerReference: offerReference || undefined,
      })
        .then((quoted) => {
          if (!mounted.current || seq !== quoteSeqRef.current) return;
          setBatch((prev) => (prev?.batchId ? prev : quoted));
          setError("");
        })
        .catch((e) => {
          if (!mounted.current || seq !== quoteSeqRef.current) return;
          setBatch((prev) => (prev?.batchId ? prev : null));
          setError(errorMessage(e));
        });
    }, delay);
    return () => clearTimeout(timer);
  }, [quoteKey, active, senderReady]);

  async function openPaymentForm(targetBatch: Batch) {
    if (!targetBatch.batchId) return;
    const b = await api("pay", { batchId: targetBatch.batchId });
    if (isSettledStatus(b.status)) {
      await progress(b);
      return;
    }
    const key = (b.publishableKey || "").trim();
    const keyValid = stagingReviewOnly
      ? key.startsWith("pk_test_")
      : key.startsWith("pk_live_");
    if (!keyValid || !b.clientSecret) {
      throw new Error(
        stagingReviewOnly
          ? "A test payment form is currently unavailable."
          : "The payment form is currently unavailable. Please try again.",
      );
    }
    setStripe(loadStripe(key));
    setBatch({ ...targetBatch, ...b });
  }

  useEffect(() => {
    if (batch?.clientSecret) document.getElementById("wed-payment")?.scrollIntoView({ block: "start" });
  }, [batch?.clientSecret]);

  async function continueToPayment() {
    const trimmedEmail = buyerEmail.trim();
    if (!senderReady) return showSender();
    if (!emailReady) {
      setShowEmailIssue(true);
      document.getElementById("wed-receipt-email")?.focus();
      return;
    }
    if (!selected.length) {
      setError("Select at least one ready card to continue.");
      return;
    }
    if (!(actor.role === "owner" || actor.canPay)) {
      setError(
        "Sign in as the project owner or an authorized payer to continue.",
      );
      return;
    }

    const selectionPayload = selected.map((r) => ({
      id: r.id,
      revision: r.revision,
    }));
    const currentQuote =
      batch && !batch.batchId && batch.quote
        ? batch
        : await api("quote", {
            selection: selectionPayload,
            promotionCode: promotionCode.trim() || undefined,
            offerReference: offerReference || undefined,
          });
    setBatch(currentQuote);

    const reserved = await api("reserve", {
      quoteHash: currentQuote.quote.id,
      selection: selectionPayload,
      promotionCode: promotionCode.trim() || undefined,
      offerReference: offerReference || undefined,
      buyerEmail: trimmedEmail,
      attribution: readWeddingAttributionPayload(),
      socialAttribution: readSocialAttribution(),
    });
    if (reserved.reservationCreated && reserved.batchId && reserved.studioProfile && reserved.currency) {
      trackWeddingReservation({
        batchId: reserved.batchId,
        studioProfile: reserved.studioProfile,
        currency: reserved.currency,
        count: reserved.quote.count,
        totalCents: reserved.quote.totalCents,
        internationalCount: internationalSelected,
        hasPromotion: Boolean(reserved.quote.promotion),
        stagingReviewOnly: stagingReviewOnly || reserved.paymentMode !== "live",
        founderTest: reserved.founderTest,
        sampleBatch: reserved.sampleBatch,
        measurementRestricted: reserved.measurementRestricted,
      });
    }
    const prepared = await progress(reserved);
    if (
      ["ready", "awaiting_payment"].includes(prepared.status || "") &&
      !prepared.clientSecret
    ) {
      await openPaymentForm(prepared);
    }
  }

  async function confirm() {
    if (!batch?.batchId) return;
    await progress(await api("confirm", { batchId: batch.batchId }));
  }

  const frozen =
    !!batch?.batchId &&
    !["held", "paid", "queued", "dispatched", "canceled", "cancelled"].includes(
      batch.status || "",
    );
  const priceBasis = classifyPlanSelection(p.pricePlan, selected);
  const savedRate = priceBasis === "planned" ? p.pricePlan?.unitCents : undefined;
  const activePlan = p.pricePlan && p.pricePlan.expiresAt > Date.now() ? p.pricePlan : null;
  const reserved = activePlan ? p.activePricePlanCount ?? 0 : 0;
  const localEstimate = quoteWeddingBatch(selected.length, p.purchasedCount, savedRate);
  const summaryTotalCents =
    batch?.quote?.totalCents ??
    localEstimate.subtotalCents + internationalSelected * 500;
  const totalLabel = priceBasis === "mixed" && !batch?.batchId ? "Choose one group" : dollars(summaryTotalCents);
  const settledCount =
    batch?.quote?.count ?? batch?.count ?? selected.length;
  const mailingStatus = weddingReceiptMailingStatus(batch?.dispatchStatus);

  if (!households.length && !active && !batch?.batchId) return (
    <section className="wed-panel">
      <h2>Your recipient list is empty</h2>
      <p>Add recipients to review their cards, see who’s ready, and price your mailing.</p>
      <button type="button" className="wed-primary" onClick={onAddRecipients}>Add recipients</button>
    </section>
  );
  const hasRealCards = ready.length > 0 || waitingCount > 0 || paidCount > 0 || refundedCount > 0;
  const summaryParts = hasRealCards
    ? [
        needsSender && ready.length ? `${pluralize(ready.length, "card")} awaiting a return address` : `${ready.length} ready`,
        `${waitingCount} waiting for a note or address`,
        `${paidCount} paid`,
        ...(sampleRows.length > 0
          ? [`${sampleApprovedCount} sample approved`, `${sampleWaitingCount} sample waiting`]
          : []),
        ...(skippedCount > 0 ? [`${skippedCount} skipped`] : []),
        ...(refundedCount > 0 ? [`${refundedCount} refunded`] : []),
      ]
    : [
        `${sampleApprovedCount} sample approved`,
        `${sampleWaitingCount} sample waiting`,
        ...(skippedCount > 0 ? [`${skippedCount} skipped`] : []),
      ];
  return (
    <>
      <div className="wed-columns">
        <section className="wed-panel">
          <h2>Choose your cards</h2>
          {!batch?.batchId && <p className="wed-meta">
            Choose even one ready card to mail first.
            {" "}<button type="button" className="wed-link" onClick={showSender}>
              {senderIssue ? "Add your personal return address" : "Review your return address"}
            </button>
          </p>}
          <p>
            {summaryParts.join(" · ")}
            {sampleRows.length > 0 && !hasRealCards
              ? " (fictional sample — add real recipients to check out)."
              : "."}
          </p>
          {activePlan && <div className="wed-notice">
            <strong>Your price for {Object.keys(activePlan.recipients).length} planned cards · {dollars(activePlan.unitCents)} each</strong>
            <p>{activePlan.spentIds.length} purchased · {reserved} reserved · {Object.keys(activePlan.recipients).length - activePlan.spentIds.length - reserved} available through {new Date(activePlan.expiresAt).toLocaleDateString()}.</p>
          </div>}
          {waitingCount > 0 && <p>Cards waiting for a note or address stay in your project. Pay when you choose them.</p>}
          {ready.length > 100 && <p>Choose up to 100 cards in each checkout.</p>}
          {priceBasis === "mixed" && <p role="alert">Select saved-price cards separately from extra recipients, or have your project plan extended.</p>}
          {ready.length > 0 && <div className="wed-actions">
            <button
              disabled={frozen || busy}
              onClick={() => {
                setSelection(new Set(ready.slice(0, 100).map((r) => r.id)));
                setBatch(null);
              }}
            >
              Select first {Math.min(100, ready.length)} ready
            </button>
            <button
              disabled={frozen || busy}
              onClick={() => {
                setSelection(new Set());
                setBatch(null);
              }}
            >
              Clear selection
            </button>
          </div>}
          <label>Show cards
            <select value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}>
              <option value="all">All cards ({households.length})</option>
              <option value="ready">Ready ({ready.length})</option>
              <option value="held">Waiting ({waitingCount})</option>
              {sampleRows.length > 0 && <option value="sample">Fictional sample ({sampleRows.length})</option>}
              <option value="paid">Paid ({paidCount})</option>
              {households.some(r=>r.dispatchStatus==="mailed" && !r.refundStatus) && <option value="mailed">Mailed</option>}
              {refundedCount > 0 && <option value="refunded">Refunded ({refundedCount})</option>}
              {skippedCount > 0 && <option value="skipped">Skipped ({skippedCount})</option>}
            </select>
          </label>
          {!filteredRows.length && <p>No cards in this view.</p>}
          <ul className="wed-list wed-scroll">
            {filteredRows.map((r) => {
              const badge = envelopeBadge(r, p, stagingReviewOnly);
              return (
                <li key={r.id}>
                  <label>
                    <input
                      type="checkbox"
                      disabled={
                        frozen ||
                        busy ||
                        !isPurchasable(r) ||
                        (!selection.has(r.id) && selected.length >= 100)
                      }
                      checked={selection.has(r.id) && isPurchasable(r)}
                      onChange={(e) => {
                        const s = new Set(selection);
                        if (e.target.checked) s.add(r.id);
                        else s.delete(r.id);
                        setSelection(s);
                        setBatch(null);
                      }}
                    />
                    <span>{r.envelopeName}</span>
                    <span className={badge.tone}>{badge.label}</span>
                  </label>
                  {r.dispatchStatus === "mailed" && r.paidBatchId && !r.refundStatus && (r.mailedAt || r.trackingNumber) && (
                    <small className="wed-meta">
                      {r.mailedAt ? "Mailing confirmed " + new Date(r.mailedAt).toLocaleDateString() : "Mailing confirmed"}
                      {r.trackingNumber ? " · Tracking " + r.trackingNumber : ""}
                    </small>
                  )}
                  {!frozen && !r.excluded && !r.paidBatchId && !isReady(p,r) &&
                    <button onClick={()=>fixRow(r)}>{weddingAddressReady(r) ? "Review note" : "Edit address"}</button>}
                  <button onClick={() => setPreview(r.id)}>
                    Preview card &amp; envelope
                  </button>
                </li>
              );
            })}
          </ul>
          {shown && <CardInspection key={shown.id} row={shown} project={p} />}
          <details>
            <summary>Project reference</summary>
            <p>{p.id}</p>
          </details>
        </section>
        <section id="wed-review-total" className="wed-note">
          <h2>Your total</h2>
          <details className="wed-mobile-collapse" open>
            <summary>Pricing breakdown</summary>
            {priceBasis !== "mixed" && <Rates
              plannedUnitCents={savedRate}
              selected={selected.length}
              purchased={p.purchasedCount}
              international={internationalSelected}
            />}
          </details>
          <p className="wed-meta">
            {stagingReviewOnly
              ? "Typical domestic transit is 2–7 business days after preparation. International delivery varies by country. Staging orders stay on hold."
              : "1–2 business days preparation + 2–7 business days estimated domestic USPS transit. International delivery varies by country."}
          </p>
          {!stagingReviewOnly && <OrderPolicyNotice count={batch?.batchId ? settledCount : selected.length} />}
          {!batch?.batchId && (
            <>
              <fieldset disabled={busy}>
                <ReturnAddress senderDraft={sender} font={handFont(p.handwriting)} showIssue />
              </fieldset>
              <label id="wed-receipt">
                Email for receipt &amp; private tracker link
                <input
                  id="wed-receipt-email"
                  aria-invalid={showEmailIssue && !emailReady}
                  aria-describedby={showEmailIssue && !emailReady ? "wed-email-error" : undefined}
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={buyerEmail}
                  disabled={busy}
                  onChange={(e) => {
                    setBuyerEmail(e.target.value);
                  }}
                />
              </label>
              {showEmailIssue && !emailReady && (
                <p role="alert" className="wed-notice" id="wed-email-error">Enter a valid email for your receipt and private tracker link.</p>
              )}
              {offerReference ? (
                <p className="wed-notice">
                  Linked offer saved.{" "}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setOfferReference("");
                      setBatch(null);
                    }}
                  >
                    Remove offer
                  </button>
                </p>
              ) : (
                <label>
                  Offer code (optional)
                  <input
                    value={promotionCode}
                    disabled={busy}
                    autoComplete="off"
                    maxLength={128}
                    onChange={(e) => {
                      setPromotionCode(e.target.value);
                      setBatch(null);
                      setError("");
                    }}
                  />
                </label>
              )}
            </>
          )}
          <div className="wed-panel">
            <h3>
              {isSettledStatus(batch?.status)
                ? stagingReviewOnly
                  ? "Test order received"
                  : "Order confirmed"
                : batch?.quote ? "Batch total" : "Estimated total"}{" "}
              · <span className="wed-price">{totalLabel}</span>
            </h3>
            {batch?.quote ? (
              <>
                <p>
                  {pluralize(batch.quote.count, "card")} ·{" "}
                  {batch.quote.pricingVersion === WEDDING_PRICE_VERSION ?
                    <><span className="wed-price">{dollars(batch.quote.baseCents / batch.quote.count)}</span> per card · </> : null}
                  <span className="wed-price">{dollars(batch.quote.baseCents)}</span> before offers and international mailing.
                  {batch.quote.mailingCents > 0 && (
                    <>
                      {" "}
                      +{" "}
                      <span className="wed-price">
                        {dollars(batch.quote.mailingCents)}
                      </span>{" "}
                      international postage
                    </>
                  )}
                </p>
                {batch.quote.promotion && (
                  <p>
                    Offer savings −
                    <span className="wed-price">
                      {dollars(batch.quote.promotion.savingsCents)}
                    </span>
                    .
                    {batch.quote.promotion.remainingProjectUnits !== null &&
                      ` Project credit remaining after this batch: ${pluralize(batch.quote.promotion.remainingProjectUnits, "envelope")}.`}
                    {batch.quote.promotion.remainingProjectCents != null &&
                      ` Remaining credit: ${dollars(batch.quote.promotion.remainingProjectCents)}.`}
                  </p>
                )}
              </>
            ) : (
              <p className="wed-meta">
                {selected.length === 0
                  ? "Select ready cards on the left to calculate your batch total."
                  : priceBasis === "mixed" ? "Choose either saved-price cards or extra recipients."
                    : `${pluralize(selected.length, "card")} selected. Review the final total before payment.`}
              </p>
            )}
            {batch?.status === "preparing" && (
              <div className="wed-prepare-progress" role="status">
                <p>
                  Preparing {batch.preparedCount || 0} of{" "}
                  {pluralize(batch.count || batch.quote.count, "card")}…
                </p>
                <progress
                  max={batch.count || batch.quote.count || 1}
                  value={batch.preparedCount || 0}
                />
              </div>
            )}
            {!batch?.batchId && (
              <ul
                className="wed-trust-checklist"
                aria-label="Included with your order"
              >
                <li>Real pen &amp; ink on 120 lb vellum A2 folded cards</li>
                <li>Instant email receipt &amp; private tracker link</li>
                <li>Secure payment via Stripe</li>
              </ul>
            )}
            {!batch?.batchId &&
              (needsSender && enabled ? (
                <button type="button" className="wed-primary" onClick={showSender} disabled={busy || senderSaving}>
                  {senderAction}
                </button>
              ) : enabled ? (
                <button
                  type="button"
                  disabled={
                    busy ||
                    priceBasis === "mixed" || !selected.length ||
                    !(actor.role === "owner" || actor.canPay)
                  }
                  className="wed-primary"
                  id="wed-checkout"
                  onClick={() => void work(continueToPayment)}
                >
                  {busy
                    ? "Preparing payment…"
                    : priceBasis === "mixed" ? "Choose one price group" : stagingReviewOnly
                      ? `Continue to test checkout — ${dollars(summaryTotalCents)}`
                      : `Continue to secure checkout — ${dollars(summaryTotalCents)}`}
                </button>
              ) : (
                <p className="wed-meta">
                  {stagingReviewOnly
                    ? "Staging checkout is currently closed. Your project is saved."
                    : "Checkout is currently paused. Your project is saved."}
                </p>
              ))}
            {batch?.batchId &&
              ["ready", "awaiting_payment"].includes(batch.status || "") &&
              !batch.clientSecret && (
                <button
                  type="button"
                  className="wed-primary"
                  disabled={busy}
                  id="wed-checkout"
                  onClick={() => void work(() => openPaymentForm(batch))}
                >
                  {stagingReviewOnly
                    ? "Resume test payment"
                    : "Resume payment"}
                </button>
              )}
            {batch?.clientSecret && stripe && (
              <Elements
                stripe={stripe}
                options={{ clientSecret: batch.clientSecret }}
              >
                <PayForm
                  batch={batch}
                  projectId={p.id}
                  busy={busy}
                  stagingReviewOnly={stagingReviewOnly}
                  fail={setError}
                  confirm={confirm}
                />
              </Elements>
            )}
            {isSettledStatus(batch?.status) && (
              <div className="wed-notice">
                <strong>{weddingReceiptPaymentStatus(stagingReviewOnly)}</strong>
                <p>{pluralize(settledCount, "card")}{mailingStatus && ` · ${mailingStatus}`}</p>
                {actor.role === "owner" && (
                  <p>To save a private recovery link, choose “Open on another phone or laptop” in the sharing panel.</p>
                )}
                <p>
                  Your remaining cards stay in this project. Review their price when you are ready to send.
                </p>
              </div>
            )}
            {frozen && (
              <div className="wed-actions">
                <button
                  disabled={busy}
                  onClick={() =>
                    void work(async () => {
                      await progress(
                        await api("confirm", { batchId: batch.batchId }),
                      );
                    })
                  }
                >
                  Check payment status
                </button>
                <button
                  disabled={busy}
                  onClick={() =>
                    void work(async () => {
                      const canceled = await api("cancel", { batchId: batch.batchId });
                      if (isSettledStatus(canceled.status)) {
                        await progress(canceled);
                        return;
                      }
                      clearPaymentReturn(batch.batchId);
                      setBatch(null);
                      await refresh();
                    })
                  }
                >
                  Edit my batch selection
                </button>
              </div>
            )}
          </div>
          {error && (
            <p role="alert" className="wed-notice">
              {error}{" "}
              {actor.role === "editor" && !actor.verified && (
                <button type="button" onClick={signIn}>
                  Sign in
                </button>
              )}
            </p>
          )}
        </section>
      </div>
      {selected.length > 0 && !isSettledStatus(batch?.status) && (
        <div className="wed-sticky-summary" aria-label="Selected batch summary">
          <div>
            <strong>{pluralize(selected.length, "card")}</strong>
            <span className="wed-price"> · {totalLabel}</span>
          </div>
          {needsSender ? (
            <button type="button" className="wed-primary" onClick={showSender} disabled={busy || senderSaving}>
              {senderAction}
            </button>
          ) : batch?.clientSecret ? (
            <a href="#wed-payment" className="wed-primary">Payment details</a>
          ) : !batch?.batchId && !emailReady ? (
            <a href="#wed-receipt" className="wed-primary">Add receipt email</a>
          ) : enabled && (!batch?.batchId || ["ready", "awaiting_payment"].includes(batch.status || "")) ? (
            <a href="#wed-checkout" className="wed-primary">Go to checkout</a>
          ) : (
            <a href="#wed-review-total" className="wed-primary">Review total</a>
          )}
        </div>
      )}
    </>
  );
}

type SavedCard = {
  note: string;
  handwriting: string;
  envelopeName: string;
  recipient: {
    address: {
      firstName: string;
      lastName: string;
      street1: string;
      street2: string;
      city: string;
      state: string;
      zip: string;
      country: string;
    };
  };
  returnAddress?: SavedCard["recipient"]["address"];
  cover: { url: string; orientation?: FoldedOrientation };
};

function CardInspection({ row, project }: { row: Person; project: Project }) {
  const [card, setCard] = useState<SavedCard | null>(null),
    [err, setErr] = useState("");
  useEffect(() => {
    if (!row.paidBatchId) return;
    let active = true;
    postWedding<{ card: SavedCard }>("checkout", {
      action: "card",
      batchId: row.paidBatchId,
      householdId: row.id,
    })
      .then((r) => {
        if (active) setCard(r.card);
      })
      .catch((e) => {
        if (active) setErr(errorMessage(e));
      });
    return () => {
      active = false;
    };
  }, [row.id, row.paidBatchId]);
  const a = card?.recipient.address;
  const recipientAddress = a
    ? [
        card?.envelopeName,
        a.street1,
        a.street2,
        [a.city, a.state, a.zip].filter(Boolean).join(" "),
        a.country,
      ]
        .filter(Boolean)
        .join("\n")
    : formatAddress(row);
  const ret = card?.returnAddress ? {...card.returnAddress,address1:card.returnAddress.street1,address2:card.returnAddress.street2} : project.returnAddress;
  const returnName = [ret?.firstName, ret?.lastName].filter(Boolean).join(" ");
  const returnAddressText = [
    returnName || "Your return address",
    ret?.address1 || "Add your return address in Your card",
    ret?.address2,
    [ret?.city, ret?.state, ret?.zip].filter(Boolean).join(" "),
  ]
    .filter(Boolean)
    .join("\n");
  const url = card?.cover.url;
  const src =
    url && url.startsWith("/api/wedding/") && !url.includes("//")
      ? scopedStudioImage(url)
      : safePreview(url || project.cover.url);
  const fontFamily = handFont(card?.handwriting || project.handwriting);

  return (
    <details open>
      <summary>
        {row.envelopeName}’s {row.paidBatchId ? "purchased " : ""}card and
        envelope
      </summary>
      {err ? (
        <p role="alert">{err}</p>
      ) : row.paidBatchId && !card ? (
        <p role="status">Loading the purchased card…</p>
      ) : (
        <>
          <CardFaces orientation={(card ? card.cover.orientation : project.cover.orientation) || "portrait"}
            front={src} note={card?.note ?? noteFor(project,row)}
            font={card?.handwriting || project.handwriting} caption={card?"Purchased card front":"Selected card front"}/>
          <EnvelopeProof fontFamily={fontFamily} returnAddressText={returnAddressText} recipientAddress={recipientAddress} />
          <p className="wed-meta">
            Illustrative envelope layout · mailed with a real First-Class USPS
            stamp from Phoenix, AZ
          </p>
        </>
      )}
    </details>
  );
}
