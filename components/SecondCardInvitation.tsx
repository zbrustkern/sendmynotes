"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import type { User } from "firebase/auth";
import type { RestartMode, SecondCardMode } from "@/lib/second-card-restart";

interface Invitation {
  mode: SecondCardMode;
  expiresAt: number;
  headers: Record<string, string>;
  actor: string | null;
}

function reportEvent(event: "view" | "click", invitation: Invitation) {
  void fetch("/api/second-card/event", {
    method: "POST", headers: invitation.headers,
    body: JSON.stringify({ event }), keepalive: true,
  }).catch(() => { /* Measurement cannot block a new card. */ });
}

interface InvitationProps {
  orderId: string;
  viewToken?: string | null;
  onStart: (mode: RestartMode) => void;
}

export function SecondCardInvitation(props: InvitationProps) {
  const { user, loading } = useAuth();
  return <InvitationPanel key={JSON.stringify([props.orderId, props.viewToken])}
    {...props} user={user} authLoading={loading} />;
}

function InvitationPanel({ orderId, viewToken, onStart, user, authLoading }: InvitationProps & { user: User | null; authLoading: boolean }) {
  const [issued, setInvitation] = useState<Invitation | null>(null);
  const [error, setError] = useState("");
  const panel = useRef<HTMLElement>(null);
  const reported = useRef({ view: false, click: false });
  const actor = user?.uid ?? null;
  const invitation = !authLoading && issued?.actor === actor ? issued : null;
  const actorRef = useRef(actor);
  const decision = useRef<{ complete: boolean; result: Invitation | null }>({ complete: false, result: null });
  const waiting = useRef<((result: Invitation | null) => void) | null>(null);
  const active = useRef(false);
  const starting = useRef(false);
  const controller = useRef<AbortController | null>(null);

  useLayoutEffect(() => {
    active.current = true;
    actorRef.current = actor;
    decision.current = { complete: false, result: null };
    setInvitation(null);
    reported.current = { view: false, click: false };
    function finish(result: Invitation | null) {
      if (request.signal.aborted) return;
      decision.current = { complete: true, result };
      waiting.current?.(result);
    }
    const request = new AbortController();
    controller.current = request;
    let expiryTimer: ReturnType<typeof setTimeout>;
    let retryTimer: ReturnType<typeof setTimeout>;
    const delays = [1200, 2500, 5000, 10000];
    async function load(attempt: number): Promise<Invitation | null> {
      if (request.signal.aborted) return null;
      decision.current.complete = false;
      try {
        const headers: Record<string, string> = { "Content-Type": "application/json" };
        if (user) {
          const token = await user.getIdToken();
          if (!token) return null;
          headers.Authorization = `Bearer ${token}`;
        }
        if (request.signal.aborted) return null;
        const response = await fetch("/api/second-card/session", {
          method: "POST", headers, body: JSON.stringify({ orderId, viewToken }),
          cache: "no-store", signal: request.signal,
        });
        if (!response.ok) return null;
        const data = await response.json();
        if (request.signal.aborted) return null;
        if (data?.eligible === true && ["baseline", "offer"].includes(data.mode) &&
            Number.isFinite(data.expiresAt) && data.expiresAt > Date.now()) {
          const result = { mode: data.mode, expiresAt: data.expiresAt, headers, actor };
          setInvitation(result);
          expiryTimer = setTimeout(() => setInvitation(null), data.expiresAt - Date.now());
          return result;
        }
        if (data?.eligible === false && data.retryable === true && attempt < delays.length) {
          retryTimer = setTimeout(() => { void load(attempt + 1).then(finish); }, delays[attempt]);
        }
      } catch { /* The ordinary action remains available. */ }
      return null;
    }
    if (viewToken && !authLoading && !(navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl) {
      void load(0).then(finish);
    } else if (!viewToken || !authLoading) {
      finish(null);
    }
    return () => {
      active.current = false;
      request.abort();
      clearTimeout(expiryTimer);
      clearTimeout(retryTimer);
    };
  }, [orderId, viewToken, user, actor, authLoading]);

  useEffect(() => {
    if (!invitation || !panel.current || typeof IntersectionObserver === "undefined") return;
    let inView = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      clearTimeout(timer);
      if (!inView || document.visibilityState !== "visible" || reported.current.view) return;
      timer = setTimeout(() => {
        reported.current.view = true;
        reportEvent("view", invitation);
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

  async function start() {
    if (starting.current) return;
    starting.current = true;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = invitation || (decision.current.complete ? decision.current.result : await new Promise<Invitation | null>(resolve => {
        waiting.current = resolve;
        timeout = setTimeout(() => resolve(null), 1000);
      }));
      if (!active.current || (!authLoading && actor !== actorRef.current)) {
        starting.current = false;
        return;
      }
      controller.current?.abort();
      const current = result && result.expiresAt > Date.now() ? result : null;
      if (current) {
        if (!reported.current.view) { reported.current.view = true; reportEvent("view", current); }
        if (!reported.current.click) { reported.current.click = true; reportEvent("click", current); }
      }
      // If a just-expired discount was still displayed, preserve the promise for price reconciliation.
      onStart(current?.mode || (invitation?.mode === "offer" ? "offer" : "ordinary"));
    } catch {
      starting.current = false;
      setError("This tab couldn’t start your next card. Your first card is confirmed.");
    } finally {
      waiting.current = null;
      clearTimeout(timeout);
    }
  }

  return (
    <section ref={panel} aria-label="Write another card" className="rounded-3xl border border-emerald-900/10 bg-[#edf2e9] p-6 sm:p-8 text-stone-900">
      <h2 className="font-serif text-2xl font-semibold tracking-tight sm:text-3xl">Someone else on your mind?</h2>
      <p className="mt-2 min-h-[4.5em] max-w-xl text-sm leading-relaxed text-stone-700 sm:min-h-[3em]">
        {invitation?.mode === "offer" ? "Send another card for $7, including U.S. mailing. Your $2 thank-you applies automatically."
          : invitation?.mode === "baseline" ? "Send another card for $9, including U.S. mailing."
          : "Start a fresh card for someone else."}
      </p>
      <button type="button" onClick={() => void start()} className="mt-4 inline-flex min-h-11 items-center justify-center gap-3 rounded-xl bg-emerald-950 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-900">
        Write another card <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </button>
      <div className="mt-2 min-h-8 text-xs text-stone-600">
        {invitation?.mode === "offer" && <p>Good for one order in this browser until {new Intl.DateTimeFormat(undefined, {
          hour: "numeric", minute: "2-digit", timeZoneName: "short",
        }).format(invitation.expiresAt)}.</p>}
      </div>
      {error && <p role="status" className="mt-2 text-sm">{error}</p>}
    </section>
  );
}
