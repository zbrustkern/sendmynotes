import type { SocialCheckoutFields } from "./stats/social-checkout";
import type { UploadOrderMaster } from "./upload/contracts";
import type { AttributionSnapshotV2 } from "./attribution-contract";
import type { MultiSendParentSnapshot } from "./multi-send/contracts";
export interface MailingAddress {
  firstName: string;
  lastName: string;
  street1: string;
  street2?: string;
  city: string;
  state: string;
  zip: string;
  country?: string;
}

export type OrderStatus =
  | "PENDING_PAYMENT"
  | "PAYMENT_RECEIVED"
  | "AWAITING_RECIPIENT_ADDRESS"
  | "DISPATCHING"
  | "DISPATCH_UNCERTAIN"
  | "PROCESSING_HANDWRYTTEN"
  | "QUEUED_FOR_FULFILLMENT"
  | "MAILED"
  | "PAYMENT_VERIFICATION_FAILED"
  | "FAILED";

export type OrderOrigin = "CUSTOMER_CHECKOUT" | "ADMIN_COMP";
export type ContactEmailChoice = "provided" | "omitted";
export type AdminCompLifecycle = "review_only_held" | "payment_pending" | "paid_ready" | "dispatching" | "supplier_accepted" | "failed";

export type OccasionType = "birthday" | "anniversary" | "holiday" | "milestone" | "custom";

export interface RecipientOccasion {
  occasionType: OccasionType;
  occasionTitle?: string;
  month: number; // 1-12
  day: number; // 1-31
  year?: number;
  remindMe: boolean;
  remindDaysBefore?: number; // default 14
}

export interface OccasionReminder {
  id: string;
  recipientName: string;
  recipientAddress?: MailingAddress;
  recipientId?: string; // id of SavedAddress if saved
  userEmail: string;
  userId?: string;
  occasionType: OccasionType;
  occasionTitle: string; // e.g. "Sarah's Birthday"
  month: number; // 1-12
  day: number; // 1-31
  year?: number;
  remindDaysBefore: number; // default: 14
  optIn: boolean;
  notes?: string;
  orderId?: string;
  lastNotifiedYear?: number;
  createdAt: number;
  updatedAt: number;
}

export interface SavedAddress extends MailingAddress {
  id: string;
  label?: string;
  occasionReminderDate?: string; // legacy YYYY-MM-DD
  occasionType?: OccasionType;
  occasionTitle?: string;
  occasionMonth?: number; // 1-12
  occasionDay?: number; // 1-31
  occasionYear?: number;
  remindMe?: boolean;
  remindDaysBefore?: number; // default 14
}

export interface OrderAttribution {
  /** Additive V2 touch model; legacy flat fields below remain unchanged. */
  attributionV2?: AttributionSnapshotV2;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  gclid?: string;
  wbraid?: string;
  gbraid?: string;
  fbclid?: string;
  fbp?: string; // Meta Pixel browser cookie (_fbp)
  fbc?: string; // Meta click identifier (_fbc or formatted from fbclid)
  clientIp?: string;
  userAgent?: string;
  referrer?: string;
  landingPath?: string;
  googleClientId?: string;
  googleClientIdNormalized?: string;
  gpc?: boolean; // Global Privacy Control signal detected
  optOut?: boolean; // User opted out of marketing tracking
  capturedAt?: number;
  expiresAt?: number;
}

