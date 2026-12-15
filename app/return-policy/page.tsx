import React from "react";
import Link from "next/link";
import { ArrowLeft, RotateCcw } from "lucide-react";
import { LARGE_ORDER_NOTICE } from "@/lib/large-order";

export const metadata = {
  title: "Refund & Return Policy — SendMyNotes",
  description: "How to report a card made incorrectly, request a cancellation or get help with a mailing.",
};

export default function ReturnPolicyPage() {
  return (
    <div className="min-h-screen bg-[#FAF8F5] text-stone-900 selection:bg-amber-100 selection:text-amber-900 pb-20">
      {/* Top Navigation Header */}
      <header className="border-b border-stone-200/80 bg-white/80 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-4 flex items-center justify-between">
          <Link
            href="/"
            className="flex items-center gap-2 text-xs font-semibold text-stone-600 hover:text-stone-900 transition"
          >
            <ArrowLeft className="w-4 h-4 text-amber-600" />
            <span>Return to Card Studio</span>
          </Link>
          <span className="font-serif text-sm font-bold tracking-tight text-stone-900">
            sendmynotes<span className="text-amber-600">.com</span>
          </span>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="max-w-3xl mx-auto px-4 sm:px-6 pt-10">
        {/* Title Header */}
        <div className="text-center mb-10 pb-8 border-b border-stone-200">
          <div className="w-12 h-12 rounded-2xl bg-stone-900 text-amber-400 mx-auto mb-4 flex items-center justify-center shadow-md">
            <RotateCcw className="w-6 h-6" />
          </div>
          <span className="text-[11px] uppercase font-bold tracking-widest text-stone-400 font-mono block mb-2">
            SendMyNotes
          </span>
          <h1 className="font-serif text-3xl sm:text-4xl font-bold tracking-tight text-stone-900 mb-3">
            Refund &amp; Return Policy
          </h1>
          <p className="text-xs text-stone-500 max-w-lg mx-auto leading-relaxed">
            Updated December 15, 2026 · Applies to new orders from publication
          </p>
        </div>

        <div className="space-y-8 text-sm leading-relaxed text-stone-700 bg-white p-6 sm:p-10 rounded-3xl border border-stone-200/80 shadow-xs">
          <p className="rounded-2xl border border-amber-200 bg-amber-50/80 p-4 text-amber-950">
            Each card is made just for you. We don’t accept physical returns or offer refunds for a change of mind.
            If a card was made incorrectly or never mailed, please contact us so we can check your order.
          </p>
          <section className="space-y-3">
            <h2 className="font-serif text-lg font-bold text-stone-900">Changes and cancellations</h2>
            <p>
              Check the design, wording and both addresses before paying. We can’t edit a submitted order.
              To request cancellation of the entire order, email us immediately with your order number.
              Processing can start right away. Your order is canceled only when we confirm that we stopped it before production. We refund confirmed cancellations to the original payment method.
            </p>
            <p>
              {LARGE_ORDER_NOTICE} Neither this preparation schedule nor a future mailing date guarantees a cancellation window.
            </p>
          </section>
          <section className="space-y-3">
            <h2 className="font-serif text-lg font-bold text-stone-900">If a card was made incorrectly</h2>
            <p>
              We review material differences from the order you approved, such as a missing line of text,
              a serious printing defect, the wrong design or a card paired with the wrong envelope.
              We compare the affected card with your order and forward production claims to our mailing partner, Handwrytten.
              We’ll let you know the outcome.
            </p>
            <p>
              For problems caused by our partner, we offer a voluntary replacement or refund only if the partner
              approves the claim and covers the remedy. We choose the available remedy for each affected card.
              A refund goes to the original payment method and is limited to the amount paid for that card after discounts.
              We review our own mistakes and failures to mail separately, regardless of our partner’s decision.
            </p>
          </section>
          <section className="space-y-3">
            <h2 className="font-serif text-lg font-bold text-stone-900">What this policy excludes</h2>
            <ul className="list-disc space-y-3 pl-5">
              <li>
                <strong>Details you supplied.</strong> We don’t cover typos, wording or artwork you approved,
                low-resolution uploads, or incorrect, incomplete or outdated recipient and return addresses.
                This includes mail returned because of those details.
              </li>
              <li>
                <strong>Normal variations.</strong> Minor differences in screen and print colors, pen strokes,
                spacing or line breaks are expected.
              </li>
              <li>
                <strong>Postal problems after handoff.</strong> Once a correctly prepared and addressed card
                is handed to the postal service, we don’t offer voluntary refunds or replacements for loss,
                theft, transit damage, delays or non-delivery. Delivery dates are estimates. Standard letters
                may have no tracking. If you’re unsure whether a card was mailed, we can check the available records.
              </li>
            </ul>
          </section>
          <section className="space-y-3">
            <h2 className="font-serif text-lg font-bold text-stone-900">How to get help</h2>
            <p>
              Email <a href="mailto:support@sendmynotes.com" className="font-semibold text-amber-800 underline">support@sendmynotes.com</a>{" "}
              as soon as you notice a problem. For voluntary production claims, contact us within <strong>60 days of purchase</strong>.
              Include the order number, which cards were affected and what went wrong. If possible, attach a photo
              showing the issue and cover any unrelated personal details. Please keep the card and envelope during review.
            </p>
            <p>
              Nothing in this policy limits rights or remedies you have under applicable law.
              If we can’t ship on time, we’ll offer any required delay notice, cancellation option or prompt refund.
              Legally required remedies don’t depend on supplier approval or our voluntary claim deadline.
            </p>
          </section>

          {/* Cross links */}
          <div className="pt-4 border-t border-stone-100 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs text-stone-500">
            <span>Related Legal &amp; Operating Policies:</span>
            <div className="flex items-center gap-3 font-semibold text-amber-800">
              <Link href="/terms" className="hover:underline">
                Terms of Service
              </Link>
              <span>•</span>
              <Link href="/privacy" className="hover:underline">
                Privacy Policy
              </Link>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
