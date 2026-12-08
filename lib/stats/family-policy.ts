import type { ReportReconciliationEntry } from "@/lib/contracts/admin-measurement-report";

export type FamilyParent = { kind: "order" | "batch"; id: string };
export type FamilyDecision = FamilyParent & {
  environment: "production" | "staging";
  revision: number;
  marked: boolean;
  decidedAt: number;
};

export function validFamilyParent(kind: unknown, id: unknown): boolean {
  return typeof id === "string" && /^[A-Za-z0-9_-]{1,160}$/.test(id) &&
    (kind === "batch" ? /^wb_[A-Za-z0-9_-]+$/.test(id) : kind === "order" && !id.startsWith("wb_"));
}

// False is an explicit undo. Replaying an older CLI manifest cannot revive a mark.
// A later CLI decision wins by decision time, never import time. Admin wins ties.
export function resolveFamilyDecision(
  admin: FamilyDecision | undefined,
  legacy: ReportReconciliationEntry | undefined,
): boolean | undefined {
  const legacyTime = legacy?.decidedAt ? Date.parse(legacy.decidedAt) : 0;
  if (admin && (!Number.isFinite(legacyTime) || admin.decidedAt >= legacyTime)) return admin.marked;
  return legacy?.classification === "friends_family" ? true : undefined;
}