export interface Order extends SocialCheckoutFields {
  /** Source of a voluntary restart in the original buyer's verified browser session. */
  secondCardSourceOrderId?: string;
  secondCardMode?: 'offer' | 'baseline';
  id: string;
  /** Immutable, server-authored multi-send purchase and per-recipient payload snapshot. */
  pricingHold?: import("./large-order").PricingHold;
  multiSend?: MultiSendParentSnapshot;
  checkoutResumeVersion?: 1;
  checkoutRevision?: string;
  checkoutOwnerKey?: string;
  checkoutPaymentRequest?: import("./stripe").CreateIntentParams;
  checkoutPrice?: import("./checkout-promotion").CheckoutPriceComponents;
  appliedPromotions?: import("./promotions-v2").PromotionEvaluation["appliedPromotions"];
  operationId?: string;
  receiptEmailSentAt?: number;
  deferredPaymentVerifiedAt?: number;
  addressDeferredEmailSentAt?: number;
  addressCompletedEmailSentAt?: number;
  addressCompletedEmailStatus?: "sent" | "failed";
  receiptEmailDeliveryStatus?: "pending" | "sent" | "failed";
  receiptEmailDeliveryStartedAt?: number;
  receiptEmailDeliveryError?: string;
  stripePaymentId?: string;
  customerEmail: string;
  /** Present only for orders created with the explicit checkout email policy; absent means legacy fallback rules apply. */
  contactEmailChoice?: ContactEmailChoice;
  contactPolicyVersion?: 1;
  contactEmailSyncStatus?: "pending" | "synced";
  contactEmailUpdateId?: string;
  contactEmailUpdateStartedAt?: number;
  /** Explicit optional-email choice, separate from receipt delivery. Server authored. */
  postPurchaseConsent?: { optedIn: boolean; disclosureVersion: string; source: "checkout"; recordedAt: number };
  postPurchaseSenderKey?: string;
  postPurchaseMailedAt?: number;
  postPurchaseMailingEvidence?: { source: string; recordedAt: number };
  postPurchaseLinkObservation?: { referenceHash: string; messageId: string; enrollmentId: string; sourceOrderId: string; environment: string; observedAt: number; createdAt: number; expiresAt: number };
  retentionAttribution?: { schemaVersion: 1; campaignId: "post_purchase_v1"; enrollmentId: string; messageId: string; grantId?: string; sourceOrderId: string; method: "redeemed_code" | "observed_link"; observedAt: number; buyerAssociation: "observed_repeat" | "different_email_possible_referral" | "unknown" };
  userId?: string;
  accountOccasionId?: string;
  occasionOccurrenceDate?: string;
  accountAcceptedAt?: number;
  occasion?: string;
  frontImageUrl: string;
  /** Server-only pinned upload master; omit from every client response. */
  uploadMaster?: UploadOrderMaster;
  printedMessage: string;
  handwrittenNote: string;
  fontStyleId: string;
  recipientAddress: MailingAddress;
  returnAddress: MailingAddress;
  status: OrderStatus;
  fulfillmentStatus?: string;
  addressDeferred?: boolean;
  address_deferred?: boolean;
  senderPhone?: string;
  handwryttenOrderId?: string;
  handwryttenStatus?: string; // e.g. "writing", "mailed", "processing"
  handwryttenTrackingNumber?: string;
  handwryttenTrackingUrl?: string;
  handwryttenMailedDate?: string;
  fulfillmentError?: string;
  scheduledSendDate?: string; // YYYY-MM-DD if scheduled
  personalAttemptId?: string;
  dispatchStartedAt?: number;
  amountInCents: number;
  originalAmountInCents?: number;
  discountCode?: string;
  discountAmountInCents?: number;
  /** Legacy offer-engine quote reference retained for redemption/audit flows. */
  quoteId?: string;
  appliedOfferId?: string;
  appliedOfferVersion?: number;
  /** Immutable server-authored destination and price snapshot. */
  quote?: { version: string; countryCode: string; basePriceCents: number; discountCents: number; internationalSurchargeCents: number; totalCents: number; currency: "USD" };
  supplierCountryId?: number;
  supplierCountryName?: string;
  isInternationalPreview?: boolean;
  paymentMethod?: "STRIPE" | "PROMO_CODE" | "STUDIO_COMP";
  attribution?: OrderAttribution;
  metaCapiTrackedAt?: number; // Timestamp when Meta Conversions API purchase was dispatched
  recipientOccasion?: RecipientOccasion;
  viewToken?: string;
  isRedacted?: boolean;
  isTest?: boolean;
  isComp?: boolean;
  isFounderTest?: boolean;
  paymentMode?: "live" | "stripe_test" | "local_mock";
  finalAmountInCents?: number;
  purchaseMeasurement?: PurchaseMeasurementSnapshot;
  experienceVersion?: string;
  sessionId?: string;
  /** Commerce classification for exclusion of admin-created orders from customer acquisition metrics. */
  origin?: OrderOrigin;
  adminCompQuoteId?: string;
  adminCompQuote?: import("./admin-comp-types").AdminCompQuoteSnapshot;
  adminCompLifecycle?: AdminCompLifecycle;
  adminCompPaymentRequestId?: string;
  adminCompPaymentRequestStatus?: import("./admin-comp-types").AdminCompPaymentRequestStatus;
  createdAt: number;
  updatedAt: number;
}

export interface PurchaseMeasurementSnapshot {
  version: 1;
  itemCount?: number;
  transactionId: string;
  amountInCents: number;
  currency: "USD";
  verifiedAt: number;
  eligible: boolean;
  reason: "eligible" | "test_payment" | "non_customer" | "invalid_capture" | "amount_mismatch" | "currency_mismatch" | "binding_mismatch" | "known_refund";
  refundStatus: "unknown" | "fully_refunded";
}

