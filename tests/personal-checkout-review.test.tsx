import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { personalCheckoutNotice } from "../lib/personal-checkout-review";

// Mock the SDK and telemetry before loading the real review component. No Stripe
// script, browser, provider request, payment or order confirmation is performed.
const require = createRequire(import.meta.url);
const originals = new Map<string, NodeModule | undefined>();
function stub(id: string, exports: object) {
  const key = require.resolve(id);
  originals.set(key, require.cache[key]);
  require.cache[key] = { id: key, filename: key, loaded: true, exports } as NodeModule;
}
(globalThis as any).React = React;
const StripeContext = React.createContext(false);
const telemetry: unknown[] = [];
let billingOptions: any;
let providerOptions: any;
stub("@stripe/stripe-js", { loadStripe: () => Promise.resolve({}) });
stub("@stripe/react-stripe-js", {
  Elements: ({ stripe, options, children }: any) => {
    providerOptions = options;
    return <StripeContext.Provider value={Boolean(stripe)}>{children}</StripeContext.Provider>;
  },
  useStripe: () => React.useContext(StripeContext) ? {} : null,
  useElements: () => React.useContext(StripeContext) ? {} : null,
  PaymentElement: ({ options }: any) => {
    billingOptions = options;
    return <div data-testid="mock-payment-element">Mock Stripe fields</div>;
  },
  ExpressCheckoutElement: () => <div data-testid="mock-wallet" />,
});
stub("../lib/telemetry", { trackEventV2: (...args: unknown[]) => telemetry.push(args) });
stub("../components/flow/Sheet", { Sheet: ({ children }: any) => <div data-testid="mock-preview-sheet">{children}</div> });
stub("../components/CardPreview", { CardPreview: ({ handwrittenNote }: any) => <div data-testid="mock-card-preview">{handwrittenNote}</div> });

