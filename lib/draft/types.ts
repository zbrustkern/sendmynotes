
import type { UploadSelection } from "@/lib/upload/contracts";
import type { AccountImageSelection } from "@/lib/account/contracts";

/**
 * Versioned Draft State & Content Model for SendMyNotes.
 * Implements S1-01 requirements:
 * - Versioned schema (schemaVersion)
 * - Required content separated from optional preferences
 * - Never stores sensitive keys (client secrets, card data, viewTokens)
 * - 24-hour expiry
 */

export const DRAFT_SCHEMA_VERSION = 1;
export const DRAFT_STORAGE_KEY = "sendmynotes_draft_v1";
export const DRAFT_EXPIRY_MS = 24 * 60 * 60 * 1000; // 24 hours

export interface SelectedDesign {
  presetId?: string;
  customId?: string;
  imageUrl: string;
  title: string;
  source: "preset" | "custom" | "upload" | "account";
  occasion?: string;
  accepted: boolean;
  uploadSelection?: UploadSelection;
}

export interface PrivateUploadRecovery {
  ownerUid: string;
  selection: UploadSelection;
}

export interface CustomGenerationState {
  status: "idle" | "generating" | "completed" | "failed";
  prompt?: string;
  resultImageUrl?: string;
  occasion?: string;
  error?: string;
}

export interface NoteDraft {
  salutation?: string;
  text: string;
  signOff?: string;
  style: string;
}

export interface AddressDraft {
  name: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  state: string;
  zip: string;
  country?: string;
}

/** A recipient-specific opening line; custom empty text explicitly means none. */
export type GreetingChoice = { mode: "inherit" } | { mode: "custom"; text: string };

/** Opt-in multi-send draft. The legacy `recipient` remains the single-send source. */
export interface MultiSendRecipientDraft {
  id: string;
  address: AddressDraft;
  greeting: GreetingChoice;
  greetingAcknowledgement?: import("../multi-send/contracts").GreetingAcknowledgement;
  householdAcknowledgedWith?: Array<{ id: string; addressKey: string }>;
}

export interface MultiSendDraft {
  version: 1;
  checkoutId: string;
  originWasDeferred?: boolean;
  note: NoteDraft;
  recipients: MultiSendRecipientDraft[];
}

export interface ScheduleDraft {
  sendDate?: string;
  isScheduled: boolean;
}

export interface AppliedOfferDraft {
  code: string;
  quoteId?: string;
  offerId?: string;
  offerVersion?: number;
  discountType: "PERCENTAGE" | "FIXED_AMOUNT";
  discountValue: number;
  discountAmountInCents: number;
  finalAmountInCents: number;
  isFree: boolean;
  quoteExpiresAt?: number;
  appliedAt: number;
}

export interface AttributionDraft {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  referrer?: string;
  landingPath?: string;
  clickId?: string;
}

export interface CheckoutContactDraft {
  email: string;
  choice: "untouched" | "provided" | "omitted";
}

/**
 * Required content needed to complete an order.
 */
export interface DraftRequiredContent {
  selectedDesign: SelectedDesign | null;
  note: NoteDraft;
  recipient: AddressDraft | null;
  multiSend?: MultiSendDraft | null;
  sender: AddressDraft | null;
}

/**
 * Optional preferences and transient context.
 */
export interface DraftOptionalPreferences {
  schedule: ScheduleDraft | null;
  discountCode: string | null;
  offerReference?: string | null;
  appliedOffer?: AppliedOfferDraft | null;
  attribution: AttributionDraft | null;
  customGeneration: CustomGenerationState;
  checkoutSnapshotId: string | null;
  checkoutContact: CheckoutContactDraft;
  currentStep?: string;
  lastCustomArtwork?: SelectedDesign | null;
}

/**
 * Complete draft state object.
 */
export interface DraftState {
  /** Last verified pilot mode or the sender’s explicit per-draft price choice. */
  secondCardPreference?: "offer" | "baseline" | "regular" | "ordinary";
  /** Entry destination that owns this draft, independent of cover changes. */
  entryContext?: string;
  addressDeferred?: boolean;
  accountImage?: AccountImageSelection | null;
  accountOwnerUid?: string | null;
  schemaVersion: number;
  createdAt: number;
  updatedAt: number;
  draftRevision: number;
  experienceVersion: string;

  // Required content fields
  selectedDesign: SelectedDesign | null;
  uploadSelection?: UploadSelection | null;
  /** Owner for the currently visible upload selection; never inferred from email. */
  uploadOwnerUid?: string | null;
  /** Hidden owner-bound reference retained until the same UID reauthenticates. */
  privateUploadRecovery?: PrivateUploadRecovery | null;
  /** Blocks checkout until this sender explicitly chooses a usable cover. */
  coverChoiceRequired?: boolean;
  note: NoteDraft;
  recipient: AddressDraft | null;
  multiSend?: MultiSendDraft | null;
  multiSendUndo?: MultiSendDraft | null;
  sender: AddressDraft | null;

  // Optional preferences fields
  schedule: ScheduleDraft | null;
  discountCode: string | null;
  offerReference?: string | null;
  appliedOffer?: AppliedOfferDraft | null;
  attribution: AttributionDraft | null;
  customGeneration: CustomGenerationState;
  checkoutSnapshotId: string | null;
  checkoutContact: CheckoutContactDraft;
  currentStep?: string;
  completed?: boolean;
  lastCustomArtwork?: SelectedDesign | null;
}

/**
 * Allowlisted keys that are safe to persist.
 * Any key not in this list will be excluded from persistent storage.
 */
export const ALLOWED_DRAFT_ROOT_KEYS: readonly (keyof DraftState)[] = [
  "entryContext",
  "secondCardPreference",
  "addressDeferred",
  "schemaVersion",
  "createdAt",
  "updatedAt",
  "draftRevision",
  "experienceVersion",
  "selectedDesign",
  "accountImage",
  "accountOwnerUid",
  "uploadSelection",
  "uploadOwnerUid",
  "privateUploadRecovery",
  "coverChoiceRequired",
  "note",
  "recipient",
  "multiSend",
  "multiSendUndo",
  "sender",
  "schedule",
  "discountCode",
  "offerReference",
  "appliedOffer",
  "attribution",
  "customGeneration",
  "checkoutSnapshotId",
  "checkoutContact",
  "currentStep",
  "completed",
  "lastCustomArtwork",
] as const;

/**
 * Forbidden keys that must NEVER be persisted in draft storage.
 */
export const FORBIDDEN_STORAGE_KEYS = [
  "clientSecret",
  "client_secret",
  "card",
  "cardNumber",
  "card_number",
  "cvc",
  "cvv",
  "paymentMethod",
  "payment_method",
  "stripeKey",
  "stripe_key",
  "viewToken",
  "view_token",
  "receiptToken",
  "receipt_token",
  "secret",
] as const;

/**
 * Storage interface matching sessionStorage / localStorage for browser and unit tests.
 */
export interface DraftStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
