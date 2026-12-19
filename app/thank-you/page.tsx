import { ResumeCheckout } from "@/components/wedding/ResumeCheckout";
import { PRODUCT_TIMING } from "@/lib/product-facts";
import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { WeddingLink } from "@/components/wedding/WeddingLink";
import { getThankYouPageMetadata } from "@/lib/wedding/metadata";
import { STUDIO_RATE_COPY, entryProfile } from "@/lib/wedding/profiles";

export function generateMetadata(): Metadata {
  return getThankYouPageMetadata();
}

const HUB_STUDIOS = [
  { id: "corporate" as const, title: "Christmas thank‑yous", cta: "Start Christmas thank-yous", holiday: true },
  {
    id: "wedding" as const,
    title: "Wedding thank\u2011yous",
    cta: "Start wedding thank-yous",
  },
  {
    id: "corporate" as const,
    title: "Group cards",
    cta: "Start group cards",
  },
  {
    id: "kids" as const,
    title: "Kids’ birthday thank\u2011yous",
    cta: "Start birthday thank-yous",
  },
];

export default function ThankYouPage() {
  return (
    <main className="wed">
      <header className="wed-top">
        <Link href="/" className="wed-brand" aria-label="SendMyNotes Home">
          <span className="wed-brand-mark" aria-hidden="true">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M15.707 21.293a1 1 0 0 1-1.414 0l-1.586-1.586a1 1 0 0 1 0-1.414l5.586-5.586a1 1 0 0 1 1.414 0l1.586 1.586a1 1 0 0 1 0 1.414z" />
              <path d="m18 13-1.375-6.874a1 1 0 0 0-.746-.776L3.235 2.028a1 1 0 0 0-1.207 1.207L5.35 15.879a1 1 0 0 0 .776.746L13 18" />
              <path d="m2.3 2.3 7.286 7.286" />
              <circle cx="11" cy="11" r="2" />
            </svg>
          </span>
          <span>SendMyNotes</span>
        </Link>
        <span>Thank-you notes</span>
      </header>
      <ResumeCheckout />
      <section className="wed-hub-hero">
        <h1>Who are your cards for?</h1>
        <p>
          Choose a studio for your list. Every card is written in real ballpoint
          ink on folded 120 lb vellum cardstock, stamped, and mailed for you.
          {" "}{PRODUCT_TIMING.summaryGuidance}
        </p>
      </section>
      <section className="wed-hub-grid" aria-label="Card studios">
        {HUB_STUDIOS.map(({ id, title, cta, holiday }) => {
          const studio = entryProfile(id, holiday ? "christmas-thank-you" : undefined);
          return (
            <article key={studio.path} className="wed-hub-card">
              <h2>{title}</h2>
              <p>{studio.hubSummary}</p>
              <p className="wed-hub-price">
                {STUDIO_RATE_COPY}
              </p>
              <div className="wed-hub-card-cta">
                <Suspense
                  fallback={
                    <Link href={studio.path} className="wed-primary">
                      {cta}
                    </Link>
                  }
                >
                  <WeddingLink href={studio.path} className="wed-primary">
                    {cta}
                  </WeddingLink>
                </Suspense>
              </div>
            </article>
          );
        })}
      </section>
      <section className="wed-hub-single" aria-label="Single card option">
        <p>
          <strong>Just sending one card?</strong>{" "}
          <Link href="/send/thank-you" className="wed-hub-single-link">
            Send a single thank-you card →
          </Link>
        </p>
      </section>
      <footer className="wed-footer" aria-label="Site links and support">
        <nav className="wed-footer-links" aria-label="Footer links">
          <Link href="/">Send a single card</Link>
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
          <Link href="/return-policy">Return policy</Link>
        </nav>
        <p className="wed-footer-contact">
          Questions? Email{" "}
          <a href="mailto:support@sendmynotes.com">support@sendmynotes.com</a>
        </p>
      </footer>
    </main>
  );
}
