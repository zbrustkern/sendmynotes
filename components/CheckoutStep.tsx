"use client";

import { trackEventV2 } from "@/lib/telemetry";
import React, { useState } from "react";
import {
  Elements,
  PaymentElement,
  useStripe,
  useElements,
} from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js";
import {
  Lock,
  ShieldCheck,
  Mail,
  ArrowRight,
  Loader2,
  AlertCircle,
  Tag,
  Sparkles,
  CheckCircle2,
  X,
} from "lucide-react";
import { calculateDeliveryEstimate } from "@/lib/delivery-estimate";
import { useDeviceWallet } from "@/lib/device-wallet";
import { evaluatePaymentSubmission } from "@/lib/payment-mode";
import { fetchOrderAccess, paymentReturnPath } from "@/lib/order-tracking-links";
import { markGoogleAdsCheckoutActive, clearGoogleAdsCheckoutActive } from "@/lib/google-ads";

export interface AppliedDiscountInfo {
  code: string;
  type: "PERCENTAGE" | "FIXED_AMOUNT";
  value: number;
  discountAmountInCents: number;
  finalAmountInCents: number;
  description?: string;
  isFree: boolean;
  privateOffer?: boolean;
}

interface CheckoutStepProps {
  orderId: string;
  viewToken?: string | null;
  clientSecret: string | null;
  publishableKey?: string | null;
  customerEmail: string;
  onChangeCustomerEmail: (email: string) => void;
  onSuccess: (orderId: string) => void;
  isMock: boolean;
  scheduledSendDate?: string;
  appliedDiscount?: AppliedDiscountInfo | null;
  onApplyDiscount?: (code: string) => Promise<{ success: boolean; error?: string }>;
  onRemoveDiscount?: () => void;
  isFree?: boolean;
  isUpdatingCheckout?: boolean;
  checkoutError?: string | null;
  onRetryCheckout?: () => void;
}

