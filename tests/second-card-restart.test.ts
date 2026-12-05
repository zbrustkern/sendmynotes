import assert from "node:assert/strict";
import { createInitialDraft } from "../lib/draft/reducer";
import { saveDraft, loadDraft } from "../lib/draft/store";
import { prepareSecondCardDraft, SECOND_CARD_ACTIVE } from "../lib/second-card-restart";

const values = new Map<string, string>();
const tab = {
  getItem: (key: string) => values.get(key) ?? null,
  setItem: (key: string, value: string) => { values.set(key, value); },
  removeItem: (key: string) => { values.delete(key); },
};
const paid = createInitialDraft();
const sender = { name: "Jamie", addressLine1: "Example Street", addressLine2: "Apt 2", city: "Example", state: "IL", zip: "00000", country: "US" };
Object.assign(paid, {
  createdAt: Date.now() - 1000, completed: true, recipient: sender,
  selectedDesign: { source: "custom", imageUrl: "private.jpg", title: "Original" },
  note: { text: "old message", salutation: "Old greeting", style: "hwKate" },
  checkoutSnapshotId: "old", discountCode: "OLD", schedule: { isScheduled: true },
});
saveDraft(paid, tab);
tab.setItem("smn_checkout_order_id", "previous");
prepareSecondCardDraft(tab, sender, "jamie@example.test", "offer");
const next = loadDraft(tab)!;
assert.deepEqual(next.sender, sender);
assert.deepEqual(next.checkoutContact, { choice: "provided", email: "jamie@example.test" });
assert.equal(next.currentStep, "card");
assert.notEqual(next.createdAt, paid.createdAt);
assert.equal(next.completed, false);
assert.equal(next.recipient, null);
assert.equal(next.selectedDesign, null);
assert.equal(next.note.text, "");
assert.equal(next.note.salutation, "");
assert.equal(next.checkoutSnapshotId, null);
assert.equal(next.discountCode, null);
assert.equal(next.schedule, null);
assert.equal(tab.getItem("smn_checkout_order_id"), null);
assert.equal(tab.getItem(SECOND_CARD_ACTIVE), "offer");
prepareSecondCardDraft(tab, sender, "", "baseline");
assert.deepEqual(loadDraft(tab)!.checkoutContact, { choice: "omitted", email: "" });
assert.equal(tab.getItem(SECOND_CARD_ACTIVE), "baseline");
prepareSecondCardDraft(tab, sender, "", "ordinary");
assert.equal(tab.getItem(SECOND_CARD_ACTIVE), null);
assert.equal(loadDraft(tab)!.secondCardPreference, "ordinary");
assert.deepEqual(loadDraft(tab)!.checkoutContact, { choice: "omitted", email: "" });
prepareSecondCardDraft(tab, null, "", "ordinary");
assert.equal(loadDraft(tab)!.sender, null);
assert.deepEqual(loadDraft(tab)!.checkoutContact, { choice: "untouched", email: "" });
console.log("Fresh second-card draft preserves only return address and contact choice.");
