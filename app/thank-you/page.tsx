import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { WeddingLink } from "@/components/wedding/WeddingLink";
import { getThankYouPageMetadata } from "@/lib/wedding/metadata";

export function generateMetadata(): Metadata {
  return getThankYouPageMetadata();
}

export default function ThankYouPage() {
  return (
    <main className="wed">
      <header className="wed-top">
        <Link href="/">SendMyNotes</Link>
        <span>Thank-you notes</span>
      </header>
      <section className="wed-landing">
        <div>
          <h1>Who are your cards for?</h1>
          <p>
            Choose a studio for your list, or send a single handwritten card.
          </p>
          <div className="wed-actions">
            <Suspense>
              <WeddingLink href="/send/group" className="wed-primary">Group cards</WeddingLink>
              <WeddingLink href="/thank-you/kids-birthday" className="wed-primary">Kids’ birthday thank-yous</WeddingLink>
              <WeddingLink href="/thank-you/wedding" className="wed-primary">
                Wedding thank-you notes
              </WeddingLink>
            </Suspense>
            <Link href="/send/thank-you" className="wed-link">
              Send one thank-you card
            </Link>
          </div>
        </div>
        <img
          className="wed-hero-card"
          src="/presets/thank-you-botanical.jpg"
          alt="Botanical thank-you card front"
        />
      </section>
    </main>
  );
}