async function main() {
  const { Step4ReviewAndPayment, PersonalCheckoutTestNotice } = await import("../components/v3/Step4ReviewAndPayment");
  type Props = React.ComponentProps<typeof Step4ReviewAndPayment>;
  const recipients = [
    { id: "first", name: "Maya Example", street1: "001 Oak Lane", street2: "Apt 4", city: "Portland", state: "ME", zip: "04101", country: "US", greeting: "Dear Maya," },
    { id: "second", name: "Zoë Example", street1: "28 Rue des Fleurs", street2: "Unit 07, étage 2", city: "Montréal", state: "QC", zip: "H2X 1Y4", country: "CA", greeting: "Bonjour Zoë," },
  ];
  const props: Props = {
    cardTitle: "Thinking of you", cardUrl: "/fixture.png", salutation: "Dear Maya,", bodyNote: "A shared personal note.", signOff: "Warmly, Sam", fontClass: "font-David",
    recipient: { ...recipients[0], fullName: recipients[0].name },
    sender: { fullName: "Sam Sender", street1: "2 Pine Street", street2: "", city: "Chicago", state: "IL", zip: "60601", country: "US" },
    customerEmail: "sender@example.test", onChangeCustomerEmail() {}, orderId: "fixture-order", viewToken: "fixture-token", clientSecret: "fixture-secret",
    publishableKey: "pk_live_fixture", paymentMode: "live", stagingReviewOnly: false, isMock: false, isFree: false, amountInCents: 900,
    onApplyDiscount: async () => ({ success: true }), onRemoveDiscount() {}, appliedDiscount: null, onPaymentSuccess() {}, onBack() {}, onRetryCheckout() {},
  };
  const render = (patch: Partial<Props> = {}) => renderToStaticMarkup(<Step4ReviewAndPayment {...props} {...patch} />);
  function section(html: string, id: string, end: string) {
    const start = html.indexOf(`data-testid="${id}"`);
    assert(start >= 0, `missing ${id}`);
    return html.slice(start, html.indexOf(end, start));
  }

  for (const selected of ["first", "second", "first", "removed", null]) {
    const person = recipients.find(r => r.id === selected) || recipients[0];
    const other = recipients.find(r => r !== person)!;
    const html = render({ multiSendRecipients: recipients, multiSendSelectedRecipientId: selected, amountInCents: 2300 });
    recipients.forEach((row, index) => {
      const item = section(html, `step4-review-recipient-${index}`, "</li>");
      for (const field of [row.name, row.street1, row.street2, row.city, row.state, row.zip, row.country, row.greeting]) assert(item.includes(field), `row ${index} includes ${field}`);
      assert(!item.includes(recipients[1 - index].street1));
    });
    const mailing = section(html, "step4-mailing-to", "Return Address (From You)");
    for (const field of [person.name, person.street1, person.street2, person.city, person.zip, person.country]) assert(mailing.includes(field));
    assert(!mailing.includes(other.street1));
    assert(!mailing.includes("2 recipients"));
    const location = section(html, "step4-recipient-location", "</div>");
    assert(location.includes("2 cards") && location.includes("2 recipients") && !location.includes(person.name));
    assert(!location.includes(other.city));
    const note = section(html, "step4-note-preview-text", "</div>");
    assert(note.includes(person.greeting) && !note.includes(other.greeting));
    const sheet = section(html, "mock-card-preview", "</div>");
    assert(sheet.includes(person.greeting) && !sheet.includes(other.greeting));
    assert.equal(billingOptions.defaultValues.billingDetails.name, undefined, "neither envelope name is a payer billing default");
    assert.deepEqual(billingOptions.paymentMethodOrder, ["apple_pay", "google_pay", "card", "link"]);
    assert.equal(providerOptions.clientSecret, "fixture-secret");
  }
  const noGreeting = render({ multiSendRecipients: [recipients[0], { ...recipients[1], greeting: "" }], multiSendSelectedRecipientId: "second" });
  assert.match(noGreeting, /Inside greeting: No greeting/);
  assert(!section(noGreeting, "step4-note-preview-text", "</div>").includes("Dear Maya"));
  const single = render();
  assert(single.includes("001 Oak Lane") && single.includes("Apt 4") && single.includes("04101"));
  assert(!single.includes("step4-review-recipient"));
  assert(!single.includes("personal-checkout-test-notice"));
  assert(single.includes("Authorize &amp; Send Card ($9.00)"));
  assert(single.includes("Pay $9.00"));
  const deferred = render({ recipient: { ...props.recipient, street1: "", street2: "", city: "", state: "", zip: "" } });
  assert(deferred.includes("Address Added Later"));
  assert(deferred.includes("Address link will be sent to recipient"));
  assert(deferred.includes("required to add the address later"));
  assert(!deferred.includes("001 Oak Lane"));

  for (const mode of [
    { stagingReviewOnly: true, paymentMode: "stripe_test", publishableKey: "pk_test_fixture" },
    { stagingReviewOnly: true, paymentMode: null, publishableKey: null },
    { stagingReviewOnly: false, paymentMode: "stripe_test", publishableKey: null },
    { stagingReviewOnly: false, paymentMode: null, publishableKey: "pk_test_fixture" },
    { stagingReviewOnly: false, paymentMode: "local_mock", publishableKey: null, isMock: true },
  ] as Partial<Props>[]) {
    for (const branch of [{}, { isUpdatingCheckout: true }, { checkoutError: "Fixture init failed" }, { clientSecret: null }, { isFree: true, amountInCents: 0, clientSecret: null }]) {
      const html = render({ ...mode, ...branch });
      const notice = section(html, "personal-checkout-test-notice", "</aside>");
      assert(!/\bhidden\b|truncate/.test(notice), "notice has no responsive hiding or truncation");
      if (mode.stagingReviewOnly) assert(notice.includes("No physical cards will be sent"));
      else assert(!/holds orders|No physical|fulfillment dispatch/.test(html), "test keys and mocks alone never promise a mailing hold");
      if (html.includes("mock-payment-element")) assert(html.indexOf("personal-checkout-test-notice") < html.indexOf("mock-payment-element"));
      if ("isUpdatingCheckout" in branch || "checkoutError" in branch) {
        assert(!html.includes('type="submit"'));
        if ("checkoutError" in branch) assert(html.includes("Retry checkout"));
      } else {
        const label = "isFree" in branch ? "Complete test order for 1 card — $0.00" : "Test payment for 1 card — $9.00";
        assert.equal(html.split(label).length - 1, 2, "desktop and mobile actions show the exact test total");
      }
    }
    const plural = render({ ...mode, multiSendRecipients: recipients, amountInCents: 2300 });
    assert.equal(plural.split("Test payment for 2 cards — $23.00").length - 1, 2);
    const discount = render({ ...mode, amountInCents: 450 });
    assert(discount.includes("Test payment for 1 card — $4.50"));
  }
  for (const patch of [{ isUpdatingCheckout: true }, { checkoutError: "Failed" }, { clientSecret: null }, { isFree: true, amountInCents: 0 }]) {
    assert(!render(patch).includes("personal-checkout-test-notice"), "ordinary live branches keep their presentation");
  }
  for (const conflict of [
    { stagingReviewOnly: true, paymentMode: "live", publishableKey: "pk_live_fixture" },
    { stagingReviewOnly: false, paymentMode: "stripe_test", publishableKey: "pk_live_fixture" },
    { stagingReviewOnly: false, paymentMode: "live", publishableKey: "pk_test_fixture" },
  ] as const) {
    const notice = personalCheckoutNotice({ ...conflict, isMock: false });
    assert.equal(notice?.test, false);
    assert.match(notice!.title, /mismatch/);
    assert(!notice!.description.includes("No physical"));
  }
  delete process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
  process.env.NEXT_PUBLIC_STAGING_REVIEW_ONLY = "true";
  assert(render({ stagingReviewOnly: undefined, paymentMode: null, publishableKey: null, isUpdatingCheckout: true }).includes("Staging test checkout"));
  assert(render({ stagingReviewOnly: undefined, paymentMode: null, publishableKey: null, checkoutError: "Failed" }).includes("Staging test checkout"));
  process.env.NEXT_PUBLIC_STAGING_REVIEW_ONLY = "false";
  process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY = "pk_test_fixture";
  assert(render({ paymentMode: null, publishableKey: null, isUpdatingCheckout: true }).includes("Test checkout"));
  assert(render({ paymentMode: null, publishableKey: null, checkoutError: "Failed" }).includes("Test checkout"));
  assert.equal(telemetry.length, 0, "rendering private recipient reviews does not emit telemetry");

  // Contract at the real parent boundary: every row carries the full saved
  // address; no preview-selected address is substituted for billing recipient.
  const parent = readFileSync(new URL("../app/preview/entry/client.tsx", import.meta.url), "utf8");
  const mapping = parent.match(/multiSendRecipients=\{draft\.multiSend\?\.recipients\.map\([^\n]+/)![0];
  for (const field of ["addressLine1", "addressLine2", "city", "state", "zip", "country"]) assert(mapping.includes(`r.address.${field}`));
  assert(parent.includes('<PersonalCheckoutTestNotice {...checkoutReviewMode} publishableKey={publishableKey} isMock={isMockCheckout} />'), "first-init parent branch includes the notice before an order ID exists");
  assert(parent.indexOf('<PersonalCheckoutTestNotice') < parent.indexOf('Checking your payment total…'));
  assert(renderToStaticMarkup(<PersonalCheckoutTestNotice stagingReviewOnly publishableKey={null} isMock={false} />).includes("Staging test checkout"));
  assert.equal(renderToStaticMarkup(<PersonalCheckoutTestNotice stagingReviewOnly={false} paymentMode="live" publishableKey="pk_live_fixture" isMock={false} />), "");
  assert(parent.includes("paymentMode={checkoutReviewMode.paymentMode}"));
  assert(parent.includes("stagingReviewOnly={checkoutReviewMode.stagingReviewOnly}"));
  console.log("PASS personal checkout review: full recipient rows, switched/fallback previews, single/deferred, billing unchanged, test/live/free/mock/pending/failure/conflict notices and both action labels");
}
main().finally(() => { for (const [key, original] of originals) { if (original) require.cache[key] = original; else delete require.cache[key]; } }).catch(error => { console.error(error); process.exitCode = 1; });
