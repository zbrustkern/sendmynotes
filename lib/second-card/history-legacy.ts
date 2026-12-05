import { getOrdersCollection } from "../firebase-admin";
import { getSenderKey } from "../post-purchase/preferences";
import { otherPaidOrder, sourceBuyerEmail, type SecondCardScope, type SourceOrder } from "./policy";

const historyLimit = 100;

function matchingHistory(order: SourceOrder) {
  const email = sourceBuyerEmail(order);
  const keys: [string, string][] = [];
  if (email) {
    keys.push(["customerEmail", email]);
    if (order.customerEmail !== email) keys.push(["customerEmail", order.customerEmail]);
    try { keys.push(["postPurchaseSenderKey", getSenderKey(email)]); } catch { /* Checkout supports purchase without email marketing infrastructure. */ }
  }
  if (order.userId) keys.push(["userId", order.userId]);
  return keys.map(([field, value]) => getOrdersCollection().where(field, "==", value)
    .select("amountInCents", "status", "isTest", "isComp", "isFounderTest", "origin", "stripePaymentId", "paymentMethod", "paymentMode", "purchaseMeasurement")
    .limit(historyLimit));
}

/** Personal and multi-send legacy rows sometimes predate normalized checkout contacts.
 * Look up only this address prefix, covering every casing and comparing the full normalized contact.
 * Both ranges on the same field use Firestore's single-field index.
 */
async function legacyHistoryContainsBuyer(tx: FirebaseFirestore.Transaction, order: SourceOrder, scope: SecondCardScope) {
  const email = sourceBuyerEmail(order);
  if (!email) return { repeat: false, saturated: false };
  let prefixes = [""];
  for (const char of email) {
    const variants = [...new Set([char, char.toUpperCase()])];
    if (prefixes.length * variants.length > 8) break;
    prefixes = prefixes.flatMap(prefix => variants.map(value => prefix + value));
  }
  const queries = prefixes.map(prefix => getOrdersCollection()
    .where("customerEmail", ">=", prefix).where("customerEmail", "<=", prefix + "\uf8ff")
    .select("customerEmail", "contactPolicyVersion", "contactEmailChoice", "contactEmailSyncStatus", "isTest", "paymentMode",
      "isFounderTest", "isComp", "origin", "stripePaymentId", "paymentMethod", "purchaseMeasurement", "amountInCents", "status").limit(historyLimit));
  const pages = await Promise.all(queries.map(query => tx.get(query)));
  return { saturated: pages.some(page => page.size >= historyLimit), repeat: pages.some(page => page.docs.some(doc => {
    const prior = doc.data() as SourceOrder;
    return doc.id !== order.id && otherPaidOrder(prior, scope) && sourceBuyerEmail(prior) === email;
  })) };
}

export async function legacyHistoryDecision(tx: FirebaseFirestore.Transaction, order: SourceOrder, scope: SecondCardScope) {
  const [pages, mixedCase] = await Promise.all([
    Promise.all(matchingHistory(order).map(query => tx.get(query))),
    legacyHistoryContainsBuyer(tx, order, scope),
  ]);
  return { saturated: mixedCase.saturated || pages.some(page => page.size >= historyLimit),
    repeat: mixedCase.repeat || pages.some(page => page.docs.some(doc => doc.id !== order.id && otherPaidOrder(doc.data() as SourceOrder, scope))) };

}
