"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import type { SecondCardMode } from "@/lib/second-card-restart";

interface Invitation {
  mode: SecondCardMode;
  expiresAt: number;
}

function reportEvent(event: "view" | "click") {
  void fetch("/api/second-card/event", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ event }), keepalive: true,
  }).catch(() => { /* Observability cannot block a new card. */ });
}

export function SecondCardInvitation({ orderId, viewToken, onStart }: {
  orderId: string;
  viewToken: string;
  onStart: (mode: SecondCardMode) => void;
}) {
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [error, setError] = useState("");
  const panel = useRef<HTMLElement>(null);
  const reported = useRef({ view: false, click: false });

  useEffect(() => {
    const controller = new AbortController();
    let expiryTimer: ReturnType<typeof setTimeout>;
    setInvitation(null);
    reported.current = { view: false, click: false };
    const delays = [1200, 2500, 5000, 10000];
    let retryTimer: ReturnType<typeof setTimeout>;
    async function load(attempt: number) {
      try {
        const response = await fetch("/api/second-card/session", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ orderId, viewToken }), cache: "no-store", signal: controller.signal,
        });
        if (!response.ok || controller.signal.aborted) return;
        const data = await response.json();
        if (data?.eligible === true && ["baseline", "offer"].includes(data.mode) &&
            Number.isFinite(data.expiresAt) && data.expiresAt > Date.now()) {
          setInvitation({ mode: data.mode, expiresAt: data.expiresAt });
          expiryTimer = setTimeout(() => setInvitation(null), data.expiresAt - Date.now());
        } else if (attempt < delays.length && !controller.signal.aborted) {
          // The payment and the confirmation projection can finish in either order.
          retryTimer = setTimeout(() => void load(attempt + 1), delays[attempt]);
        }
      } catch { /* A receipt stands on its own if the offer is unavailable. */ }
    }
    void load(0);
    return () => { controller.abort(); clearTimeout(expiryTimer); clearTimeout(retryTimer); };
  }, [orderId, viewToken]);

  useEffect(() => {
    if (!invitation || !panel.current || typeof IntersectionObserver === "undefined") return;
    let inView = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      clearTimeout(timer);
      if (!inView || document.visibilityState !== "visible" || reported.current.view) return;
      timer = setTimeout(() => {
        reported.current.view = true;
        reportEvent("view");
      }, 1000);
    };
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting && entry.intersectionRatio >= 0.5;
      update();
    }, { threshold: 0.5 });
    observer.observe(panel.current);
    document.addEventListener("visibilitychange", update);
    return () => { observer.disconnect(); clearTimeout(timer); document.removeEventListener("visibilitychange", update); };
  }, [invitation]);

  if (!invitation) return null;
  const discounted = invitation.mode === "offer";
  return (
    <section ref={panel} aria-label="Write another card" className="rounded-3xl border border-emerald-900/10 bg-[#edf2e9] p-6 sm:p-8 text-stone-900">
      <h2 className="font-serif text-2xl font-semibold tracking-tight sm:text-3xl">Someone else on your mind?</h2>
      <p className="mt-2 max-w-xl text-sm leading-relaxed text-stone-700">
        {discounted ? "Send another card for $7, including U.S. mailing. Your $2 thank-you applies automatically."
          : "Send another card for $9, including U.S. mailing."}
      </p>
      <button type="button" onClick={() => {
        if (invitation.expiresAt <= Date.now()) { setInvitation(null); return; }
        if (!reported.current.view) { reported.current.view = true; reportEvent("view"); }
        if (!reported.current.click) { reported.current.click = true; reportEvent("click"); }
        try { onStart(invitation.mode); }
        catch { setError("This tab couldn’t start your next card. Your first card is confirmed."); }
      }} className="mt-4 inline-flex min-h-11 items-center justify-center gap-3 rounded-xl bg-emerald-950 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-900">
        Write another card <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </button>
      {discounted && <p className="mt-2 text-xs text-stone-600">Good for one order in this browser until {new Intl.DateTimeFormat(undefined, {
        hour: "numeric", minute: "2-digit", timeZoneName: "short",
      }).format(invitation.expiresAt)}.</p>}
      {error && <p role="status" className="mt-2 text-sm">{error}</p>}
    </section>
  );
}