function InnerPaymentForm({
  orderId,
  viewToken,
  customerEmail,
  onChangeCustomerEmail,
  onSuccess,
  isMock,
  scheduledSendDate,
  appliedDiscount,
  onApplyDiscount,
  onRemoveDiscount,
  isFree,
}: CheckoutStepProps) {
  const stripe = useStripe();
  const elements = useElements();
  const deviceWallet = useDeviceWallet();
  const [isProcessing, setIsProcessingState] = useState(false);
  const actionInFlight = React.useRef<"payment" | "promo" | null>(null);
  const setIsProcessing = (processing: boolean) => {
    actionInFlight.current = processing ? "payment" : null;
    setIsProcessingState(processing);
  };
  const [isPaymentElementReady, setIsPaymentElementReady] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Promo code input state
  const [promoInput, setPromoInput] = useState("");
  const [promoLoading, setPromoLoading] = useState(false);
  const [promoError, setPromoError] = useState<string | null>(null);

  const deliveryEstimate = React.useMemo(
    () => calculateDeliveryEstimate(scheduledSendDate),
    [scheduledSendDate]
  );

  const handleApplyPromo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (actionInFlight.current || !promoInput.trim() || !onApplyDiscount) return;
    actionInFlight.current = "promo";
    setPromoError(null);
    setPromoLoading(true);
    try {
      const res = await onApplyDiscount(promoInput.trim());
      if (!res.success) {
        setPromoError(res.error || "Invalid code.");
      } else {
        setPromoInput("");
      }
    } catch {
      setPromoError("Failed to apply promo code.");
    } finally {
      actionInFlight.current = null;
      setPromoLoading(false);
    }
  };

  const handleRemovePromo = async () => {
    if (actionInFlight.current || !onRemoveDiscount) return;
    actionInFlight.current = "promo";
    setPromoLoading(true);
    try {
      await onRemoveDiscount();
    } finally {
      actionInFlight.current = null;
      setPromoLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (actionInFlight.current) return;
    if (!customerEmail.trim() || !customerEmail.includes("@")) {
      setErrorMessage("Please enter a valid email address for your order receipt.");
      return;
    }

    setErrorMessage(null);
    setIsProcessing(true);

    // 1. FREE ORDER FLOW (100% Covered by Promo Code)
    if (isFree || (appliedDiscount && appliedDiscount.finalAmountInCents === 0)) {
      try {
        const res = await fetch("/api/checkout/complete-free-order", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-view-token": viewToken || "" },
          body: JSON.stringify({
            orderId,
            viewToken,
            customerEmail,
          }),
        });

        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Failed to complete free order.");
        }

        setIsProcessing(false);
        onSuccess(orderId);
        return;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Error completing free order";
        setErrorMessage(msg);
        setIsProcessing(false);
        return;
      }
    }

    // 2. EVALUATE PAYMENT SUBMISSION
    const submissionDecision = evaluatePaymentSubmission({
      isZeroCost: Boolean(isFree || (appliedDiscount && appliedDiscount.finalAmountInCents === 0)),
      isMock: Boolean(isMock),
      hasStripe: Boolean(stripe),
      hasElements: Boolean(elements),
    });

    if (submissionDecision.mode === "blocked_error") {
      setErrorMessage(
        submissionDecision.errorMessage ||
        "Payment processor is unavailable. Please check your connection and retry."
      );
      setIsProcessing(false);
      return;
    }

    if (submissionDecision.mode === "local_mock") {
      try {
        const confirmRes = await fetch("/api/checkout/confirm-order", {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-view-token": viewToken || "" },
          body: JSON.stringify({
            orderId,
            paymentIntentId: `pi_mock_${orderId}`,
            customerEmail,
          }),
        });
        const confirmData = await confirmRes.json();
        if (!confirmRes.ok || !confirmData.success) {
          throw new Error(confirmData.error || "Failed to confirm simulated order.");
        }
        setIsProcessing(false);
        onSuccess(orderId);
        return;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Error confirming simulated order.";
        setErrorMessage(msg);
        setIsProcessing(false);
        return;
      }
    }

    // 3. REAL STRIPE CHECKOUT
    if (!stripe || !elements) {
      setErrorMessage("Payment processor is unavailable. Please check your connection and retry.");
      setIsProcessing(false);
      return;
    }

    if (!isPaymentElementReady) {
      setErrorMessage("Payment form is still loading. Please try again in a moment.");
      setIsProcessing(false);
      return;
    }

    try {
      if (!viewToken) throw new Error("Your private order return link is unavailable. Refresh checkout and try again.");
      // Save edits before confirmation so webhooks and redirects see the same recipient.
      const contact = await fetch("/api/checkout/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, viewToken, customerEmail }),
      });
      if (!contact.ok) throw new Error("We couldn’t save your receipt email. Please check it before paying.");
      const access = await fetchOrderAccess(orderId, viewToken);
      const returnUrl = new URL(paymentReturnPath(orderId, access.returnTicket), window.location.origin).toString();
      markGoogleAdsCheckoutActive(orderId, viewToken);
      const { error, paymentIntent } = await stripe.confirmPayment({
        elements,
        confirmParams: {
          return_url: returnUrl,
        },
        redirect: "if_required",
      });

      if (error) {
        clearGoogleAdsCheckoutActive(orderId);
        trackEventV2("payment_failed", {
          errorCategory: error.type || "card_error", errorCode: error.code || "unknown",
        }, { orderId });
        setErrorMessage(error.message || "Payment failed. Please check your card info.");
        setIsProcessing(false);
      } else if (paymentIntent && paymentIntent.status === "succeeded") {
        try {
          await fetch("/api/checkout/confirm-order", {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-view-token": viewToken || "" },
            body: JSON.stringify({
              orderId,
              paymentIntentId: paymentIntent.id,
              customerEmail,
            }),
          });
        } catch (confirmErr) {
          console.warn("[Checkout] Notice calling confirm-order fallback:", confirmErr);
        }
        setIsProcessing(false);
        onSuccess(orderId);
      }
    } catch (err: unknown) {
      clearGoogleAdsCheckoutActive(orderId);
      const msg = err instanceof Error ? err.message : "Payment error occurred";
      setErrorMessage(msg);
      setIsProcessing(false);
    }
  };

  const finalPriceCents = appliedDiscount ? appliedDiscount.finalAmountInCents : 900;
  const discountCents = appliedDiscount ? appliedDiscount.discountAmountInCents : 0;
  const isZeroCost = isFree || finalPriceCents === 0;

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      {/* Customer Email Input */}
      <div>
        <label className="block text-xs font-semibold uppercase tracking-wider text-stone-700 mb-2 flex items-center gap-1.5">
          <Mail className="w-3.5 h-3.5 text-stone-500" />
          Receipt &amp; Tracking Delivery Email
        </label>
        <input
          type="email"
          required
          disabled={isProcessing}
          value={customerEmail}
          onChange={(e) => {
            onChangeCustomerEmail(e.target.value);
            if (errorMessage) setErrorMessage(null);
          }}
          placeholder="your.email@example.com"
          className="w-full px-3.5 py-2.5 text-sm bg-stone-50 border border-stone-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-500 focus:bg-white"
        />
        <p className="text-[11px] text-stone-400 mt-1">
          Zero accounts or passwords required. We send your receipt and any available mailing updates.
        </p>
      </div>

      {/* PROMO / DISCOUNT CODE SECTION */}
      <div className="bg-stone-50/80 p-3.5 rounded-xl border border-stone-200 space-y-2.5">
        <label className="block text-xs font-semibold uppercase tracking-wider text-stone-600 flex items-center justify-between">
          <span className="flex items-center gap-1.5">
            <Tag className="w-3.5 h-3.5 text-amber-600" />
            Promo or Voucher Code
          </span>
          {appliedDiscount && (
            <span className="text-[11px] text-emerald-600 font-bold flex items-center gap-1">
              <CheckCircle2 className="w-3 h-3" /> Code Applied
            </span>
          )}
        </label>

        {appliedDiscount ? (
          <div className="flex items-center justify-between p-2.5 bg-emerald-50 border border-emerald-200 rounded-lg text-xs">
            <div className="flex items-center gap-2">
              <span className="font-mono font-bold text-emerald-800 uppercase px-2 py-0.5 bg-emerald-100/80 rounded border border-emerald-300">
                {appliedDiscount.privateOffer ? "Private offer" : appliedDiscount.code}
              </span>
              <span className="text-emerald-700 font-medium">
                {appliedDiscount.isFree
                  ? "100% Free Order"
                  : appliedDiscount.type === "PERCENTAGE"
                  ? `${appliedDiscount.value}% Off (-$${(discountCents / 100).toFixed(2)})`
                  : `-$${(discountCents / 100).toFixed(2)} Off`}
              </span>
            </div>
            {onRemoveDiscount && (
              <button
                type="button"
                onClick={handleRemovePromo}
                disabled={isProcessing || promoLoading}
                className="text-stone-400 hover:text-rose-600 p-1 rounded transition cursor-pointer"
                title="Remove discount code"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        ) : (
          <div className="flex gap-2">
            <input
              type="text"
              value={promoInput}
              onChange={(e) => {
                setPromoInput(e.target.value.toUpperCase());
                if (promoError) setPromoError(null);
              }}
              placeholder="e.g. LAUNCH100"
              maxLength={25}
              className="flex-1 px-3 py-1.5 text-xs bg-white border border-stone-300 rounded-lg font-mono font-semibold uppercase placeholder:normal-case placeholder:font-sans focus:outline-none focus:ring-1 focus:ring-amber-500"
            />
            <button
              type="button"
              onClick={handleApplyPromo}
              disabled={isProcessing || promoLoading || !promoInput.trim()}
              className="px-3.5 py-1.5 bg-stone-900 hover:bg-black text-white text-xs font-semibold rounded-lg shadow-xs transition disabled:opacity-50 cursor-pointer flex items-center gap-1"
            >
              {promoLoading ? <Loader2 className="w-3 h-3 animate-spin" /> : "Apply"}
            </button>
          </div>
        )}

        {promoError && (
          <p className="text-[11px] text-rose-600 font-medium animate-in fade-in duration-150">
            {promoError}
          </p>
        )}
      </div>

      {/* PAYMENT METHOD SECTION */}
      {isZeroCost ? (
        /* VIP Free Order Voucher Presentation (No Credit Card Required) */
        <div className="p-4 bg-emerald-50/90 border border-emerald-200/90 rounded-2xl space-y-2">
          <div className="flex items-center gap-2 text-emerald-900 font-bold text-sm">
            <Sparkles className="w-4 h-4 text-emerald-600" />
            <span>100% Free Order Covered by Promo Code</span>
          </div>
          <p className="text-xs text-emerald-800 leading-relaxed">
            Your card, real pen handwriting, and USPS postage are completely covered by voucher{" "}
            <strong className="font-mono">{appliedDiscount?.privateOffer ? "Private offer" : appliedDiscount?.code}</strong>. No payment card or billing information is required.
          </p>
          <div className="pt-2 flex items-center gap-1.5 text-[11px] text-emerald-700 font-medium">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Written in real ballpoint ink and mailed via USPS First Class.</span>
          </div>
        </div>
      ) : (
        /* Real Stripe Elements or Mock Payment Container */
        <div className="bg-stone-50/70 p-4 rounded-xl border border-stone-200">
          <label className="block text-xs font-semibold uppercase tracking-wider text-stone-600 mb-2.5 flex items-center justify-between">
            <span className="flex items-center gap-1.5">
              <Lock className="w-3 h-3 text-emerald-600" />
              <span>{deviceWallet.walletName} &amp; Card</span>
            </span>
            <span className="text-[10px] text-stone-400">256-bit Encrypted</span>
          </label>

          <div className="mb-3 px-3 py-2 rounded-lg bg-white border border-stone-200/90 text-stone-600 text-xs flex items-center gap-2">
            <span className="text-sm">
              {deviceWallet.type === "apple" ? "🍎" : deviceWallet.type === "google" ? "⚡" : "🔒"}
            </span>
            <span className="leading-tight">{deviceWallet.paymentNotice}</span>
          </div>

          {isMock ? (
            <div className="p-3 bg-white border border-stone-200 rounded-lg text-xs space-y-1.5 text-stone-600">
              <div className="flex items-center justify-between text-amber-700 font-medium">
                <span className="flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-amber-600" /> Test Mode Active
                </span>
                <span className="bg-amber-100 px-2 py-0.5 rounded text-[10px] uppercase font-bold tracking-wider">
                  Dev / Test
                </span>
              </div>
              <p className="text-[11px] text-stone-500 leading-normal">
                Stripe test mode active. Clicking &quot;Send Handwritten Card&quot; will process your order and dispatch the robotic pen fulfillment pipeline immediately.
              </p>
            </div>
          ) : !elements ? (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs space-y-1.5 text-rose-800">
              <div className="flex items-center gap-1 text-rose-700 font-medium">
                <AlertCircle className="w-3.5 h-3.5 text-rose-600" />
                <span>Payment Processor Unavailable</span>
              </div>
              <p className="text-[11px] text-rose-600 leading-normal">
                Unable to load secure payment fields. Please check your connection or retry.
              </p>
            </div>
          ) : (
            <div className="min-h-[140px] flex flex-col justify-center">
              {!isPaymentElementReady && (
                <div className="flex flex-col items-center justify-center py-8 gap-2.5 text-stone-500 text-xs">
                  <Loader2 className="w-5 h-5 animate-spin text-amber-600" />
                  <span>Loading secure Stripe payment fields...</span>
                </div>
              )}
              <PaymentElement
                id="payment-element"
                options={{
                  layout: "tabs",
                }}
                onReady={() => setIsPaymentElementReady(true)}
                onLoadError={(err) => {
                  console.error("[Stripe Load Error]", err);
                  setErrorMessage(
                    err.error?.message ||
                      "Could not load payment fields. If using an ad-blocker, please disable it for Stripe checkout."
                  );
                }}
              />
            </div>
          )}
        </div>
      )}

      {errorMessage && (
        <div className="p-3.5 bg-rose-50 border border-rose-200/90 text-rose-900 text-xs rounded-xl flex items-start gap-2.5 shadow-xs">
          <AlertCircle className="w-4 h-4 text-rose-600 mt-0.5 flex-shrink-0" />
          <div className="flex-1 space-y-1">
            <p className="font-semibold">{errorMessage}</p>
          </div>
        </div>
      )}

      {/* Flat Rate Total Box with Delivery Window & Discount Line */}
      <div className="p-4 bg-amber-50/60 rounded-xl border border-amber-200/80 space-y-2">
        <div className="flex justify-between text-xs text-stone-600">
          <span>Folded A2 Cardstock &amp; Real Pen Handwriting</span>
          <span>$8.00</span>
        </div>
        <div className="flex justify-between text-xs text-stone-600">
          <span>USPS First Class Stamp &amp; Envelope</span>
          <span>$1.00</span>
        </div>

        {discountCents > 0 && (
          <div className="flex justify-between text-xs text-emerald-700 font-semibold pt-1 border-t border-amber-200/40">
            <span className="flex items-center gap-1">
              <Tag className="w-3 h-3" />
              Discount ({appliedDiscount?.privateOffer ? "Private offer" : appliedDiscount?.code})
            </span>
            <span>-${(discountCents / 100).toFixed(2)}</span>
          </div>
        )}

        <div className="pt-2 border-t border-amber-200/60 flex justify-between items-baseline font-bold text-stone-900">
          <span className="text-sm">Total Due</span>
          <span className="text-xl text-amber-950 font-serif">
            {isZeroCost ? (
              <span className="text-emerald-700 font-bold">$0.00 (Free)</span>
            ) : (
              `$${(finalPriceCents / 100).toFixed(2)}`
            )}
          </span>
        </div>

        {/* Estimated Arrival Line */}
        <div className="pt-2 border-t border-amber-200/40 flex items-center justify-between text-[11px] text-amber-900/90 font-medium">
          <span className="flex items-center gap-1">
            <span>📬</span> Est. USPS Arrival:
          </span>
          <span className="font-bold text-stone-900">
            {deliveryEstimate.earliestDate} – {deliveryEstimate.latestDate}
          </span>
        </div>
      </div>

      {/* Order Confirmation Primary Action Button */}
      <button
        type="submit"
        disabled={promoLoading || isProcessing || (!isZeroCost && !isMock && !isPaymentElementReady)}
        className="w-full py-4 px-6 rounded-2xl bg-gradient-to-r from-amber-600 via-amber-500 to-amber-600 hover:from-amber-500 hover:to-amber-500 text-white font-bold text-base shadow-xl hover:shadow-2xl shadow-amber-500/20 transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
      >
        {isProcessing ? (
          <>
            <Loader2 className="w-5 h-5 animate-spin" />
            <span>Processing &amp; Inking Card...</span>
          </>
        ) : !isZeroCost && !isMock && !isPaymentElementReady ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin text-white/80" />
            <span>Loading Payment Form...</span>
          </>
        ) : (
          <>
            <span>
              {isZeroCost
                ? "Send Free Handwritten Card"
                : deviceWallet.type === "apple"
                ? `Pay with Apple Pay — $${(finalPriceCents / 100).toFixed(2)}`
                : deviceWallet.type === "google"
                ? `Pay with Google Pay — $${(finalPriceCents / 100).toFixed(2)}`
                : `Send Handwritten Card — $${(finalPriceCents / 100).toFixed(2)} Flat`}
            </span>
            <ArrowRight className="w-4 h-4 ml-1" />
          </>
        )}
      </button>

      <p className="text-[11px] text-stone-500 text-center leading-relaxed">
        By placing your order, you agree to our{" "}
        <a href="/terms" target="_blank" rel="noopener noreferrer" className="text-amber-800 underline hover:text-stone-900 font-medium">
          Terms of Service
        </a>{" "}
        and{" "}
        <a href="/privacy" target="_blank" rel="noopener noreferrer" className="text-amber-800 underline hover:text-stone-900 font-medium">
          Privacy Policy
        </a>
        . As cards are personalized custom goods penned on demand, all sales are final once production begins.
      </p>

      <div className="flex items-center justify-center gap-3 text-[11px] text-stone-400">
        <span className="flex items-center gap-1">
          <ShieldCheck className="w-3.5 h-3.5 text-stone-400" />
          No Account Required
        </span>
        <span>•</span>
        <span>Real Pen-on-Paper</span>
        <span>•</span>
        <span>USPS First Class Delivery</span>
      </div>
    </form>
  );
}