export type DiscountType = "PERCENTAGE" | "FIXED_AMOUNT";

export interface DiscountCode {
  id: string; // Uppercase code (e.g. "WELCOME10")
  code: string; // Uppercase code
  type: DiscountType;
  value: number; // Percentage (e.g. 20 for 20%) or Fixed Cents (e.g. 200 for $2.00, 900 for $9.00)
  description?: string;
  isActive: boolean;
  maxUses?: number | null; // null or undefined means unlimited
  usedCount: number;
  totalDiscountGivenCents: number; // cumulative savings in cents
  expiresAt?: number | null; // timestamp ms, null = never expires
  createdAt: number;
  updatedAt: number;
}

export interface SystemIncident {
  occurrenceCount?: number;
  firstSeenAt?: number;
  lastSeenAt?: number;
  id: string;
  type: "STRIPE" | "IMAGE_GEN" | "HANDWRYTTEN" | "WEBHOOK" | "SYSTEM" | "SECURITY";
  category?: "OPERATOR_ACTION" | "STUDIO_BILLING" | "CUSTOMER_RECOVERED" | "TRANSIENT";
  severity: "error" | "warning" | "info";
  summary: string;
  technicalDetails?: string;
  metadata?: Record<string, unknown>;
  resolved: boolean;
  resolvedAt?: number;
  resolutionNote?: string;
  createdAt: number;
}

export type ImageCacheStatus = "AVAILABLE" | "RESERVED" | "CLAIMED";

export interface ImageCachePoolItem {
  id: string;
  occasion: string;
  prompt: string;
  imageUrl: string;
  status: ImageCacheStatus;
  reservedAt?: number;
  createdAt: number;
  provider?: string;
  model?: string;
  isGenerated?: boolean;
}

export interface HandwryttenAddress {
  first_name: string;
  last_name: string;
  address1: string;
  address2?: string;
  city: string;
  state: string;
  zip: string;
}

export interface HandwryttenOrderParams {
  orientation?: "portrait" | "landscape";
  /** Only a server-resolved, immutable order reference may populate this field. */
  uploadMaster?: UploadOrderMaster;
  orderId?: string; // Internal order ID for idempotency & deduplication
  imageUrl: string;
  printedGreeting?: string;
  handwrittenMessage: string;
  fontId: string;
  recipient: MailingAddress;
  returnAddress: MailingAddress;
  scheduledSendDate?: string; // YYYY-MM-DD
  /** Used only for a frozen batch child whose complete paid message is already composed. */
  exactMessage?: boolean;
}

export interface HandwryttenOrderResult {
  /** Local pacing only. The supplier order endpoint has never been called for this attempt. */
  paced?: { cardId: string; fingerprint: string };
  success: boolean;
  order_id?: string;
  error?: string;
  details?: Record<string, unknown>;
}

export interface FontOption {
  id: string;
  name: string;
  sample: string;
  fontClass: string;
  description: string;
  handwryttenFontId: string;
  handwryttenFontLabel?: string;
}

// User Accounts Model
export interface UserAccount {
  uid: string;
  email: string;
  displayName?: string;
  savedAddresses: SavedAddress[];
  defaultReturnAddress?: MailingAddress;
  savedCovers: string[];
  creditsBalance: number;
  createdAt: number;
  updatedAt: number;
}

