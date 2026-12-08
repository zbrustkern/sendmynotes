"use client";

import { checkoutDraftKey, clearCheckoutDraftKey } from "../lib/checkout-draft-client";
import { checkoutOrderPath, fetchOrderAccess, privateOrderPath } from "../lib/order-tracking-links";
import React, { useState, useEffect, useLayoutEffect } from "react";
import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Sparkles,
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  ShieldCheck,
  Mail,
  PenTool,
  Printer,
  ChevronRight,
  CreditCard,
  Eye,
  X,
  User,
  LogIn,
  MessageSquare,
  AlertCircle,
} from "lucide-react";
import { CardPreview } from "./CardPreview";
import { CoverStep } from "./CoverStep";
import { InsideNoteStep } from "./InsideNoteStep";
import { AddressStep } from "./AddressStep";
import { CheckoutStep } from "./CheckoutStep";
import { FeedbackModal } from "./FeedbackModal";
import { CARD_PRESETS, OCCASIONS, FONT_OPTIONS, CardPreset } from "@/lib/card-presets";
import { ThematicSentiment } from "@/lib/thematic-sentiment";
import { MailingAddress, RecipientOccasion, SavedAddress } from "@/lib/types";
import { getSessionId, trackEvent } from "@/lib/telemetry";
import {
  trackGA4ViewItem,
  trackGA4BeginCheckout,
  trackGA4AddShippingInfo,
  trackGA4AddPaymentInfo,
  trackGA4CustomEvent,
} from "@/lib/google-ads";
import {
  trackMetaViewContent,
  trackMetaAddToCart,
  trackMetaCustomizeProduct,
  trackMetaInitiateCheckout,
  trackMetaAddPaymentInfo,
} from "@/lib/meta-ads";
import { useAuth } from "@/context/AuthContext";
import { AuthModal } from "./AuthModal";
import { previewCheckoutPromotion, type CheckoutOfferSource } from "@/lib/checkout-promotion-client";
import { useDeviceWallet } from "@/lib/device-wallet";
import { readSocialAttribution } from "@/lib/stats/social-client";
import { getStoredAttribution } from "./AttributionTracker";
import Link from "next/link";

export interface VendingMachineBuilderProps {
  initialOccasion?: string;
  initialPrompt?: string;
  initialCoverUrl?: string;
  initialPrintedGreeting?: string;
  initialHandwrittenNote?: string;
  initialFontStyleId?: string;
  initialStep?: number;
  scenarioSlug?: string;
}

