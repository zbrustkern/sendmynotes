import { weddingHash } from "./wedding/hash";

export const WEDDING_PRICE_VERSION = "studio-first-five-v2";
export const LEGACY_WEDDING_PRICE_VERSION = "project-flat-volume-v1";
export const WEDDING_CHECKOUT_LIMIT = 250;
export const WEDDING_PRICE_BANDS = [
  { first: 1, last: 5, unitCents: 900 },
  { first: 6, last: WEDDING_CHECKOUT_LIMIT, unitCents: 700 },
] as const;
const LEGACY_BANDS = [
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
  return LEGACY_BANDS.find(band => band.last === null || quantity <= band.last)!.unitCents;
}

export function quoteWeddingBatch(selected: number, previouslyPurchased = 0, plannedUnitCents?: number) {
  if (!Number.isSafeInteger(selected) || selected < 0 || selected > WEDDING_CHECKOUT_LIMIT)
    throw new RangeError("Choose up to 250 cards.");
  if (!Number.isSafeInteger(previouslyPurchased) || previouslyPurchased < 0 || !Number.isSafeInteger(previouslyPurchased + selected))
    throw new RangeError("Project quantity is too large.");
  if (plannedUnitCents !== undefined && !LEGACY_BANDS.some(b => b.unitCents === plannedUnitCents))
    throw new RangeError("Unrecognized project rate.");

  // Pricing restarts at each checkout. Project ordinals still identify offer usage.
  const lines = WEDDING_PRICE_BANDS.flatMap(({ first, last, unitCents }) => {
    const quantity = Math.min(selected, last) - first + 1;
    return quantity > 0 ? [{ first, last: first + quantity - 1, quantity,
      unitCents: Number(unitCents), subtotalCents: unitCents * quantity }] : [];
  });
  const regularCents = lines.reduce((sum, line) => sum + line.subtotalCents, 0);
  // A saved price is a ceiling. Both paths spend only the selected plan recipients.
  const usePlan = selected > 0 && plannedUnitCents !== undefined && plannedUnitCents * selected <= regularCents;
  const subtotalCents = usePlan ? plannedUnitCents * selected : regularCents;
  return {
    version: WEDDING_PRICE_VERSION, currency: "USD" as const, selected, previouslyPurchased,
    unitCents: selected ? Math.round(subtotalCents / selected) : 0, // display average only
    lines: usePlan ? [{first: 1, last: selected, quantity: selected, unitCents: plannedUnitCents, subtotalCents}] : lines,
    subtotalCents,
  };
}

// Split a tax-inclusive base across recipients for deterministic promotion and refund amounts.
// Never calculate the payable total by multiplying a rounded display average.
export function allocateWeddingBase(ids: string[], subtotalCents: number) {
  if (!ids.length || ids.length > WEDDING_CHECKOUT_LIMIT || new Set(ids).size !== ids.length ||
      !Number.isSafeInteger(subtotalCents) || subtotalCents < 0) throw new Error("Invalid card allocation.");
  const cents = Math.floor(subtotalCents / ids.length);
  const remainder = subtotalCents % ids.length;
  return new Map([...ids].sort().map((id, index) => [id, cents + (index < remainder ? 1 : 0)]));
}