// Customer Journey Telemetry
export type TelemetryEventName =
  | "session_start"
  | "agent_url_prefilled"
  | "scenario_landing_viewed"
  | "scenario_customized"
  | "cover_preset_selected"
  | "ai_generate_started"
  | "ai_generate_succeeded"
  | "ai_generate_rate_limited"
  | "step_navigated"
  | "inside_note_edited"
  | "inspiration_applied"
  | "note_shuffled"
  | "font_style_selected"
  | "address_completed"
  | "checkout_initiated"
  | "payment_attempted"
  | "payment_succeeded"
  | "payment_failed"
  | "card_abandoned"
  // Granular 7-Stage Funnel Events:
  | "step_1_landed"
  | "step_2_cover_ready"
  | "step_3_note_typed"
  | "step_4a_address_viewed"
  | "step_4b_address_completed"
  | "step_5_checkout_initiated"
  | "step_6_paid_order"
  | "starter_prompt_used"
  | "default_template_loaded"
  // Source plan §10 additions:
  | "landing_viewed"
  | "builder_started"
  | "card_completed"
  | "custom_generation_requested"
  | "custom_generation_completed"
  | "custom_generation_failed"
  | "note_completed"
  | "payment_viewed"
  | "wallet_availability_observed"
  | "payment_confirmation_observed"
  | "payment_canceled"
  | "reminder_opt_in"
  | "conversion_queue_observed"
  // Multi-send browser telemetry events:
  | "multi_send_started"
  | "multi_send_recipient_saved"
  | "multi_send_greeting_personalized"
  | "multi_send_reverted"
  // Wedding funnel telemetry events:
  | "wedding_landing_viewed"
  | "wedding_project_started"
  | "wedding_sample_started"
  | "wedding_cover_saved"
  | "wedding_list_imported"
  | "wedding_recipient_saved"
  | "wedding_note_approved"
  | "wedding_checkout_started"
  | "wedding_purchase_completed"
  | "wedding_payment_confirmed"
  // Server-only authority events (§10):
  | "purchase_verified"
  | "fulfillment_submitted"
  | "fulfillment_failed";

export interface TelemetryEvent {
  id: string;
  eventName: TelemetryEventName;
  sessionId: string;
  step?: number;
  orderId?: string;
  metadata?: Record<string, unknown>;
  path: string;
  timestamp: number;
  createdAt: number;
  // Common context (§10)
  experienceVersion?: string;
  draftRevision?: number;
  // Enriched visitor attribution & tech telemetry
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmContent?: string;
  utmTerm?: string;
  gclid?: string;
  wbraid?: string;
  gbraid?: string;
  fbclid?: string;
  referrer?: string;
  landingPath?: string;
  googleClientId?: string; // from _ga cookie
  googleClientIdNormalized?: string;
  deviceType?: "mobile" | "tablet" | "desktop";
  screenResolution?: string;
  ipCity?: string;
  ipRegion?: string;
  ipCountry?: string;
  userAgent?: string;
  isBot?: boolean;
  clientId?: string;
  isFounder?: boolean;
  is_founder?: boolean;
}

// Programmatic SEO Scenario Types
export interface ScenarioEtiquetteTip {
  title: string;
  content: string;
}

export interface ScenarioFaqItem {
  question: string;
  answer: string;
}

export interface ScenarioConfig {
  slug: string; // e.g. "after-job-interview"
  aliases?: string[]; // e.g. ["loss-of-pet", "pet-loss"]
  occasionSlug: string; // e.g. "thank-you"
  occasionName: string; // e.g. "Thank You"
  category: "career" | "milestone" | "sympathy" | "gratitude" | "support";
  badgeText: string;
  h1Title: string;
  heroTagline: string;
  metaTitle: string;
  metaDescription: string;
  keywords: string[];
  coverUrl: string;
  coverPrompt: string;
  printedGreeting: string;
  handwrittenNote: string;
  fontStyleId: string;
  fontName: string;
  etiquetteTips: ScenarioEtiquetteTip[];
  faq: ScenarioFaqItem[];
}

export interface ScenarioPerformanceMetric {
  slug: string;
  occasionSlug: string;
  path: string;
  title: string;
  category: string;
  views: number;
  customizations: number;
  checkouts: number;
  paidOrders: number;
  conversionRate: number; // e.g. 7.5 (%)
  primaryDropoffStep: string;
  status: "top_performer" | "healthy" | "needs_attention" | "gathering_data";
  actionableInsight: string;
}

export interface FinancialMargins {
  grossRevenueCents: number;
  stripeFeesCents: number;
  fulfillmentCogsCents: number;
  netContributionMarginCents: number;
  netContributionMarginPercent: number;
  paidCardsCount: number;
  averageOrderRevenueCents: number;
  averageStripeFeeCents: number;
  averageFulfillmentCogsCents: number;
  averageNetContributionCents: number; // break-even target CPA
  targetBreakevenCpaDollars: number;
  costStatus?: "verified" | "estimated" | "unconfirmed";
  marginStatus?: "verified" | "estimated" | "unavailable";
  spendStatus?: "verified" | "unverified_scalar" | "missing";
}

export interface CampaignAttributionMetric {
  campaignKey: string;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  hasGclid: boolean;
  orderCount: number;
  grossRevenueCents: number;
  netContributionMarginCents: number;
  lastOrderAt?: number;
}

