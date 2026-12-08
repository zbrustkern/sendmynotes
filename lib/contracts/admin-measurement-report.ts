export const REPORT_TIME_ZONE = "America/Chicago" as const;

export type ReportPeriod = "today" | "last7" | "since_oct13" | "all" | "custom";
export type ReportChannel = "all" | "paid" | "organic_search" | "social_referral" | "email_other" | "direct_observed" | "unknown";
export type ReportRecordMode = "customers" | "all";
export type SourceStatus = "complete" | "partial" | "unavailable";

export interface ReportScope {
  period: ReportPeriod;
  startDate: string | null;
  endDate: string | null;
  channel: ReportChannel;
  records: ReportRecordMode;
  startUtc: string | null;
  endUtc: string | null;
}

export interface SourceCoverage {
  status: SourceStatus;
  count: number | null;
  cap: number;
  reason?: "overflow" | "read_failed" | "mock_store" | "project_mismatch" | "deadline" | "invalid_data" | "privacy_unverified";
}

export interface ReportException {
  orderId: string;
  code: string;
}

export interface AdminMeasurementReport {
  asOf: string;
  dataEnvironment: "live" | "synthetic" | "unavailable";
  timezone: typeof REPORT_TIME_ZONE;
  scope: ReportScope;
  scopeKey: string;
  status: SourceStatus;
  sources: { orders: SourceCoverage; telemetry: SourceCoverage; reconciliation: SourceCoverage };
  totals: {
    verifiedCustomerOrders: number | null;
    capturedCustomerRevenueCents: number | null;
    founderTestOrders: number | null;
    compOrders: number | null;
    adminCompBalanceOrders: number | null;
    unresolvedOrders: number | null;
    undatedOrders: number | null;
    refunds: { knownOrderCount: number | null; knownRefundedCents: number | null; unknownOrderCount: number | null };
    disputes: { knownOrderCount: number | null; unknownOrderCount: number | null };
  };
  orderDiagnostics: Array<{ orderId: string; createdAt: string | null; classification: "independent_customer" | "founder_test" | "comp" | "admin_origin" | "friends_family" | "unresolved"; paymentEvidenceStatus: "verified_capture" | "missing" | "conflict"; paymentEvidenceSource: "purchase_snapshot" | "reconciliation" | "both" | "none" | "conflict"; amountInCents: number | null; currency: string | null; verifiedAt: string | null; observedAt: string | null; campaign: { key: string; source: string; medium: string; campaign: string; label: string; channel: string; group: Exclude<ReportChannel, "all"> }; refundStatus: "none_observed" | "partial" | "full" | "unknown"; disputeStatus: "none_observed" | "disputed" | "unknown"; clickIdPresent: boolean | null }>;
  campaigns: Array<{ key: string; source: string; medium: string; campaign: string; label: string; channel: string; group: Exclude<ReportChannel, "all">; orders: number | null; capturedCents: number | null; observedSessions: number | null; eventCounts: Record<string, number> | null }>;
  activity: { observedSessions: number | null; eventCounts: Record<string, number> | null; sampled: boolean };
  exceptions: ReportException[];
  attribution: { campaignRecorded: number | null; clickIdPresent: number | null };
  reconciliation: { status: "pending" | "applied" | "unavailable"; asOf?: string; verifiedCustomerOrders: number | null; capturedCents: number | null };
}

export interface ReportOrderInput {
  familyDecision?: import("../stats/family-policy").FamilyDecision;
  id: string;
  sessionId?: string;
  createdAt?: number | string | { seconds?: number; _seconds?: number };
  amountInCents?: number;
  stripePaymentId?: string;
  paymentMode?: string;
  paymentMethod?: string;
  isTest?: boolean;
  isFounderTest?: boolean;
  isComp?: boolean;
  origin?: string;
  commercialKind?: string;
  purchaseMeasurement?: {
    version?: number;
    transactionId?: string;
    amountInCents?: number;
    currency?: string;
    verifiedAt?: number;
    eligible?: boolean;
    reason?: string;
    refundStatus?: string;
  };
  refundStatus?: string;
  refundedAmountInCents?: number;
  disputeStatus?: string;
  campaignId?: string;
  attribution?: { campaignId?: string; source?: string; medium?: string; campaign?: string; gclid?: string; wbraid?: string; gbraid?: string; fbclid?: string; emailClickId?: string; attributionV2?: unknown };
  source?: string;
}

/** Additional reviewed facts. An absent field means its evidence is missing. */
export interface RepeatBuyerEvidence {
  identityUseApproved?: boolean;
  capturedAt?: number;
  taxCents?: number;
  /** Tax returned for a dated refund or net lost-dispute adjustment, keyed by provider object. */
  reversedTaxCents?: Record<string, number>;
  processorFeeCents?: number;
  /** Complete landed invoice set, including an evidenced empty set for a canceled order. */
  supplierAllocationIds?: string[];
  /** Other incurred costs including rework, exclusive of the listed invoices. */
  otherCostsCents?: number;
  /** Incremental variable costs incurred after the capture (e.g. a resend). */
  laterCosts?: Array<{ incurredAt: number; cents: number }>;
  projectId?: string;
  /** Net disputed principal excludes any overlap with recorded refunds. */
  disputeResolutions?: Array<{ disputeId: string; outcome: "won" | "lost"; resolvedAt: number; netLossCents: number }>;
  /** Incremental paid return visit, excluded from the acquisition-period allocation. */
  reacquisitionCents?: number;
}

export interface ReportReconciliationEntry {
  repeatBuyer?: RepeatBuyerEvidence;
  orderId: string;
  classification: "independent_customer" | "founder_test" | "comp" | "admin_origin" | "friends_family" | "unresolved";
  paymentIntentId?: string;
  amountInCents?: number;
  currency?: string;
  liveMode?: boolean;
  refundStatus?: "none_observed" | "partial" | "full" | "unknown";
  refundedAmountInCents?: number;
  disputeStatus?: "none_observed" | "disputed" | "unknown";
  sourceReference?: string;
  evidenceSourceReference?: string;
  actor?: string;
  decidedAt?: string;
  manifestReviewedAt?: string;
  observedAt?: string;
  revision: number;
  supersedes?: number;
}
