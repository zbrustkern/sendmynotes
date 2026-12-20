"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { requestFailed, studioAttempt } from "./diagnostic";
import { errorMessage, WeddingRequestError } from "./client";

/** Each mounted editor owns one row. A save always carries the revision the writer saw. */
export function useWeddingDraft<T extends object>(
  initial: T,
  revision: number,
  save: (value: T, base: number) => Promise<number>,
  confirmBeforeSave?: (value: T) => boolean,
  recoveryKey?: string,
  issue?: "note" | "recipient",
) {
  const [value, setValue] = useState(initial);
  const [status, setStatus] = useState<
    "saved" | "dirty" | "saving" | "error" | "conflict"
  >("saved");
  const [error, setError] = useState("");
  const [conflictCode, setConflictCode] = useState<string | undefined>();
  const attempt = useRef(studioAttempt());
  const recovery = useRef(recoveryKey);
  recovery.current = recoveryKey;
  const persist = () => {
    if (!recovery.current) return;
    try {
      if (dirty.current) sessionStorage.setItem(recovery.current, JSON.stringify({value:local.current, revision:base.current}));
      else sessionStorage.removeItem(recovery.current);
    } catch { /* beforeunload still warns when storage is unavailable. */ }
  };
  const dirty = useRef(false),
    base = useRef(revision),
    generation = useRef(0);
  const local = useRef(initial),
    server = useRef({ initial, revision }),
    callback = useRef(save);
  const confirmation = useRef(confirmBeforeSave);
  confirmation.current = confirmBeforeSave;
  const inFlight = useRef<Promise<boolean> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null),
    mounted = useRef(true);
  server.current = { initial, revision };
  callback.current = save;
  useEffect(() => {
    attempt.current = studioAttempt();
    if (!recoveryKey) return;
    dirty.current = false;
    base.current = revision;
    local.current = initial;
    setValue(initial);
    setStatus("saved");
    setError("");
    setConflictCode(undefined);
    try {
      const stored = JSON.parse(sessionStorage.getItem(recoveryKey) || "null");
      if (stored && JSON.stringify(stored.value) === JSON.stringify(initial)) {
        sessionStorage.removeItem(recoveryKey);
        return;
      }
      if (stored && Number.isInteger(stored.revision) && stored.value &&
          Object.keys(initial).every(key => key in stored.value)) {
        local.current = stored.value;
        base.current = stored.revision;
        dirty.current = true;
        setValue(stored.value);
        setStatus("dirty");
      }
    } catch { /* Ignore an invalid local buffer. */ }
  }, [recoveryKey]);
  useEffect(() => {
    if (!dirty.current) {
      base.current = revision;
      local.current = server.current.initial;
      setValue(server.current.initial);
    }
  }, [revision]);
  const submitDraft = useCallback(async function submit(confirmedGeneration?: number): Promise<boolean> {
    if (!mounted.current) return false;
    if (timer.current) clearTimeout(timer.current);
    if (inFlight.current) {
      const success = await inFlight.current;
      return success && (!dirty.current || submit(confirmedGeneration));
    }
    if (!dirty.current) return true;
    if (confirmation.current?.(local.current) && confirmedGeneration !== generation.current) {
      document.getElementById("wed-confirm-shared")?.focus();
      return false;
    }
    const operation = attempt.current;
    const seq = generation.current,
      oldBase = base.current,
      current = local.current;
    setStatus("saving");
    const promise = (async () => {
      try {
        // Defer invocation so even a synchronous failure sees the registered promise.
        const next = await Promise.resolve().then(() => callback.current(current, oldBase));
        base.current = next;
        dirty.current = seq !== generation.current;
        persist();
        if (mounted.current) {
          if (!dirty.current && operation === attempt.current) {
            operation.recovered();
            attempt.current = studioAttempt();
          }
          setStatus(dirty.current ? "dirty" : "saved");
          setError("");
          setConflictCode(undefined);
        }
        return true;
      } catch (e) {
        if (mounted.current) {
          if (issue && operation === attempt.current && seq === generation.current && requestFailed(e))
            operation.blocked(issue);
          setError(errorMessage(e));
          setConflictCode(e instanceof WeddingRequestError ? e.code : undefined);
          setStatus(
            e instanceof WeddingRequestError && e.status === 409
              ? "conflict"
              : "error",
          );
        }
        return false;
      } finally {
        inFlight.current = null;
      }
    })();
    inFlight.current = promise;
    const success = await promise;
    return success && (!dirty.current || submit());
  }, []);
  const flush = useCallback(() => submitDraft(), [submitDraft]);
  const confirmSave = () => submitDraft(generation.current);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);
  useEffect(() => {
    if (status !== "dirty" || confirmation.current?.(value)) return;
    timer.current = setTimeout(() => {
      void flush();
    }, 900);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [status, value, flush]);
  useEffect(() => {
    const prevent = (e: BeforeUnloadEvent) => {
      if (dirty.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", prevent);
    return () => window.removeEventListener("beforeunload", prevent);
  }, []);
  const update = (next: T) => {
    // An approval/cancel can render a newer revision before its passive effect runs.
    // Only a clean editor can adopt it; dirty drafts retain their conflict fence.
    if (!dirty.current) base.current = Math.max(base.current, server.current.revision);
    dirty.current = true;
    generation.current++;
    local.current = next;
    persist();
    setValue(next);
    if (status !== "conflict") setStatus("dirty");
  };
  return {
    value,
    update,
    flush,
    confirmSave,
    dirty: dirty.current,
    status,
    error,
    conflictCode,
    server: server.current.initial,
    useTheirs: () => {
      attempt.current = studioAttempt();
      dirty.current = false;
      generation.current++;
      persist();
      base.current = server.current.revision;
      local.current = server.current.initial;
      setValue(server.current.initial);
      setStatus("saved");
      setError("");
      setConflictCode(undefined);
    },
    keepMine: () => {
      base.current = server.current.revision;
      persist();
      setStatus("dirty");
      setError("");
    },
  };
}
type SaveState = {
  status: string;
  error: string;
  conflictCode?: string;
  flush: () => Promise<boolean>;
  useTheirs: () => void;
  keepMine: () => void;
};
export function canRetryOriginalRevision(draft: SaveState) {
  return draft.status === "conflict" &&
    (draft.conflictCode === "project_switched" || draft.conflictCode === "checkout_reserved");
}

export function SaveStatus({
  draft,
  savedLabel = "Saved",
  other,
  confirmWording,
}: {
  draft: SaveState;
  confirmWording?: boolean;
  savedLabel?: string;
  other?: React.ReactNode;
}) {
  if (canRetryOriginalRevision(draft))
    return <div role="alert" className="wed-notice">
      {draft.conflictCode === "project_switched"
        ? "Another tab opened a different project. Your edits remain here. Use Reopen this project above, then retry saving."
        : "This project has an open checkout. Your edits remain here. Finish or cancel that checkout before saving."}
      {confirmWording
        ? <p>After recovery, choose Save wording to confirm the approval changes.</p>
        : <button type="button" onClick={() => void draft.flush()}>Retry after recovery</button>}
    </div>;
  if (draft.status === "conflict")
    return (
      <div role="alert" className="wed-notice">
        <strong>The saved version changed while you were editing.</strong>
        <p>
          Your edits are still in these fields. The current saved version
          follows.
        </p>
        {other}
        <div className="wed-actions">
          <button type="button" onClick={draft.keepMine}>
            Save my version
          </button>
          <button type="button" onClick={draft.useTheirs}>
            Use the saved version
          </button>
        </div>
      </div>
    );
  if (draft.status === "error")
    return (
      <div role="alert" className="wed-notice">
        {draft.error}{" "}
        <button type="button" onClick={() => void draft.flush()}>
          Retry save
        </button>
      </div>
    );
  return (
    <p role="status" className="wed-meta">
      {draft.status === "saved"
        ? savedLabel
        : draft.status === "dirty"
          ? "Unsaved changes"
          : "Saving…"}
    </p>
  );
}