export function VendingMachineBuilder(props?: VendingMachineBuilderProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user, account, authEpoch, saveCheckoutAddress } = useAuth();
  const deviceWallet = useDeviceWallet();

  // Builder Steps: 1 = Cover, 2 = Inside Note, 3 = Address, 4 = Checkout
  const [currentStep, setCurrentStep] = useState<number>(props?.initialStep || 1);
  const [isPrefilledFromUrl, setIsPrefilledFromUrl] = useState(Boolean(props?.initialHandwrittenNote));

  // Auth Modal State
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);

  // Feedback Modal State
  const [isFeedbackModalOpen, setIsFeedbackModalOpen] = useState(false);

  // Mobile Card Preview Modal Drawer State
  const [isMobilePreviewOpen, setIsMobilePreviewOpen] = useState(false);

  // Card Content State
  const [occasion, setOccasion] = useState<string>(props?.initialOccasion || "Birthday");
  const [customPrompt, setCustomPrompt] = useState<string>(props?.initialPrompt || "Whimsical watercolor balloons");
  const [coverUrl, setCoverUrl] = useState<string>(props?.initialCoverUrl || CARD_PRESETS[0].imageUrl);
  const [printedGreeting, setPrintedGreeting] = useState<string>(props?.initialPrintedGreeting || "");
  const [handwrittenNote, setHandwrittenNote] = useState<string>(props?.initialHandwrittenNote || CARD_PRESETS[0].defaultHandwrittenNote);
  const [fontStyleId, setFontStyleId] = useState<string>(props?.initialFontStyleId || "hwDavid");
  const [thematicSentiments, setThematicSentiments] = useState<ThematicSentiment[]>([]);
  const [themeTag, setThemeTag] = useState<string>("");

  // Address State & Scheduling
  const [scheduledSendDate, setScheduledSendDate] = useState<string>("");
  const [recipientOccasion, setRecipientOccasion] = useState<RecipientOccasion | null>(null);

  const [recipient, setRecipient] = useState<MailingAddress>({
    firstName: "",
    lastName: "",
    street1: "",
    street2: "",
    city: "",
    state: "",
    zip: "",
    country: "USA",
  });

  const [addressBookOptIn, setAddressBookOptIn] = useState<{
    uid: string;
    authEpoch: number;
    recipient: MailingAddress;
    key: string;
  } | null>(null);
  const activeAddressBookOptIn = addressBookOptIn?.uid === user?.uid
    && addressBookOptIn?.authEpoch === authEpoch && addressBookOptIn?.recipient === recipient
    ? addressBookOptIn : null;
  const latestAddressBookOptIn = React.useRef(activeAddressBookOptIn);
  const addressBookSaveProgress = React.useRef<{
    key: string;
    address: Omit<SavedAddress, "id">;
    saved: boolean;
  } | null>(null);
  useLayoutEffect(() => {
    latestAddressBookOptIn.current = activeAddressBookOptIn;
    if (addressBookSaveProgress.current?.key !== activeAddressBookOptIn?.key) {
      addressBookSaveProgress.current = null;
    }
    if (addressBookOptIn && !activeAddressBookOptIn) setAddressBookOptIn(null);
    return () => { latestAddressBookOptIn.current = null; };
  }, [activeAddressBookOptIn, addressBookOptIn]);

  const handleToggleSaveRecipient = (checked: boolean) => {
    setAddressBookOptIn(checked && user
      ? { uid: user.uid, authEpoch, recipient, key: crypto.randomUUID() } : null);
  };

  const [returnAddress, setReturnAddress] = useState<MailingAddress>({
    firstName: "",
    lastName: "",
    street1: "",
    street2: "",
    city: "",
    state: "",
    zip: "",
    country: "USA",
  });

  // Pre-fill user's default return address if available
  useEffect(() => {
    if (account?.defaultReturnAddress) {
      setReturnAddress(account.defaultReturnAddress);
    }
  }, [account]);

  // Checkout State
  const [customerEmail, setCustomerEmail] = useState<string>("");
  const [orderId, setOrderId] = useState<string>("");
  const [viewToken, setViewToken] = useState<string | null>(null);
  const [offerSource, setOfferSource] = useState<CheckoutOfferSource>();
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [publishableKey, setPublishableKey] = useState<string | null>(null);
  const [isInitializingCheckout, setIsInitializingCheckout] = useState<boolean>(false);
  const checkoutRequestInFlight = React.useRef(false);
  const discountRequestInFlight = React.useRef(false);
  const [isMockIntent, setIsMockIntent] = useState<boolean>(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);

  // Discount & Promo Voucher State
  const [appliedDiscount, setAppliedDiscount] = useState<{
    code: string;
    type: "PERCENTAGE" | "FIXED_AMOUNT";
    value: number;
    discountAmountInCents: number;
    finalAmountInCents: number;
    description?: string;
    privateOffer?: boolean;
    isFree: boolean;
  } | null>(null);
  const [isFreeOrder, setIsFreeOrder] = useState<boolean>(false);

  // Pre-fill customer email if logged in
  useEffect(() => {
    if (user?.email && !customerEmail) {
      setCustomerEmail(user.email);
    }
  }, [user, customerEmail]);

  // Telemetry: Track session start on mount
  useEffect(() => {
    trackEvent("session_start", 1);
    if (props?.scenarioSlug) {
      trackEvent("scenario_landing_viewed", 1, { scenarioSlug: props.scenarioSlug });
    }
  }, [props?.scenarioSlug]);

  // Hydrate card state from URL search parameters (Supports AI Agents & Direct Deep Links)
  useEffect(() => {
    if (!searchParams) return;
    let didPrefill = false;

    // 1. Occasion
    const occasionParam = searchParams.get("occasion");
    if (occasionParam) {
      const match = OCCASIONS.find(
        (o) => o.toLowerCase() === occasionParam.toLowerCase()
      );
      if (match) {
        setOccasion(match);
        didPrefill = true;
      }
    }

    // 2. Printed Greeting Sentiment
    const printedParam = searchParams.get("printed") || searchParams.get("greeting");
    if (printedParam) {
      setPrintedGreeting(printedParam);
      didPrefill = true;
    }

    // 3. Handwritten Inking Message
    const noteParam =
      searchParams.get("note") ||
      searchParams.get("message") ||
      searchParams.get("handwritten");
    if (noteParam) {
      setHandwrittenNote(noteParam);
      didPrefill = true;
    }

    // 4. Robotic Pen Style
    const fontParam = searchParams.get("font") || searchParams.get("fontId");
    if (fontParam) {
      if (["1", "2", "3", "4"].includes(fontParam)) {
        setFontStyleId(fontParam);
        didPrefill = true;
      } else {
        const foundFont = FONT_OPTIONS.find(
          (f) =>
            f.id.toLowerCase() === fontParam.toLowerCase() ||
            f.name.toLowerCase().includes(fontParam.toLowerCase())
        );
        if (foundFont) {
          setFontStyleId(foundFont.handwryttenFontId);
          didPrefill = true;
        }
      }
    }

    // 5. Cover Image or Prompt
    const coverParam = searchParams.get("cover");
    if (coverParam) {
      setCoverUrl(coverParam);
      didPrefill = true;
    }
    const promptParam = searchParams.get("prompt");
    if (promptParam) {
      setCustomPrompt(promptParam);
      didPrefill = true;
    }

    // 6. Recipient Address
    const to = searchParams.get("to") || searchParams.get("toName");
    const toFirst = searchParams.get("toFirst");
    const toLast = searchParams.get("toLast");
    const toStreet =
      searchParams.get("toStreet") ||
      searchParams.get("street1") ||
      searchParams.get("street");
    const toStreet2 = searchParams.get("toStreet2") || searchParams.get("street2");
    const toCity = searchParams.get("toCity") || searchParams.get("city");
    const toState = searchParams.get("toState") || searchParams.get("state");
    const toZip = searchParams.get("toZip") || searchParams.get("zip");

    if (to || toFirst || toLast || toStreet || toCity || toState || toZip) {
      didPrefill = true;
      setRecipient((prev) => {
        let fName = prev.firstName;
        let lName = prev.lastName;
        if (to) {
          const parts = to.trim().split(/\s+/);
          if (parts.length === 1) {
            fName = parts[0];
            lName = "";
          } else {
            fName = parts[0];
            lName = parts.slice(1).join(" ");
          }
        }
        if (toFirst) fName = toFirst;
        if (toLast) lName = toLast;

        return {
          ...prev,
          firstName: fName,
          lastName: lName,
          street1: toStreet || prev.street1,
          street2: toStreet2 || prev.street2,
          city: toCity || prev.city,
          state: toState ? toState.toUpperCase() : prev.state,
          zip: toZip || prev.zip,
        };
      });
    }

    // 7. Step Navigation
    const stepParam = searchParams.get("step");
    if (stepParam) {
      const s = parseInt(stepParam, 10);
      if (s >= 1 && s <= 4) {
        setCurrentStep(s);
      }
    }

    // 8. Discount & Promo Voucher Codes
    const promoParam =
      searchParams.get("discount") ||
      searchParams.get("code") ||
      searchParams.get("promo");
    if (promoParam) {
      const cleanUrl = new URL(window.location.href);
      for (const parameter of ["discount", "code", "promo"]) cleanUrl.searchParams.delete(parameter);
      window.history.replaceState(window.history.state, "", cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
      void applyDiscountCode(promoParam);
      didPrefill = true;
    }

    if (didPrefill) {
      setIsPrefilledFromUrl(true);
      trackEvent("agent_url_prefilled", 1, {
        occasion: occasionParam,
        hasPrinted: !!printedParam,
        hasNote: !!noteParam,
        hasRecipient: !!to || !!toStreet,
      });
    }
  }, [searchParams]);

  // Track initial card view in GA4
  useEffect(() => {
    trackGA4ViewItem({
      itemId: props?.scenarioSlug || occasion || "custom",
      itemName: `${occasion} Card`,
      price: 9.0,
      itemCategory: occasion,
    });
    trackMetaViewContent({
      contentId: props?.scenarioSlug || occasion || "custom",
      contentName: `${occasion} Card`,
      contentCategory: occasion,
      value: 9.0,
    });
  }, []);

  // Handle Preset Selection
  const handleSelectPreset = (url: string, preset?: CardPreset) => {
    setCoverUrl(url);
    if (preset) {
      setOccasion(preset.occasion);
      setCustomPrompt(preset.prompt);
      trackEvent("cover_preset_selected", 1, { presetId: preset.id, occasion: preset.occasion, title: preset.title });
      trackGA4ViewItem({
        itemId: preset.id,
        itemName: preset.title,
        price: 9.0,
        itemCategory: preset.occasion,
      });
      trackMetaViewContent({
        contentId: preset.id,
        contentName: preset.title,
        contentCategory: preset.occasion,
        value: 9.0,
      });
      setPrintedGreeting(preset.defaultPrintedMessage || "");
      setHandwrittenNote(preset.defaultHandwrittenNote);
    }
  };

  const handleUpdateRecipient = (field: keyof MailingAddress, value: string) => {
    if (recipient[field] !== value) setRecipientOccasion(null);
    setRecipient((prev) => prev[field] === value ? prev : { ...prev, [field]: value });
  };

  const handleUpdateReturn = (field: keyof MailingAddress, value: string) => {
    setReturnAddress((prev) => ({ ...prev, [field]: value }));
  };

  const navigateToStep = (targetStep: number) => {
    trackEvent("step_navigated", targetStep, { fromStep: currentStep, toStep: targetStep });

    if (targetStep === 2) {
      const currentPrice = isFreeOrder ? 0.0 : appliedDiscount ? appliedDiscount.finalAmountInCents / 100 : 9.0;
      trackMetaAddToCart({
        contentId: props?.scenarioSlug || occasion || "custom",
        contentName: `${occasion} Card`,
        contentCategory: occasion,
        value: currentPrice,
      });
    } else if (targetStep === 3) {
      // Step 3: Address Entry (begin_checkout)
      const currentPrice = isFreeOrder ? 0.0 : appliedDiscount ? appliedDiscount.finalAmountInCents / 100 : 9.0;
      trackGA4BeginCheckout({
        itemId: props?.scenarioSlug || occasion || "custom",
        itemName: `${occasion} Card`,
        price: currentPrice,
      });
      trackMetaInitiateCheckout({
        contentId: props?.scenarioSlug || occasion || "custom",
        contentName: `${occasion} Card`,
        value: currentPrice,
      });
    } else if (targetStep === 4) {
      // Step 4: Payment Form Loaded (add_shipping_info + add_payment_info)
      const currentPrice = isFreeOrder ? 0.0 : appliedDiscount ? appliedDiscount.finalAmountInCents / 100 : 9.0;
      trackGA4AddShippingInfo({
        itemId: props?.scenarioSlug || occasion || "custom",
        itemName: `${occasion} Card`,
        price: currentPrice,
        shippingTier: "USPS First Class",
      });
      trackGA4AddPaymentInfo({
        itemId: props?.scenarioSlug || occasion || "custom",
        itemName: `${occasion} Card`,
        price: currentPrice,
        paymentType: deviceWallet.type || "card",
      });
      trackMetaAddPaymentInfo({
        contentName: `${occasion} Card`,
        value: currentPrice,
        paymentType: deviceWallet.type || "card",
      });
    }

    setCurrentStep(targetStep);
  };

  // Apply or remove discount codes
  const applyDiscountCode = async (codeToApply: string) => {
    if (discountRequestInFlight.current || checkoutRequestInFlight.current) return { success: false, error: "Checkout is updating. Please try again." };
    discountRequestInFlight.current = true;
    try {
      const { result, source } = await previewCheckoutPromotion({ country: recipient.country || "US" }, { code: codeToApply }, user ? await user.getIdToken() : null);
      if (!result.valid || !result.price || !source) {
        return { success: false, error: result.error || "Invalid promo code." };
      }
      if (currentStep === 4 && !await proceedToCheckout(source, true)) {
        return { success: false, error: "Unable to update your payment. Please retry checkout before paying." };
      }
      setOfferSource(source);
      if (currentStep !== 4) {
        setAppliedDiscount({ code: result.code || "Private offer", privateOffer: Boolean(source.reference), type: result.type || "FIXED_AMOUNT", value: result.value || 0, discountAmountInCents: result.price.discountCents, finalAmountInCents: result.price.totalCents, isFree: Boolean(result.isFree) });
        setIsFreeOrder(Boolean(result.isFree));
      }

      return { success: true };
    } catch {
      return { success: false, error: "Unable to validate discount code." };
    } finally {
      discountRequestInFlight.current = false;
    }
  };

  const removeDiscountCode = async () => {
    if (discountRequestInFlight.current || checkoutRequestInFlight.current) return;
    discountRequestInFlight.current = true;
    try {
      if (currentStep === 4 && !await proceedToCheckout(null, true)) return;
      setOfferSource(undefined);
      setAppliedDiscount(null);
      setIsFreeOrder(false);
    } finally {
      discountRequestInFlight.current = false;
    }
  };

  // Move to Step 4 and create PaymentIntent
  const proceedToCheckout = async (
    overrideOffer?: CheckoutOfferSource | null,
    allowDuringDiscountValidation = false
  ) => {
    if (checkoutRequestInFlight.current || (discountRequestInFlight.current && !allowDuringDiscountValidation)) return false;
    checkoutRequestInFlight.current = true;
    setIsInitializingCheckout(true);
    setCheckoutError(null);
    trackEvent("address_completed", 3);

    const source = overrideOffer === undefined ? offerSource : overrideOffer || undefined;

    try {
      const accountToken = user ? await user.getIdToken() : null;
      const res = await fetch("/api/checkout/create-intent", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(accountToken ? { Authorization: `Bearer ${accountToken}` } : {}) },
        body: JSON.stringify({
          ...(orderId && viewToken ? { replaces: { orderId, viewToken } } : {}),
          checkoutDraftKey: checkoutDraftKey("legacy"),
          occasion,
          frontImageUrl: coverUrl,
          printedMessage: printedGreeting,
          handwrittenNote,
          fontStyleId,
          recipientAddress: recipient,
          returnAddress,
          customerEmail,
          userId: user?.uid,
          scheduledSendDate: scheduledSendDate || undefined,
          discountCode: source?.code,
          offerReference: source?.reference,
          sessionId: getSessionId(),
          socialAttribution: readSocialAttribution(),
          attribution: getStoredAttribution() || undefined,
          recipientOccasion: recipientOccasion || undefined,
        }),
      });

      const data = await res.json();
      if (res.status === 409 && data.code === "CHECKOUT_ALREADY_IN_PROGRESS" && data.orderId && data.viewToken) {
        window.location.assign(checkoutOrderPath(data.orderId, data.viewToken));
        return false;
      }
      if (!res.ok) {
        throw new Error(data.error || "Failed to initialize checkout.");
      }

      const save = activeAddressBookOptIn;
      if (save && save === latestAddressBookOptIn.current) {
        // Freeze the first write's payload when retrying an ambiguous or partial save.
        const progress = addressBookSaveProgress.current ??= {
          key: save.key,
          address: {
            ...recipient,
            label: `${recipient.firstName}'s Address`,
            occasionType: recipientOccasion?.occasionType,
            occasionTitle: recipientOccasion?.occasionTitle,
            occasionMonth: recipientOccasion?.month,
            occasionDay: recipientOccasion?.day,
            occasionYear: recipientOccasion?.year,
          },
          saved: false,
        };
        if (!progress.saved) {
          try {
            await saveCheckoutAddress(progress.address, save);
            progress.saved = true;
          } catch {
            console.warn("Could not save the recipient address.");
          }
        }
      }

      setOrderId(data.orderId);
      setViewToken(data.viewToken || null);
      if (data.viewToken) {
        try { sessionStorage.setItem(`order_token_${data.orderId}`, data.viewToken); } catch { /* Keep the token in memory. */ }
      }
      setClientSecret(data.clientSecret);
      if (data.publishableKey) {
        setPublishableKey(data.publishableKey);
      }
      setIsMockIntent(Boolean(data.isMock));
      setIsFreeOrder(Boolean(data.isFree));
      setAppliedDiscount(source && data.discountCode ? { code: data.discountCode, privateOffer: Boolean(source.reference), type: "FIXED_AMOUNT", value: data.discountAmountInCents, discountAmountInCents: data.discountAmountInCents, finalAmountInCents: data.amountInCents, isFree: Boolean(data.isFree) } : null);
      trackEvent("checkout_initiated", 4, { orderId: data.orderId, amount: data.amountInCents });
      setCurrentStep(4);
      return true;
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : "We were unable to connect to our payment processor. Please try again shortly.";
      setCheckoutError(msg);
      return false;
    } finally {
      checkoutRequestInFlight.current = false;
      setIsInitializingCheckout(false);
    }
  };

  const handlePaymentSuccess = async (completedOrderId: string) => {
    clearCheckoutDraftKey("legacy");
    trackEvent("payment_succeeded", 4, { orderId: completedOrderId });
    const path = `/order/${encodeURIComponent(completedOrderId)}`;
    const key = `order_token_${completedOrderId}`;
    const token = completedOrderId === orderId ? viewToken : null;
    try {
      if (token) sessionStorage.setItem(key, token);
      if (sessionStorage.getItem(key)) {
        router.push(`${path}#checkout=1`);
        return;
      }
    } catch { /* Browser storage is optional. */ }

    if (token) {
      try {
        const { readToken } = await fetchOrderAccess(completedOrderId, token);
        router.push(privateOrderPath(completedOrderId, readToken));
        return;
      } catch { /* Public order status remains available. */ }
    }
    router.push(path);
  };

  return (
    <div className="min-h-screen bg-[#FAF8F5] pb-24 text-stone-900">
      {/* TOP VENDING MACHINE HEADER */}
      <header className="border-b border-stone-200/80 bg-white/90 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2.5 sm:py-3.5 flex items-center justify-between gap-3">
          {/* Brand Mark */}
          <Link href="/" className="flex items-center gap-2.5 group">
            <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-stone-900 text-amber-400 flex items-center justify-center shadow-xs group-hover:bg-black transition shrink-0">
              <PenTool className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-serif text-base sm:text-xl font-bold tracking-tight text-stone-900">
                  sendmynotes<span className="text-amber-600">.com</span>
                </span>
                <span className="hidden sm:inline-block text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full bg-stone-100 text-stone-600 border border-stone-200/70 font-sans">
                  Atelier
                </span>
              </div>
            </div>
          </Link>

          {/* Right Header Navigation & Actions */}
          <div className="flex items-center gap-2 sm:gap-3">
            {/* Device-tailored impulse pill */}
            <div className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-stone-100/90 text-stone-700 border border-stone-200/80 text-[11px] font-medium shadow-2xs">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              <span>{deviceWallet.badgeText}</span>
            </div>

            {/* Clean Price Pill */}
            <div className="px-2.5 py-1 rounded-full bg-amber-50/80 border border-amber-200/80 flex items-center gap-1.5 text-xs">
              <span className="font-serif font-bold text-amber-950">
                {isFreeOrder
                  ? "Free"
                  : appliedDiscount
                  ? `$${(appliedDiscount.finalAmountInCents / 100).toFixed(2)}`
                  : "$9.00"}
              </span>
              <span className="text-[10px] text-amber-900/80 font-medium hidden xs:inline">• Postage Paid</span>
            </div>

            {/* Feedback Button */}
            <button
              type="button"
              onClick={() => setIsFeedbackModalOpen(true)}
              className="flex items-center gap-1 px-2.5 py-1.5 text-stone-600 hover:text-stone-900 hover:bg-stone-100 rounded-xl border border-stone-200/80 transition text-xs font-semibold cursor-pointer shrink-0"
              title="Give feedback"
            >
              <MessageSquare className="w-3.5 h-3.5 text-amber-600" />
              <span className="hidden md:inline">Feedback</span>
            </button>

            {/* Auth Button */}
            {user ? (
              <Link
                href="/account"
                className="flex items-center gap-1.5 px-2.5 py-1.5 bg-stone-100 hover:bg-stone-200/70 rounded-xl border border-stone-200 transition text-xs font-semibold text-stone-800"
              >
                <div className="w-5 h-5 rounded-full bg-amber-500 text-white flex items-center justify-center text-[10px] font-bold">
                  {user.email ? user.email[0].toUpperCase() : "U"}
                </div>
                <span className="hidden sm:inline">Account</span>
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => setIsAuthModalOpen(true)}
                className="flex items-center gap-1.5 px-2.5 py-1.5 text-stone-500 hover:text-stone-900 hover:bg-stone-100 rounded-xl transition text-xs font-medium cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5 text-stone-400" />
                <span className="hidden sm:inline">Sign In</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* ACTIVE PROMO / DISCOUNT BANNER */}
      {appliedDiscount && (
        <div className="bg-emerald-700 text-white px-4 py-2 text-xs font-semibold shadow-xs animate-in fade-in duration-200">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-300 shrink-0" />
              <span>
                Promo code <strong className="underline tracking-wider font-mono uppercase">{appliedDiscount.privateOffer ? "Private offer" : appliedDiscount.code}</strong> applied:{" "}
                {appliedDiscount.isFree
                  ? "100% Free Order!"
                  : appliedDiscount.type === "PERCENTAGE"
                  ? `${appliedDiscount.value}% Off at checkout!`
                  : `$${(appliedDiscount.discountAmountInCents / 100).toFixed(2)} Off at checkout!`}
              </span>
            </span>
            <button
              type="button"
              onClick={removeDiscountCode}
              className="text-white/80 hover:text-white underline text-[11px] cursor-pointer shrink-0 ml-2"
            >
              Remove
            </button>
          </div>
        </div>
      )}

      {/* EDITORIAL MICRO-HERO: Immediate Clarity on Value Prop */}
      <section className="max-w-4xl mx-auto px-4 sm:px-6 text-center pt-6 pb-2">
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-stone-100/90 border border-stone-200 text-[10px] uppercase font-bold tracking-widest text-stone-600 mb-3">
          <Sparkles className="w-3 h-3 text-amber-500" />
          <span>SendMyNotes</span>
        </div>

        <h1 className="font-serif text-2xl sm:text-3xl md:text-4xl font-bold tracking-tight text-stone-900 mb-2 leading-tight">
          The thoughtful gesture you meant to make today, ready to send.
        </h1>

        <p className="text-xs sm:text-sm text-stone-600 max-w-xl mx-auto leading-relaxed mb-4">
          Send a real handwritten card right now—without buying stationery, finding a pen, or looking for a mailbox. We write your note in real pen ink on quality cardstock, stamp it, and mail it via USPS for a flat <strong>$9.00</strong> including mailing. {deviceWallet.heroCallout}
        </p>

        {/* 3-Step Horizon Micro-Bar */}
        <div className="inline-flex items-center justify-center gap-2 sm:gap-4 text-[11px] text-stone-500 bg-white/70 backdrop-blur-xs py-1.5 px-4 rounded-full border border-stone-200/60 shadow-xs flex-wrap">
          <span className="font-medium text-stone-800 flex items-center gap-1">
            <span className="w-4 h-4 rounded-full bg-amber-500 text-white text-[9px] font-bold flex items-center justify-center">1</span>
            Pick or Paint Design
          </span>
          <span className="text-stone-300">→</span>
          <span className="font-medium text-stone-800 flex items-center gap-1">
            <span className="w-4 h-4 rounded-full bg-amber-500 text-white text-[9px] font-bold flex items-center justify-center">2</span>
            Type Note &amp; Pick Ink Style
          </span>
          <span className="text-stone-300">→</span>
          <span className="font-medium text-stone-800 flex items-center gap-1">
            <span className="w-4 h-4 rounded-full bg-amber-500 text-white text-[9px] font-bold flex items-center justify-center">3</span>
            {deviceWallet.type === "apple"
              ? "Mailed in 1-Tap with Apple Pay"
              : deviceWallet.type === "google"
              ? "Mailed in 1-Tap with Google Pay"
              : "Mailed via USPS ($9.00 Flat)"}
          </span>
        </div>
      </section>

      {/* PREFILLED VIA ASSISTANT BANNER */}
      {isPrefilledFromUrl && (
        <div className="max-w-2xl mx-auto px-4 pt-2 mb-2">
          <div className="p-3 rounded-xl bg-amber-50/90 border border-amber-200/80 text-amber-950 flex items-center justify-between shadow-xs">
            <div className="flex items-center gap-2.5">
              <Sparkles className="w-4 h-4 text-amber-700 shrink-0" />
              <p className="text-xs sm:text-sm font-medium">
                Card details pre-loaded via assistant link. Feel free to review or customize below!
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsPrefilledFromUrl(false)}
              className="text-stone-400 hover:text-stone-700 p-1 cursor-pointer"
              aria-label="Dismiss banner"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* STEP PROGRESS BAR */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4">
        <div className="grid grid-cols-4 gap-2 bg-stone-100/80 p-1.5 rounded-2xl border border-stone-200/60 max-w-2xl mx-auto mb-6 shadow-inner">
          {[
            { step: 1, label: "1. Cover Art", icon: Sparkles },
            { step: 2, label: "2. Inside Note", icon: PenTool },
            { step: 3, label: "3. Address", icon: Mail },
            { step: 4, label: deviceWallet.stepLabel, icon: CreditCard },
          ].map((item) => {
            const Icon = item.icon;
            const isActive = currentStep === item.step;
            const isCompleted = currentStep > item.step;
            return (
              <button
                key={item.step}
                type="button"
                onClick={() => {
                  if (item.step < currentStep || (item.step === 4 && currentStep === 3)) {
                    if (item.step === 4) {
                      proceedToCheckout();
                    } else {
                      navigateToStep(item.step);
                    }
                  }
                }}
                className={`flex items-center justify-center gap-1.5 py-2 px-2 rounded-xl text-xs font-semibold transition-all ${
                  isActive
                    ? "bg-white text-stone-900 shadow-sm border border-stone-200"
                    : isCompleted
                    ? "text-stone-700 hover:text-stone-900"
                    : "text-stone-400 cursor-default"
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${isActive ? "text-amber-600" : isCompleted ? "text-emerald-600" : ""}`} />
                <span className="hidden sm:inline">{item.label}</span>
                <span className="sm:hidden">{item.step}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* MAIN TWO-COLUMN WORKSPACE */}
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* LEFT COLUMN: LIVE INTERACTIVE CARD PREVIEW (Sticky) */}
          <div className="lg:col-span-5 lg:sticky lg:top-24 order-2 lg:order-1">
            <div className="bg-white/80 backdrop-blur-sm p-6 rounded-3xl border border-stone-200/80 shadow-md">
              <div className="flex items-center justify-between mb-4">
                <span className="text-xs font-bold uppercase tracking-wider text-stone-500 flex items-center gap-1.5">
                  <Printer className="w-3.5 h-3.5 text-stone-400" />
                  Live Card Preview
                </span>
              </div>

              <CardPreview
                coverUrl={coverUrl}
                printedGreeting={printedGreeting}
                handwrittenNote={handwrittenNote}
                fontStyleId={fontStyleId}
                occasion={occasion}
                currentStep={currentStep}
                onNextStep={() => {
                  if (currentStep < 3) {
                    navigateToStep(currentStep + 1);
                  } else if (currentStep === 3) {
                    proceedToCheckout();
                  }
                }}
                onPreviousStep={() => {
                  if (currentStep > 1) {
                    navigateToStep(currentStep - 1);
                  }
                }}
              />

              <div className="mt-6 pt-5 border-t border-stone-100 grid grid-cols-3 gap-2 text-center text-[11px] text-stone-500">
                <div className="p-2 bg-stone-50/80 rounded-lg border border-stone-200/50">
                  <span className="block font-bold text-stone-800">4.25&quot; × 5.5&quot;</span>
                  <span className="text-[10px] text-stone-500">Cardstock</span>
                </div>
                <div className="p-2 bg-stone-50/80 rounded-lg border border-stone-200/50">
                  <span className="block font-bold text-indigo-900">Real Pen Ink</span>
                  <span className="text-[10px] text-stone-500">Real Pen &amp; Ink</span>
                </div>
                <div className="p-2 bg-stone-50/80 rounded-lg border border-stone-200/50">
                  <span className="block font-bold text-emerald-800">USPS Stamp</span>
                  <span className="text-[10px] text-stone-500">First Class Mail</span>
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT COLUMN: STEP-BY-STEP BUILDER CONTROLS */}
          <div className="lg:col-span-7 order-1 lg:order-2 space-y-6">
            {currentStep === 1 && (
              <CoverStep
                selectedCover={coverUrl}
                onSelectCover={handleSelectPreset}
                occasion={occasion}
                onChangeOccasion={setOccasion}
                customPrompt={customPrompt}
                onChangePrompt={setCustomPrompt}
                onContinue={() => navigateToStep(2)}
                onArtGenerated={(art) => {
                  trackGA4CustomEvent("ai_cover_generated", {
                    occasion,
                    themeTag: art.themeTag || "",
                  });
                  trackMetaCustomizeProduct({
                    customizationType: "AI Cover Art Generated",
                    occasion,
                  });
                  if (art.matchedSentiments && art.matchedSentiments.length > 0) {
                    setThematicSentiments(art.matchedSentiments);
                    setThemeTag(art.themeTag || "");
                    const topMatch = art.matchedSentiments[0];
                    setPrintedGreeting(topMatch.printedGreeting);
                    setHandwrittenNote(topMatch.handwrittenNote);
                  }
                }}
              />
            )}

            {currentStep === 2 && (
              <InsideNoteStep
                printedGreeting={printedGreeting}
                onChangePrintedGreeting={setPrintedGreeting}
                handwrittenNote={handwrittenNote}
                onChangeHandwrittenNote={setHandwrittenNote}
                fontStyleId={fontStyleId}
                onChangeFontStyleId={setFontStyleId}
                occasion={occasion}
                onChangeOccasion={setOccasion}
                thematicSentiments={thematicSentiments}
                themeTag={themeTag}
                coverPrompt={customPrompt}
              />
            )}

            {currentStep === 3 && (
              <AddressStep
                recipient={recipient}
                onChangeRecipient={handleUpdateRecipient}
                returnAddress={returnAddress}
                onChangeReturnAddress={handleUpdateReturn}
                scheduledSendDate={scheduledSendDate}
                onChangeScheduledSendDate={setScheduledSendDate}
                saveRecipientToAddressBook={Boolean(activeAddressBookOptIn)}
                onToggleSaveRecipient={handleToggleSaveRecipient}
                recipientOccasion={recipientOccasion}
                onChangeRecipientOccasion={setRecipientOccasion}
              />
            )}

            {currentStep === 4 && (
              <CheckoutStep
              isUpdatingCheckout={isInitializingCheckout}
              checkoutError={checkoutError}
              onRetryCheckout={() => { void proceedToCheckout(); }}
                orderId={orderId}
                viewToken={viewToken}
                clientSecret={clientSecret}
                publishableKey={publishableKey}
                customerEmail={customerEmail}
                onChangeCustomerEmail={setCustomerEmail}
                onSuccess={handlePaymentSuccess}
                isMock={isMockIntent}
                scheduledSendDate={scheduledSendDate}
                appliedDiscount={appliedDiscount}
                onApplyDiscount={applyDiscountCode}
                onRemoveDiscount={removeDiscountCode}
                isFree={isFreeOrder}
              />
            )}

            {/* INLINE CHECKOUT ERROR BANNER */}
            {checkoutError && (
              <div className="p-4 bg-rose-50 border border-rose-200/90 rounded-2xl flex items-start gap-3 text-rose-900 text-xs shadow-xs animate-in fade-in duration-200">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="font-semibold">{checkoutError}</p>
                  <p className="text-[11px] text-rose-600 mt-1">
                    Our studio team has been automatically notified. You can click &ldquo;Proceed to Payment&rdquo; to retry or review your details.
                  </p>
                </div>
              </div>
            )}

            {/* NAVIGATION BUTTONS */}
            <div className="pt-4 border-t border-stone-200/80 flex items-center justify-between">
              {currentStep > 1 ? (
                <button
                  type="button"
                  onClick={() => navigateToStep(Math.max(1, currentStep - 1))}
                  className="px-4 py-2.5 rounded-xl border border-stone-300 text-stone-700 text-sm font-semibold hover:bg-stone-50 flex items-center gap-1.5 transition"
                >
                  <ArrowLeft className="w-4 h-4" />
                  Previous Step
                </button>
              ) : (
                <div />
              )}

              {currentStep < 3 && (
                <button
                  type="button"
                  onClick={() => navigateToStep(currentStep + 1)}
                  className="px-6 py-2.5 rounded-xl bg-stone-900 hover:bg-black text-white text-sm font-semibold shadow-md flex items-center gap-1.5 transition cursor-pointer"
                >
                  <span>Continue</span>
                  <ChevronRight className="w-4 h-4" />
                </button>
              )}

              {currentStep === 3 && (
                <button
                  type="button"
                  disabled={isInitializingCheckout}
                  onClick={() => proceedToCheckout()}
                  className="px-7 py-3 rounded-xl bg-gradient-to-r from-amber-600 to-amber-500 hover:from-amber-500 hover:to-amber-500 text-white text-sm font-bold shadow-lg shadow-amber-500/25 flex items-center gap-2 transition cursor-pointer disabled:opacity-50"
                >
                  <span>
                    {isFreeOrder
                      ? "Proceed to Confirmation (Free)"
                      : appliedDiscount
                      ? `Proceed to Payment ($${(appliedDiscount.finalAmountInCents / 100).toFixed(2)})`
                      : "Proceed to Payment ($9.00)"}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* MOBILE FLOATING PREVIEW TRIGGER BAR */}
      <div className="lg:hidden fixed bottom-4 inset-x-4 z-30">
        <div className="bg-stone-900/95 backdrop-blur-md text-white p-2.5 pl-3 pr-3.5 rounded-2xl shadow-2xl border border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative w-8 aspect-[5/7] rounded-md overflow-hidden border border-white/20 shrink-0 bg-stone-800">
              <Image
                src={coverUrl}
                alt="Card thumbnail"
                fill
                unoptimized
                className="object-cover"
              />
            </div>
            <div className="min-w-0">
              <span className="block text-[10px] uppercase font-bold tracking-wider text-amber-400 truncate">
                {occasion} Card
              </span>
              <span className="block text-xs font-medium text-stone-200 truncate">
                {currentStep === 1
                  ? "Front Cover Art"
                  : currentStep === 2
                  ? "Inside Note"
                  : currentStep === 3
                  ? "Mailing Address"
                  : "Order Summary"}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsMobilePreviewOpen(true)}
            className="px-3 py-1.5 bg-white/15 hover:bg-white/25 border border-white/20 rounded-xl text-xs font-semibold tracking-wide flex items-center gap-1.5 transition active:scale-95 cursor-pointer shrink-0"
          >
            <Eye className="w-3.5 h-3.5 text-amber-400" />
            <span>Preview Card</span>
          </button>
        </div>
      </div>

      {/* MOBILE CARD PREVIEW MODAL DRAWER */}
      {isMobilePreviewOpen && (
        <div className="lg:hidden fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex flex-col justify-end p-0 sm:p-4 animate-in fade-in duration-200">
          <div className="bg-[#FAF8F5] rounded-t-3xl sm:rounded-3xl border border-stone-200 max-h-[92vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="p-4 border-b border-stone-200 flex items-center justify-between bg-white">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-stone-700 font-serif">
                  Physical Card Preview
                </span>
                <span className="text-[10px] font-semibold bg-amber-100 text-amber-900 px-2 py-0.5 rounded-full">
                  5&quot; × 7&quot;
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsMobilePreviewOpen(false)}
                className="w-8 h-8 rounded-full bg-stone-100 hover:bg-stone-200 text-stone-600 flex items-center justify-center transition cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 sm:p-6 overflow-y-auto flex-1 flex flex-col items-center">
              <CardPreview
                coverUrl={coverUrl}
                printedGreeting={printedGreeting}
                handwrittenNote={handwrittenNote}
                fontStyleId={fontStyleId}
                occasion={occasion}
                currentStep={currentStep}
                onNextStep={() => {
                  setIsMobilePreviewOpen(false);
                  if (currentStep < 3) {
                    navigateToStep(currentStep + 1);
                  } else if (currentStep === 3) {
                    proceedToCheckout();
                  }
                }}
                onPreviousStep={() => {
                  if (currentStep > 1) {
                    navigateToStep(currentStep - 1);
                  }
                }}
              />
            </div>

            <div className="p-3 bg-white border-t border-stone-200">
              <button
                type="button"
                onClick={() => setIsMobilePreviewOpen(false)}
                className="w-full py-2.5 bg-stone-900 hover:bg-black text-white rounded-xl text-xs font-semibold tracking-wide transition cursor-pointer"
              >
                Back to Editing
              </button>
            </div>
          </div>
        </div>
      )}

      {/* FOOTER BADGES */}
      <footer className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-16 pt-8 border-t border-stone-200/60 text-center text-xs text-stone-400 space-y-2">
        <div className="flex items-center justify-center gap-4 text-xs font-medium text-stone-500 pb-1">
          <button
            type="button"
            onClick={() => setIsFeedbackModalOpen(true)}
            className="hover:text-stone-900 transition flex items-center gap-1.5 cursor-pointer"
          >
            <MessageSquare className="w-3.5 h-3.5 text-amber-600" />
            <span>Give App Feedback</span>
          </button>
          <span>•</span>
          <Link href="/terms" className="hover:text-stone-900 transition underline underline-offset-2">
            Terms of Service
          </Link>
          <span>•</span>
          <Link href="/privacy" className="hover:text-stone-900 transition underline underline-offset-2">
            Privacy Policy
          </Link>
          <span>•</span>
          <Link href="/return-policy" className="hover:text-stone-900 transition underline underline-offset-2">
            Return Policy
          </Link>
        </div>
        <p className="flex items-center justify-center gap-2">
          <span>No Account Required</span>
          <span>•</span>
          <span>Real Pen &amp; Ink on Cardstock</span>
          <span>•</span>
          <span>USPS First Class Delivery</span>
        </p>
        <p className="text-[11px] text-stone-400">
          sendmynotes.com &copy; {new Date().getFullYear()} — Meaningful Handwritten Greeting Cards Made Simple
        </p>
      </footer>

      <AuthModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
      />

      <FeedbackModal
        isOpen={isFeedbackModalOpen}
        onClose={() => setIsFeedbackModalOpen(false)}
        currentStep={currentStep}
        initialEmail={user?.email || customerEmail}
      />
    </div>
  );
}
