"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { WeddingAiFeature } from "@/lib/wedding/ai-schema";
import { pluralize, weddingRequest } from "./client";

type AiStatus = {
  available: boolean;
  model: string;
  nextResetAt?: Record<WeddingAiFeature, number | null>;
  features: Record<WeddingAiFeature, boolean>;
  imageStepUpRequired: boolean;
  remaining: { images: number; drafts: number; maps: number };
};

// Fetch access separately from the editable fields. A sign-in or status check
// must never send the contents of a draft.
export function useAiStatus(verified: boolean) {
  const [status, setStatus] = useState<AiStatus | null>();
  const sequence = useRef(0);
  const refresh = useCallback(async () => {
    const current = ++sequence.current;
    setStatus(undefined);
    const result = await weddingRequest<AiStatus>("ai").catch(() => null);
    if (current === sequence.current) setStatus(result);
  }, []);
  useEffect(() => {
    void refresh();
    return () => { ++sequence.current; };
  }, [verified, refresh]);
  return { status, refresh, verified };
}

const allowances = {
  image: ["images", "artwork request"],
  draft: ["drafts", "recipient draft"],
  map: ["maps", "list suggestion request"],
} as const;

export function AiAction({
  access, feature, signIn, busy, disabled, units = 1, onShare, children,
}: {
  access: ReturnType<typeof useAiStatus>;
  feature: WeddingAiFeature;
  signIn: () => void;
  busy: boolean;
  disabled?: boolean;
  units?: number;
  onShare: () => Promise<void>;
  children: ReactNode;
}) {
  const { status, verified, refresh } = access;
  const [key, noun] = allowances[feature];
  const remaining = status?.remaining?.[key];
  if (status === undefined) return <p role="status">Checking AI availability…</p>;
  const needsSignIn = !verified && (feature !== "image" || status?.imageStepUpRequired);
  const unavailable = !status?.available || remaining === undefined || (!needsSignIn && !status.features?.[feature]);
  const nextReset = status?.nextResetAt?.[feature];
  // Resuming an existing batch uses the allowance reserved at its start.
  if (unavailable || remaining < units) {
    return (
      <div className="wed-meta" role="status">
        {unavailable ? "AI help is temporarily unavailable. You can keep editing."
          : remaining === 0 ? "No more " + noun + "s available for this project right now."
          : "Choose fewer recipients. You have " + pluralize(remaining, noun) + " left."}{" "}
        {!unavailable && nextReset && <>More available {new Date(nextReset).toLocaleString()}.{" "}</>}
        <button type="button" disabled={busy} onClick={() => void refresh()}>Check again</button>
      </div>
    );
  }
  return (
    <>
      {!needsSignIn ? (
        <button type="button" disabled={busy || disabled} onClick={() => void onShare().finally(refresh)}>
          {children}
        </button>
      ) : (
        <button type="button" disabled={busy} onClick={signIn}>
          Sign in to use AI
        </button>
      )}
      <p className="wed-meta" role="status">
        {pluralize(remaining, noun)} remaining for this project
      </p>
    </>
  );
}
