"use client";
import { useEffect, useState } from "react";
import type { FamilyParent } from "@/lib/stats/family-policy";

type State = { marked: boolean; version: string };

async function request(parent: FamilyParent, action: "inspect" | "mark" | "undo", version?: string, signal?: AbortSignal): Promise<State> {
  const response = await fetch("/api/admin/friends-family", {
    method: "POST", credentials: "same-origin", cache: "no-store", signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...parent, action, version }),
  });
  const body = await response.json();
  if (!response.ok || typeof body.marked !== "boolean" || typeof body.version !== "string") {
    throw new Error(body.error || "Classification unavailable.");
  }
  return body;
}

export function FamilyControl({ id, kind }: FamilyParent) {
  const [state, setState] = useState<State>();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState("");
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const abort = new AbortController();
    setState(undefined);
    setFailure("");
    request({ id, kind }, "inspect", undefined, abort.signal).then(setState).catch(() => {
      if (!abort.signal.aborted) setFailure("Could not load classification.");
    });
    return () => abort.abort();
  }, [id, kind, reload]);

  async function toggle() {
    if (!state || busy) return;
    setBusy(true);
    try {
      setState(await request({ id, kind }, state.marked ? "undo" : "mark", state.version));
    } catch (error) {
      setState(undefined);
      setFailure(error instanceof Error && error.message.startsWith("Classification changed")
        ? "Another edit was saved. Reload to review it."
        : "Could not confirm the change. Reload to check.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-stone-200 bg-white p-3 text-sm text-stone-800">
      <div aria-live="polite">
        <strong>Friends &amp; Family</strong>
        <p className="text-xs text-stone-600">{failure || (!state ? "Checking classification…" : state.marked
          ? "Excluded from independent purchase and revenue totals."
          : "Mark to exclude this purchase from independent sales. Payment and mailing stay unchanged.")}</p>
      </div>
      <button type="button" disabled={busy || (!state && !failure)}
        onClick={() => failure ? setReload(n => n + 1) : void toggle()}
        className="rounded-lg border border-stone-300 px-3 py-2 text-xs font-semibold hover:bg-stone-50 disabled:opacity-50">
        {failure ? "Reload" : busy ? "Saving…" : state?.marked ? "Undo Friends & Family" : "Mark Friends & Family"}
      </button>
    </div>
  );
}