export interface ValuationHeuristicAssumptions {
  annualCardsPerCustomer: number; // default: 3.0
  customerLifespanYears: number; // default: 2.5
  addressBookAdoptionRate: number; // default: 0.40 (40%)
  addressBookOrderMultiplier: number; // default: 1.8 (1.8x boost)
  valuationMultipleSde: number; // default: 3.5x
  valuationMultipleRevenue: number; // default: 1.5x
  monthlyFixedOverheadDollars: number; // default: 25.0
  targetActiveCustomers: number; // default: 500
}

export interface ValuationHeuristicOutputs {
  modeledLifetimeOrders: number;
  modeledLifetimeRevenue: number;
  modeledLtvGrossMargin: number; // Customer LTV
  blendedCac: number;
  ltvToCacRatio: number;
  cacPaybackCards: number;
  cacPaybackMonths: number;
  annualizedCustomerValue: number;
  annualRunRateRevenue: number;
  annualRunRateContribution: number;
  annualFixedOverhead: number;
  annualNetProfitSde: number;
  estimatedValuationSde: number;
  estimatedValuationRevenue: number;
  estimatedCustomerEquity: number;
  blendedValuationEstimate: number;
}

export interface VisitorSessionRecord {
  sessionId: string;
  firstSeenAt: number;
  lastSeenAt: number;
  highestStep: number; // 1: Cover, 2: Note, 3: Address, 4: Checkout, 5: Paid
  highestStepName: string;
  dropOffStep?: string;
  completed: boolean;
  orderId?: string;
  source: string;
  medium: string;
  campaign?: string;
  gclid?: string;
  wbraid?: string;
  gbraid?: string;
  fbclid?: string;
  deviceType: "mobile" | "tablet" | "desktop";
  screenResolution?: string;
  city?: string;
  region?: string;
  country?: string;
  landingPath?: string;
  googleClientId?: string;
  googleClientIdNormalized?: string;
  userAgent?: string;
  isBot?: boolean;
  inAppBrowser?: boolean;
  usedAddressDeferral?: boolean;
  lastValidationError?: string;
  noteLength?: number;
  noteEdited?: boolean;
  clientId?: string;
  isFounder?: boolean;
}

export interface FunnelStepLeak {
  stepNumber: number;
  stepName: string;
  visitors: number;
  conversionFromPrior: number; // percentage (100% for step 1)
  leakToNext: number; // percentage that dropped out before next step
}

export interface AcquisitionSourceMetric {
  sourceKey: string;
  source: string;
  medium: string;
  campaign?: string;
  sessions: number;
  completedOrders: number;
  conversionRate: number; // percentage
  topDropOffStep: string;
}

export interface VisitorTelemetryMetrics {
  totalVisitors: number;
  humanVisitors: number;
  botVisitors: number;
  funnelLeaks: FunnelStepLeak[];
  acquisitionSources: AcquisitionSourceMetric[];
  deviceBreakdown: {
    mobile: number;
    desktop: number;
    tablet: number;
    mobilePercent: number;
    desktopPercent: number;
    tabletPercent: number;
  };
  topLocations: { city: string; region?: string; country?: string; count: number }[];
  recentSessions: VisitorSessionRecord[];
}

// Admin Dashboard Analytics
export interface AdminMetrics {
  totalRevenueCents: number;
  totalOrders: number;
  ordersByStatus: {
    pending: number;
    processing: number;
    failed: number;
  };
  funnel: {
    totalSessions: number;
    coverSelected: number;
    noteCompleted: number;
    addressCompleted: number;
    checkoutInitiated: number;
    paid: number;
  };
  visitorTelemetry?: VisitorTelemetryMetrics;
  fontPopularity?: { fontId: string; fontName: string; count: number; percentage: number }[];
  occasionPopularity?: { occasion: string; count: number; percentage: number }[];
  margins?: FinancialMargins;
  campaignAttributions?: CampaignAttributionMetric[];
  adSpendCents?: number;
  valuationAssumptions?: ValuationHeuristicAssumptions;
  recentOrders: Order[];
  filterDateRange?: string;
  filterChannel?: string;
  excludeFounder?: boolean;
  highIntentAbandoners?: VisitorSessionRecord[];
  funnelMode?: "legacy_inferred" | "observed_v2";
  unresolvedOrderCount?: number;
  unresolvedRevenueCents?: number;
  reportingNotes?: string[];
}

export interface FeatureFlagsMap {
  reworkV3Experience: boolean;
  [key: string]: boolean;
}

export interface FeatureFlagsState {
  flags: FeatureFlagsMap;
  updatedAt?: number;
  updatedBy?: string;
}
