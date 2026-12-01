import { weddingHash } from "./wedding/hash";

export const WEDDING_PRICE_VERSION = "project-flat-volume-v1";
export const WEDDING_PRICE_BANDS = [
  { first: 1, last: 10, unitCents: 900 },
  { first: 11, last: 25, unitCents: 750 },
  { first: 26, last: 99, unitCents: 700 },
  { first: 100, last: null, unitCents: 650 },
] as const;

export type ProjectPricePlan = {
  revision: number;
  unitCents: number;
  expiresAt: number;
  recipients: Record<string, string>;
  spentIds: string[];
};

export type PlannedRecipient = {
  id: string;
  envelopeName: string;
  firstName: string;
  lastName: string;
};

export function plannedRecipientIdentity(row: PlannedRecipient) {
  return weddingHash(JSON.stringify([row.id, row.envelopeName, row.firstName, row.lastName]
    .map(value => value.trim().normalize("NFC").toLowerCase().replace(/\s+/g, " "))));
}

export function classifyPlanSelection(plan: ProjectPricePlan | undefined, rows: PlannedRecipient[], now = Date.now()) {
  if (!plan || now >= plan.expiresAt || !rows.length) return "ordinary";
  const eligible = rows.filter(row => Object.hasOwn(plan.recipients, row.id) &&
    plan.recipients[row.id] === plannedRecipientIdentity(row) && !plan.spentIds.includes(row.id)).length;
  if (eligible === rows.length) return "planned";
  return eligible ? "mixed" : "ordinary";
}

export function flatCardRate(quantity: number) {
  if (!Number.isSafeInteger(quantity) || quantity < 0) throw new RangeError("Enter a whole, nonnegative envelope count.");
  return WEDDING_PRICE_BANDS.find(band => band.last === null || quantity <= band.last)!.unitCents;
}

export function quoteWeddingBatch(selected: number, previouslyPurchased = 0, plannedUnitCents?: number) {
  const rate = flatCardRate(selected);
  if (!Number.isSafeInteger(previouslyPurchased) || previouslyPurchased < 0 || !Number.isSafeInteger(previouslyPurchased + selected))
    throw new RangeError("Project quantity is too large.");
  if (plannedUnitCents !== undefined && !WEDDING_PRICE_BANDS.some(b => b.unitCents === plannedUnitCents))
    throw new RangeError("Unrecognized project rate.");
  const unitCents = plannedUnitCents ?? rate;
  const subtotalCents = selected * unitCents;
  if (!Number.isSafeInteger(subtotalCents)) throw new RangeError("Quote exceeds currency precision.");
  const lines = selected ? [{first: previouslyPurchased + 1, last: previouslyPurchased + selected, quantity: selected, unitCents, subtotalCents}] : [];
  return {version: WEDDING_PRICE_VERSION, currency: "USD" as const, selected, previouslyPurchased, unitCents, lines, subtotalCents};
}
