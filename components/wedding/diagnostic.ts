import { resolveConsentState } from "@/lib/journey-identity";
import { studioBrowserHeaders, type BrowserIssue } from "@/lib/wedding/diagnostic";
import { authHeaders, WeddingRequestError } from "./client";

export function requestFailed(error: unknown) {
  return error instanceof TypeError || (error instanceof WeddingRequestError &&
    (error.status === 408 || error.status >= 500));
}

// No retries, storage, raw error data or dependencies on the reporting response.
async function send(issue: BrowserIssue, operationId: string, outcome: "blocked" | "recovered") {
  if (typeof window === "undefined" || ["denied","gpc_restricted"].includes(resolveConsentState())) return;
  const headers = await authHeaders();
  if (!headers["x-smn-project"]) return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    await fetch("/api/wedding/diagnostic", {
      method:"POST", credentials:"same-origin", referrerPolicy:"no-referrer",
      headers:{...headers,...studioBrowserHeaders(),"Content-Type":"application/json"},
      signal:controller.signal, body:JSON.stringify({issue,operationId,outcome}),
    });
  } finally { clearTimeout(timer); }
}

// An attempt is local to an editor, proof or payment verification. Never
// correlate across projects or let diagnostic failures escape into the UI.
export function studioAttempt(requestId?: string) {
  let issue: BrowserIssue | undefined;
  let done = false;
  function report(code: BrowserIssue, outcome:"blocked"|"recovered") {
    try {
      requestId ??= crypto.randomUUID();
      void send(code,requestId,outcome).catch(() => {});
    } catch { /* A missing browser API must not block the editor. */ }
  }
  return {
    blocked(code:BrowserIssue) {
      if (done || issue) return;
      issue = code;
      report(issue,"blocked");
    },
    recovered(quiet?:BrowserIssue) {
      const code = issue || quiet;
      if (done || !code) return;
      done = true;
      report(code,"recovered");
    },
  };
}
