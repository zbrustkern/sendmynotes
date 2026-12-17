"use client";

import { OrderPolicyNotice } from "@/components/OrderPolicyNotice";
import React, { useState, useEffect, useMemo } from "react";
import Image from "next/image";
import {
  Elements,
  PaymentElement,
  ExpressCheckoutElement,
  useStripe,
  useElements,
} from "@stripe/react-stripe-js";
import { loadStripe, Stripe } from "@stripe/stripe-js";
import {
  Lock,
  ShieldCheck,
  Mail,
  ArrowRight,
  ArrowLeft,
  Loader2,
  AlertCircle,
  Tag,
  Sparkles,
  CheckCircle2,
  X,
  CreditCard,
  Truck,
  Feather,
  Eye,
} from "lucide-react";
import { orderDeliveryEstimate } from "@/lib/delivery-estimate";
import { AddressData, isInternationalCountry } from "./Step3EnvelopeAddressing";
import { personalCheckoutNotice } from "@/lib/personal-checkout-review";
import type { PaymentMode } from "@/lib/payment-mode";
import { evaluatePaymentSubmission } from "@/lib/payment-mode";
import { checkoutEmailRequired, normalizeCheckoutEmail } from "@/lib/checkout-contact-policy";
import { trackEventV2 as sendEventV2 } from "@/lib/telemetry";
import { emitMilestoneOnce } from "@/lib/telemetry-milestones";
import { Sheet } from "@/components/flow/Sheet";
import { CardPreview } from "@/components/CardPreview";
import { markGoogleAdsCheckoutActive, clearGoogleAdsCheckoutActive } from "@/lib/google-ads";
import { fetchOrderAccess, paymentReturnPath } from "@/lib/order-tracking-links";
import {
  composeRecipientMessage,
  normalizeBodyText,
  normalizeGreetingText,
  normalizeSignOffText,
} from "@/lib/multi-send/contracts";
import { resolveStep2PreviewMessage } from "@/lib/note-preview";
import type { CheckoutPriceComponents } from "@/lib/checkout-promotion";
import type { CheckoutPromotionPreview } from "@/lib/checkout-promotion-client";

export interface AppliedDiscountInfo {
  code: string;
  type: "PERCENTAGE" | "FIXED_AMOUNT";
  value: number;
  discountAmountInCents: number;
  finalAmountInCents: number;
  description?: string;
  privateOffer?: boolean;
  secondCard?: boolean;
  isFree: boolean;
}

interface ReviewPriceProps {
  checkoutPrice?: CheckoutPriceComponents | null;
  offerNotice?: CheckoutPromotionPreview | null;
  verificationMessage?: string;
  onVerifyOffer?: () => void;
  onRefreshOffer?: () => void;
}

interface ReviewRecipient {
  id: string;
  name: string;
  street1: string;
  street2?: string;
  city: string;
  state: string;
  zip: string;
  country?: string;
  greeting: string;
}

function PostalAddress({ address }: { address: Omit<AddressData, "fullName"> }) {
  return <div className="break-words">
    <div>{address.street1}</div>
    {address.street2 && <div>{address.street2}</div>}
    <div>{address.city}{address.state ? `, ${address.state}` : ""}{address.zip ? ` ${address.zip}` : ""}</div>
    <div>{address.country || "US"}</div>
  </div>;
}

interface Step4ReviewAndPaymentProps extends ReviewPriceProps {
  stagingReviewOnly?: boolean;
  paymentMode?: PaymentMode | null;
  multiSendRecipients?: ReviewRecipient[];
  multiSendSelectedRecipientId?: string | null;
  onEditMultiGreeting?: (id: string) => void;
  onPreviewMultiRecipient?: (id: string) => void;
  cardTitle: string;
  cardUrl: string;
  salutation: string;
  bodyNote: string;
  signOff: string;
  fontClass: string;
  fontStyleId?: string;
  occasion?: string;
  recipient: AddressData;
  sender: AddressData;
  customerEmail: string;
  onChangeCustomerEmail: (email: string) => void;
  orderId: string;
  draftId?: string;
  viewToken?: string | null;
  clientSecret: string | null;
  publishableKey: string | null;
  isMock: boolean;
  isFree: boolean;
  amountInCents?: number;
  destinationCountry?: string;
  isUpdatingCheckout?: boolean;
  checkoutError?: string | null;
  onRetryCheckout?: () => void;
  onApplyDiscount: (code: string) => Promise<{ success: boolean; error?: string }>;
  onRemoveDiscount: () => void;
  appliedDiscount: AppliedDiscountInfo | null;
  onPaymentSuccess: (orderId: string, viewToken?: string | null, fulfillmentStatus?: string | null) => void;
  onPaymentStateChange?: (busy: boolean) => void;
  onBack: () => void;
}

interface InnerPaymentProps extends ReviewPriceProps {
  isTestCheckout: boolean;
  multiSendRecipients?: ReviewRecipient[];
  multiSendSelectedRecipientId?: string | null;
  onEditMultiGreeting?: (id: string) => void;
  onPreviewMultiRecipient?: (id: string) => void;
  cardTitle: string;
  cardUrl: string;
  salutation: string;
  bodyNote: string;
  signOff: string;
  fontClass: string;
  fontStyleId?: string;
  occasion?: string;
  recipient: AddressData;
  sender: AddressData;
  customerEmail: string;
  onChangeCustomerEmail: (email: string) => void;
  orderId: string;
  draftId?: string;
  viewToken?: string | null;
  isMock: boolean;
  isFree: boolean;
  amountInCents?: number;
  destinationCountry?: string;
  appliedDiscount: AppliedDiscountInfo | null;
  onApplyDiscount: (code: string) => Promise<{ success: boolean; error?: string }>;
  onRemoveDiscount: () => void;
  onPaymentSuccess: (orderId: string, viewToken?: string | null, fulfillmentStatus?: string | null) => void;
  onPaymentStateChange?: (busy: boolean) => void;
  onBack: () => void;
}

