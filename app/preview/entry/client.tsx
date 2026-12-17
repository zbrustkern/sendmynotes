"use client";
import { clearMultiSendEditorBuffer } from "@/lib/draft/multi-send-editor-buffer";
import { clearSecondCardIntent, startSecondCard } from "@/lib/second-card-restart";
import { checkoutOrderPath } from "../../../lib/order-tracking-links";
import { checkoutDraftKey, clearCheckoutDraftKey, previousCheckoutProof } from "../../../lib/checkout-draft-client";
import { getStoredFollowupLink } from "@/lib/post-purchase/link-client";

import React, { useState, useEffect, useMemo, useCallback, useRef, useLayoutEffect } from "react";
import { useSearchParams } from "next/navigation";
import { CARD_PRESETS, OCCASIONS, CardPreset, matchOccasionToPreset, getTopPresetForOccasion, canonicalOccasion } from "@/lib/card-presets";
import { hasHomeDraft, previousCard } from "@/lib/draft/entry-context";
import { saveDraft, useDraft, AddressDraft } from "@/lib/draft";
import {
  FlowHeader,
  ProgressIndicator,
  ActionBar,
  EntryCardStep,
  FlowStep,
} from "@/components/flow";
import { Step2NoteComposition, HANDWRITING_STYLES } from "@/components/v3/Step2NoteComposition";
import { Step3EnvelopeAddressing, AddressData, MailingOption, isInternationalCountry } from "@/components/v3/Step3EnvelopeAddressing";
import { PersonalCheckoutTestNotice, Step4ReviewAndPayment, AppliedDiscountInfo } from "@/components/v3/Step4ReviewAndPayment";
import { personalNoteError, validUSZip, normalizedMailingAddressKey, composeRecipientMessage, formatTwoLineSignOff, normalizeGreetingText } from "@/lib/multi-send/contracts";
import { findInheritedGreetingNameMismatches } from "@/lib/multi-send/greeting-guard";
import { TransferToWedding, markWeddingTransferAttempt } from "@/components/wedding/TransferToWedding";
import { MultiSendAddressEditor } from "@/components/v3/MultiSendAddressEditor";
import { Step5Confirmation } from "@/components/v3/Step5Confirmation";
import { CustomAiCommissionDrawer } from "@/components/v3/CustomAiCommissionDrawer";
import { evaluateCheckoutInitTransition } from "@/lib/payment-mode";
import { trackEventV2, getSessionId } from "@/lib/telemetry";
import {
  getCustomCoverAssignment,
  recordCustomCoverEvent,
  type CustomCoverAssignment,
  type CustomCoverEntrySource,
} from "@/lib/custom-cover-experiment";
import { bindJourneyToDraft } from "@/lib/journey-identity";
import { emitMilestoneOnce } from "@/lib/telemetry-milestones";
import {
  trackGA4ViewItem,
  trackGA4BeginCheckout,
  trackGA4AddShippingInfo,
  trackGA4AddPaymentInfo,
} from "@/lib/google-ads";
import {
  trackMetaViewContent,
  trackMetaAddToCart,
  trackMetaCustomizeProduct,
  trackMetaInitiateCheckout,
  trackMetaAddPaymentInfo,
} from "@/lib/meta-ads";
import { readSocialAttribution } from "@/lib/stats/social-client";
import { getStoredAttribution } from "@/components/AttributionTracker";
import { useAuth } from "@/context/AuthContext";
import { AlertCircle } from "lucide-react";
import { parseScenarioNote, mapScenarioFontId } from "@/lib/seo-scenarios";
import { extractOfferCodeFromUrlParams } from "@/lib/offer-url";
import { activeSecondCardMode, checkoutActorToken, discoverSecondCardSession, resolveSecondCardPrice, type SecondCardMode, type DiscoveryResult, previewCheckoutPromotion, type CheckoutOfferSource, type CheckoutPriceInput, type CheckoutPromotionPreview } from "@/lib/checkout-promotion-client";
import type { CheckoutPriceComponents } from "@/lib/checkout-promotion";
import { AuthModal } from "@/components/AuthModal";
import { restoreAccountDraft, inferAccountDraftResumeStep } from "@/lib/account/builder-state";
import { useBuilderAccount } from "@/lib/account/use-builder-account";
import { AccountRecipientPicker } from "@/components/account/AccountRecipientPicker";
import { AccountBuilderActions, AccountBuilderTools } from "@/components/account/AccountBuilderTools";
import type { AccountDraftContent } from "@/lib/account/contracts";
import type { UploadSelection } from "@/lib/upload/contracts";

export interface EntryPrototypeClientProps {
  multiSendEnabled?: boolean;
  initialOccasion?: string;
  initialPresetId?: string;
  initialCoverUrl?: string;
  initialPrintedGreeting?: string;
  initialHandwrittenNote?: string;
  initialFontStyleId?: string;
  scenarioSlug?: string;
  scenarioTitle?: string;
  embedded?: boolean;
  initialStep?: FlowStep;
}

export function getStepUrl(targetStep: FlowStep): string {
  if (typeof window === "undefined") return "";
  const url = new URL(window.location.href);
  url.searchParams.set("step", targetStep);
  return url.pathname + url.search + url.hash;
}

