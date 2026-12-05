import { createInitialDraft } from "./draft/reducer";
import { saveDraft } from "./draft/store";
import type { AddressDraft, DraftStorage } from "./draft/types";

export type SecondCardMode = "baseline" | "offer";
export type RestartMode = SecondCardMode | "ordinary";
export const SECOND_CARD_ACTIVE = "smn_second_card_active";

export function clearSecondCardIntent() {
  try { sessionStorage.removeItem(SECOND_CARD_ACTIVE); } catch { /* Storage is optional. */ }
}

/**
 * Start from an empty draft, with the same allowed return/contact fields as
 * manual entry. Never clone the first card, its coupon, or its payment state.
 */
export function prepareSecondCardDraft(tab: DraftStorage, sender: AddressDraft | null, email: string, mode: RestartMode) {
  const fresh = createInitialDraft();
  if (sender) fresh.sender = {
    name: sender.name, addressLine1: sender.addressLine1, addressLine2: sender.addressLine2,
    city: sender.city, state: sender.state, zip: sender.zip, country: sender.country || "US",
  };
  if (sender || email) fresh.checkoutContact = { email, choice: email.trim() ? "provided" : "omitted" };
  fresh.entryContext = "general";
  fresh.secondCardPreference = mode;
  if (!saveDraft(fresh, tab)) {
    throw new Error("This tab couldn’t start a new draft. Your first card is confirmed.");
  }
  for (const key of ["smn_checkout_order_id", "smn_checkout_view_token", "smn_completed_order_id", "smn_completed_view_token", "smn_draft_hydrated"]) {
    tab.removeItem(key);
  }
  if (mode === "ordinary") {
    tab.removeItem(SECOND_CARD_ACTIVE);
  } else {
    tab.setItem(SECOND_CARD_ACTIVE, mode);
  }
}

export function startSecondCard(sender: AddressDraft | null, email: string, mode: RestartMode) {
  prepareSecondCardDraft(window.sessionStorage, sender, email, mode);
  // A fresh page also clears component-local form state and seeded occasion URLs.
  window.location.assign("/new?step=card");
}