function InnerPaymentForm({
  isTestCheckout,
  multiSendRecipients,
  multiSendSelectedRecipientId,
  onEditMultiGreeting,
  onPreviewMultiRecipient,
  cardTitle,
  cardUrl,
  salutation,
  bodyNote,
  signOff,
  fontClass,
  fontStyleId,
  occasion,
  recipient,
  sender,
  customerEmail,
  onChangeCustomerEmail,
  orderId,
  draftId,
  viewToken,
  isMock,
  isFree,
  amountInCents,
  destinationCountry = "US",
  checkoutPrice,
  offerNotice,
  verificationMessage,
  onVerifyOffer,
  onRefreshOffer,
  appliedDiscount,
  onApplyDiscount,
  onRemoveDiscount,
  onPaymentSuccess,
  onPaymentStateChange,
  onBack,
}: InnerPaymentProps) {
  const emittedPaymentFacts = React.useRef(new Set<string>());
  const trackPaymentEvent = (eventName: string, properties: Record<string, unknown>) => {
    const attemptId = typeof properties.attemptId === "string" ? properties.attemptId : undefined;
    const eventOrderId = typeof properties.orderId === "string" ? properties.orderId : orderId;
    const scope = `${draftId || "draft-unknown"}:${eventOrderId || "order-pending"}:${attemptId || eventName}`;
    emitMilestoneOnce(emittedPaymentFacts.current, sendEventV2, eventName, properties, {
      scope, draftId, orderId: eventOrderId, paymentAttemptId: attemptId,
    });
  };
  const stripe = useStripe();
  const elements = useElements();

  const [isProcessing, setIsProcessingState] = useState(false);
  const actionInFlight = React.useRef<"payment" | "promo" | null>(null);
  const setIsProcessing = (processing: boolean) => {
    actionInFlight.current = processing ? "payment" : null;
    setIsProcessingState(processing);
  };
  const [isPaymentCaptured, setIsPaymentCaptured] = useState(false);
  const [followupOptIn, setFollowupOptIn] = useState(false);
  const [committedEmail, setCommittedEmail] = useState(customerEmail);
  const emailTouched = React.useRef(false);
  useEffect(() => { if (!emailTouched.current) setCommittedEmail(customerEmail); }, [customerEmail]);
  useEffect(() => { onPaymentStateChange?.(isProcessing || isPaymentCaptured); }, [isProcessing, isPaymentCaptured, onPaymentStateChange]);
  const [isPaymentElementReady, setIsPaymentElementReady] = useState(false);
  const commitContactPreference = async (): Promise<string | null> => {
    if (!orderId || !viewToken) return "Your checkout session is incomplete. Refresh the checkout and try again.";
    const normalized = normalizeCheckoutEmail(customerEmail);
    if (normalized === null) return "Enter a valid email address or leave the field blank.";
    const email = normalized;
    emailTouched.current = true;
    setCommittedEmail(email);
    if (email && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) return "Enter a valid email address or leave the field blank.";
    if (checkoutEmailRequired(!recipient.street1?.trim(), email)) return "An email is required to add the recipient address later.";
    try {
      const response = await fetch("/api/checkout/contact", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, viewToken, customerEmail: email, followupOptIn: Boolean(email && followupOptIn) }),
      });
      const data = await response.json();
      return response.ok ? null : (data.error || "We couldn't save your email preference. Please retry before paying.");
    } catch {
      return "We couldn't save your email preference. Check your connection and retry before paying.";
    }
  };
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [walletAvailable, setWalletAvailable] = useState(false);
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [previewInitialView, setPreviewInitialView] = useState<"cover" | "rightPage" | "spread" | "back">("cover");

  const [showPromoInput, setShowPromoInput] = useState(Boolean(appliedDiscount));
  const [promoInput, setPromoInput] = useState("");
  const [promoLoading, setPromoLoading] = useState(false);
  const [promoError, setPromoError] = useState<string | null>(null);
  const [priceReconfirmationRequired, setPriceReconfirmationRequired] = useState(false);

  const cardCount = multiSendRecipients?.length || 1;
  const deliveryEstimate = useMemo(() => orderDeliveryEstimate(cardCount), [cardCount]);

  // Excerpt of handwritten note
  const noteExcerpt = useMemo(() => {
    const combined = [salutation, bodyNote, signOff].filter(Boolean).join(" ");
    if (combined.length <= 110) return combined;
    return combined.slice(0, 110) + "...";
  }, [salutation, bodyNote, signOff]);

  const finalPriceCents = checkoutPrice?.totalCents ?? amountInCents ?? (appliedDiscount ? appliedDiscount.finalAmountInCents : 900);
  const verificationRequired = ["identity_required", "sender_required"].includes(offerNotice?.reason?.toLowerCase() || "");
  const formatCents = (cents: number) => `$${(cents / 100).toFixed(2)}`;
  const isInternational = isInternationalCountry(destinationCountry);
  const isZeroCost = isFree || finalPriceCents === 0;

  const handleApplyPromo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (actionInFlight.current || isPaymentCaptured || !promoInput.trim()) return;
    actionInFlight.current = "promo";
    setPromoError(null);
    setPromoLoading(true);
    try {
      const res = await onApplyDiscount(promoInput.trim());
      if (!res.success) {
        setPromoError(res.error || "Invalid promo code.");
      } else {
        setPromoInput("");
      }
    } catch {
      setPromoError("Failed to validate promo code.");
    } finally {
      actionInFlight.current = null;
      setPromoLoading(false);
    }
  };

  const handleRemovePromo = async () => {
    if (actionInFlight.current || isPaymentCaptured) return;
    actionInFlight.current = "promo";
    setPromoLoading(true);
    try {
      await onRemoveDiscount();
    } finally {
      actionInFlight.current = null;
      setPromoLoading(false);
    }
  };

  const handleExpressReady = (event: {
    availablePaymentMethods?: { applePay?: boolean; googlePay?: boolean; link?: boolean };
  }) => {
    const methods = event?.availablePaymentMethods;
    const hasAny = Boolean(methods && (methods.applePay || methods.googlePay || methods.link));
    setWalletAvailable(hasAny);
    trackPaymentEvent("wallet_availability_observed", {
      applePay: Boolean(methods?.applePay),
      googlePay: Boolean(methods?.googlePay),
      link: Boolean(methods?.link),
    });
  };

  const handleExpressConfirm = async () => {
    if (actionInFlight.current || isPaymentCaptured) return;
    if (!stripe || !elements) return;
    setIsProcessing(true);
    setErrorMessage(null);

    const attemptId = `att_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    trackPaymentEvent("payment_attempted", {
      paymentMethodType: "wallet",
      attemptId,
      orderId,
    });

    try {
      const contactError = await commitContactPreference();
      if (contactError) { setErrorMessage(contactError); setIsProcessing(false); return; }
      // Per Stripe Express Checkout documentation: elements.submit() validates element fields
      const { error: submitError } = await elements.submit();
      if (submitError) {
        setErrorMessage(submitError.message || "Please complete all required payment details.");
        trackPaymentEvent("payment_failed", {
          attemptId,
          errorCategory: submitError.type || "validation_error",
          errorCode: submitError.code || "submit_error",
        });
        setIsProcessing(false);
        return;
      }

      if (!viewToken) throw new Error("Your private order return link is unavailable. Refresh checkout and try again.");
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
        setErrorMessage(error.message || "Wallet payment failed. Please use card below.");
        trackPaymentEvent("payment_failed", {
          attemptId,
          errorCategory: error.type || "wallet_error",
          errorCode: error.code || "unknown",
        });
        setIsProcessing(false);
      } else if (paymentIntent && paymentIntent.status === "requires_action") {
        trackPaymentEvent("payment_action_required", {
          attemptId,
          actionType: paymentIntent.next_action?.type || "3ds",
        });
      } else if (paymentIntent && paymentIntent.status === "succeeded") {
        trackPaymentEvent("payment_confirmation_observed", {
          orderId,
          amountInCents: finalPriceCents,
          in_app_browser: false,
          used_address_deferral: !recipient.street1?.trim(),
        });

        // Stripe captured payment: lock form against duplicate charges
        setIsPaymentCaptured(true);
        let confirmData: any = null;
        try {
          const confirmRes = await fetch("/api/checkout/confirm-order", {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-view-token": viewToken || "" },
            body: JSON.stringify({
              orderId,
              paymentIntentId: paymentIntent.id,
              customerEmail,
              verifyOnly: true,
            }),
          });
          confirmData = await confirmRes.json();
          if (confirmRes.status === 409 || confirmData?.requiresPriceReconfirmation || confirmData?.offerRedemption?.status === "reconciliation_required") {
            setIsProcessing(false);
            onPaymentSuccess(orderId, viewToken, "RECONCILING");
            return;
          }
          if (confirmRes.ok && confirmData.success) {
            // Fire background supplier fulfillment + receipt dispatch without blocking confirmation UI
            void fetch("/api/checkout/confirm-order", {
              method: "POST",
              keepalive: true,
              headers: { "Content-Type": "application/json", "x-view-token": viewToken || "" },
              body: JSON.stringify({
                orderId,
                paymentIntentId: paymentIntent.id,
                customerEmail,
              }),
            }).catch((bgErr) => console.warn("[Checkout] Background fulfillment notice:", bgErr));

            setIsProcessing(false);
            onPaymentSuccess(orderId, viewToken, confirmData?.status);
            return;
          }
        } catch (confirmErr) {
          console.warn("[Checkout] Notice confirming order:", confirmErr);
        }

        // Paid by customer, but server fulfillment delay or outage: transition to reconciling state
        setIsProcessing(false);
        onPaymentSuccess(orderId, viewToken, "RECONCILING");
      }
    } catch (err) {
      clearGoogleAdsCheckoutActive(orderId);
      const msg = err instanceof Error ? err.message : "Payment error occurred";
      setErrorMessage(msg);
      trackPaymentEvent("payment_failed", {
        attemptId,
        errorCategory: "unexpected_error",
        errorCode: "exception",
      });
      setIsProcessing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (actionInFlight.current || isPaymentCaptured) return;

    if (normalizeCheckoutEmail(customerEmail) === null) {
      setErrorMessage("Enter a valid email address or leave the field blank.");
      return;
    }
    if (checkoutEmailRequired(!recipient.street1?.trim(), customerEmail.trim())) {
      setErrorMessage("An email is required to add the recipient address later.");
      return;
    }

    setErrorMessage(null);
    setIsProcessing(true);
    const contactError = await commitContactPreference();
    if (contactError) { setErrorMessage(contactError); setIsProcessing(false); return; }

    // 1. FREE ORDER FLOW
    if (isZeroCost) {
      try {
        const res = await fetch("/api/checkout/complete-free-order", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            orderId,
            discountCode: appliedDiscount?.code,
            viewToken,
            customerEmail,
          }),
        });

        const data = await res.json();
        if (!res.ok) {
          if (res.status === 409 || data?.requiresPriceReconfirmation) {
            setPriceReconfirmationRequired(true);
            setErrorMessage(data?.error || "Price changed or promo expired. Please reconfirm total before proceeding.");
            setIsProcessing(false);
            return;
          }
          throw new Error(data.error || "Failed to process free order.");
        }

        setIsProcessing(false);
        onPaymentSuccess(orderId, data.viewToken, data.status);
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Error completing free order";
        setErrorMessage(msg);
        setIsProcessing(false);
        return;
      }
    }

    // 2. EVALUATE PAYMENT SUBMISSION MODE
    const submissionDecision = evaluatePaymentSubmission({
      isZeroCost,
      isMock,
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
        if (confirmRes.status === 409 || confirmData?.requiresPriceReconfirmation) {
          setPriceReconfirmationRequired(true);
          setErrorMessage(confirmData?.error || "Price changed or quote expired. Please reconfirm total before paying.");
          setIsProcessing(false);
          return;
        }
        if (!confirmRes.ok || !confirmData.success) {
          throw new Error(confirmData.error || "Failed to confirm simulated order.");
        }
        setIsProcessing(false);
        onPaymentSuccess(orderId, viewToken, confirmData.status);
        return;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Error confirming simulated order.";
        setErrorMessage(msg);
        setIsProcessing(false);
        return;
      }
    }

    // 3. REAL STRIPE PAYMENT CONFIRMATION
    if (!stripe || !elements) {
      setErrorMessage("Payment processor is unavailable. Please check your connection and retry.");
      trackPaymentEvent("payment_ui_failed", {
        errorCategory: "stripe_elements_unavailable",
        errorCode: "elements_null",
      });
      setIsProcessing(false);
      return;
    }

    if (!isPaymentElementReady) {
      setErrorMessage("Payment form is loading. Please try again in a moment.");
      setIsProcessing(false);
      return;
    }

    const attemptId = `att_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    trackPaymentEvent("payment_attempted", {
      paymentMethodType: "card",
      attemptId,
      orderId,
    });

    try {
      if (!viewToken) throw new Error("Your private order return link is unavailable. Refresh checkout and try again.");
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
        setErrorMessage(error.message || "Payment declined. Please check your card information.");
        trackPaymentEvent("payment_failed", {
          attemptId,
          errorCategory: error.type || "card_error",
          errorCode: error.code || "unknown",
        });
        setIsProcessing(false);
      } else if (paymentIntent && paymentIntent.status === "requires_action") {
        trackPaymentEvent("payment_action_required", {
          attemptId,
          actionType: paymentIntent.next_action?.type || "3ds",
        });
      } else if (paymentIntent && paymentIntent.status === "succeeded") {
        trackPaymentEvent("payment_confirmation_observed", {
          orderId,
          amountInCents: finalPriceCents,
          in_app_browser: false,
          used_address_deferral: !recipient.street1?.trim(),
        });

        // Stripe captured payment: lock form against duplicate charges
        setIsPaymentCaptured(true);
        let confirmData: any = null;
        try {
          const confirmRes = await fetch("/api/checkout/confirm-order", {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-view-token": viewToken || "" },
            body: JSON.stringify({
              orderId,
              paymentIntentId: paymentIntent.id,
              customerEmail,
              verifyOnly: true,
            }),
          });
          confirmData = await confirmRes.json();
          if (confirmRes.status === 409 || confirmData?.requiresPriceReconfirmation || confirmData?.offerRedemption?.status === "reconciliation_required") {
            setIsProcessing(false);
            onPaymentSuccess(orderId, viewToken, "RECONCILING");
            return;
          }
          if (confirmRes.ok && confirmData.success) {
            // Fire background supplier fulfillment + receipt dispatch without blocking confirmation UI
            void fetch("/api/checkout/confirm-order", {
              method: "POST",
              keepalive: true,
              headers: { "Content-Type": "application/json", "x-view-token": viewToken || "" },
              body: JSON.stringify({
                orderId,
                paymentIntentId: paymentIntent.id,
                customerEmail,
              }),
            }).catch((bgErr) => console.warn("[Checkout] Background fulfillment notice:", bgErr));

            setIsProcessing(false);
            onPaymentSuccess(orderId, viewToken, confirmData?.status);
            return;
          }
        } catch (confirmErr) {
          console.warn("[Checkout] Notice confirming order:", confirmErr);
        }

        // Paid by customer, but server fulfillment delay or outage: transition to reconciling state
        setIsProcessing(false);
        onPaymentSuccess(orderId, viewToken, "RECONCILING");
      }
    } catch (err) {
      clearGoogleAdsCheckoutActive(orderId);
      const msg = err instanceof Error ? err.message : "Payment error occurred";
      setErrorMessage(msg);
      trackPaymentEvent("payment_failed", {
        attemptId,
        errorCategory: "unexpected_error",
        errorCode: "exception",
      });
      setIsProcessing(false);
    }
  };

  // The parent flow positions each step. A late Stripe mount must not
  // scroll an embedded checkout back to the occasion introduction.
  const isMultiSend = Boolean(multiSendRecipients && multiSendRecipients.length > 1);
  const selectedMultiRecipient = multiSendRecipients?.find((person) => person.id === multiSendSelectedRecipientId) || multiSendRecipients?.[0];
  const combinedPreviewMessage = useMemo(() => {
    if (isMultiSend && selectedMultiRecipient) {
      return composeRecipientMessage(
        {
          salutation: normalizeGreetingText(salutation),
          text: normalizeBodyText(bodyNote),
          signOff: normalizeSignOffText(signOff),
          style: fontStyleId || "hwDavid",
        },
        { mode: "custom", text: selectedMultiRecipient.greeting }
      );
    }
    return resolveStep2PreviewMessage(salutation, bodyNote, signOff);
  }, [isMultiSend, selectedMultiRecipient, salutation, bodyNote, signOff, fontStyleId]);
  // An envelope name is not a cardholder name. Let the payer supply billing details.
  const previewRecipient = isMultiSend && selectedMultiRecipient
    ? { ...selectedMultiRecipient, fullName: selectedMultiRecipient.name }
    : recipient;
  const recipientDisplayName = previewRecipient.fullName?.trim() || "Recipient";
  const previewIsInternational = isInternationalCountry(previewRecipient.country || "US");
  const testButtonLabel = `${isZeroCost ? "Complete test order" : "Test payment"} for ${cardCount} ${cardCount === 1 ? "card" : "cards"} — ${formatCents(finalPriceCents)}`;
  const recipientLocation = useMemo(() => {
    if (!previewRecipient.street1?.trim()) {
      return "Address Added Later";
    }
    if (previewRecipient.city?.trim()) {
      return `${previewRecipient.city.trim()}${previewRecipient.state?.trim() ? `, ${previewRecipient.state.trim()}` : ""}${previewIsInternational ? `, ${previewRecipient.country || destinationCountry}` : ""}`;
    }
    return previewRecipient.street1.trim();
  }, [previewRecipient, previewIsInternational, destinationCountry]);

  const paymentElementOptions = useMemo(
    () => ({
      layout: "tabs" as const,
      paymentMethodOrder: ["apple_pay", "google_pay", "card", "link"],
      defaultValues: {
        billingDetails: {
          email: committedEmail.trim() || undefined,
        },
      },
    }),
    [committedEmail]
  );

  return (
    <form onSubmit={handleSubmit} className="space-y-4 pb-28 md:pb-12">
      {/* COMPACT STEP HEADER */}
      <div className="flex items-center justify-between gap-2 pb-1">
        <div className="flex items-center gap-2">
          <span className="w-5 h-5 rounded-full bg-amber-800 text-white font-bold text-xs flex items-center justify-center shrink-0">
            4
          </span>
          <h1 className="font-serif text-lg sm:text-xl font-bold text-stone-900 tracking-tight">
            Review &amp; Pay
          </h1>
        </div>

        <button
          type="button"
          onClick={() => {
            if (actionInFlight.current || isPaymentCaptured) return;
            trackPaymentEvent("payment_canceled", { stage: "review_and_pay" });
            onBack();
          }}
          className="px-2.5 py-1 text-xs text-stone-600 hover:text-stone-900 bg-white border border-stone-200 rounded-lg shadow-2xs hover:bg-stone-50 transition flex items-center gap-1 cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Edit Address</span>
        </button>
      </div>

      {multiSendRecipients && multiSendRecipients.length > 1 && <section className="mb-4 rounded-xl border border-stone-200 bg-white p-4" aria-label="Cards in this order">
        <h2 className="font-semibold text-stone-900">{multiSendRecipients.length} cards · ${((finalPriceCents || 0) / 100).toFixed(2)} total</h2>
        <ul className="mt-3 divide-y divide-stone-100">{multiSendRecipients.map((person, index) => <li key={person.id} className="py-3 text-sm break-words" data-testid={`step4-review-recipient-${index}`}>
          <div className="font-semibold">{person.name}</div>
          <PostalAddress address={person} />
          <div className="mt-1 text-stone-700">Inside greeting: {person.greeting || "No greeting"}</div>
          <button type="button" className="mt-1 text-xs font-semibold text-emerald-800 underline" onClick={() => onEditMultiGreeting?.(person.id)}>Edit greeting</button>
          <button
            type="button"
            data-testid={`step4-preview-recipient-${index}`}
            className="ml-3 mt-1 text-xs font-semibold text-emerald-800 underline"
            onClick={() => {
              onPreviewMultiRecipient?.(person.id);
              setPreviewInitialView("rightPage");
              setIsPreviewOpen(true);
            }}
          >
            Preview this card
          </button>
        </li>)}</ul>
      </section>}

      {/* SLEEK 1-ROW ORDER SUMMARY BAR (Mobile only) */}
      <div className="lg:hidden bg-[#FAF8F5] rounded-2xl p-3 sm:p-3.5 border border-stone-200 shadow-2xs flex flex-wrap items-center justify-between gap-3 min-h-[84px]">
        {/* Left: Thumbnail + Recipient info + Delivery + Preview/Edit */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="relative w-12 h-16 sm:w-14 sm:h-[75px] rounded-lg overflow-hidden border border-stone-300 shadow-2xs shrink-0 bg-stone-100">
            <Image
              src={cardUrl}
              alt={cardTitle}
              fill
              unoptimized={Boolean(cardUrl?.startsWith("data:"))}
              className="object-cover"
            />
          </div>

          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-serif font-bold text-sm text-stone-900 break-words">
                {cardTitle}
              </span>
              <span className="text-[10px] text-stone-400">•</span>
              <button
                type="button"
                onClick={() => setIsPreviewOpen(true)}
                className="text-[11px] text-amber-800 hover:text-amber-950 font-semibold underline underline-offset-2 flex items-center gap-0.5 cursor-pointer"
              >
                <Eye className="w-3 h-3 inline" />
                <span>Preview / Edit</span>
              </button>
            </div>

            <div className="text-xs text-stone-600 break-words" data-testid="step4-recipient-location">
              {isMultiSend ? <strong>{cardCount} cards · {cardCount} recipients</strong> : <>
                <span className="font-medium text-stone-800">To: </span>
                <span>{recipientDisplayName}</span>
                <span className="text-stone-400"> ({recipientLocation})</span>
              </>}
            </div>

            <div className="text-[11px] text-stone-500 flex items-center gap-1">
              <Truck className="w-3 h-3 text-amber-700 shrink-0" />
              <span>{isInternational ? "Delivery timing varies by destination" : `Est. Arrival: ${deliveryEstimate.earliestDate} – ${deliveryEstimate.latestDate}`}</span>
            </div>
          </div>
        </div>

        {/* Right: Total Price + Subtitle */}
        <div className="text-right shrink-0 pl-2 border-l border-stone-200/80">
          <div className="font-serif font-bold text-lg sm:text-xl text-stone-950">
            {isZeroCost ? "$0.00 Total" : `$${(finalPriceCents / 100).toFixed(2)} Total`}
          </div>
          <div className="text-[10px] sm:text-[11px] text-stone-500 whitespace-nowrap">
            {isInternational ? "International mailing included" : "Postage & Real Pen Included"}
          </div>
        </div>
      </div>

      <section className="lg:hidden space-y-3 text-sm break-words" aria-label="Card and envelope">
        <div>
          <h2 className="font-semibold">{isMultiSend ? "Preview for " + recipientDisplayName : "Inside your card"}</h2>
          <p className="whitespace-pre-wrap">{combinedPreviewMessage}</p>
        </div>
        {!isMultiSend && <div>
          <h3 className="font-semibold">Mailing to {recipientDisplayName}</h3>
          {previewRecipient.street1?.trim() ? <PostalAddress address={previewRecipient} /> : "Address to be added later"}
        </div>}
        <div>
          <h3 className="font-semibold">Return address</h3>
          <div>{sender.fullName}</div>
          <PostalAddress address={sender} />
        </div>
      </section>

      {/* 2-COLUMN DESKTOP SPLIT SCREEN WORKBENCH */}
      <div className="lg:grid lg:grid-cols-12 lg:gap-12 lg:items-start">
        {/* LEFT COLUMN: Sticky Order Review Summary Card (lg:col-span-5) */}
        <div className="hidden lg:block lg:col-span-5 space-y-5 lg:sticky lg:top-6">
          <div className="bg-[#FAF8F5] rounded-3xl p-5 sm:p-6 border border-stone-200/90 shadow-sm space-y-5">
            {/* Header: Title & Total */}
            <div className="flex items-start justify-between gap-3 border-b border-stone-200/80 pb-4">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-amber-800 bg-amber-100/70 px-2 py-0.5 rounded-full inline-block mb-1">
                  Order Review
                </span>
                <h2 className="font-serif text-lg font-bold text-stone-900 leading-snug">
                  {cardTitle}
                </h2>
                <p className="text-[11px] text-stone-500 mt-0.5">
                  {isInternational ? "Folded Cardstock Card • Real Pen Ink • International mailing" : "Folded Cardstock Card • Real Pen Ink • USPS 1st Class Stamp"}
                </p>
              </div>
              <div className="text-right shrink-0">
                <div className="font-serif font-bold text-xl text-stone-950">
                  {isZeroCost ? "$0.00" : `$${(finalPriceCents / 100).toFixed(2)}`}
                </div>
                <div className="text-[10px] text-emerald-700 font-medium">All-Inclusive</div>
              </div>
            </div>

            {/* Note & Card Preview Leaf */}
            <div className="relative w-full rounded-2xl overflow-hidden border border-stone-200/80 bg-[#FDFCF7] paper-texture shadow-inner p-4 space-y-3">
              <div className="absolute left-0 top-0 bottom-0 w-1.5 bg-gradient-to-r from-stone-400/20 to-transparent pointer-events-none" />

              <div className="flex items-center justify-between text-xs font-semibold text-stone-700">
                <span className="flex items-center gap-1.5">
                  <Feather className="w-3.5 h-3.5 text-amber-800" />
                  <span>Real Ballpoint Inking</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setPreviewInitialView("cover");
                    setIsPreviewOpen(true);
                  }}
                  className="text-[11px] text-amber-800 hover:text-amber-950 font-medium underline underline-offset-2 flex items-center gap-0.5 cursor-pointer"
                >
                  <Eye className="w-3 h-3" />
                  <span>Full Card Spread</span>
                </button>
              </div>

              <div className="flex gap-3.5 items-start">
                <div
                  onClick={() => {
                    setPreviewInitialView("cover");
                    setIsPreviewOpen(true);
                  }}
                  title="Click to preview full card"
                  className="relative w-20 aspect-[17/22] rounded-xl overflow-hidden border border-stone-300 shadow-sm shrink-0 bg-stone-100 cursor-pointer group hover:shadow-md transition"
                >
                  <Image
                    src={cardUrl}
                    alt={cardTitle}
                    fill
                    unoptimized={Boolean(cardUrl?.startsWith("data:"))}
                    className="object-cover group-hover:scale-105 transition"
                  />
                  <div className="absolute inset-x-0 bottom-0 bg-stone-900/80 text-[8px] text-white text-center py-0.5 font-bold">
                    Front Cover
                  </div>
                </div>

                <div
                  onClick={() => {
                    setPreviewInitialView("rightPage");
                    setIsPreviewOpen(true);
                  }}
                  className="flex-1 min-w-0 bg-white/70 rounded-xl p-3 border border-stone-200/60 shadow-2xs cursor-pointer"
                >
                  {isMultiSend && selectedMultiRecipient && (
                    <div
                      data-testid="step4-active-recipient-preview-label"
                      className="text-[10px] font-semibold uppercase tracking-wide text-amber-900 mb-1.5"
                    >
                      Previewing card for {selectedMultiRecipient.name}
                    </div>
                  )}
                  <div
                    data-testid="step4-note-preview-text"
                    style={{ color: "#1B3B6F" }}
                    className={`text-[#1B3B6F] text-xs leading-relaxed max-h-52 overflow-y-auto whitespace-pre-wrap break-words ${fontClass || "font-David"}`}
                  >
                    {combinedPreviewMessage || "Your personal note written in real ballpoint ink..."}
                  </div>
                </div>
              </div>
            </div>

            {/* Addressing Block: Recipient & Return */}
            <div className="bg-white rounded-2xl p-4 border border-stone-200/80 shadow-2xs space-y-3 text-xs">
              <div className="flex items-start justify-between gap-3 border-b border-stone-100 pb-2.5" data-testid="step4-mailing-to">
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
                    {isMultiSend ? "Previewing one of " + cardCount + " cards" : "Mailing To (Recipient)"}
                  </div>
                  <div className="font-semibold text-stone-900 mt-0.5">{recipientDisplayName}</div>
                  {previewRecipient.street1?.trim() ? (
                    <div className="text-stone-600 text-[11px] leading-tight mt-0.5">
                      <PostalAddress address={previewRecipient} />
                    </div>
                  ) : (
                    <div className="text-amber-800 text-[11px] font-medium mt-0.5">
                      Address link will be sent to recipient
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => { if (!actionInFlight.current && !isPaymentCaptured) onBack(); }}
                  className="text-[11px] text-amber-800 hover:text-amber-950 font-semibold underline underline-offset-2 cursor-pointer"
                >
                  Edit
                </button>
              </div>

              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-stone-400">
                  Return Address (From You)
                </div>
                <div className="font-semibold text-stone-900 mt-0.5">{sender.fullName || "Sender"}</div>
                {sender.street1?.trim() && (
                  <div className="text-stone-600 text-[11px] leading-tight mt-0.5">
                    <div>{sender.street1}{sender.street2 ? `, ${sender.street2}` : ""}</div>
                    <div>{sender.city}, {sender.state} {sender.zip}</div>
                  </div>
                )}
              </div>
            </div>

            {/* Estimated Arrival Window */}
            <div className="bg-amber-50/60 rounded-2xl p-3.5 border border-amber-200/70 flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-amber-100 flex items-center justify-center shrink-0">
                <Truck className="w-4 h-4 text-amber-800" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-bold text-stone-900">
                  {isInternational ? "Delivery timing varies by destination" : `Est. USPS Arrival: ${deliveryEstimate.earliestDate} – ${deliveryEstimate.latestDate}`}
                </div>
                <div className="text-[11px] text-stone-500">
                  {isInternational ? "Delivery estimates depend on the destination. Tracking appears when provided by the mail service." : "Sent via First-Class Mail. Tracking details appear when provided by the mail service."}
                </div>
              </div>
            </div>

          </div>
        </div>

        {/* RIGHT COLUMN: Customer Email + Stripe Express Checkout & Cards (lg:col-span-7) */}
        <div className="min-w-0 lg:col-span-7 space-y-4">
          {checkoutPrice && <section aria-label="Price breakdown" className="space-y-3 rounded-2xl border border-stone-200 bg-white p-4 text-sm text-stone-800">
            <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2">
              <dt>Card subtotal</dt><dd className="text-right tabular-nums">{formatCents(checkoutPrice.basePriceCents)}</dd>
              <dt>Mailing</dt><dd className="text-right tabular-nums">{checkoutPrice.internationalSurchargeCents ? formatCents(checkoutPrice.internationalSurchargeCents) : "Included"}</dd>
              {checkoutPrice.discountCents > 0 && <><dt>{appliedDiscount?.secondCard ? "Second-card thank-you" : "Savings"}</dt><dd className="text-right tabular-nums">{checkoutPrice.discountCents ? `−${formatCents(checkoutPrice.discountCents)}` : formatCents(0)}</dd></>}
              <dt className="border-t border-stone-200 pt-2 font-semibold">Amount due</dt><dd className="border-t border-stone-200 pt-2 text-right font-semibold tabular-nums">{formatCents(checkoutPrice.totalCents)}</dd>
            </dl>
            {checkoutPrice.lines.length > 1 && <details className="border-t border-stone-100 pt-2">
              <summary className="cursor-pointer font-medium text-stone-700">Price per envelope</summary>
              <ul className="mt-2 space-y-2">{checkoutPrice.lines.map((line, index) => <li key={line.id} className="flex justify-between gap-3">
                <span className="min-w-0 break-words">{multiSendRecipients?.find((recipient) => recipient.id === line.id)?.name || `Card ${index + 1}`}</span>
                <span className="shrink-0 tabular-nums">{formatCents(line.netCents)}</span>
              </li>)}</ul>
            </details>}
          </section>}
          {offerNotice?.error && <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950" role="status">
            <p>{offerNotice.error}</p>
            {verificationMessage && <p>{verificationMessage}</p>}
            <div className="flex flex-wrap gap-2">
              {verificationRequired && onVerifyOffer && <button type="button" className="min-h-11 rounded-lg bg-amber-900 px-3 font-semibold text-white" onClick={onVerifyOffer}>{verificationMessage ? "Check verification" : "Verify to use this offer"}</button>}
              <button type="button" onClick={handleRemovePromo} className="min-h-11 px-2 text-left underline" disabled={isProcessing || promoLoading}>Continue at regular price</button>
            </div>
          </div>}
          {/* CUSTOMER EMAIL INPUT (RECEIPT & TRACKING) - IMMEDIATELY ABOVE PAYMENT */}
          <div className="bg-white rounded-2xl p-3.5 sm:p-4 border border-stone-200/90 shadow-2xs space-y-1.5">
            <label
              htmlFor="email"
              className="block text-xs font-semibold uppercase tracking-wider text-stone-700 flex items-center justify-between cursor-pointer"
            >
              <span className="flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-amber-800" />
                <span>Email {recipient.street1?.trim() ? "(optional)" : "(required to add the address later)"}</span>
              </span>
              <span className="text-[10px] text-stone-400 font-normal lowercase">no password needed</span>
            </label>
            <input
              id="email"
              name="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              disabled={isProcessing || isPaymentCaptured}
              value={customerEmail}
              onChange={(e) => {
                emailTouched.current = true;
                onChangeCustomerEmail(e.target.value);
                if (!e.target.value.trim()) setFollowupOptIn(false);
                if (errorMessage) setErrorMessage(null);
              }}
              onBlur={() => setCommittedEmail(customerEmail)}
              placeholder="your.email@example.com"
              className="w-full px-3.5 py-2 text-base sm:text-sm bg-stone-50 border border-stone-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-amber-600 focus:bg-white"
            />
            <p className="text-[11px] text-stone-500">
              {recipient.street1?.trim() ? "For your receipt and available mailing updates. You can leave this blank." : "We’ll email a secure link so you can add the recipient address later."}
            </p>
            {customerEmail.trim().length > 0 && (
              <label className="flex items-start gap-2 pt-2 text-xs leading-5 text-stone-600">
                <input
                  type="checkbox"
                  checked={followupOptIn}
                  disabled={isProcessing || isPaymentCaptured}
                  onChange={(event) => setFollowupOptIn(event.target.checked)}
                  className="mt-1 accent-amber-800"
                />
                <span>Email me occasional offers &amp; check-ins (unsubscribe anytime).</span>
              </label>
            )}
          </div>

          <OrderPolicyNotice count={cardCount} />
          {/* STRIPE PAYMENT CONTAINER - DIRECTLY ABOVE THE FOLD */}
          {isZeroCost ? (
            <div className="p-5 bg-emerald-50 border border-emerald-200 rounded-2xl space-y-2">
              <div className="flex items-center gap-2 text-emerald-900 font-bold text-sm">
                <Sparkles className="w-4 h-4 text-emerald-600" />
                <span>100% Free Order Voucher</span>
              </div>
              <p className="text-xs text-emerald-800 leading-relaxed">
                Your card, real ballpoint inking, and {isInternational ? "international mailing" : "USPS postage"} are completely covered by voucher{" "}
                <strong className="font-mono">{appliedDiscount?.code}</strong>. Zero billing info needed.
              </p>
            </div>
          ) : (
            <div className="bg-white rounded-2xl p-4 sm:p-5 border border-stone-200/90 shadow-2xs space-y-3">
              <div className="flex items-center justify-between border-b border-stone-100 pb-2">
                <span className="text-xs font-bold uppercase tracking-wider text-stone-900 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Payment</span>
                </span>
              </div>

              {isMock ? (
                <div className="p-4 bg-amber-50/60 border border-amber-200/70 rounded-xl space-y-2 text-xs text-stone-700">
                  <div className="flex items-center justify-between text-amber-900 font-semibold">
                    <span className="flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-amber-700" />
                      Local Mock Checkout
                    </span>
                    <span className="bg-amber-200/70 text-amber-900 text-[10px] uppercase font-mono px-2 py-0.5 rounded">
                      Sandbox
                    </span>
                  </div>
                  <p className="text-[11px] text-stone-600">
                    This checkout uses simulated payments.
                  </p>
                </div>
              ) : !elements ? (
                <div className="p-4 bg-rose-50/70 border border-rose-200/80 rounded-xl space-y-2 text-xs text-stone-700">
                  <div className="flex items-center justify-between text-rose-900 font-semibold">
                    <span className="flex items-center gap-1.5">
                      <AlertCircle className="w-4 h-4 text-rose-600" />
                      Payment Processor Unavailable
                    </span>
                  </div>
                  <p className="text-[11px] text-stone-600">
                    Unable to load secure payment elements. Please refresh or retry.
                  </p>
                </div>
              ) : (
                <div className="min-h-[140px] flex flex-col justify-center space-y-4">
                  {!isPaymentElementReady && (
                    <div className="flex flex-col items-center justify-center py-6 gap-2 text-stone-400 text-xs">
                      <Loader2 className="w-5 h-5 animate-spin text-amber-700" />
                      <span>Loading secure Stripe payment fields...</span>
                    </div>
                  )}

                  <p className="text-xs text-stone-600">Stripe Link is optional. You can pay by card without creating an account.</p>
                  {/* EXPRESS CHECKOUT ELEMENT (Apple Pay / Google Pay / Link) */}
                  <div className={walletAvailable ? "space-y-3" : "h-0 overflow-hidden opacity-0 pointer-events-none"}>
                    {!promoLoading && <ExpressCheckoutElement
                      onConfirm={handleExpressConfirm}
                      onReady={handleExpressReady}
                      options={{
                        buttonHeight: 44,
                        paymentMethodOrder: ["applePay", "googlePay", "link"],
                      }}
                    />}
                    {walletAvailable && (
                      <div className="relative my-3">
                        <div className="absolute inset-0 flex items-center">
                          <div className="w-full border-t border-stone-200" />
                        </div>
                        <div className="relative flex justify-center text-xs">
                          <span className="bg-white px-3 text-stone-400 font-medium">
                            — Or pay with card —
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* CARD ELEMENT FALLBACK */}
                  <PaymentElement
                    id="v3-payment-element"
                    options={paymentElementOptions}
                    onReady={() => {
                      setIsPaymentElementReady(true);
                      trackPaymentEvent("payment_ui_ready", {
                        paymentElement: true,
                        mode: isMock ? "mock" : "stripe",
                      });
                    }}
                    onLoadError={(err) => {
                      console.error("[Stripe Load Error]", err);
                      setErrorMessage(err.error?.message || "Could not load payment form.");
                      trackPaymentEvent("payment_ui_failed", {
                        errorCategory: "stripe_element_load_error",
                        errorCode: err.error?.code || "load_error",
                      });
                    }}
                  />
                </div>
              )}
            </div>
          )}

          {/* COLLAPSED PROMO CODE LINK */}
          <div className="bg-white rounded-2xl p-3.5 sm:p-4 border border-stone-200/90 shadow-2xs">
            {appliedDiscount ? (
              <div className="flex items-center justify-between p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-emerald-800 uppercase px-2 py-0.5 bg-emerald-100 rounded border border-emerald-300">
                    {appliedDiscount.secondCard ? "Second-card thank-you" : appliedDiscount.privateOffer ? "Private offer" : appliedDiscount.code}
                  </span>
                  <span className="text-emerald-700 font-medium">
                    {appliedDiscount.isFree ? "Card covered" : `${formatCents(appliedDiscount.discountAmountInCents)} saved`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleRemovePromo}
                  disabled={isProcessing || promoLoading || isPaymentCaptured}
                  className="p-1 text-stone-400 hover:text-rose-600 transition"
                  title="Remove code"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : showPromoInput ? (
              <div className="space-y-2">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={promoInput}
                    onChange={(e) => {
                      setPromoInput(e.target.value.toUpperCase());
                      if (promoError) setPromoError(null);
                    }}
                    placeholder="PROMO CODE"
                    aria-label="Promo code"
                    onKeyDown={(event) => { if (event.key === "Enter") void handleApplyPromo(event); }}
                    maxLength={128}
                    className="min-w-0 flex-1 px-3 py-2 text-xs bg-stone-50 border border-stone-300 rounded-xl font-mono font-semibold uppercase focus:outline-none focus:ring-2 focus:ring-amber-600 focus:bg-white"
                  />
                  <button
                    type="button"
                    onClick={handleApplyPromo}
                    disabled={isProcessing || promoLoading || isPaymentCaptured || !promoInput.trim()}
                    className="px-4 py-2 bg-stone-900 hover:bg-black text-white text-xs font-semibold rounded-xl shadow-xs transition disabled:opacity-50 cursor-pointer"
                  >
                    {promoLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : "Apply"}
                  </button>
                </div>
                {promoError && (
                  <p className="text-[11px] text-rose-600 font-medium">{promoError}</p>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowPromoInput(true)}
                className="text-xs text-amber-800 hover:text-amber-950 font-semibold flex items-center gap-1 transition cursor-pointer"
              >
                <Tag className="w-3.5 h-3.5" />
                <span>+ Have a voucher or promo code?</span>
              </button>
            )}
          </div>

          {priceReconfirmationRequired && (
            <div className="p-4 bg-amber-50 border border-amber-300 rounded-xl space-y-2 text-xs text-amber-900 shadow-sm animate-in fade-in">
              <div className="flex items-center gap-2 font-bold text-amber-950">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>Price Quote Updated</span>
              </div>
              <p className="text-amber-900 text-xs leading-relaxed">
                The promotional price quote has expired or terms have changed. Please reconfirm your order total before paying.
              </p>
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={async () => {
                    setPriceReconfirmationRequired(false);
                    setErrorMessage(null);
                    if (onRefreshOffer) {
                      onRefreshOffer();
                    } else if (appliedDiscount?.code) {
                      await onApplyDiscount(appliedDiscount.code);
                    } else {
                      handleRemovePromo();
                    }
                  }}
                  className="px-3.5 py-1.5 bg-amber-800 hover:bg-amber-900 text-white font-semibold rounded-lg text-xs transition cursor-pointer"
                >
                  Reconfirm &amp; Refresh Total
                </button>
              </div>
            </div>
          )}

          {errorMessage && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          <p className="text-center text-xs text-stone-500">Payments processed securely by Stripe</p>

          {/* DESKTOP ADVANCE BAR */}
          <div className="hidden md:flex items-center justify-between p-4 bg-white rounded-2xl border border-stone-200 shadow-xs">
            <button
              type="button"
              onClick={() => { if (!actionInFlight.current && !isPaymentCaptured) onBack(); }}
              className="px-4 py-2.5 text-stone-600 hover:text-stone-900 text-sm font-semibold flex items-center gap-1.5 transition"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>← Back to Addressing</span>
            </button>

            <button
              type="submit"
              disabled={promoLoading || isProcessing || isPaymentCaptured || (!isZeroCost && !isMock && !isPaymentElementReady)}
              className="px-8 py-3.5 bg-stone-900 hover:bg-black disabled:bg-stone-300 text-white font-semibold rounded-xl text-sm transition shadow-sm flex items-center gap-2 cursor-pointer disabled:cursor-not-allowed"
            >
          {isPaymentCaptured ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
              <span>Payment Captured • Finalizing Order...</span>
            </>
          ) : isProcessing ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
              <span>Verifying &amp; Authorizing Order...</span>
            </>
          ) : (
            <>
              <span>
                {isTestCheckout ? testButtonLabel : isZeroCost
                  ? "Complete Free Order →"
                  : `Authorize & Send Card ($${(finalPriceCents / 100).toFixed(2)}) →`}
              </span>
              <ArrowRight className="w-4 h-4" />
            </>
          )}
        </button>
      </div>
    </div>
  </div>

  {/* MOBILE STICKY BOTTOM ACTION BAR */}
      <div className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-stone-200/90 p-3 shadow-lg flex items-center justify-between gap-3 safe-area-inset-bottom">
        <button
          type="button"
          onClick={() => { if (!actionInFlight.current && !isPaymentCaptured) onBack(); }}
          disabled={isPaymentCaptured}
          className="px-3 py-2 text-stone-600 hover:text-stone-900 text-xs font-semibold flex items-center gap-1 disabled:opacity-40"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Address</span>
        </button>

        <button
          type="submit"
          disabled={promoLoading || isProcessing || isPaymentCaptured || (!isZeroCost && !isMock && !isPaymentElementReady)}
          className="px-5 py-2.5 bg-stone-900 hover:bg-black disabled:bg-stone-300 text-white font-semibold rounded-xl text-xs transition shadow-sm flex items-center gap-1.5 cursor-pointer disabled:cursor-not-allowed"
        >
          {isPaymentCaptured ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
              <span>Payment Received...</span>
            </>
          ) : isProcessing ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <>
              <span>
                {isTestCheckout ? testButtonLabel : isZeroCost
                  ? "Complete Order (Free) →"
                  : `Pay $${(finalPriceCents / 100).toFixed(2)} →`}
              </span>
              <ArrowRight className="w-3.5 h-3.5" />
            </>
          )}
        </button>
      </div>

      {/* CARD PREVIEW SHEET */}
      <Sheet
        isOpen={isPreviewOpen}
        onClose={() => setIsPreviewOpen(false)}
        title="Card Preview"
        description={selectedMultiRecipient ? `Card for ${selectedMultiRecipient.name}` : cardTitle}
      >
        <div className="py-2">
          <CardPreview
            key={`${selectedMultiRecipient?.id || "single"}-${previewInitialView}`}
            coverUrl={cardUrl}
            printedGreeting=""
            handwrittenNote={combinedPreviewMessage}
            fontStyleId={fontStyleId || "hwDavid"}
            occasion={occasion || "Greeting Card"}
            currentStep={4}
            initialView={previewInitialView}
          />
        </div>
      </Sheet>
    </form>
  );
}