export function EntryPrototypeClient({
  multiSendEnabled,
  initialOccasion,
  initialPresetId,
  initialCoverUrl,
  initialPrintedGreeting,
  initialHandwrittenNote,
  initialFontStyleId,
  scenarioSlug,
  scenarioTitle,
  embedded = false,
  initialStep,
}: EntryPrototypeClientProps = {}) {
  const searchParams = useSearchParams();
  const embeddedFlow = useRef<HTMLDivElement>(null);
  const scrollToStep = useCallback((behavior: ScrollBehavior) => {
    if (!embeddedFlow.current) {
      window.scrollTo({ top: 0, behavior });
      return;
    }
    // Let the new step lay out before scrolling past the occasion introduction.
    requestAnimationFrame(() => embeddedFlow.current?.scrollIntoView({ block: "start", behavior }));
  }, []);
  const [isMultiSendFeatureEnabled, setIsMultiSendFeatureEnabled] = useState(multiSendEnabled === true);
  useEffect(() => {
    if (typeof multiSendEnabled === "boolean") { setIsMultiSendFeatureEnabled(multiSendEnabled); return; }
    let active = true;
    void fetch("/api/feature-flags", { cache: "no-store" }).then((response) => response.ok ? response.json() : null)
      .then((data) => { if (active) setIsMultiSendFeatureEnabled(data?.flags?.multiSendEnabled === true); })
      .catch(() => { if (active) setIsMultiSendFeatureEnabled(false); });
    return () => { active = false; };
  }, [multiSendEnabled]);
  const { user, loading: authLoading, sendVerificationEmail, reloadUserAndRefreshToken } = useAuth();

  const occasionParam = initialOccasion || searchParams?.get("occasion") || undefined;
  const presetParam = initialPresetId || searchParams?.get("preset") || undefined;

  // Parse pre-seeded etiquette scenario note if provided
  const parsedScenario = useMemo(() => {
    if (initialHandwrittenNote) {
      // Starter closings have no signature. Leave the optional sign-off to the sender.
      return { ...parseScenarioNote(initialHandwrittenNote), signOff: "" };
    }
    return null;
  }, [initialHandwrittenNote]);

  // Map legacy numerical font IDs to Handwrytten SVG handwriting styles
  const mappedInitialFont = useMemo(() => {
    return mapScenarioFontId(initialFontStyleId);
  }, [initialFontStyleId]);

  // Contextual deep link auto-selection detection: only for specific scenario routes or curated occasion/card deep links.
  // Generic ad traffic, sitelinks, and generic auto_select=1 do NOT auto-select a card or skip to note.
  const isAutoSelectMode = useMemo(() => {
    return Boolean(
      scenarioSlug ||
      initialHandwrittenNote ||
      (occasionParam && initialCoverUrl)
    );
  }, [scenarioSlug, initialHandwrittenNote, occasionParam, initialCoverUrl]);

  // Resolve contextual preselection if specified
  const initialPreset = useMemo(() => {
    if (presetParam) {
      const found = CARD_PRESETS.find((p) => p.id.toLowerCase() === presetParam.toLowerCase());
      if (found) return found;
    }
    if (occasionParam) {
      const found = matchOccasionToPreset(occasionParam);
      if (found) return found;
    }
    return undefined;
  }, [presetParam, occasionParam]);

  const targetOccasionSlug = useMemo(() => {
    if (occasionParam) return canonicalOccasion(occasionParam);
    if (initialOccasion) return canonicalOccasion(initialOccasion);
    if (scenarioSlug) return canonicalOccasion(scenarioSlug);
    if (isAutoSelectMode && initialPreset?.occasion) return canonicalOccasion(initialPreset.occasion);
    return "general";
  }, [occasionParam, initialOccasion, scenarioSlug, isAutoSelectMode, initialPreset?.occasion]);

  const resolvedInitialPresetId = isAutoSelectMode
    ? (scenarioSlug || initialPreset?.id || CARD_PRESETS[0].id)
    : undefined;
  const resolvedInitialPresetTitle = isAutoSelectMode
    ? (CARD_PRESETS.find(p => p.imageUrl === initialCoverUrl)?.title || initialPreset?.title || (occasionParam ? `${occasionParam} Card` : CARD_PRESETS[0].title))
    : undefined;
  const resolvedInitialPresetUrl = isAutoSelectMode
    ? (initialCoverUrl || initialPreset?.imageUrl || CARD_PRESETS[0].imageUrl)
    : undefined;

  const { draft, dispatch, clearDraft, isLoaded, wasRestored, hasStoredDraft, saveLocation, entryContext: entryKey } = useDraft({
    occasionScope: targetOccasionSlug !== "general" && targetOccasionSlug.length <= 120 ? targetOccasionSlug : undefined,
    experienceVersion: "candidate_v1",
    initialPresetId: resolvedInitialPresetId,
    initialPresetTitle: resolvedInitialPresetTitle,
    initialPresetUrl: resolvedInitialPresetUrl,
    initialOccasion: isAutoSelectMode ? (occasionParam || initialPreset?.occasion) : undefined,
    initialHandwrittenNote: parsedScenario?.bodyNote,
    initialSalutation: parsedScenario?.salutation,
    initialSignOff: parsedScenario?.signOff,
    initialFontStyleId: mappedInitialFont,
  });

  // Current active step (curated deep links default directly to 'note' studio; generic entries start on 'card' selector)
  const effectiveInitialStep: FlowStep = initialStep || (isAutoSelectMode ? "note" : "card");

  const [step, setStep] = useState<FlowStep>(effectiveInitialStep);
  const initialDraftStepApplied = useRef(false);
  const [uploadHandoffError, setUploadHandoffError] = useState("");
  const [uploadHandoffLoading, setUploadHandoffLoading] = useState(false);
  const [uploadPreviewUrl, setUploadPreviewUrl] = useState("");
  const [verifiedUploadDesignId, setVerifiedUploadDesignId] = useState("");
  const [verifiedUploadOwnerUid, setVerifiedUploadOwnerUid] = useState("");
  const restoredUploadOwnerUidRef = useRef("");
  const restoredUploadStepRef = useRef<FlowStep | null>(null);
  const legacyDraftHydratedRef = useRef(false);
  const lastResolvedUploadUidRef = useRef<string | null | undefined>(undefined);
  const failedPrivateRecoveryKeyRef = useRef<string | null>(null);
  const privateRequestEpochRef = useRef(0);
  const checkoutIdentityRef = useRef(user?.uid || '');
  if (checkoutIdentityRef.current !== (user?.uid || '')) {
    privateRequestEpochRef.current += 1;
    checkoutIdentityRef.current = user?.uid || '';
  }
  const cancelledUploadHandoffRef = useRef("");
  const [isOrderConfirmed, setIsOrderConfirmed] = useState(false);
  const [paymentInFlight, setPaymentInFlight] = useState(false);

  useEffect(() => {
    if (!isLoaded || authLoading) return;
    const nextUid = user?.uid ?? null;
    if (lastResolvedUploadUidRef.current === undefined) {
      lastResolvedUploadUidRef.current = nextUid;
      return;
    }
    if (lastResolvedUploadUidRef.current === nextUid) return;
    const previousUid = lastResolvedUploadUidRef.current;
    lastResolvedUploadUidRef.current = nextUid;
    failedPrivateRecoveryKeyRef.current = null;
    if (isOrderConfirmed || draft.completed) return;
    // A displayed payment form belongs to the actor that opened its intent.
    setClientSecret(null);
    setOrderId("");
    setViewToken(null);
    setIsFreeOrder(false);
    setAppliedDiscount(null);
    setCheckoutPrice(null);
    setCheckoutInitError(null);
    // A guest may sign in while a payment holds their offer. Keep the private
    // replacement proof for the server to validate against the signed-in actor.
    if (previousUid) {
      try {
        sessionStorage.removeItem("smn_checkout_order_id");
        sessionStorage.removeItem("smn_checkout_view_token");
      } catch { /* The previous account's payment UI was cleared above. */ }
    }
    const hasPrivateCover = Boolean(draft.uploadSelection || draft.privateUploadRecovery || draft.coverChoiceRequired || searchParams?.get("uploadDesign"));
    if (hasPrivateCover) {
      privateRequestEpochRef.current += 1;
      setUploadPreviewUrl("");
      setVerifiedUploadDesignId("");
      setVerifiedUploadOwnerUid("");
      setUploadHandoffLoading(false);
      if (["note", "address", "pay"].includes(step)) restoredUploadStepRef.current = step;
      dispatch({ type: "UPLOAD_IDENTITY_CHANGED", payload: nextUid });
      setStep("card");
      dispatch({ type: "SET_STEP", payload: "card" });
      // Checkout state belongs to the previous private-cover identity. Keep the
      // sender's note and addresses, but discard any payment UI/order binding.
      setOrderId("");
      setViewToken(null);
      setClientSecret(null);
      setIsFreeOrder(false);
      setIsOrderConfirmed(false);
      setPaymentInFlight(false);
      setIsInitializingCheckout(false);
      setCheckoutInitError(null);
      setUploadHandoffError("This private card front is hidden after an account change. Sign in to the account that saved it, or choose a catalog front; your note and addresses are still here.");
    }
    if (previousUid) {
      const nextUrl = new URL(window.location.href);
      cancelledUploadHandoffRef.current = nextUrl.searchParams.get("uploadDesign") || "";
      nextUrl.searchParams.delete("uploadDesign");
      window.history.replaceState(window.history.state, "", `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`);
    }
  }, [isLoaded, authLoading, user?.uid, step, dispatch]);

  // Private recovery references are inert until the matching UID is authenticated.
  // Then both the accepted design and its private preview bytes are re-fetched.
  useEffect(() => {
    const recovery = draft.privateUploadRecovery;
    if (!isLoaded || authLoading || !draft.coverChoiceRequired || !recovery) return;
    const recoveryKey = `${recovery.ownerUid}:${recovery.selection.designId}:${recovery.selection.masterSha256}`;
    if (failedPrivateRecoveryKeyRef.current === recoveryKey) return;
    if (!user || !recovery.ownerUid || recovery.ownerUid !== user.uid) {
      setUploadHandoffLoading(false);
      setStep("card");
      setUploadHandoffError("Sign in to the account that saved this private card front, or choose a catalog front. Your note and addresses are still here.");
      return;
    }
    if (!restoredUploadStepRef.current && ["note", "address", "pay"].includes(draft.currentStep || "")) {
      restoredUploadStepRef.current = draft.currentStep as FlowStep;
    }
    let active = true;
    const requestEpoch = privateRequestEpochRef.current;
    setUploadHandoffLoading(true);
    setUploadHandoffError("Checking your private card front…");
    void user.getIdToken().then(token => fetch(`/api/upload/designs/${encodeURIComponent(recovery.selection.designId)}`, {
      headers: { Authorization: `Bearer ${token}` }, cache: "no-store",
    })).then(async response => {
      const data = await response.json().catch(() => ({}));
      const selection = data.selection as UploadSelection | undefined;
      if (!response.ok || !selection || selection.designId !== recovery.selection.designId ||
          selection.revision !== recovery.selection.revision || selection.masterSha256 !== recovery.selection.masterSha256 ||
          selection.accepted !== true) throw new Error("This private card front could not be revalidated. Choose a catalog front or try signing in again.");
      if (!active || requestEpoch !== privateRequestEpochRef.current) return;
      dispatch({ type: "RESTORE_PRIVATE_UPLOAD", payload: { ownerUid: user.uid, selection } });
      setUploadHandoffError("");
    }).catch(error => {
      if (!active || requestEpoch !== privateRequestEpochRef.current) return;
      setStep("card");
      setUploadHandoffError(error instanceof Error ? error.message : "This private card front could not be revalidated. Choose a catalog front or try signing in again.");
    }).finally(() => { if (active) setUploadHandoffLoading(false); });
    return () => { active = false; };
  }, [isLoaded, authLoading, user, draft.privateUploadRecovery?.ownerUid, draft.privateUploadRecovery?.selection.designId, draft.privateUploadRecovery?.selection.masterSha256, draft.coverChoiceRequired, dispatch]);

  // Revalidate upload-derived designs on URL handoff, refresh, and account changes.
  useEffect(() => {
    if (!isLoaded) return;
    if (authLoading) return;
    const queryDesignId = searchParams?.get("uploadDesign") || "";
    const queryHandoff = Boolean(queryDesignId && queryDesignId !== cancelledUploadHandoffRef.current);
    const requestedId = (queryHandoff ? queryDesignId : "") || draft.uploadSelection?.designId;
    if (!requestedId) { setVerifiedUploadDesignId(""); setVerifiedUploadOwnerUid(""); return; }
    setVerifiedUploadDesignId(""); setVerifiedUploadOwnerUid("");
    if (!user) { setUploadHandoffError("Sign in to reopen this private card front."); setStep("card"); return; }
    if (draft.uploadSelection?.designId) setStep("card");
    let active = true;
    const requestEpoch = privateRequestEpochRef.current;
    setUploadHandoffLoading(true); setUploadHandoffError("");
    void user.getIdToken().then(token => fetch(`/api/upload/designs/${encodeURIComponent(requestedId)}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" })).then(async response => {
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.selection || data.selection.designId !== requestedId) throw new Error(data.error || "This private card front is no longer available. Choose another design to continue.");
      if (!active || requestEpoch !== privateRequestEpochRef.current) return;
      const selection = data.selection as UploadSelection;
      if (draft.uploadSelection?.designId !== selection.designId || draft.uploadSelection.masterSha256 !== selection.masterSha256 || draft.uploadOwnerUid !== user.uid) {
        dispatch({ type: "RESTORE_PRIVATE_UPLOAD", payload: { ownerUid: user.uid, selection, replaceRecovery: queryHandoff } });
      }
      setVerifiedUploadDesignId(selection.designId); setVerifiedUploadOwnerUid(user.uid);
      if (queryHandoff) {
        if (draft.uploadSelection?.masterSha256 !== selection.masterSha256) resetAccountCheckout();
        setStep("note");
        dispatch({ type: "SET_STEP", payload: "note" });
        const nextUrl = new URL(window.location.href); nextUrl.searchParams.delete("uploadDesign"); nextUrl.searchParams.delete("uploadEdit");
        window.history.replaceState(window.history.state, "", `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`);
      } else {
        const restoredStep = restoredUploadStepRef.current ? null :
          (["note", "address", "pay"].includes(draft.currentStep || "") ? draft.currentStep as FlowStep : null);
        if (restoredStep) {
          setStep(restoredStep);
          dispatch({ type: "SET_STEP", payload: restoredStep });
        }
      }
    }).catch(error => {
      if (!active || requestEpoch !== privateRequestEpochRef.current) return;
      setVerifiedUploadDesignId(""); setVerifiedUploadOwnerUid("");
      if (draft.uploadSelection && draft.uploadOwnerUid) {
        dispatch({ type: "SET_PRIVATE_UPLOAD_RECOVERY", payload: { ownerUid: draft.uploadOwnerUid, selection: draft.uploadSelection } });
      } else if (draft.uploadSelection) {
        dispatch({ type: "SET_PRIVATE_UPLOAD_RECOVERY", payload: { ownerUid: "", selection: draft.uploadSelection } });
      }
      setUploadHandoffError(error instanceof Error ? error.message : "Could not verify the private card front.");
      setStep("card");
    }).finally(() => { if (active) setUploadHandoffLoading(false); });
    return () => { active = false; };
  // Re-run when Firebase changes accounts so one account cannot reuse another's saved design.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoaded, authLoading, user, searchParams?.get("uploadDesign"), draft.uploadSelection?.designId]);

  useEffect(() => {
    const id = draft.uploadSelection?.designId;
    if (!id || !user) { setUploadPreviewUrl(""); return; }
    setUploadPreviewUrl("");
    let active = true; let localUrl = "";
    const requestEpoch = privateRequestEpochRef.current;
    void user.getIdToken().then(token => fetch(`/api/upload/previews/design/${encodeURIComponent(id)}`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" })).then(async response => {
      if (!response.ok) throw new Error("Private preview is no longer available.");
      const next = URL.createObjectURL(await response.blob());
      if (!active || requestEpoch !== privateRequestEpochRef.current) { URL.revokeObjectURL(next); return; }
      localUrl = next; setUploadPreviewUrl(next);
      // A retry may have been blocked while this private tuple was being
      // revalidated. The verified preview makes that transient error stale.
      setCheckoutInitError(null);
      const desiredStep = restoredUploadStepRef.current;
      if (desiredStep) {
        setStep(desiredStep);
        dispatch({ type: "SET_STEP", payload: desiredStep });
        restoredUploadStepRef.current = null;
      }
    }).catch(() => {
      if (!active || requestEpoch !== privateRequestEpochRef.current) return;
      failedPrivateRecoveryKeyRef.current = `${draft.uploadOwnerUid || ""}:${id}:${draft.uploadSelection?.masterSha256 || ""}`;
      const recovery = draft.uploadSelection && draft.uploadOwnerUid
        ? { ownerUid: draft.uploadOwnerUid, selection: draft.uploadSelection }
        : null;
      dispatch({ type: "SET_PRIVATE_UPLOAD_RECOVERY", payload: recovery });
      setVerifiedUploadDesignId(""); setVerifiedUploadOwnerUid("");
      setUploadHandoffError("Your private card preview could not be reopened. Sign in again or choose a catalog front; your note and addresses are still here.");
      setStep("card");
    });
    return () => { active = false; if (localUrl) URL.revokeObjectURL(localUrl); };
  }, [draft.uploadSelection?.designId, draft.uploadSelection?.masterSha256, draft.uploadOwnerUid, user, dispatch]);

  // Address deferral bypass & mobile keyboard/validation states
  const [isAddressDeferred, setIsAddressDeferred] = useState(false);
  const [addressValidationError, setAddressValidationError] = useState<string | null>(null);
  const [restoredToast, setRestoredToast] = useState(false);
  const [recoveryStatus, setRecoveryStatus] = useState("");
  const recoveryStarted = useRef(false);
  const restoredToastShown = useRef(false);
  const [hasCustomUserEdits, setHasCustomUserEdits] = useState(false);


  const [homeDraftAvailable, setHomeDraftAvailable] = useState(false);
  useEffect(() => {
    if (!entryKey.startsWith("occasion:")) return;
    try { setHomeDraftAvailable(hasHomeDraft(sessionStorage) || hasHomeDraft(localStorage)); }
    catch { /* Private browsing may have disabled storage. */ }
  }, [entryKey]);
  const [canReopen, setCanReopen] = useState(false);
  useEffect(() => {
    try { setCanReopen(Boolean(previousCard(sessionStorage, entryKey).read())); }
    catch { setCanReopen(false); }
  }, [entryKey]);

  // Mark draft as containing real user edits (persisted to localStorage)
  const markUserCustomEdit = useCallback(() => {
    setHasCustomUserEdits(true);
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("hasCustomUserEdits", "true");
        localStorage.setItem(`hasCustomUserEdits_${targetOccasionSlug}`, "true");
      } catch {
        // ignore
      }
    }
  }, [targetOccasionSlug]);

  // Custom AI drawer state
  const [customArtEntry, setCustomArtEntry] = useState<{
    source: CustomCoverEntrySource;
    occasion: string;
  } | null>(null);
  const customArtOpener = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    if (customArtEntry || !customArtOpener.current) return;
    if (customArtOpener.current.isConnected) customArtOpener.current.focus({ preventScroll: true });
    customArtOpener.current = null;
  }, [customArtEntry]);
  const [coverAssignment, setCoverAssignment] = useState<CustomCoverAssignment | null>(null);
  const generatedHere = useRef<{ imageUrl: string; source: CustomCoverEntrySource } | null>(null);

  // Card greeting and sign-off
  const [salutation, setSalutation] = useState(parsedScenario?.salutation || "");
  const [signOff, setSignOff] = useState(parsedScenario?.signOff || "");

  // Address editing state (bridged with draft)
  const [recipient, setRecipient] = useState<AddressData>({
    fullName: "",
    street1: "",
    street2: "",
    city: "",
    state: "",
    zip: "",
  });
  const [domesticRecipient, setDomesticRecipient] = useState<AddressData>({ fullName: "", street1: "", street2: "", city: "", state: "", zip: "" });
  const [internationalRecipient, setInternationalRecipient] = useState<AddressData | null>(null);
  const [reviewEditGreetingId, setReviewEditGreetingId] = useState<string | null>(null);
  const [openNewBatchRecipient, setOpenNewBatchRecipient] = useState(false);
  const [multiSendPreviewId, setMultiSendPreviewId] = useState<string | null>(null);
  const [multiSendPreviewGreeting, setMultiSendPreviewGreeting] = useState<string | null>(null);
  const [multiSendPreviewUnsaved, setMultiSendPreviewUnsaved] = useState(false);
  const [editBatchAddressId, setEditBatchAddressId] = useState<string | null>(null);
  const [showDeferredBatchPrompt, setShowDeferredBatchPrompt] = useState(false);
  const multiSendUnsavedRef = useRef(false);
  const multiSendEditorFocusRef = useRef<(() => void) | null>(null);
  const [mailingOptions, setMailingOptions] = useState<{ destinations: MailingOption[]; enabled: boolean; previewAvailable?: boolean } | null>(null);
  const isInternational = isInternationalCountry(recipient.country);

  const addAnotherRecipient = (confirmedDeferred = false) => {
    if (!isMultiSendFeatureEnabled || isInternational) return;
    const wasDeferred = isAddressDeferred;
    if (isAddressDeferred && !confirmedDeferred) { setShowDeferredBatchPrompt(true); return; }
    setShowDeferredBatchPrompt(false);
    if (isAddressDeferred) { setIsAddressDeferred(false); dispatch({ type: "SET_ADDRESS_DEFERRED", payload: false }); }
    const current = draft.multiSend;
    if (current) return;
    const makeId = () => crypto.randomUUID();
    // When a pair collapsed, the survivor's custom line was displayed in the
    // single-card editor. Restore that line as personal when expanding again.
    const firstAddress = toAddressDraft(recipient);
    const prior = draft.multiSendUndo?.recipients.find(r =>
      r.address.name === firstAddress.name && r.address.addressLine1 === firstAddress.addressLine1 &&
      (r.address.addressLine2 || "") === firstAddress.addressLine2 && r.address.zip === firstAddress.zip &&
      r.address.city === firstAddress.city && r.address.state === firstAddress.state &&
      (r.address.country || "US") === firstAddress.country);
    const personal = prior?.greeting.mode === "custom" && prior.greeting.text === salutation ? prior.greeting : null;
    const sharedGreeting = personal ? draft.multiSendUndo?.note.salutation || "" : salutation;
    if (personal) {
      setSalutation(sharedGreeting);
      dispatch({type:"UPDATE_NOTE", payload:{salutation:sharedGreeting}});
    }
    const firstRecipientId = prior?.id || makeId();
    dispatch({ type: "SET_MULTI_SEND", payload: {
      version: 1,
      checkoutId: makeId(),
      originWasDeferred: wasDeferred,
      note: { ...draft.note, salutation:sharedGreeting, signOff },
      recipients: [
        { id: firstRecipientId, address: firstAddress, greeting: personal || { mode: "inherit" } },
      ],
    } });
    trackJourneyEvent("multi_send_started", { recipientCount: 1, fromDeferred: wasDeferred });
    if (wasDeferred) setEditBatchAddressId(firstRecipientId);
    else setOpenNewBatchRecipient(true);
  };
  const updateMultiSend = (value: NonNullable<typeof draft.multiSend>) => {
    const first = value.recipients[0];
    if (first) { setRecipient(toAddressData(first.address)); dispatch({ type: "UPDATE_RECIPIENT", payload: first.address }); }
    dispatch({ type: "SET_MULTI_SEND", payload: value });
    setAddressValidationError(null);
    setCheckoutInitError(null);
    addressRevision.current += 1;
  };
  const undoMultiSend = () => {
    clearMultiSendEditorBuffer();
    multiSendUnsavedRef.current = false;
    multiSendEditorFocusRef.current = null;
    setMultiSendPreviewUnsaved(false);
    setMultiSendPreviewGreeting(null);
    setAddressValidationError(null);
    setCheckoutInitError(null);
    const batch = draft.multiSend;
    const survivor = batch?.recipients[0];
    dispatch({ type: "SET_MULTI_SEND", payload: null });
    trackJourneyEvent("multi_send_reverted", { previousRecipientCount: batch?.recipients.length || 1 });
    if (survivor) {
      setRecipient(toAddressData(survivor.address));
      dispatch({ type: "UPDATE_RECIPIENT", payload: survivor.address });
      const greeting = survivor.greeting.mode === "custom" ? survivor.greeting.text : batch!.note.salutation || "";
      setSalutation(greeting);
      dispatch({ type: "UPDATE_NOTE", payload: { salutation: greeting } });
    }
  };
  const undoRecipientRemoval = () => {
    const snapshot = draft.multiSendUndo;
    const first = snapshot?.recipients[0];
    if (!snapshot || !first) return;
    dispatch({ type: "RESTORE_MULTI_SEND_UNDO" });
    setRecipient(toAddressData(first.address));
    dispatch({ type: "UPDATE_RECIPIENT", payload: first.address });
    setSalutation(snapshot.note.salutation || "");
  };
  const removeMultiRecipient = (id: string) => {
    const batch = draft.multiSend;
    if (!batch) return;
    setAddressValidationError(null);
    setCheckoutInitError(null);
    const remaining = batch.recipients.filter((r) => r.id !== id).map(r => ({
      ...r, householdAcknowledgedWith: r.householdAcknowledgedWith?.filter(ack => ack.id !== id),
    }));
    if (remaining.length < 2) {
      const survivor = remaining[0];
      dispatch({ type: "SET_MULTI_SEND", payload: null });
      if (survivor) {
        setRecipient(toAddressData(survivor.address));
        dispatch({ type: "UPDATE_RECIPIENT", payload: survivor.address });
        const greeting = survivor.greeting.mode === "custom" ? survivor.greeting.text : batch.note.salutation || "";
        setSalutation(greeting); dispatch({ type: "UPDATE_NOTE", payload: { salutation: greeting } });
      }
      return;
    }
    dispatch({ type: "SET_MULTI_SEND_UNDO", payload: batch });
    updateMultiSend({ ...batch, recipients: remaining });
  };

  const [sender, setSender] = useState<AddressData>({
    fullName: "",
    street1: "",
    city: "",
    state: "",
    zip: "",
  });

  const [userCustomizedNote, setUserCustomizedNote] = useState(false);

  // Payment & checkout state
  const [customerEmail, setCustomerEmail] = useState("");
  const telemetryDraftIdRef = useRef<string | null>(null);
  const emittedMilestonesRef = useRef<Set<string>>(new Set());
  const initialTelemetryEmittedRef = useRef(false);
  const getTelemetryDraftId = () => {
    if (!telemetryDraftIdRef.current) {
      let storedId: string | null = null;
      try {
        const saved = localStorage.getItem(`smn_active_draft_v2_${targetOccasionSlug}`);
        const parsed = saved ? JSON.parse(saved) : null;
        if (typeof parsed?.draftId === "string" && parsed.draftId !== `draft_${targetOccasionSlug}`) storedId = parsed.draftId;
      } catch { /* use a fresh opaque identifier */ }
      telemetryDraftIdRef.current = storedId || `draft_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    }
    return telemetryDraftIdRef.current;
  };
  const emitJourneyMilestone = (eventName: string, properties: Record<string, unknown>, options: { dedupeKey?: string; scopeSuffix?: string; orderId?: string; paymentAttemptId?: string } = {}) => {
    const draftId = getTelemetryDraftId();
    const scope = `${getSessionId()}:${draftId}:${options.scopeSuffix || "journey"}`;
    emitMilestoneOnce(emittedMilestonesRef.current, trackEventV2, eventName, properties, {
      scope, dedupeKey: options.dedupeKey, draftId, orderId: options.orderId, paymentAttemptId: options.paymentAttemptId,
    });
  };
  const trackJourneyEvent = (eventName: string, properties: Record<string, unknown>, options: { orderId?: string; paymentAttemptId?: string } = {}) =>
    trackEventV2(eventName, properties, { draftId: getTelemetryDraftId(), ...options });
  const customerEmailEdited = React.useRef(false);
  const [orderId, setOrderId] = useState("");
  const [viewToken, setViewToken] = useState<string | null>(null);
  const [fulfillmentStatus, setFulfillmentStatus] = useState<string | null>(null);
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const [publishableKey, setPublishableKey] = useState<string | null>(null);
  const [checkoutReviewMode, setCheckoutReviewMode] = useState<{
    paymentMode?: import("@/lib/payment-mode").PaymentMode | null;
    stagingReviewOnly?: boolean;
  }>({});
  const [isMockCheckout, setIsMockCheckout] = useState(false);
  const [isFreeOrder, setIsFreeOrder] = useState(false);
  const [amountInCents, setAmountInCents] = useState(900);
  const [appliedDiscount, setAppliedDiscount] = useState<AppliedDiscountInfo | null>(null);
  const [checkoutInitError, setCheckoutInitError] = useState<string | null>(null);
  const [isInitializingCheckout, setIsInitializingCheckout] = useState(false);
  const checkoutRequestInFlight = React.useRef(false);
  const discountRequestInFlight = React.useRef(false);
  const addressRevision = React.useRef(0);
  const [checkoutPrice, setCheckoutPrice] = useState<CheckoutPriceComponents | null>(null);
  const [offerNotice, setOfferNotice] = useState<CheckoutPromotionPreview | null>(null);
  const [offerAuthOpen, setOfferAuthOpen] = useState(false);
  const [verificationMessage, setVerificationMessage] = useState("");
  const pendingOffer: CheckoutOfferSource | undefined = draft.offerReference ? { reference: draft.offerReference } : draft.discountCode ? { code: draft.discountCode } : undefined;
  const currentDisplayTotalCents = checkoutPrice?.totalCents ?? amountInCents;
  const [discoveryAttempt, setDiscoveryAttempt] = useState(0);
  const [discovery, setDiscovery] = useState<{ key: string; result: DiscoveryResult } | null>(null);
  const regularPrice = draft.secondCardPreference === "regular" || draft.secondCardPreference === "ordinary";
  const discoveryKey = JSON.stringify([draft.createdAt, user?.uid, user?.emailVerified, discoveryAttempt, regularPrice]);
  const discoveryScope = useRef(discoveryKey);
  discoveryScope.current = discoveryKey;

  useEffect(() => {
    if (!isLoaded || authLoading || draft.completed || regularPrice) return;
    const controller = new AbortController();
    let active = true;
    const finish = (result: DiscoveryResult) => {
      if (active && discoveryScope.current === discoveryKey) setDiscovery({ key: discoveryKey, result });
      active = false;
    };
    const timer = window.setTimeout(() => { controller.abort(); finish("unavailable"); }, 5000);
    void discoverSecondCardSession(user, controller.signal)
      .then(finish, () => finish("unavailable"))
      .finally(() => window.clearTimeout(timer));
    return () => { active = false; controller.abort(); window.clearTimeout(timer); };
  }, [isLoaded, authLoading, draft.completed, regularPrice, discoveryKey, user]);

  const discoveryReady = !authLoading && (regularPrice || discovery?.key === discoveryKey);
  const priceHint = draft.secondCardPreference === "offer" || draft.secondCardPreference === "baseline"
    ? draft.secondCardPreference : isLoaded ? activeSecondCardMode() : undefined;
  const restoringPayment = (wasRestored || Boolean(previousCheckoutProof())) && draft.currentStep === "pay";
  const discoveredPrice: { mode?: SecondCardMode; message?: string } = discoveryReady && !regularPrice && discovery
    ? resolveSecondCardPrice(discovery.result, priceHint, restoringPayment)
    : {};
  const secondCard = draft.secondCardPreference === "regular" ? "baseline" : discoveredPrice.mode;
  useEffect(() => {
    if (!regularPrice && secondCard && draft.secondCardPreference !== secondCard) {
      dispatch({ type: "SET_SECOND_CARD_PREFERENCE", payload: secondCard });
    }
  }, [discoveryReady, regularPrice, secondCard, draft.secondCardPreference, dispatch]);
  const previewBasket: CheckoutPriceInput = draft.multiSend ? {
    secondCard, workflow: "multisend", recipients: draft.multiSend.recipients.map((item) => ({ id: item.id, country: item.address.country || "US" })),
  } : { secondCard, country: isAddressDeferred ? "US" : recipient.country || (recipient.street1 || secondCard === "offer" ? "US" : null), addressDeferred: isAddressDeferred };
  const previewBasketKey = JSON.stringify(previewBasket);
  const priceScope = JSON.stringify([discoveryKey, previewBasketKey, pendingOffer]);
  const currentPriceScope = useRef(priceScope);
  currentPriceScope.current = priceScope;
  const [secondCardPriceChange, setSecondCardPriceChange] = useState<{ key: string; message: string } | null>(null);
  const priceMessage = !pendingOffer && !regularPrice && (secondCardPriceChange?.key === priceScope
    ? secondCardPriceChange.message : discoveredPrice.message);
  const [previewScope, setPreviewScope] = useState("");
  const checkingPrice = !discoveryReady || (step !== "pay" && secondCard === "offer" && previewScope !== priceScope);
  const pricePending = checkingPrice || Boolean(priceMessage);
  const linkedOfferRead = useRef(false);
  const [linkedOfferReady, setLinkedOfferReady] = useState(false);
  const verifiedOfferRefresh = useRef<string | null>(null);
  const rememberOffer = (source?: CheckoutOfferSource) => {
    dispatch({ type: "SET_DISCOUNT_CODE", payload: source?.code || null });
    dispatch({ type: "SET_OFFER_REFERENCE", payload: source?.reference || null });
  };

  const accountResumeStep = useRef<{uid:string;step:"note"|"address"}|null>(null);
  const [accountLinks, setAccountLinks] = useState<{contactId?:string;occasionId?:string}>({});
  const toAddressDraft = (value: AddressData): AddressDraft => ({ name:value.fullName,addressLine1:value.street1,addressLine2:value.street2||"",city:value.city,state:value.state,zip:value.zip,country:value.country||"US" });
  const toAddressData = (value: AddressDraft | null): AddressData => ({ fullName:value?.name||"",street1:value?.addressLine1||"",street2:value?.addressLine2||"",city:value?.city||"",state:value?.state||"",zip:value?.zip||"",country:value?.country||"US" });
  const resetAccountCheckout = () => {
    privateRequestEpochRef.current += 1;
    addressRevision.current += 1;
    setOrderId(""); setViewToken(null); setClientSecret(null); setIsFreeOrder(false);
    setPublishableKey(null); setCheckoutReviewMode({}); setIsMockCheckout(false); setAmountInCents(900); setFulfillmentStatus(null);
    dispatch({type:"SET_CHECKOUT_SNAPSHOT",payload:null});
    dispatch({type:"SET_APPLIED_OFFER",payload:null});
    setIsOrderConfirmed(false); setCheckoutInitError(null); setAppliedDiscount(null);
    setIsInitializingCheckout(false); setIsAddressDeferred(false);
    try { for (const key of ['smn_checkout_order_id','smn_checkout_view_token','smn_completed_order_id','smn_completed_view_token']) sessionStorage.removeItem(key); } catch { /* Browser storage is optional. */ }
  };
  const accountContent: AccountDraftContent = {
    selectedDesign:draft.selectedDesign, accountImage:draft.accountImage,
    note:{...draft.note,salutation,signOff}, recipient:toAddressDraft(recipient),sender:toAddressDraft(sender), multiSend:draft.multiSend || null,
    ...accountLinks,currentStep:step === "pay" ? "address" : step,
  };
  const accountTools = useBuilderAccount({
    user,loaded:isLoaded,authLoading,disabled:paymentInFlight||isOrderConfirmed||isInitializingCheckout,
    content:accountContent,ownerUid:draft.accountOwnerUid,
    draftId:searchParams?.get("accountDraft")||"",contactId:searchParams?.get("accountContact")||"",occasionId:searchParams?.get("accountOccasion")||"",
    onDraft: saved => {
      const content=saved.content;
      const restored=restoreAccountDraft(content,user!.uid,draft.experienceVersion);
      resetAccountCheckout();
      accountResumeStep.current = {uid:user!.uid,step:inferAccountDraftResumeStep(content) === "envelope" ? "address" : "note"};
      dispatch({type:"HYDRATE_DRAFT",payload:restored});
      setSalutation(content.note.salutation||""); setSignOff(content.note.signOff||"");
      const nextRecipient=toAddressData(content.recipient);
      setRecipient(nextRecipient);
      if(isInternationalCountry(nextRecipient.country)) setInternationalRecipient(nextRecipient); else setDomesticRecipient(nextRecipient);
      setSender(toAddressData(content.sender));
      setAccountLinks({contactId:content.contactId,occasionId:content.occasionId});
      setUserCustomizedNote(true);
      markUserCustomEdit();setStep("card");
    },
    onContact: (contact,occasion) => {
      const address=contact.address;
      const next:AddressData={fullName:address?[address.firstName,address.lastName].filter(Boolean).join(" "):contact.displayName,street1:address?.street1||"",street2:address?.street2||"",city:address?.city||"",state:address?.state||"",zip:address?.zip||"",country:address?.country||"US"};
      resetAccountCheckout();setRecipient(next);
      if(isInternationalCountry(next.country))setInternationalRecipient(next);else setDomesticRecipient(next);
      dispatch({type:"UPDATE_RECIPIENT",payload:toAddressDraft(next)});
      setAccountLinks({contactId:contact.id,occasionId:occasion?.id});
      markUserCustomEdit();
      if(step==="pay")setStep("address");
    },
    onPrivateInvalidated:()=>{
      resetAccountCheckout(); setAccountLinks({}); accountResumeStep.current=null;
      if(draft.accountImage){dispatch({type:"CLEAR_ACCOUNT_IMAGE"});setStep("card");}
    },
    onDefaultReturn:preferences=>{
      const address=preferences.defaultReturnAddress;
      if(!address||Object.values(sender).some(value=>Boolean(value&&value!=="US"))||draft.sender?.name)return;
      setSender({fullName:[address.firstName,address.lastName].filter(Boolean).join(" "),street1:address.street1,street2:address.street2||"",city:address.city,state:address.state,zip:address.zip,country:address.country||"US"});
    },
  });

  useEffect(() => {
    let alive = true;
    fetch("/api/mailing-options", { cache: "no-store" })
      .then((response) => response.ok ? response.json() : null)
      .then((options) => {
        if (!alive || !options || !Array.isArray(options.destinations)) return;
        setMailingOptions({ destinations: options.destinations, enabled: options.enabled === true, previewAvailable: options.previewAvailable === true });
      })
      .catch(() => { if (alive) setMailingOptions(null); });
    return () => { alive = false; };
  }, []);

  // Pre-fill user email if authenticated
  useEffect(() => {
    if (user?.email && !customerEmailEdited.current) {
      setCustomerEmail(user.email);
    }
  }, [user]);

  useEffect(() => {
    if (!isLoaded || draft.checkoutContact.choice === "untouched") return;
    customerEmailEdited.current = true;
    setCustomerEmail(draft.checkoutContact.email);
  }, [isLoaded, draft.checkoutContact]);

  // Sync draft to local state once loaded and verify any completed order server-side
  useEffect(() => {
    if (!isLoaded) return;

    let active = true;
    if (draft.completed) {
      // Recover checkout identity from storage and verify with server
      const savedOrderId =
        (typeof window !== "undefined"
          ? sessionStorage.getItem("smn_completed_order_id") ||
            sessionStorage.getItem("smn_checkout_order_id")
          : null) || "";
      const savedViewToken =
        (typeof window !== "undefined"
          ? sessionStorage.getItem("smn_completed_view_token") ||
            (savedOrderId ? sessionStorage.getItem(`order_token_${savedOrderId}`) : null)
          : null) || null;

      if (savedOrderId) {
        setOrderId(savedOrderId);
        if (savedViewToken) setViewToken(savedViewToken);

        // Verify order on server before presenting confirmation
        fetch(`/api/orders/${encodeURIComponent(savedOrderId)}`, { headers: savedViewToken ? { "x-view-token": savedViewToken } : undefined })
          .then((res) => (res.ok ? res.json() : null))
          .then((data) => {
            if (!active) return;
            if (data?.order && data.order.status !== "PENDING_PAYMENT") {
              setFulfillmentStatus(data.order.status);
              setIsOrderConfirmed(true);
            } else {
              // Not paid on server — never treat a client completed bit as proof of payment!
              setIsOrderConfirmed(false);
              dispatch({ type: "SET_STEP", payload: "pay" });
              setStep("pay");
            }
          })
          .catch(() => {
            if (active) setIsOrderConfirmed(false);
          });
      } else {
        // No order identity found — do not certify completed
        setIsOrderConfirmed(false);
      }
    } else if (!initialDraftStepApplied.current) {
      initialDraftStepApplied.current = true;
      if (wasRestored && !draft.selectedDesign?.imageUrl) {
        // A legacy words-only draft cannot resume payment with a fallback cover.
        setStep("card");
      } else if (draft.currentStep && ["card", "note", "address", "pay"].includes(draft.currentStep)) {
        setStep(draft.currentStep as FlowStep);
      } else {
        setStep(effectiveInitialStep);
      }
    }

    if (!draft.selectedDesign && !draft.uploadSelection && !draft.privateUploadRecovery && !draft.coverChoiceRequired && !searchParams?.get("uploadDesign") && (resolvedInitialPresetUrl && resolvedInitialPresetTitle)) {
      dispatch({
        type: "SELECT_DESIGN",
        payload: {
          presetId: resolvedInitialPresetId,
          imageUrl: resolvedInitialPresetUrl,
          title: resolvedInitialPresetTitle,
          occasion: occasionParam || initialPreset?.occasion || targetOccasionSlug,
          source: "preset",
          accepted: isAutoSelectMode || Boolean(initialHandwrittenNote),
        },
      });
    }

    setSalutation(draft.note.salutation ?? parsedScenario?.salutation ?? "");
    setSignOff(draft.note.signOff ?? parsedScenario?.signOff ?? "");

    if (draft.recipient) {
      const restoredRecipient = {
        fullName: draft.recipient.name || "",
        street1: draft.recipient.addressLine1 || "",
        street2: draft.recipient.addressLine2 || "",
        city: draft.recipient.city || "",
        state: draft.recipient.state || "",
        zip: draft.recipient.zip || "",
        country: draft.recipient.country || "US",
      };
      setRecipient(restoredRecipient);
      if (!isInternationalCountry(restoredRecipient.country)) setDomesticRecipient(restoredRecipient);
      else setInternationalRecipient(restoredRecipient);
    }

    if (draft.sender) {
      setSender({
        fullName: draft.sender.name || "",
        street1: draft.sender.addressLine1 || "",
        street2: draft.sender.addressLine2 || "",
        country: draft.sender.country || "US",
        city: draft.sender.city || "",
        state: draft.sender.state || "",
        zip: draft.sender.zip || "",
      });
    }


    return () => { active = false; };
  }, [
    isLoaded,
    draft.completed,
    draft.currentStep,
    draft.selectedDesign,
    draft.note.salutation,
    draft.note.signOff,
    draft.recipient,
    draft.sender,
    draft.appliedOffer,
    initialPreset,
    resolvedInitialPresetUrl,
    targetOccasionSlug,
    draft.uploadSelection,
    draft.privateUploadRecovery,
    draft.coverChoiceRequired,
    searchParams?.get("uploadDesign"),
    mappedInitialFont,
    resolvedInitialPresetTitle,
    resolvedInitialPresetId,
    occasionParam,
    initialStep,
    initialHandwrittenNote,
    parsedScenario?.salutation,
    parsedScenario?.signOff,
    isAutoSelectMode,
    dispatch,
    wasRestored,
  ]);

  useEffect(() => {
    if (!isLoaded || !wasRestored) return;
    setRestoredToast(true);
    trackEventV2("draft_resumed", { restoredStep: draft.currentStep || "card", hasEdits: true });
  }, [isLoaded, wasRestored]);

  useEffect(() => {
    if (!restoredToast) return;
    const timeout = setTimeout(() => setRestoredToast(false), 5000);
    return () => clearTimeout(timeout);
  }, [restoredToast]);

  useEffect(() => {
    const recoveryRequested = searchParams?.get("recover_artwork") === "1";
    if (!isLoaded || !recoveryRequested || recoveryStarted.current) return;
    recoveryStarted.current = true;
    setRecoveryStatus("Loading your recovered artwork…");
    fetch("/api/artwork/recover", { cache: "no-store" })
      .then(async response => {
        const artwork = await response.json();
        if (!response.ok || !artwork.imageUrl) throw new Error(artwork.error || "Unable to load this artwork.");
        dispatch({ type: "SELECT_DESIGN", payload: { imageUrl: artwork.imageUrl, title: artwork.title, occasion: artwork.occasion, source: "custom", accepted: true } });
        dispatch({ type: "SET_STEP", payload: "note" });
        setStep("note");
        setRecoveryStatus("Your recovered artwork is ready. You can continue your card below.");
        const url = new URL(window.location.href);
        url.searchParams.delete("recover_artwork");
        url.searchParams.set("step", "note");
        window.history.replaceState(window.history.state, "", url.pathname + url.search);
      })
      .catch(error => { setRecoveryStatus(error.message); recoveryStarted.current = false; });
  }, [isLoaded, searchParams, dispatch]);

  // Hydrate draft from localStorage (scoped by occasion) for Meta in-app browser resilience
  useEffect(() => {
    if (typeof window === "undefined" || !isLoaded || legacyDraftHydratedRef.current) return;
    legacyDraftHydratedRef.current = true;
    // Full drafts are authoritative, including a newly seeded destination when
    // a different scenario's draft was archived. Legacy state must not override it.
    if (hasStoredDraft) return;

    // 2. Once Per Browser Tab Session (sessionStorage Guard)
    try {
      const isAlreadyHydrated = sessionStorage.getItem("smn_draft_hydrated") === "1";
      sessionStorage.setItem("smn_draft_hydrated", "1");
      const scopedKey = `smn_active_draft_v2_${targetOccasionSlug}`;
      const saved = localStorage.getItem(scopedKey) || localStorage.getItem("smn_active_draft_v2");
      if (!saved) return;
      const parsed = JSON.parse(saved);
      if (!parsed || typeof parsed !== "object") return;
      if (!Number.isFinite(parsed.updatedAt) || Date.now() - parsed.updatedAt > 24 * 60 * 60 * 1000) return;

      const savedOccasion = canonicalOccasion(parsed.canonicalOccasion || parsed.occasionSlug);
      const isCrossOccasion = Boolean(
        targetOccasionSlug !== "general" &&
        (
          savedOccasion !== targetOccasionSlug ||
          (scenarioSlug && parsed.scenarioSlug && parsed.scenarioSlug !== scenarioSlug) ||
          (!scenarioSlug && parsed.scenarioSlug && parsed.scenarioSlug === "loss-of-beloved-pet" && targetOccasionSlug === "sympathy")
        )
      );

      // Do not restore or delete another destination's legacy work.
      if (isCrossOccasion) return;

      // Restore only after the tab draft has hydrated and the occasion check passed.
      // Persist the accepted tuple, never a private preview URL; the API revalidates
      // its owner and acceptance before the preview or checkout can use it.
      const storedUpload = parsed.uploadSelection as UploadSelection | undefined;
      if (storedUpload?.source === "upload" && storedUpload.accepted === true &&
          typeof storedUpload.designId === "string" && typeof storedUpload.masterSha256 === "string" &&
          typeof storedUpload.revision === "number" && typeof storedUpload.title === "string") {
        restoredUploadOwnerUidRef.current = typeof parsed.uploadOwnerUid === "string" ? parsed.uploadOwnerUid : "";
        if (["note", "address", "pay"].includes(parsed.currentStep)) {
          restoredUploadStepRef.current = parsed.currentStep as FlowStep;
        }
        dispatch({ type: "SET_PRIVATE_UPLOAD_RECOVERY", payload: {
          ownerUid: typeof parsed.uploadOwnerUid === "string" ? parsed.uploadOwnerUid : "",
          selection: storedUpload,
        } });
        setStep("card");
      }

      // 1. Require Real User Edits (hasCustomUserEdits === true)
      const hasRealUserEdits = Boolean(
        parsed.hasCustomUserEdits === true ||
        localStorage.getItem("hasCustomUserEdits") === "true" ||
        localStorage.getItem(`hasCustomUserEdits_${targetOccasionSlug}`) === "true"
      );

      if (hasRealUserEdits) {
        setHasCustomUserEdits(true);
      }

      if (
        parsed &&
        (parsed.insideNoteText || parsed.recipientName || parsed.recipientAddress?.fullName || parsed.senderName)
      ) {
        if (parsed.salutation && !salutation) setSalutation(parsed.salutation);
        if (parsed.signOff && !signOff) setSignOff(parsed.signOff);
        if (!draft.note.text) {
          dispatch({ type: "UPDATE_NOTE", payload: { text: parsed.insideNoteText || "", salutation: parsed.salutation || "", signOff: parsed.signOff || "", style: parsed.fontStyleId || "hwDavid" } });
        }
        if (parsed.addressDeferred !== undefined) {
          const savedCountry = parsed.recipientAddress?.country;
          const savedInternational = isInternationalCountry(savedCountry);
          setIsAddressDeferred(savedInternational ? false : Boolean(parsed.addressDeferred));
        }
        if (parsed.recipientAddress && !recipient.fullName && !recipient.street1) {
          setRecipient(parsed.recipientAddress);
          if (parsed.domesticRecipientAddress) setDomesticRecipient(parsed.domesticRecipientAddress);
          if (parsed.internationalRecipientAddress) setInternationalRecipient(parsed.internationalRecipientAddress);
          else if (isInternationalCountry(parsed.recipientAddress.country)) setInternationalRecipient(parsed.recipientAddress);
        }
        if (parsed.senderAddress && !sender.fullName && !sender.street1) {
          setSender(parsed.senderAddress);
          dispatch({ type: "UPDATE_SENDER", payload: { name: parsed.senderAddress.fullName || "", addressLine1: parsed.senderAddress.street1 || "", addressLine2: parsed.senderAddress.street2 || "", city: parsed.senderAddress.city || "", state: parsed.senderAddress.state || "", zip: parsed.senderAddress.zip || "", country: parsed.senderAddress.country } });
        }
        if (parsed.currentStep && parsed.currentStep !== "confirmation" && !restoredUploadStepRef.current) {
          let restoredStep: FlowStep | null = null;
          if (isAutoSelectMode) {
            // Contextual deep links: open note editor unless user had already navigated deeper
            if (!parsed.insideNoteText?.trim()) {
              restoredStep = "note";
            } else if (parsed.currentStep !== "card") {
              restoredStep = parsed.currentStep as FlowStep;
            } else {
              restoredStep = "note";
            }
          } else if (hasRealUserEdits && parsed.currentStep !== "card") {
            // Returning visitor with genuine edits: preserve saved work
            restoredStep = parsed.currentStep as FlowStep;
          } else if (!initialStep) {
            restoredStep = parsed.currentStep as FlowStep;
          }
          if (restoredStep) {
            setStep(restoredStep);
            dispatch({ type: "SET_STEP", payload: restoredStep });
          }
        }

        if (!isAlreadyHydrated) {
          const draftId = parsed.draftId === `draft_${targetOccasionSlug}` ? getTelemetryDraftId() : parsed.draftId || getTelemetryDraftId();
          telemetryDraftIdRef.current = draftId;
          bindJourneyToDraft(draftId);
          emitJourneyMilestone("draft_resumed", {
            draftId,
            restoredStep: parsed.currentStep || "note",
            hasEdits: hasRealUserEdits,
          });
        }

        // Only display "Welcome back" toast if draft has real user edits AND tab was not already hydrated
        if (hasRealUserEdits && !isAlreadyHydrated && !restoredToastShown.current) {
          restoredToastShown.current = true;
          setRestoredToast(true);
        }
      }
    } catch {
      // ignore
    }
  }, [
    isLoaded,
    wasRestored,
    hasStoredDraft,
    targetOccasionSlug,
    isAutoSelectMode,
    initialStep,
    salutation,
    signOff,
    draft.note.text,
    recipient.fullName,
    recipient.street1,
    sender.fullName,
    sender.street1,
    dispatch,
  ]);

  // Browser History and ?step= synchronization (Single Navigation Home)
  const initialHistoryReplacedRef = useRef(false);
  const [historyReady, setHistoryReady] = useState(false);

  useEffect(() => {
    if (!isLoaded || initialHistoryReplacedRef.current) return;
    initialHistoryReplacedRef.current = true;

    if (typeof window === "undefined") return;

    const params = new URLSearchParams(window.location.search);
    const stepInUrl = params.get("step") as FlowStep | null;
    const validSteps: FlowStep[] = ["card", "note", "address", "pay"];

    const restoredStep = draft.currentStep && validSteps.includes(draft.currentStep as FlowStep)
      ? draft.currentStep as FlowStep : effectiveInitialStep;
    const activeInitialStep = draft.coverChoiceRequired || (wasRestored && !draft.selectedDesign?.imageUrl)
      ? "card" : stepInUrl && validSteps.includes(stepInUrl) ? stepInUrl : restoredStep;
    setStep(activeInitialStep);
    dispatch({ type: "SET_STEP", payload: activeInitialStep });

    const currentDepth =
      typeof window.history.state?.smnDepth === "number" ? window.history.state.smnDepth : 0;
    const url = getStepUrl(activeInitialStep);
    window.history.replaceState(
      { ...(window.history.state || {}), smnStep: activeInitialStep, smnDepth: currentDepth },
      "",
      url
    );
    setHistoryReady(true);
  }, [isLoaded, draft.currentStep, draft.coverChoiceRequired, draft.selectedDesign, wasRestored, effectiveInitialStep, dispatch]);

  // State changes outside the normal Next/Back buttons (restoration, account
  // handoff, recovery) must also leave the URL describing the visible step.
  useEffect(() => {
    if (!historyReady || !["card", "note", "address", "pay"].includes(step)) return;
    if (new URLSearchParams(window.location.search).get("step") === step) return;
    window.history.replaceState({ ...(window.history.state || {}), smnStep: step }, "", getStepUrl(step));
  }, [historyReady, step]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const handlePopState = () => {
      const params = new URLSearchParams(window.location.search);
      const stepParam = params.get("step") as FlowStep | null;
      const validSteps: FlowStep[] = ["card", "note", "address", "pay"];

      if (stepParam && validSteps.includes(stepParam)) {
        setStep(stepParam);
        dispatch({ type: "SET_STEP", payload: stepParam });
        scrollToStep("smooth");
      }
    };

    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [dispatch, scrollToStep]);

  const privatePreviewReady = Boolean(
    draft.uploadSelection && user?.uid && draft.uploadOwnerUid === user.uid &&
    verifiedUploadDesignId === draft.uploadSelection.designId &&
    verifiedUploadOwnerUid === user.uid && uploadPreviewUrl,
  );

  // Current selected card details
  const currentCard = useMemo(() => {
    if (draft.coverChoiceRequired) {
      return { imageUrl: "", title: "Choose a card front", presetId: undefined, occasion: occasionParam || CARD_PRESETS[0].occasion };
    }
    if (draft.selectedDesign?.source === "account") return {imageUrl:accountTools.previewUrl,title:accountTools.previewTitle||"Saved card front",presetId:undefined,occasion:draft.selectedDesign.occasion||"general"};
    if (draft.selectedDesign) {
      const isHiddenUpload = draft.selectedDesign.source === "upload" && !privatePreviewReady;
      const presetMatch = CARD_PRESETS.find((p) => p.id === draft.selectedDesign?.presetId);
      const occasion =
        draft.selectedDesign.occasion ||
        presetMatch?.occasion ||
        (draft.selectedDesign.source === "preset"
          ? CARD_PRESETS.find((p) => p.title === draft.selectedDesign?.title)?.occasion
          : undefined) ||
        occasionParam ||
        CARD_PRESETS[0].occasion;

      return {
        imageUrl: draft.selectedDesign.source === "upload" ? (privatePreviewReady ? uploadPreviewUrl : "") : draft.selectedDesign.imageUrl,
        title: isHiddenUpload ? "Private card front" : CARD_PRESETS.find(p => p.imageUrl === draft.selectedDesign?.imageUrl)?.title || draft.selectedDesign.title,
        presetId: draft.selectedDesign.presetId,
        occasion,
      };
    }
    const defaultPreset = initialPreset || CARD_PRESETS[0];
    return {
      imageUrl: defaultPreset.imageUrl,
      title: defaultPreset.title,
      presetId: defaultPreset.id,
      occasion: defaultPreset.occasion,
    };
  }, [draft.selectedDesign, draft.coverChoiceRequired, initialPreset, occasionParam, uploadPreviewUrl, privatePreviewReady, accountTools.previewUrl, accountTools.previewTitle]);

  const pickerEligible = isLoaded && historyReady && step === "card" && !isOrderConfirmed &&
    !draft.lastCustomArtwork && !draft.uploadSelection && !draft.accountImage &&
    !draft.privateUploadRecovery && !draft.coverChoiceRequired && !uploadHandoffLoading &&
    !searchParams?.get("uploadDesign") && !searchParams?.get("accountDraft") &&
    !searchParams?.get("recover_artwork") &&
    (!draft.selectedDesign || draft.selectedDesign.source === "preset");

  useEffect(() => {
    if (!pickerEligible) return;
    const sessionId = getSessionId();
    const result = getCustomCoverAssignment(sessionId);
    if (result.eligible) {
      setCoverAssignment(result.assignment);
      recordCustomCoverEvent(result.assignment, "custom_cover_assigned");
    }
  }, [pickerEligible]);

  const recordTileImpression = useCallback(() => {
    recordCustomCoverEvent(coverAssignment, "custom_cover_tile_impression");
  }, [coverAssignment]);

  const openCustomArt = (source: CustomCoverEntrySource, filter: string, opener: HTMLButtonElement) => {
    customArtOpener.current = opener;
    setCustomArtEntry({ source, occasion: filter === "All" ? currentCard.occasion : filter });
    if (pickerEligible) recordCustomCoverEvent(coverAssignment, "custom_cover_drawer_opened", source);
  };

  const onGenerationOutcome = (outcome: "requested" | "completed" | "failed") => {
    if (!coverAssignment || !customArtEntry || !pickerEligible) return;
    recordCustomCoverEvent(coverAssignment, `custom_cover_generation_${outcome}`, customArtEntry.source);
  };

  // Telemetry on initial load
  useEffect(() => {
    if (!isLoaded || initialTelemetryEmittedRef.current) return;
    initialTelemetryEmittedRef.current = true;
    emitJourneyMilestone("entry_viewed", {
      entryRoute: typeof window !== "undefined" ? window.location.pathname : "/",
      occasion: occasionParam || currentCard.occasion,
      scenarioSlug,
    });
    emitJourneyMilestone("cover_loaded", {
      presetId: resolvedInitialPresetId || currentCard.presetId,
      occasion: occasionParam || currentCard.occasion,
      autoSelected: isAutoSelectMode,
      auto_selected: isAutoSelectMode,
      source: isAutoSelectMode ? "scenario_seeded" : "preset_default",
    });

    if (initialHandwrittenNote) {
      emitJourneyMilestone("note_template_loaded", {
        charCount: initialHandwrittenNote.length,
        occasion: occasionParam,
        scenarioSlug,
        noteEdited: false,
        wasEdited: false,
      });
    }

    trackGA4ViewItem({
      itemId: resolvedInitialPresetId || CARD_PRESETS[0].id,
      itemName: resolvedInitialPresetTitle || CARD_PRESETS[0].title,
      price: 9.0,
      itemCategory: occasionParam || CARD_PRESETS[0].occasion,
    });
    trackMetaViewContent({
      contentId: resolvedInitialPresetId || CARD_PRESETS[0].id,
      contentName: resolvedInitialPresetTitle || CARD_PRESETS[0].title,
      contentCategory: occasionParam || CARD_PRESETS[0].occasion,
      value: 9.0,
    });
  }, [
    isLoaded,
    isAutoSelectMode,
    resolvedInitialPresetId,
    resolvedInitialPresetTitle,
    occasionParam,
    currentCard.presetId,
    currentCard.occasion,
    currentCard.title,
  ]);

  // Active handwriting font
  const activeFont = useMemo(() => {
    const styleId = draft.note.style || "hwDavid";
    return HANDWRITING_STYLES.find((f) => f.id === styleId) || HANDWRITING_STYLES[0];
  }, [draft.note.style]);

  // Keystroke-level localStorage persistence (Meta In-App Browser Rescue)
  useEffect(() => {
    if (typeof window === "undefined" || !isLoaded || isOrderConfirmed) return;
    try {
      const draftId = getTelemetryDraftId();
      bindJourneyToDraft(draftId);
      const draftData = {
        draftId,
        coverId: currentCard.presetId,
        occasionSlug: currentCard.occasion,
        canonicalOccasion: targetOccasionSlug,
        scenarioSlug: scenarioSlug || undefined,
        insideNoteText: draft.note.text,
        salutation,
        signOff,
        fontStyleId: draft.note.style || "hwDavid",
        senderName: sender.fullName,
        recipientName: recipient.fullName,
        recipientAddress: recipient,
        domesticRecipientAddress: domesticRecipient,
        internationalRecipientAddress: internationalRecipient,
        senderAddress: sender,
        currentStep: step,
        addressDeferred: isAddressDeferred,
        hasCustomUserEdits,
        uploadSelection: draft.uploadSelection?.accepted ? draft.uploadSelection : undefined,
        uploadOwnerUid: draft.uploadSelection?.accepted
          ? verifiedUploadOwnerUid || user?.uid || restoredUploadOwnerUidRef.current || undefined
          : undefined,
        privateUploadRecovery: draft.privateUploadRecovery || undefined,
        coverChoiceRequired: draft.coverChoiceRequired || undefined,
        updatedAt: Date.now(),
      };
      localStorage.setItem(`smn_active_draft_v2_${targetOccasionSlug}`, JSON.stringify(draftData));
      localStorage.setItem("smn_active_draft_v2", JSON.stringify(draftData));
      if (hasCustomUserEdits) {
        localStorage.setItem("hasCustomUserEdits", "true");
        localStorage.setItem(`hasCustomUserEdits_${targetOccasionSlug}`, "true");
      }
    } catch {
      // ignore
    }
  }, [
    isLoaded,
    isOrderConfirmed,
    currentCard.presetId,
    currentCard.occasion,
    targetOccasionSlug,
    draft.note.text,
    draft.note.style,
    salutation,
    signOff,
    sender,
    recipient,
    domesticRecipient,
    internationalRecipient,
    step,
    isAddressDeferred,
    hasCustomUserEdits,
    draft.uploadSelection,
    verifiedUploadOwnerUid,
    draft.uploadOwnerUid,
    draft.privateUploadRecovery,
    draft.coverChoiceRequired,
    user?.uid,
  ]);

  // Handle card selection from grid
  const clearPrivateCoverPrompt = () => {
    accountResumeStep.current=null;
    privateRequestEpochRef.current += 1;
    setUploadHandoffError("");
    setUploadPreviewUrl("");
    setVerifiedUploadDesignId("");
    setVerifiedUploadOwnerUid("");
    setCheckoutInitError(null);
    restoredUploadStepRef.current = null;
    failedPrivateRecoveryKeyRef.current = null;
    if (searchParams?.get("uploadDesign")) {
      const nextUrl = new URL(window.location.href);
      cancelledUploadHandoffRef.current = nextUrl.searchParams.get("uploadDesign") || "";
      nextUrl.searchParams.delete("uploadDesign");
      window.history.replaceState(window.history.state, "", `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}`);
    }
  };

  const handleSelectPreset = (preset: CardPreset) => {
    clearPrivateCoverPrompt();
    dispatch({
      type: "SELECT_DESIGN",
      payload: {
        presetId: preset.id,
        imageUrl: preset.imageUrl,
        title: preset.title,
        occasion: preset.occasion,
        source: "preset",
        accepted: false,
      },
    });

    emitJourneyMilestone("cover_selected", {
      presetId: preset.id,
      occasion: preset.occasion,
      source: "preset_picker",
      autoSelected: false,
      auto_selected: false,
    });
    emitJourneyMilestone("builder_engaged", { control: "cover_selection" });
  };

  // Handle Custom AI generation selection (Finding 8: never transmit customer prompt to Meta)
  const handleSelectCustomCover = (art: {
    imageUrl: string;
    prompt: string;
    occasion: string;
    source?: "preset" | "custom";
    presetId?: string;
  }) => {
    clearPrivateCoverPrompt();
    const isPreset = art.source === "preset";
    dispatch({
      type: "SELECT_DESIGN",
      payload: {
        presetId: isPreset ? art.presetId : undefined,
        imageUrl: art.imageUrl,
        title: isPreset ? art.prompt : "Custom Artwork Card",
        occasion: art.occasion,
        source: isPreset ? "preset" : "custom",
        accepted: true,
      },
    });

    if (isPreset) {
      emitJourneyMilestone("cover_selected", {
        presetId: art.presetId,
        occasion: art.occasion,
        source: "drawer_preset_fallback",
        autoSelected: false,
        auto_selected: false,
      });
    } else {
      if (generatedHere.current?.imageUrl === art.imageUrl) {
        recordCustomCoverEvent(coverAssignment, "custom_cover_accepted", generatedHere.current.source);
        generatedHere.current = null;
      }
      emitJourneyMilestone("cover_selected", {
        occasion: art.occasion,
        source: "custom_ai",
        autoSelected: false,
        auto_selected: false,
      });
      emitJourneyMilestone("builder_engaged", { control: "custom_cover_selection" });

      trackMetaCustomizeProduct({
        customizationType: "AI Art Generated",
        occasion: art.occasion,
        contentName: "Custom Artwork Card",
      });
      trackMetaAddToCart({
        contentId: "custom_ai",
        contentName: "Custom Artwork Card",
        value: 9.0,
      });
    }

    setStep("note");
    dispatch({ type: "SET_STEP", payload: "note" });
    if (typeof window !== "undefined") {
      const currentDepth = typeof window.history.state?.smnDepth === "number" ? window.history.state.smnDepth : 0;
      const nextDepth = currentDepth + 1;
      const nextUrl = getStepUrl("note");
      window.history.pushState(
        { ...(window.history.state || {}), smnStep: "note", smnDepth: nextDepth },
        "",
        nextUrl
      );
      scrollToStep("smooth");
    }
  };

  // Restore saved custom cover from draft without regenerating
  const handleRestoreCustomArt = () => {
    if (draft.lastCustomArtwork) {
      dispatch({
        type: "SELECT_DESIGN",
        payload: {
          presetId: draft.lastCustomArtwork.presetId,
          customId: draft.lastCustomArtwork.customId,
          imageUrl: draft.lastCustomArtwork.imageUrl,
          title: draft.lastCustomArtwork.title,
          source: "custom",
          occasion: draft.lastCustomArtwork.occasion,
          accepted: true,
        },
      });
      emitJourneyMilestone("cover_selected", {
        occasion: draft.lastCustomArtwork.occasion,
        source: "custom_ai_restored",
        autoSelected: false,
        auto_selected: false,
      });
    }
  };

  const handleSalutationChange = (newSalutation: string) => {
    markUserCustomEdit();
    if (!userCustomizedNote) {
      setUserCustomizedNote(true);
      emitJourneyMilestone("builder_engaged", { control: "salutation" });
    }
    setSalutation(newSalutation);
    dispatch({ type: "UPDATE_NOTE", payload: { salutation: newSalutation } });
  };

  const handleSignOffChange = (newSignOff: string) => {
    markUserCustomEdit();
    if (!userCustomizedNote) {
      setUserCustomizedNote(true);
      emitJourneyMilestone("builder_engaged", { control: "sign_off" });
    }
    setSignOff(newSignOff);
    dispatch({ type: "UPDATE_NOTE", payload: { signOff: newSignOff } });
  };

  // Handle note body change
  const handleBodyNoteChange = (newText: string) => {
    markUserCustomEdit();
    if (!userCustomizedNote) {
      setUserCustomizedNote(true);
      emitJourneyMilestone("builder_engaged", { control: "note" });
    }
    dispatch({
      type: "UPDATE_NOTE",
      payload: { text: newText },
    });
  };

  // Handle handwriting style change
  const handleFontStyleChange = (newFontId: string) => {
    dispatch({
      type: "UPDATE_NOTE",
      payload: { style: newFontId },
    });
    emitJourneyMilestone("builder_engaged", { control: "font_style" });
  };

  // Handle recipient address updates
  const handleUpdateRecipient = (field: keyof AddressData, value: string) => {
    if (checkoutRequestInFlight.current) return;
    addressRevision.current += 1;
    markUserCustomEdit();
    if (field === "fullName") {
      setAccountLinks({});
    }
    setCheckoutInitError(null); setAddressValidationError(null); setFieldIssue(null);
    const updated = { ...recipient, [field]: value };
    setRecipient(updated);

    const mapped: AddressDraft = {
      name: updated.fullName,
      addressLine1: updated.street1,
      addressLine2: updated.street2,
      city: updated.city,
      state: updated.state,
      zip: updated.zip,
      country: updated.country || "US",
    };
    dispatch({ type: "UPDATE_RECIPIENT", payload: mapped });
    if (draft.multiSend) updateMultiSend({ ...draft.multiSend, recipients: draft.multiSend.recipients.map((item, index) => index === 0 ? { ...item, address: mapped } : item) });
  };

  const handleSaveInternationalRecipient = (address: AddressData) => {
    if (checkoutRequestInFlight.current) return;
    addressRevision.current += 1;
    if (!isInternational) setDomesticRecipient(recipient);
    setInternationalRecipient(address);
    setRecipient(address);
    setIsAddressDeferred(false);
    // Immediately unbind any previously initialized domestic payment form. A fresh
    // server response is required before payment can be shown for this destination.
    setClientSecret(null);
    setOrderId("");
    setViewToken(null);
    setCheckoutInitError(null);
    dispatch({ type: "SET_CHECKOUT_SNAPSHOT", payload: null });
    const mapped: AddressDraft = { name: address.fullName, addressLine1: address.street1, addressLine2: address.street2, city: address.city, state: address.state, zip: address.zip, country: address.country };
    dispatch({ type: "UPDATE_RECIPIENT", payload: mapped });
    markUserCustomEdit();
  };

  const handleUseUSRecipient = () => {
    if (checkoutRequestInFlight.current) return;
    addressRevision.current += 1;
    if (isInternational) setInternationalRecipient(recipient);
    const restored = { ...domesticRecipient, country: "US" };
    setRecipient(restored);
    setCheckoutPrice(null);
    setIsAddressDeferred(false);
    setClientSecret(null);
    setOrderId("");
    setViewToken(null);
    setCheckoutInitError(null);
    dispatch({ type: "SET_CHECKOUT_SNAPSHOT", payload: null });
    dispatch({ type: "UPDATE_RECIPIENT", payload: { name: restored.fullName, addressLine1: restored.street1, addressLine2: restored.street2, city: restored.city, state: restored.state, zip: restored.zip, country: "US" } });
  };

  // Handle sender address updates
  const handleUpdateSender = (field: keyof AddressData, value: string) => {
    markUserCustomEdit();
    setCheckoutInitError(null); setAddressValidationError(null); setFieldIssue(null);
    addressRevision.current += 1;
    const updated = { ...sender, [field]: value };
    setSender(updated);

    const mapped: AddressDraft = {
      name: updated.fullName,
      addressLine1: updated.street1,
      addressLine2: updated.street2,
      city: updated.city,
      state: updated.state,
      zip: updated.zip,
      country: updated.country || "US",
    };
    dispatch({ type: "UPDATE_SENDER", payload: mapped });
  };

  // Navigation handlers
  const handleStepTransition = (nextStep: FlowStep) => {
    if (draft.coverChoiceRequired || (draft.accountImage && !accountTools.ready) || (draft.uploadSelection && (uploadHandoffLoading || !privatePreviewReady || verifiedUploadDesignId !== draft.uploadSelection.designId || verifiedUploadOwnerUid !== user?.uid))) {
      setUploadHandoffError(draft.coverChoiceRequired
        ? "Sign in to the account that saved this private card front, or choose a catalog front. Your note and addresses are still here."
        : "Please wait while we verify your private card front.");
      setStep("card");
      return;
    }
    if (nextStep === "note") {
      if (!draft.selectedDesign) {
        return;
      }
      dispatch({ type: "ACCEPT_DESIGN" });

      trackMetaAddToCart({
        contentId: currentCard.presetId || "card",
        contentName: currentCard.title,
        value: 9.0,
      });
    } else if (nextStep === "address") {
      const noteWasEdited = Boolean(
        userCustomizedNote ||
        hasCustomUserEdits ||
        (initialHandwrittenNote && draft.note.text !== initialHandwrittenNote) ||
        (!initialHandwrittenNote && draft.note.text.trim().length > 0)
      );

      emitJourneyMilestone("note_confirmed", {
        charCount: draft.note.text.length,
        fontId: draft.note.style || "hwDavid",
        wasEdited: noteWasEdited,
        noteEdited: noteWasEdited,
        hasPrintedGreeting: Boolean(salutation || signOff),
      });
      emitJourneyMilestone("address_viewed", {
        deferred: isAddressDeferred,
      });

      trackGA4BeginCheckout({
        itemId: currentCard.presetId || "card",
        itemName: currentCard.title,
        price: 9.0,
      });
      trackMetaInitiateCheckout({
        contentName: currentCard.title,
        value: 9.0,
      });
    }

    if (nextStep === "note" && accountResumeStep.current) {
      if (accountResumeStep.current.uid === user?.uid) nextStep=accountResumeStep.current.step;
      accountResumeStep.current=null;
    }
    setStep(nextStep);
    dispatch({ type: "SET_STEP", payload: nextStep });
    if (typeof window !== "undefined") {
      const currentDepth = typeof window.history.state?.smnDepth === "number" ? window.history.state.smnDepth : 0;
      const nextDepth = currentDepth + 1;
      const nextUrl = getStepUrl(nextStep);
      window.history.pushState(
        { ...(window.history.state || {}), smnStep: nextStep, smnDepth: nextDepth },
        "",
        nextUrl
      );
      scrollToStep("smooth");
    }
  };

  // Determine target previous step and handle back navigation
  const handleProgressBack = useCallback(() => {
    if (step === "address" && multiSendUnsavedRef.current) { setAddressValidationError("Save or cancel the open recipient editor before leaving this step."); multiSendEditorFocusRef.current?.(); return; }
    const stepOrder: Record<FlowStep, FlowStep | null> = {
      card: null,
      note: "card",
      address: "note",
      pay: "address",
    };
    const targetStep = stepOrder[step];
    if (!targetStep) return;

    const depth =
      typeof window !== "undefined" && typeof window.history.state?.smnDepth === "number"
        ? window.history.state.smnDepth
        : 0;

    if (depth > 0) {
      window.history.back();
    } else {
      setStep(targetStep);
      dispatch({ type: "SET_STEP", payload: targetStep });
      if (typeof window !== "undefined") {
        const nextUrl = getStepUrl(targetStep);
        window.history.replaceState(
          { ...(window.history.state || {}), smnStep: targetStep, smnDepth: 0 },
          "",
          nextUrl
        );
        scrollToStep("smooth");
      }
    }
  }, [step, dispatch, scrollToStep]);

  const [fieldIssue, setFieldIssue] = useState<{id:string; message:string} | null>(null);
  const invalidField = (id:string, message:string) => {
    setFieldIssue({id,message});
    setAddressValidationError(null);
    requestAnimationFrame(() => {
      const input = document.getElementById(id);
      input?.focus({preventScroll:true});
      input?.scrollIntoView({block:"center"});
    });
  };

  // Validate address and transition to checkout (never disable button silently without explanation)
  const handleAddressSubmit = () => {
    if (multiSendUnsavedRef.current) { setAddressValidationError("Save or cancel the open recipient editor before continuing."); multiSendEditorFocusRef.current?.(); return; }
    if (draft.multiSend) {
      if (draft.multiSend.recipients.length < 2) { setAddressValidationError("Add and save at least one more recipient before checkout."); return; }
      const seen = new Map<string, typeof draft.multiSend.recipients>();
      for (const row of draft.multiSend.recipients) {
        const a = row.address;
        const review = (message:string) => {
          setAddressValidationError(message);
          setEditBatchAddressId(row.id);
        };
        if (!a.name.trim() || !a.addressLine1.trim() || !a.city.trim() || !a.state.trim() || !validUSZip(a.zip)) {
          review("Complete the mailing address for " + (a.name || "this recipient") + ".");
          return;
        }
        const key = normalizedMailingAddressKey({firstName:a.name, lastName:"", street1:a.addressLine1, street2:a.addressLine2, city:a.city, state:a.state, zip:a.zip, country:a.country || "US"});
        const peers = seen.get(key) || [];
        for (const prior of peers) {
          if (normalizeGreetingText(prior.address.name).toLowerCase() === normalizeGreetingText(a.name).toLowerCase()) {
            review(a.name + " is listed twice at this address. Edit or remove the duplicate.");
            return;
          }
          if (!row.householdAcknowledgedWith?.some(ack => ack.id === prior.id && ack.addressKey === key)) {
            review(a.name + " and " + prior.address.name + " share an address. Save this address to confirm separate cards.");
            return;
          }
        }
        seen.set(key,[...peers,row]);
      }
      const greetingMismatches = findInheritedGreetingNameMismatches(
        salutation || draft.note.salutation || "",
        draft.multiSend.recipients.map((item) => ({
          id: item.id,
          address: {
            firstName: item.address.name.trim().split(/\s+/)[0] || "",
            lastName: item.address.name.trim().split(/\s+/).slice(1).join(" "),
            street1: item.address.addressLine1,
            street2: item.address.addressLine2 || undefined,
            city: item.address.city,
            state: item.address.state,
            zip: item.address.zip,
            country: item.address.country || "US",
          },
          greeting: item.greeting,
          greetingAcknowledgement: item.greetingAcknowledgement,
        })),
        draft.note.text,
      );
      if (greetingMismatches.length > 0) {
        const m = greetingMismatches[0];
        setMultiSendPreviewId(m.recipientId);
        setAddressValidationError(
          m.bodyOpening
            ? `The card for ${m.recipientDisplayName} has two greetings. Edit the shared message or clear the extra greeting.`
            : `Check the inside greeting for ${m.recipientDisplayName} — it still says “${m.defaultGreeting}”. Personalize their greeting or confirm keeping it before checkout.`
        );
        if (typeof document !== "undefined") {
          const el = document.querySelector(`[data-testid="multi-send-greeting-mismatch-${m.recipientIndex}"]`) as HTMLElement | null;
          el?.scrollIntoView({ behavior: "smooth", block: "center" });
        }
        return;
      }
    }
    if (!draft.multiSend && !recipient.fullName.trim()) {
      const err = "Please provide the recipient's full name.";
      invalidField("shipping-name",err);
      trackJourneyEvent("address_validation_failed", {
        errorCategory: "missing_recipient_name",
        fieldName: "recipient.fullName",
      });
      return;
    }
    if (!draft.multiSend && !isAddressDeferred) {
      if (!recipient.street1.trim()) {
        const err = "Please provide the recipient's street address.";
        invalidField("shipping-street1",err);
        trackJourneyEvent("address_validation_failed", {
          errorCategory: "missing_recipient_street",
          fieldName: "recipient.street1",
        });
        return;
      }
      const mailingRule = mailingOptions?.destinations.find((destination) => destination.countryCode === recipient.country);
      const needsRegion = isInternational ? Boolean(mailingRule?.regionRequired) : true;
      const needsPostal = isInternational ? Boolean(mailingRule?.postalCodeRequired) : true;
      if (!recipient.city.trim() || (needsRegion && !recipient.state.trim()) || (needsPostal && !recipient.zip.trim()) || (!isInternational && !validUSZip(recipient.zip))) {
        const err = isInternational ? "Please complete the required locality, region, and postal details for this destination." : "Please complete the recipient's City, State, and ZIP code.";
        if (isInternational) setAddressValidationError(err);
        else if (!recipient.city.trim()) invalidField("shipping-city","Enter a city.");
        else if (!recipient.state.trim()) invalidField("shipping-state","Choose a state.");
        else invalidField("shipping-zip","Enter a five-digit ZIP or ZIP+4.");
        trackJourneyEvent("address_validation_failed", {
          errorCategory: "missing_recipient_city_state_zip",
        });
        return;
      }
    }
    if (!sender.fullName.trim()) {
      const err = "Please provide your name for your return address.";
      invalidField("billing-name",err);
      trackJourneyEvent("address_validation_failed", {
        errorCategory: "missing_sender_name",
        fieldName: "sender.fullName",
      });
      return;
    }
    if (!isAddressDeferred && (!sender.street1.trim() || !sender.city.trim() || !sender.state.trim() || !validUSZip(sender.zip))) {
      if (!sender.street1.trim()) invalidField("billing-street1","Enter your street address.");
      else if (!sender.city.trim()) invalidField("billing-city","Enter your city.");
      else if (!sender.state.trim()) invalidField("billing-state","Choose your state.");
      else invalidField("billing-zip","Enter a five-digit ZIP or ZIP+4.");
      trackJourneyEvent("address_validation_failed", {
        errorCategory: "missing_sender_city_state",
      });
      return;
    }

    setAddressValidationError(null);
    if (isAddressDeferred) {
      emitJourneyMilestone("address_deferred", {
        reason: "sender_will_provide_later",
      }, { dedupeKey: "address_path" });
    } else {
      emitJourneyMilestone("address_confirmed", {
        hasReturnAddress: Boolean(sender.street1 && sender.city),
        hasRecipientStreet2: Boolean(recipient.street2),
        isMultiSend: Boolean(draft.multiSend),
        recipientCount: draft.multiSend ? draft.multiSend.recipients.length : 1,
      }, { dedupeKey: "address_path" });
    }
    initializeCheckout();
  };

  // Initialize PaymentIntent when advancing from address to pay
  const initializeCheckout = async (
    overrideOffer?: CheckoutOfferSource | null,
    allowDuringDiscountValidation = false,
    atRegularPrice = false
  ) => {
    if (personalNoteError(draft.note.text, salutation, signOff)) return false;
    if (!linkedOfferReady || !discoveryReady || (!atRegularPrice && !overrideOffer && pricePending)) return false;
    if (draft.coverChoiceRequired || (draft.accountImage && !accountTools.ready) || (draft.uploadSelection && (uploadHandoffLoading || !privatePreviewReady || verifiedUploadDesignId !== draft.uploadSelection.designId || verifiedUploadOwnerUid !== user?.uid))) {
      setCheckoutInitError(draft.coverChoiceRequired
        ? "Sign in to the account that saved this private card front, or choose a catalog front. Your note and addresses are still here."
        : "Please wait while we verify your private card front.");
      return false;
    }
    if (checkoutRequestInFlight.current || (discountRequestInFlight.current && !allowDuringDiscountValidation)) return false;
    const privateCheckoutEpoch = privateRequestEpochRef.current;
    const privateCheckoutIsStale = () => privateCheckoutEpoch !== privateRequestEpochRef.current || discoveryScope.current !== discoveryKey;
    const priorCheckoutBinding = orderId && viewToken ? { orderId, viewToken } : previousCheckoutProof();
    if (draft.multiSend && process.env.NEXT_PUBLIC_WEDDING_PORTAL_ENABLED === "true") markWeddingTransferAttempt(draft.multiSend.checkoutId);
    checkoutRequestInFlight.current = true;
    const requestedAddressRevision = addressRevision.current;
    setCheckoutInitError(null);
    setIsInitializingCheckout(true);
    // Invalidate the previous provider/order binding while the server recalculates
    // the current destination and offer. The prior offer remains visible until the
    // matching replacement response succeeds, but its payment form cannot submit.
    setClientSecret(null);
    // Batch edits need their prior capability to replace the frozen snapshot, including retries after a recoverable quote/hold failure.
    if (!draft.multiSend) {
      setOrderId("");
      setViewToken(null);
    }
    setIsFreeOrder(false);
    dispatch({ type: "SET_CHECKOUT_SNAPSHOT", payload: null });

    let checkoutHttpStatus: number | undefined;
    try {
      let source = overrideOffer === undefined ? pendingOffer : overrideOffer || undefined;
      let discountToApply: CheckoutPromotionPreview | null = null;
      if (source && !priorCheckoutBinding && overrideOffer === undefined) {
        const promotion = await previewCheckoutPromotion(previewBasket, source, await checkoutActorToken(user));
        source = promotion.source;
        if (!promotion.result.valid) {
          if (!promotion.result.price) throw new Error(promotion.result.error || "Your offer could not be checked. Please try again.");
          setOfferNotice(promotion.result);
          source = undefined;
        } else {
          setOfferNotice(null);
          discountToApply = promotion.result;
        }
      }

      // An account/cover transition during discount validation must not submit
      // the old private design to checkout.
      if (privateCheckoutIsStale()) return false;

      trackJourneyEvent("checkout_requested", {
        amountInCents: currentDisplayTotalCents,
        hasDiscount: Boolean(source),
        isAddressDeferred,
        isMultiSend: Boolean(draft.multiSend),
        recipientCount: draft.multiSend ? draft.multiSend.recipients.length : 1,
      });

      const fullHandwrittenMessage = composeRecipientMessage(
        { salutation, text: draft.note.text, signOff, style: draft.note.style || "hwDavid" },
        { mode: "inherit" },
      );

      const recParts = recipient.fullName.trim().split(/\s+/);
      const recipientFirstName = recParts[0] || "";
      const recipientLastName = recParts.slice(1).join(" ") || "";

      const senderParts = sender.fullName.trim().split(/\s+/);
      const senderFirstName = senderParts[0] || "";
      const senderLastName = senderParts.slice(1).join(" ") || "";

      const accountToken = await checkoutActorToken(user);
      if (privateCheckoutIsStale()) return false;
      const requestedSecondCard = atRegularPrice ? "baseline" : secondCard;
      const requestCheckout = (offer?: CheckoutOfferSource) => fetch("/api/checkout/create-intent", {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(accountToken ? { Authorization: `Bearer ${accountToken}` } : {}) },
        body: JSON.stringify({
          ...(!draft.multiSend ? {
            checkoutDraftKey: checkoutDraftKey("draft_" + draft.createdAt),
            ...(wasRestored && priorCheckoutBinding ? { previousCheckout: priorCheckoutBinding } : {}),
          } : {}),
          occasion: currentCard.occasion,
          ...((draft.uploadSelection || draft.accountImage) ? {} : { frontImageUrl: currentCard.imageUrl }),
          ...(draft.uploadSelection ? { uploadDesign: draft.uploadSelection } : {}),
          ...(draft.accountImage ? {accountImage:draft.accountImage} : {}),
          printedMessage: "",
          handwrittenNote: fullHandwrittenMessage,
          ...(!draft.multiSend ? { noteFields: { text:draft.note.text, salutation, signOff } } : {}),
          ...(draft.multiSend ? { multiSend: {
            version: 1,
            checkoutId: draft.multiSend.checkoutId,
            note: { salutation, text: draft.note.text, signOff, style: draft.note.style || "hwDavid" },
            recipients: draft.multiSend.recipients.map((item) => ({
              id: item.id,
              ...(item.householdAcknowledgedWith?.length ? { householdAcknowledgedWith: item.householdAcknowledgedWith } : {}),
              address: {
                firstName: item.address.name.trim().split(/\s+/)[0] || "",
                lastName: item.address.name.trim().split(/\s+/).slice(1).join(" "),
                street1: item.address.addressLine1,
                street2: item.address.addressLine2 || undefined,
                city: item.address.city,
                state: item.address.state,
                zip: item.address.zip,
                country: item.address.country || "US",
              },
              greeting: item.greeting,
              greetingAcknowledgement: item.greetingAcknowledgement,
            })),
          } } : {}),
          ...(priorCheckoutBinding ? { replaces: priorCheckoutBinding } : {}),
          fontStyleId: draft.note.style || "hwDavid",
          addressDeferred: isAddressDeferred,
          address_deferred: isAddressDeferred,
          recipientAddress: {
            firstName: recipientFirstName,
            lastName: recipientLastName,
            street1: recipient.street1,
            street2: recipient.street2 || undefined,
            city: recipient.city,
            state: recipient.state,
            zip: recipient.zip,
            country: recipient.country || "US",
          },
          returnAddress: {
            firstName: senderFirstName,
            lastName: senderLastName,
            street1: sender.street1,
            street2: sender.street2 || undefined,
            city: sender.city,
            state: sender.state,
            zip: sender.zip,
            country: sender.country || "US",
          },
          customerEmail,
          contactPolicyVersion: 1,
          ...(accountLinks.occasionId ? {accountOccasionId:accountLinks.occasionId,accountContactId:accountLinks.contactId} : {}),
          discountCode: offer?.code,
          offerReference: offer?.reference,
          secondCard: requestedSecondCard,
          socialAttribution: readSocialAttribution(),
          attribution: getStoredAttribution() || undefined,
          followupLink: getStoredFollowupLink(),
          sessionId: getSessionId(),
          experienceVersion: draft.experienceVersion || "candidate_v1",
        }),
      });

      // The server may finish an already-submitted request after signout. Ignore
      // its response so it cannot restore the previous account's payment UI.
      if (privateCheckoutIsStale()) return false;

      let res = await requestCheckout(source);
      let data = await res.json();
      if (privateCheckoutIsStale()) return false;
      if (!res.ok && source && typeof data.reason === "string" && data.reason !== "rate_limit") {
        setOfferNotice({ valid: false, reason: data.reason, error: data.error, price: data.price });
        source = undefined;
        discountToApply = null;
        res = await requestCheckout();
        data = await res.json();
        if (privateCheckoutIsStale()) return false;
      }
      if (!res.ok && requestedSecondCard === "offer" && !source && (data.reason && data.reason !== "rate_limit" || /OFFER_QUOTE_EXPIRED|CHECKOUT_RETIRED/.test(data.code || ""))) {
        const message = data.error || "Your $2 thank-you is unavailable.";
        setSecondCardPriceChange({ key: priceScope, message });
        throw new Error(message);
      }
      checkoutHttpStatus = res.status;
      if (res.status === 409 && data.code === "CHECKOUT_ALREADY_IN_PROGRESS" && data.orderId && data.viewToken) {
        window.location.assign(checkoutOrderPath(data.orderId, data.viewToken));
        return false;
      }
      if (!res.ok) {
        if (typeof data.orderPath === "string" && (data.code === "MULTI_SEND_PAYMENT_CLOSED" || data.code === "MULTI_SEND_LATE_PAYMENT")) {
          window.location.assign(data.orderPath);
          return false;
        }
        const erroredRecipient = typeof data.recipientId === "string" ? draft.multiSend?.recipients.find(r => r.id === data.recipientId) : undefined;
        if (erroredRecipient && ["RECIPIENT_MESSAGE_TOO_LONG","RECIPIENT_NOTE_INVALID","RECIPIENT_GREETING_MISMATCH"].includes(data.code)) {
          setReviewEditGreetingId(erroredRecipient.id);
          setAddressValidationError(data.error || `Review ${erroredRecipient.address.name || "this recipient"}'s greeting.`);
          setStep("address"); dispatch({ type: "SET_STEP", payload: "address" });
        } else if (erroredRecipient) {
          setEditBatchAddressId(erroredRecipient.id);
          const prefix = `Recipient ${erroredRecipient.id}:`;
          const visibleError = typeof data.error === "string" && data.error.startsWith(prefix)
            ? `${erroredRecipient.address.name || "Recipient"}:${data.error.slice(prefix.length)}`
            : data.error || "Review this recipient's address.";
          setAddressValidationError(visibleError);
          setStep("address"); dispatch({ type: "SET_STEP", payload: "address" });
        }
        if (erroredRecipient) {
          setCheckoutInitError(null);
          return false;
        }
        throw new Error(data.error || "Failed to initialize payment gateway.");
      }
      if (requestedAddressRevision !== addressRevision.current) {
        throw new Error("The recipient address changed while checkout was updating. Please review it and try again.");
      }

      if (requestedSecondCard === "offer" && !source && data.discountAmountInCents !== 200) {
        const message = "Your $2 thank-you could not be confirmed for this payment.";
        setSecondCardPriceChange({ key: priceScope, message });
        throw new Error(message);
      }

      const decision = evaluateCheckoutInitTransition(true);
      if (!decision.canAdvance) {
        throw new Error(decision.errorMessage || "Unable to proceed to payment.");
      }

      setOrderId(data.orderId);
      if (data.viewToken) {
        setViewToken(data.viewToken);
      }
      if (typeof window !== "undefined") {
        try {
          sessionStorage.setItem("smn_checkout_order_id", data.orderId);
          if (data.viewToken) {
            sessionStorage.setItem("smn_checkout_view_token", data.viewToken);
            sessionStorage.setItem(`order_token_${data.orderId}`, data.viewToken);
          }
        } catch {
          // ignore
        }
      }
      setClientSecret(data.clientSecret);
      setPublishableKey(data.publishableKey || null);
      setCheckoutReviewMode({
        paymentMode: ["live", "stripe_test", "local_mock"].includes(data.paymentMode) ? data.paymentMode : null,
        stagingReviewOnly: typeof data.stagingReviewOnly === "boolean" ? data.stagingReviewOnly : undefined,
      });
      setIsMockCheckout(Boolean(data.isMock));
      setIsFreeOrder(Boolean(data.isFree));
      setAmountInCents(data.quote?.totalCents ?? data.finalAmountInCents ?? data.amountInCents ?? 900);
      setCheckoutPrice(data.price || null);
      const appliedSecondCard = requestedSecondCard === "offer" && !source && data.discountAmountInCents === 200;
      const applied = (source && data.discountCode) || appliedSecondCard ? {
        code: appliedSecondCard ? "" : data.discountCode,
        secondCard: appliedSecondCard,
        privateOffer: appliedSecondCard || Boolean(source?.reference),
        type: discountToApply?.type || "FIXED_AMOUNT" as const,
        value: discountToApply?.value || data.discountAmountInCents || 0,
        discountAmountInCents: data.discountAmountInCents || 0,
        finalAmountInCents: data.amountInCents,
        isFree: Boolean(data.isFree),
      } : null;
      setAppliedDiscount(applied);
      setSecondCardPriceChange(null);
      if (applied) setOfferNotice(null);
      setCheckoutInitError(null);

      emitJourneyMilestone("checkout_created", {
        orderId: data.orderId,
        isMock: Boolean(data.isMock),
        isFree: Boolean(data.isFree),
        amountInCents: data.quote?.totalCents ?? data.finalAmountInCents ?? data.amountInCents ?? 900,
        isMultiSend: Boolean(draft.multiSend),
        recipientCount: draft.multiSend ? draft.multiSend.recipients.length : 1,
      }, { orderId: data.orderId, scopeSuffix: `order:${data.orderId}` });
      trackGA4AddShippingInfo({
        itemId: currentCard.presetId || "card",
        itemName: currentCard.title,
        price: (data.quote?.totalCents ?? data.finalAmountInCents ?? data.amountInCents ?? 900) / 100,
        shippingTier: isInternational ? "International mailing" : "USPS First Class",
      });

      setStep("pay");
      dispatch({ type: "SET_STEP", payload: "pay" });
      if (typeof window !== "undefined") {
        const currentDepth = typeof window.history.state?.smnDepth === "number" ? window.history.state.smnDepth : 0;
        const nextDepth = currentDepth + 1;
        const nextUrl = getStepUrl("pay");
        window.history.pushState(
          { ...(window.history.state || {}), smnStep: "pay", smnDepth: nextDepth },
          "",
          nextUrl
        );
        scrollToStep("instant");
      }
      return true;
    } catch (err) {
      if (privateCheckoutIsStale()) return false;
      const msg =
        err instanceof Error
          ? err.message
          : "Payment is temporarily unavailable. Your card and message are saved. Please try again shortly.";
      console.warn("Notice initializing checkout intent:", msg);
      trackEventV2("checkout_failed", { httpStatus: checkoutHttpStatus, errorCategory: checkoutHttpStatus && checkoutHttpStatus >= 400 && checkoutHttpStatus < 500 ? "validation" : checkoutHttpStatus ? "server_or_checkout_state" : "network_or_preflight" });
      evaluateCheckoutInitTransition(false);
      setCheckoutInitError(msg);
      return false;
    } finally {
      checkoutRequestInFlight.current = false;
      setIsInitializingCheckout(false);
    }
  };

  const handleApplyDiscount = async (code: string) => {
    if (discountRequestInFlight.current || checkoutRequestInFlight.current) return { success: false, error: "Checkout is updating. Please try again." };
    discountRequestInFlight.current = true;
    const requestEpoch = privateRequestEpochRef.current;
    trackJourneyEvent("discount_apply_requested", {});
    try {
      const { result, source } = await previewCheckoutPromotion(previewBasket, { code }, await checkoutActorToken(user));
      if (requestEpoch !== privateRequestEpochRef.current) return { success: false, error: "Your checkout changed. Check the code again." };
      if (!source || !result.price || result.reason === "unavailable") {
        trackJourneyEvent("discount_rejected", { rejectionReason: result.reason || "unavailable" });
        return { success: false, error: result.error || "This offer is unavailable." };
      }
      rememberOffer(source);
      setOfferNotice(result.valid ? null : result);
      if (step === "pay" && (result.valid || appliedDiscount)) {
        if (!await initializeCheckout(result.valid ? source : null, true)) return { success: false, error: "Unable to update your payment. Retry checkout before paying." };
      }
      if (result.valid) trackJourneyEvent("discount_applied", {
        discountType: result.type || "fixed_amount",
        amountSavedInCents: result.price.discountCents,
        finalAmountInCents: result.price.totalCents,
      });
      return { success: true };
    } catch {
      trackJourneyEvent("discount_rejected", { rejectionReason: "network_error" });
      return { success: false, error: "Unable to apply promo code." };
    } finally {
      discountRequestInFlight.current = false;
    }
  };

  const handleRemoveDiscount = async () => {
    if (discountRequestInFlight.current || checkoutRequestInFlight.current) return;
    discountRequestInFlight.current = true;
    try {
      if (step === "pay" && appliedDiscount && !await initializeCheckout(null, true, true)) return;
      dispatch({ type: "SET_SECOND_CARD_PREFERENCE", payload: "regular" });
      rememberOffer();
      setOfferNotice(null);
      setVerificationMessage("");
      setAppliedDiscount(null);
      trackJourneyEvent("discount_removed", {});
    } finally {
      discountRequestInFlight.current = false;
    }
  };

  useEffect(() => {
    if (!isLoaded || authLoading || linkedOfferRead.current || typeof window === "undefined") return;
    linkedOfferRead.current = true;
    const link = window.smnLinkedOffer;
    const code = extractOfferCodeFromUrlParams(new URL(window.location.href).searchParams);
    if (!link && !code) { setLinkedOfferReady(true); return; }
    if (code) {
      const clean = new URL(window.location.href);
      for (const parameter of ["discount", "code", "promo"]) clean.searchParams.delete(parameter);
      window.history.replaceState(window.history.state, "", clean.pathname + clean.search + clean.hash);
    }
    void (async () => {
      const requestEpoch = privateRequestEpochRef.current;
      const reference = link ? await link : null;
      if (requestEpoch !== privateRequestEpochRef.current) { setLinkedOfferReady(true); return; }
      if (reference) rememberOffer({ reference });
      else if (code) await handleApplyDiscount(code);
      else {
        rememberOffer();
        setOfferNotice({ valid: false, reason: "unavailable", error: "This offer is unavailable." });
      }
      setLinkedOfferReady(true);
    })();
  }, [isLoaded, authLoading]);

  useEffect(() => {
    if (!isLoaded || !discoveryReady || !linkedOfferReady || discoveredPrice.message && !pendingOffer || step === "pay" || draft.completed) return;
    let active = true;
    const current = () => active && currentPriceScope.current === priceScope;
    const failPrice = (message: string) => {
      if (current() && secondCard === "offer" && !pendingOffer) setSecondCardPriceChange({ key: priceScope, message });
    };
    const timer = window.setTimeout(() => {
      failPrice("We couldn’t confirm your $2 thank-you.");
      active = false;
    }, 5000);
    void (async () => {
      try {
        const token = await checkoutActorToken(user);
        if (!current()) return;
        const { result, source } = await previewCheckoutPromotion(previewBasket, pendingOffer, token);
        if (!current()) return;
        if (pendingOffer && source?.reference && source.reference !== pendingOffer.reference) rememberOffer(source);
        if (pendingOffer) setOfferNotice(result.valid ? null : result);
        if (secondCard === "offer" && !pendingOffer && (!result.valid || result.price?.discountCents !== 200)) {
          failPrice(result.error || "We couldn’t confirm your $2 thank-you.");
        } else if (result.price) {
          setCheckoutPrice(result.price);
          setPreviewScope(priceScope);
          setSecondCardPriceChange(null);
        }
      } catch {
        failPrice("We couldn’t confirm your $2 thank-you.");
      } finally { window.clearTimeout(timer); }
    })();
    return () => { active = false; window.clearTimeout(timer); };
  }, [isLoaded, discoveryReady, linkedOfferReady, priceScope, discoveredPrice.message, step, draft.completed]);

  const onVerifyOffer = async () => {
    setVerificationMessage("");
    if (!user) { setOfferAuthOpen(true); return; }
    try {
      const refreshed = await reloadUserAndRefreshToken();
      if (refreshed.emailVerified) { verifiedOfferRefresh.current = refreshed.uid; await initializeCheckout(); return; }
      await sendVerificationEmail(getStepUrl("pay"));
      setVerificationMessage("Check your inbox for the verification link. You can return here to use the offer.");
    } catch {
      setVerificationMessage("Verification couldn’t be checked. Please try again.");
    }
  };

  useEffect(() => {
    const identityRequired = ["identity_required", "sender_required"].includes(offerNotice?.reason?.toLowerCase() || "");
    if (step !== "pay" || !pendingOffer || !identityRequired || !user?.emailVerified || checkoutRequestInFlight.current || verifiedOfferRefresh.current === user.uid) return;
    verifiedOfferRefresh.current = user.uid;
    void initializeCheckout();
  }, [step, offerNotice?.reason, user?.emailVerified, user?.uid, draft.discountCode, draft.offerReference, isInitializingCheckout]);

  // Payment success handler (server records verified telemetry)
  const handlePaymentSuccess = (
    completedOrderId: string,
    returnedViewToken?: string | null,
    status?: string | null
  ) => {
    clearSecondCardIntent();
    setOrderId(completedOrderId);
    const finalToken = returnedViewToken || viewToken;
    if (finalToken) {
      setViewToken(finalToken);
    }
    if (status) {
      setFulfillmentStatus(status);
    }
    setIsOrderConfirmed(true);
    dispatch({ type: "MARK_COMPLETED" });


    setHasCustomUserEdits(false);
    setRestoredToast(false);

    if (typeof window !== "undefined") {
      try {
        localStorage.removeItem(`smn_active_draft_v2_${targetOccasionSlug}`);
        localStorage.removeItem("smn_active_draft_v2");
        localStorage.removeItem("hasCustomUserEdits");
        localStorage.removeItem(`hasCustomUserEdits_${targetOccasionSlug}`);
        sessionStorage.removeItem("smn_draft_hydrated");
        sessionStorage.setItem("smn_completed_order_id", completedOrderId);
        if (finalToken) {
          sessionStorage.setItem("smn_completed_view_token", finalToken);
          sessionStorage.setItem(`order_token_${completedOrderId}`, finalToken);
        }
      } catch {
        // ignore
      }
    }
  };

  // Discard draft contents and tab hints. The new draft can discover an unspent browser grant.
  const resetEntireFlow = () => {
    privateRequestEpochRef.current += 1;
    currentPriceScope.current = "";
    discoveryScope.current = "";
    clearSecondCardIntent();
    setCheckoutPrice(null);
    setSecondCardPriceChange(null);
    setOfferNotice(null);
    clearCheckoutDraftKey("draft_" + draft.createdAt);
    telemetryDraftIdRef.current = null;
    emittedMilestonesRef.current.clear();
    customerEmailEdited.current = true;
    setCustomerEmail("");
    setPaymentInFlight(false);
    clearDraft();
    setIsOrderConfirmed(false);
    setStep("card");
    setIsAddressDeferred(false);
    setAddressValidationError(null);
    setSalutation("");
    setSignOff("");
    setAccountLinks({});
    setRecipient({
      fullName: "",
      street1: "",
      street2: "",
      city: "",
      state: "",
      zip: "",
    });
    setDomesticRecipient({ fullName: "", street1: "", street2: "", city: "", state: "", zip: "" });
    setInternationalRecipient(null);
    setSender({
      fullName: "",
      street1: "",
      city: "",
      state: "",
      zip: "",
    });
    setOrderId("");
    setViewToken(null);
    setFulfillmentStatus(null);
    setClientSecret(null);
    setPublishableKey(null); setCheckoutReviewMode({});
    setIsMockCheckout(false);
    setIsFreeOrder(false);
    setAmountInCents(900);
    setAppliedDiscount(null);
    setCheckoutInitError(null);
    setHasCustomUserEdits(false);
    setRestoredToast(false);

    if (typeof window !== "undefined") {
      try {
        localStorage.removeItem(`smn_active_draft_v2_${targetOccasionSlug}`);
        localStorage.removeItem("smn_active_draft_v2");
        localStorage.removeItem("hasCustomUserEdits");
        localStorage.removeItem(`hasCustomUserEdits_${targetOccasionSlug}`);
        sessionStorage.removeItem("smn_checkout_order_id");
        sessionStorage.removeItem("smn_checkout_view_token");
        sessionStorage.removeItem("smn_completed_order_id");
        sessionStorage.removeItem("smn_completed_view_token");
        sessionStorage.removeItem("smn_draft_hydrated");
        const nextUrl = getStepUrl("card");
        window.history.replaceState(
          { ...(window.history.state || {}), smnStep: "card", smnDepth: 0 },
          "",
          nextUrl
        );
      } catch {
        // ignore
      }
      scrollToStep("smooth");
    }
  };

  function switchPersonalCard(reopen: boolean) {
    if (paymentInFlight || isInitializingCheckout || isOrderConfirmed || draft.completed) return;
    if (multiSendUnsavedRef.current) {
      setAddressValidationError("Save or cancel the open recipient editor before switching cards.");
      multiSendEditorFocusRef.current?.();
      return;
    }
    if (!window.confirm(reopen ? "Reopen the previous card? Your current card will take its place in this tab."
      : "Start a new card? Your previous card will be available in this tab for up to 24 hours.")) return;
    try {
      const slot = previousCard(sessionStorage, entryKey);
      const previous = reopen ? slot.read() : null;
      if (reopen && !previous) {
        setCanReopen(false);
        window.alert("That draft has expired. Your current card is still open.");
        return;
      }
      if (!slot.save(draft)) throw Error("storage");
      if (!previous) {
        setCanReopen(true);
        resetEntireFlow();
        return;
      }
      if (!saveDraft(previous, sessionStorage)) {
        slot.save(previous);
        throw Error("storage");
      }
      const next = previous.currentStep === "address" || previous.currentStep === "note" ? previous.currentStep : "card";
      window.location.replace(getStepUrl(next));
    } catch {
      window.alert("This tab couldn’t save a copy. Keep editing your current card here.");
    }
  }

  // Auto-resume checkout intent on pay-step refresh if not already initialized
  useEffect(() => {
    if (
      isLoaded &&
      linkedOfferReady && discoveryReady && !priceMessage &&
      step === "pay" &&
      !authLoading &&
      !draft.coverChoiceRequired &&
      (!draft.accountImage || accountTools.ready) &&
      (!draft.uploadSelection || (
        privatePreviewReady && !uploadHandoffLoading &&
        verifiedUploadDesignId === draft.uploadSelection.designId &&
        verifiedUploadOwnerUid === user?.uid
      )) &&
      !orderId &&
      !isFreeOrder &&
      !clientSecret &&
      !isInitializingCheckout &&
      !checkoutInitError &&
      !isOrderConfirmed
    ) {
      initializeCheckout();
    }
  }, [isLoaded, linkedOfferReady, discoveryReady, priceMessage, authLoading, step, orderId, isFreeOrder, clientSecret, isInitializingCheckout, checkoutInitError, isOrderConfirmed, appliedDiscount, draft.discountCode, draft.offerReference, draft.appliedOffer, draft.uploadSelection, draft.coverChoiceRequired, draft.accountImage, accountTools.ready, privatePreviewReady, uploadHandoffLoading, verifiedUploadDesignId, verifiedUploadOwnerUid, user?.uid]);

  const noteProblem = personalNoteError(draft.note.text, salutation, signOff);
  const [restoredNoteError, setRestoredNoteError] = useState("");
  useEffect(() => {
    if (!isLoaded || !historyReady || isOrderConfirmed || draft.completed || paymentInFlight) return;
    if (!noteProblem) { setRestoredNoteError(""); return; }
    if (step !== "address" && step !== "pay") return;
    setRestoredNoteError(noteProblem);
    setStep("note");
    dispatch({type:"SET_STEP",payload:"note"});
    window.history.replaceState({...window.history.state,smnStep:"note"},"",getStepUrl("note"));
    scrollToStep("smooth");
  }, [step, isLoaded, historyReady, isOrderConfirmed, draft.completed, paymentInFlight, noteProblem, dispatch]);

  if (!isLoaded) {
    return (
      <div className="min-h-screen bg-stone-50 flex items-center justify-center p-8">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-2 border-stone-300 border-t-emerald-700 rounded-full animate-spin mx-auto" />
          <p className="text-xs uppercase tracking-widest text-stone-500">
            Initializing draft...
          </p>
        </div>
      </div>
    );
  }

  // Render Post-Purchase Confirmation (Step 5)
  if (isOrderConfirmed) {
    return (
      <div className={`min-h-screen bg-[#FAF8F5] text-stone-900 flex flex-col antialiased ${embedded ? "rounded-3xl border border-stone-200/90 shadow-xs overflow-hidden" : ""}`}>
        {!embedded && <FlowHeader showClearDraft={false} onClearDraft={resetEntireFlow} orderTotalCents={amountInCents} resetDisabled={isOrderConfirmed || paymentInFlight} />}
        <main className="flex-1 max-w-6xl lg:max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full">
          <Step5Confirmation
            cardQuantity={draft.multiSend?.recipients.length || 1}
            orderId={orderId}
            viewToken={viewToken}
            fulfillmentStatus={fulfillmentStatus || undefined}
            cardTitle={currentCard.title}
            cardUrl={currentCard.imageUrl}
            occasion={currentCard.occasion}
            salutation={salutation}
            bodyNote={draft.note.text}
            signOff={signOff}
            fontClass={activeFont.fontClass}
            recipient={recipient}
            sender={sender}
            customerEmail={customerEmail}
            amountInCents={amountInCents}
            onSendAnotherCard={(mode) => startSecondCard({
              name: sender.fullName, addressLine1: sender.street1, addressLine2: sender.street2,
              city: sender.city, state: sender.state, zip: sender.zip, country: sender.country,
            }, customerEmail, mode)}
            isPreviewHold={isInternational && Boolean(mailingOptions?.previewAvailable)}
            isAddressDeferred={isAddressDeferred || !recipient.street1?.trim()}
          />
        </main>
      </div>
    );
  }

  return (
    <div ref={embedded ? embeddedFlow : undefined} className={`min-h-screen bg-white text-stone-900 flex flex-col antialiased relative ${embedded ? "scroll-mt-20 rounded-3xl border border-stone-200/90 shadow-xs overflow-hidden" : ""}`}>
      {/* 1. COMPACT SENDMYNOTES FLOW HEADER (suppressed when embedded in an occasion/scenario landing page with its own navbar) */}
      {!embedded && <FlowHeader showClearDraft={true} onClearDraft={resetEntireFlow} orderTotalCents={step === "pay" && orderId && !pricePending ? amountInCents : undefined} resetDisabled={paymentInFlight || isOrderConfirmed} />}

      {recoveryStatus && <p role="status" className="mx-auto w-full max-w-6xl px-4 pt-3 text-sm text-emerald-950">{recoveryStatus}</p>}
      {priceMessage && !isOrderConfirmed && <div role="alert" className="mx-auto w-full max-w-4xl px-4 pt-3 text-sm">
        <p>{priceMessage} Your draft is saved.</p>
        <button type="button" className="min-h-11 underline mr-4" disabled={isInitializingCheckout} onClick={() => {
          setCheckoutInitError(null);
          setDiscoveryAttempt(attempt => attempt + 1);
        }}>Check again</button>
        <button type="button" className="min-h-11 underline" disabled={isInitializingCheckout} onClick={() => {
          dispatch({ type: "SET_SECOND_CARD_PREFERENCE", payload: "regular" });
          setCheckoutInitError(null);
          setCheckoutPrice(null);
        }}>Review the regular price</button>
      </div>}
      {secondCard === "offer" && !pendingOffer && !isOrderConfirmed && !pricePending && checkoutPrice?.discountCents === 200 && step !== "pay" &&
        <p role="status" className="mx-auto w-full max-w-6xl px-4 pt-3 text-sm text-emerald-950">Your $2 thank-you is applied to this U.S. order.</p>}
      {homeDraftAvailable && entryKey.startsWith("occasion:") && step==="card" &&
        <p className="mx-auto max-w-6xl px-4 pt-3 text-sm text-emerald-950">
          You also have a saved card. <a className="underline" href="/">Resume your earlier card</a>
        </p>}
      {/* RESTORED DRAFT HYDRATION TOAST */}
      {(restoredToast || canReopen) && !isOrderConfirmed && !draft.completed && (
        <div className="mx-auto w-full max-w-6xl px-4 pt-3 sm:px-6 lg:max-w-7xl lg:px-8">
          <div role="status" aria-live="polite" className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-950">
            <div className="flex flex-wrap items-center gap-3">
              {restoredToast && <>
                <span>Welcome back. Your card was restored. {saveLocation === "device" ? "Changes are saved on this device." : saveLocation === "tab" ? "Keep this tab open to retain your work." : "Device saving is unavailable. Keep this page open."}</span>
                <button type="button" className="underline" onClick={()=>setRestoredToast(false)}>Continue</button>
                {!canReopen && <button type="button" className="underline" disabled={paymentInFlight || isInitializingCheckout} onClick={()=>switchPersonalCard(false)}>Start new</button>}
              </>}
              {canReopen && <button type="button" className="underline" disabled={paymentInFlight || isInitializingCheckout} onClick={()=>switchPersonalCard(true)}>Reopen previous card in this tab</button>}
            </div>
          </div>
        </div>
      )}

      {/* 2. PROGRESS INDICATOR: CARD / NOTE / ADDRESS / PAY */}
      {draft.coverChoiceRequired && (
        <div className="mx-auto mt-3 flex w-full max-w-3xl flex-col gap-3 px-4 sm:flex-row sm:items-center sm:justify-between" role="status" aria-live="polite">
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-relaxed text-amber-950">
            {uploadHandoffError || "This private card front is hidden after an account change. Sign in to the account that saved it, or choose a catalog front. Your note and addresses are still here."}
          </p>
          <button type="button" onClick={() => { setStep("card"); dispatch({ type: "SET_STEP", payload: "card" }); }} className="min-h-11 shrink-0 rounded-xl border border-stone-300 bg-white px-4 text-sm font-semibold text-stone-800 hover:bg-stone-50 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-emerald-700">
            Choose a catalog front
          </button>
        </div>
      )}
      <AccountBuilderTools tools={accountTools} signedIn={Boolean(user)} disabled={paymentInFlight||isOrderConfirmed||isInitializingCheckout} />
      <ProgressIndicator currentStep={step} onBack={handleProgressBack} />
      {!draft.coverChoiceRequired && (uploadHandoffLoading || uploadHandoffError) && <div className="mx-auto mt-3 max-w-3xl px-4"><p role={uploadHandoffError ? "alert" : "status"} className={`rounded-xl px-4 py-3 text-sm ${uploadHandoffError ? "bg-amber-50 text-amber-900" : "bg-stone-50 text-stone-600"}`}>{uploadHandoffError || "Checking your private card front…"}</p></div>}

      {/* 3. STEP CONTENT */}
      <main className="flex-1 w-full">
        {step === "card" && (
          <EntryCardStep
            selectedDesign={draft.selectedDesign?.source === "account" ? (accountTools.ready ? {...draft.selectedDesign,imageUrl:accountTools.previewUrl,title:accountTools.previewTitle} : null) : draft.selectedDesign?.source === "upload" && !privatePreviewReady ? null : draft.selectedDesign}
            onSelectDesign={handleSelectPreset}
            onAcceptAndContinue={() => handleStepTransition("note")}
            initialOccasion={occasionParam}
            showCustomCoverTile={pickerEligible && coverAssignment?.variant === "treatment"}
            onCustomCoverTileImpression={recordTileImpression}
            onOpenCustomArt={openCustomArt}
            lastCustomArtwork={draft.lastCustomArtwork}
            onRestoreCustomArt={handleRestoreCustomArt}
            onEditPrivateArt={draft.uploadSelection && privatePreviewReady && verifiedUploadOwnerUid === user?.uid && !paymentInFlight ? () => { window.location.assign(`/create/upload?editDesign=${encodeURIComponent(draft.uploadSelection!.designId)}&returnTo=builder`); } : undefined}
          />
        )}

        {step === "note" && (
          <div className="max-w-6xl lg:max-w-7xl mx-auto px-4 sm:px-6 py-4 lg:py-6 pb-28 lg:pb-8">
            {restoredNoteError && <p role="alert" className="text-sm text-rose-800 mb-2">{restoredNoteError}</p>}
            <Step2NoteComposition
              isMultiSend={Boolean(draft.multiSend)}
              amountInCents={pricePending ? null : currentDisplayTotalCents}
              discountApplied={Boolean(checkoutPrice?.discountCents || appliedDiscount)}
              hideFixedActionBar={false}
              salutation={salutation}
              onChangeSalutation={handleSalutationChange}
              bodyNote={draft.note.text}
              onChangeBodyNote={handleBodyNoteChange}
              signOff={signOff}
              onChangeSignOff={handleSignOffChange}
              fontStyleId={draft.note.style || "hwDavid"}
              onChangeFontStyleId={handleFontStyleChange}
              occasion={currentCard.occasion}
              cardTitle={currentCard.title}
              cardUrl={currentCard.imageUrl}
              scenarioSlug={scenarioSlug}
              onBack={handleProgressBack}
              onContinue={() => handleStepTransition("address")}
            />
          </div>
        )}

        {step === "address" && (
          <div className="max-w-6xl lg:max-w-7xl mx-auto px-4 sm:px-6 py-4 lg:py-6 pb-28 lg:pb-8 space-y-4">
            {addressValidationError && (
              <div role="alert" className="p-4 bg-amber-50 border border-amber-200 rounded-2xl flex items-center gap-2.5 text-xs text-amber-900 shadow-xs animate-in fade-in">
                <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>{addressValidationError}</span>
              </div>
            )}
            {checkoutInitError && (
              <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl flex items-center justify-between gap-4 text-xs text-rose-900 shadow-xs animate-in fade-in">
                <div className="flex items-center gap-2.5">
                  <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{checkoutInitError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => initializeCheckout()}
                  disabled={isInitializingCheckout}
                  className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 disabled:bg-rose-300 text-white font-semibold rounded-lg text-xs transition cursor-pointer shrink-0"
                >
                  {isInitializingCheckout ? "Connecting..." : "Try again"}
                </button>
              </div>
            )}
            <Step3EnvelopeAddressing
              multiSendEnabled={isMultiSendFeatureEnabled && !draft.multiSend}
              fieldIssue={fieldIssue}
              multiSendMode={Boolean(draft.multiSend)}
              previewRecipient={draft.multiSend?.recipients.find(r => r.id === multiSendPreviewId) ? toAddressData(draft.multiSend.recipients.find(r => r.id === multiSendPreviewId)!.address) : undefined}
              multiSendCardPreview={draft.multiSend ? (() => {
                const active = draft.multiSend.recipients.find(r => r.id === multiSendPreviewId) || draft.multiSend.recipients[0];
                const greetingChoice = multiSendPreviewUnsaved && multiSendPreviewGreeting !== null
                  ? { mode: "custom" as const, text: multiSendPreviewGreeting }
                  : (active?.greeting || { mode: "inherit" as const });
                return {
                  coverUrl: currentCard.imageUrl,
                  title: currentCard.title,
                  message: composeRecipientMessage(
                    { salutation, text: draft.note.text, signOff, style: draft.note.style || "hwDavid" },
                    greetingChoice,
                  ),
                  fontStyleId: draft.note.style || "hwDavid",
                  occasion: currentCard.occasion,
                  unsaved: multiSendPreviewUnsaved,
                };
              })() : undefined}
              onAddAnotherRecipient={addAnotherRecipient}
              recipientTools={<>
                <AccountRecipientPicker user={user} currentRecipient={accountContent.recipient||null} onChoose={(_address,contact)=>accountTools.chooseContact(contact)} disabled={paymentInFlight||isInitializingCheckout||isOrderConfirmed} />
                {showDeferredBatchPrompt && <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm"><p className="font-semibold">Multiple cards need complete addresses.</p><p className="mt-1 text-stone-700">Keep one recipient with the address link, or switch to entering complete addresses now.</p><div className="mt-3 flex flex-wrap gap-4"><button type="button" className="font-semibold underline" onClick={()=>setShowDeferredBatchPrompt(false)}>Keep one recipient</button><button type="button" className="font-semibold underline" onClick={()=>addAnotherRecipient(true)}>Switch to complete addresses</button></div></div>}
                {process.env.NEXT_PUBLIC_WEDDING_PORTAL_ENABLED === "true" && draft.multiSend && draft.multiSend.recipients.length >= 6 && (
                  <p className="text-sm text-stone-700">
                    For {draft.multiSend.recipients.length} U.S. cards, regular prices are ${draft.multiSend.recipients.length * 9} here
                    and ${draft.multiSend.recipients.length * 7 + 10} together in a studio. Review the new price, offers and timing before paying.
                  </p>
                )}
                {process.env.NEXT_PUBLIC_WEDDING_PORTAL_ENABLED === "true" && draft.multiSend && <TransferToWedding
                  draft={{...draft,note:{...draft.note,salutation,signOff},sender:{name:sender.fullName,addressLine1:sender.street1,addressLine2:sender.street2,city:sender.city,state:sender.state,zip:sender.zip,country:sender.country||"US"}}}
                  proof={orderId && viewToken ? {orderId,viewToken}:undefined} disabled={paymentInFlight||isInitializingCheckout||isOrderConfirmed} editing={()=>multiSendUnsavedRef.current} />}
                {draft.multiSend && <MultiSendAddressEditor value={draft.multiSend} onChange={updateMultiSend} onUndo={undoMultiSend} onEditMessage={handleProgressBack}
                  onUndoRemoval={undoRecipientRemoval} hasUndoRemoval={Boolean(draft.multiSendUndo)}
                  onRemove={removeMultiRecipient} defaultGreeting={salutation} bodyNote={draft.note.text} signOff={signOff} onPreviewRecipient={setMultiSendPreviewId}
                  onLivePreview={(id, greeting, unsaved) => { setMultiSendPreviewId(id); setMultiSendPreviewGreeting(greeting); setMultiSendPreviewUnsaved(unsaved); }}
                  editRecipientId={reviewEditGreetingId} onEditConsumed={() => setReviewEditGreetingId(null)}
                  openNewRecipient={openNewBatchRecipient} onOpenNewConsumed={() => setOpenNewBatchRecipient(false)}
                  editAddressId={editBatchAddressId} onAddressEditConsumed={() => setEditBatchAddressId(null)}
                  selectedPreviewId={multiSendPreviewId}
                  unsavedGuard={(unsaved, focus) => { multiSendUnsavedRef.current = unsaved; multiSendEditorFocusRef.current = focus || null; if (!unsaved && addressValidationError?.includes("Save or cancel the open recipient editor")) setAddressValidationError(null); }} />}
                {!draft.multiSend && draft.multiSendUndo && <button type="button" className="text-sm font-semibold text-emerald-800 underline" onClick={undoRecipientRemoval}>Undo recipient change</button>}
              </>}
              hideFixedActionBar={true}
              recipient={recipient}
              onChangeRecipient={handleUpdateRecipient}
              sender={sender}
              onChangeSender={handleUpdateSender}
              fontClass={activeFont.fontClass}
              isAddressDeferred={isAddressDeferred}
              mailingOptions={mailingOptions}
              isBusy={isInitializingCheckout}
              isInternational={isInternational}
              onSaveInternational={handleSaveInternationalRecipient}
              savedInternationalRecipient={internationalRecipient}
              onUseUSAddress={handleUseUSRecipient}
              displayTotalCents={pricePending ? null : currentDisplayTotalCents}
              onChangeAddressDeferred={value=>{setFieldIssue(null);setAddressValidationError(null);setCheckoutInitError(null);setIsAddressDeferred(value);}}
              onValidationError={(err) => setAddressValidationError(err)}
              onBack={handleProgressBack}
              onContinue={handleAddressSubmit}
            />
          </div>
        )}

        {step === "pay" && !noteProblem && discoveryReady && !priceMessage && !orderId && !checkoutInitError && <>
          <PersonalCheckoutTestNotice {...checkoutReviewMode} publishableKey={publishableKey} isMock={isMockCheckout} />
          <p role="status" className="mx-auto max-w-4xl p-4 text-sm">Checking your payment total…</p>
        </>}
        {step === "pay" && !noteProblem && discoveryReady && !priceMessage && (orderId || checkoutInitError) && !draft.coverChoiceRequired && (!draft.accountImage || accountTools.ready) && (!draft.uploadSelection || (privatePreviewReady && !uploadHandoffLoading && verifiedUploadDesignId === draft.uploadSelection.designId && verifiedUploadOwnerUid === user?.uid)) && (
          <div className="max-w-6xl lg:max-w-7xl mx-auto px-4 sm:px-6 py-4 lg:py-6 pb-28 lg:pb-8">
            <Step4ReviewAndPayment
              paymentMode={checkoutReviewMode.paymentMode}
              stagingReviewOnly={checkoutReviewMode.stagingReviewOnly}
              checkoutPrice={checkoutPrice}
              offerNotice={offerNotice}
              verificationMessage={verificationMessage}
              onVerifyOffer={() => { void onVerifyOffer(); }}
              onRefreshOffer={() => { void initializeCheckout(); }}
              onEditMultiGreeting={(id) => { setReviewEditGreetingId(id); setStep("address"); dispatch({ type: "SET_STEP", payload: "address" }); }}
              onPreviewMultiRecipient={(id) => { setMultiSendPreviewId(id); }}
              multiSendSelectedRecipientId={multiSendPreviewId}
              multiSendRecipients={draft.multiSend?.recipients.map((r) => ({ id: r.id, name: r.address.name, street1: r.address.addressLine1, street2: r.address.addressLine2, zip: r.address.zip, country: r.address.country, city: r.address.city, state: r.address.state, greeting: r.greeting.mode === "inherit" ? normalizeGreetingText(salutation || draft.multiSend?.note.salutation || "") : normalizeGreetingText(r.greeting.text) }))}
              isUpdatingCheckout={isInitializingCheckout || (!orderId && !checkoutInitError)}
              checkoutError={checkoutInitError}
              onRetryCheckout={() => { void initializeCheckout(); }}
              cardTitle={currentCard.title}
              cardUrl={currentCard.imageUrl}
              salutation={salutation}
              bodyNote={draft.note.text}
              signOff={signOff}
              fontClass={activeFont.fontClass}
              fontStyleId={draft.note.style || "hwDavid"}
              occasion={currentCard.occasion}
              recipient={recipient}
              sender={sender}
              customerEmail={customerEmail}
              onChangeCustomerEmail={(email) => {
                customerEmailEdited.current = true;
                setCustomerEmail(email);
                dispatch({ type: "SET_CHECKOUT_CONTACT", payload: { email, choice: email.trim() ? "provided" : "omitted" } });
              }}
              orderId={orderId}
              draftId={getTelemetryDraftId()}
              viewToken={viewToken}
              clientSecret={clientSecret}
              publishableKey={publishableKey}
              isMock={isMockCheckout}
              isFree={isFreeOrder}
              amountInCents={amountInCents}
              destinationCountry={recipient.country || "US"}
              onApplyDiscount={handleApplyDiscount}
              onRemoveDiscount={handleRemoveDiscount}
              appliedDiscount={appliedDiscount}
              onPaymentSuccess={handlePaymentSuccess}
              onPaymentStateChange={setPaymentInFlight}
              onBack={handleProgressBack}
            />
          </div>
        )}
        <AuthModal isOpen={offerAuthOpen} onClose={() => setOfferAuthOpen(false)} title="Verify to use this offer" subtitle="Sign in with a verified email to use these savings. Your card and addresses stay here." />
        <AccountBuilderActions tools={accountTools} signedIn={Boolean(user)} disabled={paymentInFlight||isOrderConfirmed||isInitializingCheckout} addressStep={step==="address"} />
      </main>

      {/* 4. PERSISTENT BOTTOM ACTION BAR (Steps 1 and 3) */}
      {step !== "pay" && step !== "note" && (
        <ActionBar
          priceDisplay={priceMessage ? "Review price" : checkingPrice ? "Checking price…" : draft.multiSend ? `$${(currentDisplayTotalCents / 100).toFixed(2)}` : isInternational || currentDisplayTotalCents !== 900 ? `$${(currentDisplayTotalCents / 100).toFixed(2)} total` : "$9 total"}
          priceSubtext={step === "card" && !draft.selectedDesign ? "Choose a design first" : draft.multiSend ? `${draft.multiSend.recipients.length} ${draft.multiSend.recipients.length === 1 ? "card" : "cards"} · $9 each` : isInternational ? "International mailing included" : "USPS mailing included"}
          primaryLabel={step === "card" ? "Write your note" : "Review & pay"}
          isLoading={isInitializingCheckout}
          isDisabled={step === "card" ? draft.coverChoiceRequired || !draft.selectedDesign || Boolean(draft.accountImage && !accountTools.ready) || Boolean(draft.uploadSelection && (uploadHandoffLoading || !privatePreviewReady || verifiedUploadDesignId !== draft.uploadSelection.designId || verifiedUploadOwnerUid !== user?.uid)) : pricePending}
          onPrimaryClick={() => {
            if (step === "card") {
              handleStepTransition("note");
            } else if (step === "address") {
              handleAddressSubmit();
            }
          }}
        />
      )}

      {/* 5. CUSTOM AI COMMISSION DRAWER */}
      <CustomAiCommissionDrawer
        savedArtwork={draft.customGeneration.status === "completed" && draft.customGeneration.resultImageUrl ? { imageUrl: draft.customGeneration.resultImageUrl, prompt: draft.customGeneration.prompt || "", occasion: draft.customGeneration.occasion || draft.selectedDesign?.occasion || currentCard.occasion } : null}
        onArtworkGenerated={art => {
          generatedHere.current = customArtEntry && pickerEligible ? { imageUrl: art.imageUrl, source: customArtEntry.source } : null;
          dispatch({ type: "SET_CUSTOM_GENERATION", payload: { status: "completed", resultImageUrl: art.imageUrl, prompt: art.prompt, occasion: art.occasion } });
        }}
        onGenerationOutcome={onGenerationOutcome}
        isOpen={Boolean(customArtEntry)}
        onClose={() => setCustomArtEntry(null)}
        onSelectCover={handleSelectCustomCover}
        currentOccasion={customArtEntry?.occasion || currentCard.occasion}
      />
    </div>
  );
}