export function CheckoutStep(props: CheckoutStepProps) {
  const activePublishableKey =
    props.publishableKey || process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY || null;

  const stripePromise = React.useMemo(() => {
    if (props.isFree || !activePublishableKey || activePublishableKey.includes("placeholder")) {
      return null;
    }
    return loadStripe(activePublishableKey);
  }, [activePublishableKey, props.isFree]);

  const deviceWallet = useDeviceWallet();

  if (props.isUpdatingCheckout || props.checkoutError) {
    return (
      <div role={props.checkoutError ? "alert" : "status"} className="p-6 rounded-2xl border border-stone-200 bg-white space-y-3">
        <p>{props.checkoutError || "Updating your secure checkout…"}</p>
        {props.checkoutError && props.onRetryCheckout && (
          <button type="button" onClick={props.onRetryCheckout} className="underline font-semibold">
            Retry checkout
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2 mb-1.5">
          <span className="w-6 h-6 rounded-full bg-amber-500 text-white font-bold text-xs flex items-center justify-center">
            4
          </span>
          <h2 className="text-xl font-bold tracking-tight text-stone-900">
            Payment &amp; Mailing Confirmation
          </h2>
        </div>
        <p className="text-sm text-stone-500">
          Zero accounts or onboarding required. Flat $9.00 all-inclusive with real pen inking and USPS postage. {deviceWallet.heroCallout}
        </p>
      </div>

      <div className="bg-white rounded-2xl p-6 border border-stone-200/80 shadow-sm">
        {!props.isFree && props.clientSecret && stripePromise ? (
          <Elements
            key={props.clientSecret}
            stripe={stripePromise}
            options={{
              clientSecret: props.clientSecret,
              appearance: {
                theme: "stripe",
                variables: {
                  colorPrimary: "#D97706",
                  colorBackground: "#FAF8F5",
                  borderRadius: "12px",
                },
              },
            }}
          >
            <InnerPaymentForm {...props} />
          </Elements>
        ) : (
          <Elements
            stripe={null}
            key={props.orderId || (props.isFree ? "free" : props.isMock ? "mock" : "unavailable")}
          >
            <InnerPaymentForm {...props} isMock={props.isMock ?? false} />
          </Elements>
        )}
      </div>
    </div>
  );
}