type CheckoutNoticeProps = Pick<Step4ReviewAndPaymentProps, "stagingReviewOnly" | "paymentMode" | "publishableKey" | "isMock">;

function resolveReviewNotice(props: CheckoutNoticeProps) {
  return personalCheckoutNotice({
    stagingReviewOnly: props.stagingReviewOnly ?? process.env.NEXT_PUBLIC_STAGING_REVIEW_ONLY === "true",
    paymentMode: props.paymentMode,
    publishableKey: props.publishableKey || process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY,
    isMock: props.isMock,
  });
}

// Also used while the parent is still preparing the first checkout total.
export function PersonalCheckoutTestNotice(props: CheckoutNoticeProps) {
  const notice = resolveReviewNotice(props);
  return notice && <aside role="note" aria-label={notice.title} data-testid="personal-checkout-test-notice" className="mb-4 rounded-xl border-2 border-amber-400 bg-amber-50 p-4 text-sm text-amber-950 break-words">
    <p className="font-bold">{notice.title}</p>
    <p className="mt-1">{notice.description}</p>
  </aside>;
}

export function Step4ReviewAndPayment(props: Step4ReviewAndPaymentProps) {
  const stripePromise = useMemo(() => {
    return props.publishableKey ? loadStripe(props.publishableKey) : null;
  }, [props.publishableKey]);

  const notice = resolveReviewNotice(props);
  const testNotice = <PersonalCheckoutTestNotice {...props} />;

  if (props.isUpdatingCheckout || props.checkoutError) {
    return (
      <>{testNotice}<div role={props.checkoutError ? "alert" : "status"} className="p-6 rounded-2xl border border-stone-200 bg-white space-y-3">
        <p>{props.checkoutError || "Updating your secure checkout…"}</p>
        {props.checkoutError && props.onRetryCheckout && (
          <button type="button" onClick={props.onRetryCheckout} className="underline font-semibold">
            Retry checkout
          </button>
        )}
      </div></>
    );
  }

  if (props.clientSecret && stripePromise) {
    return (
      <>{testNotice}<Elements
        key={props.clientSecret}
        stripe={stripePromise}
        options={{
          clientSecret: props.clientSecret,
          appearance: {
            theme: "stripe",
            variables: {
              colorPrimary: "#B45309",
              colorBackground: "#FFFFFF",
              colorText: "#1C1917",
              borderRadius: "12px",
            },
          },
        }}
      >
        <InnerPaymentForm {...props} isTestCheckout={notice?.test === true} />
      </Elements></>
    );
  }

  return (
    <>{testNotice}<Elements
      stripe={null}
      key={props.orderId || (props.isFree ? "free" : props.isMock ? "mock" : "unavailable")}
    >
      <InnerPaymentForm {...props} isMock={props.isMock ?? false} isTestCheckout={notice?.test === true} />
    </Elements></>
  );
}
