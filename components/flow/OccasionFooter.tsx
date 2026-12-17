import Link from "next/link";

export function OccasionFooter() {
  return (
    <footer className="border-t border-stone-200 bg-white px-4 pt-6 pb-32 text-sm text-stone-700">
      <nav aria-label="Site links and support" className="flex flex-wrap items-center justify-center gap-x-6 gap-y-4 underline underline-offset-4">
        <Link href="/privacy">Privacy</Link>
        <Link href="/terms">Terms</Link>
        <Link href="/return-policy">Return policy</Link>
        <a href="mailto:support@sendmynotes.com">Contact support</a>
      </nav>
    </footer>
  );
}
