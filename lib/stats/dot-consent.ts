import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { ADMIN_COOKIE_NAME, getAdminSessionEmail, isAuthorizedAdminEmail } from "../admin-auth";
import { clientId, issueCode, issuer, isStagingIssuer, redirectUri, resource, scope } from "./dot-oauth";
import { stagingRuntime } from "./dot-probe";

const cookieName = "__Host-smn-dot-consent";
const protections = {
  "Cache-Control": "private, no-store",
  "Content-Security-Policy": "default-src 'none'; form-action 'self' https://chatgpt.com; frame-ancestors 'none'; base-uri 'none'",
  // Keep Origin on same-site form POSTs for CSRF validation. Never forward query parameters.
  "Referrer-Policy": "strict-origin",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "X-Robots-Tag": "noindex",
};

function page(status: number, html: string, cookie?: string) {
  const headers = new Headers(protections);
  headers.set("Content-Type", "text/html; charset=utf-8");
  if (cookie) headers.set("Set-Cookie", cookie);
  return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SendMyNotes staging</title><main><h1>SendMyNotes staging</h1>' + html + "</main></html>", { status, headers });
}

const params = new Set(["client_id", "redirect_uri", "state", "scope", "resource", "response_type",
  "code_challenge", "code_challenge_method", "response_mode", "prompt", "ui_locales"]);

export function consentQuery(query: URLSearchParams) {
  if ([...query.keys()].some(key => !params.has(key) || query.getAll(key).length !== 1)) return null;
  const state = query.get("state") || "";
  const challenge = query.get("code_challenge") || "";
  const scopes = new Set((query.get("scope") || "").split(" ").filter(Boolean));
  if (query.get("client_id") !== clientId || query.get("redirect_uri") !== redirectUri ||
      query.get("resource") !== resource || query.get("response_type") !== "code" ||
      query.get("code_challenge_method") !== "S256" ||
      (query.has("response_mode") && query.get("response_mode") !== "query") ||
      (query.has("prompt") && query.get("prompt") !== "consent") ||
      (query.has("ui_locales") && !/^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8}){0,3}$/.test(query.get("ui_locales")!)) ||
      !scopes.has(scope) || [...scopes].some(s => s !== scope && s !== "offline_access") ||
      !/^[A-Za-z0-9_-]{43}$/.test(challenge) ||
      Buffer.from(challenge, "base64url").toString("base64url") !== challenge ||
      !/^[\x21-\x7e]{1,2048}$/.test(state)) return null;
  return { state, challenge };
}

// Trust only the pinned ChatGPT client. Validate its live public metadata before showing consent.
export async function checkClient() {
  const result = await fetch(clientId, {
    redirect: "error", cache: "no-store", signal: AbortSignal.timeout(5000),
  });
  if (!result.ok) return false;
  const data = await result.json();
  return data.client_id === clientId && Array.isArray(data.redirect_uris) &&
    data.redirect_uris.includes(redirectUri) && data.token_endpoint_auth_methods_supported?.includes("none");
}

function binding(query: string, csrf: string) {
  return createHash("sha256").update(query).update("\0").update(csrf).digest("hex");
}

export async function authorize(req: NextRequest) {
  if (!stagingRuntime(process.env) || process.env.DOT_REPORT_ENABLED !== "true" ||
      process.env.DOT_MCP_ENABLED !== "true") return new Response(null, { status: 404, headers: protections });
  const url = new URL(req.url);
  const input = consentQuery(url.searchParams);
  const invalid = () => page(400, "<p>Invalid connection request. Restart from ChatGPT.</p>");
  if (!input || !isStagingIssuer(req) || url.search.length > 6000 || req.headers.has("authorization")) return invalid();
  try {
    if (req.method === "GET") {
      if (!(await checkClient())) return page(503, "<p>Client verification unavailable.</p>");
      const csrf = randomBytes(32).toString("hex");
      const cookie = cookieName + "=" + binding(url.search, csrf) + "; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=300";
      return page(200, '<p>Allow ChatGPT to read aggregate staging sales and operational status for up to 24 hours, including scheduled checks?</p>' +
        '<p>Read-only. No customer details or order identifiers. You must be signed in to the founder account in <a href="/admin" target="_blank" rel="noreferrer">staging admin</a>.</p>' +
        '<form method="post"><input type="hidden" name="csrf" value="' + csrf + '">' +
        '<button name="choice" value="allow">Allow staging report reads</button> <button name="choice" value="deny">Cancel</button></form>', cookie);
    }
    if (req.method !== "POST" || req.headers.get("origin") !== issuer ||
        req.headers.get("content-type") !== "application/x-www-form-urlencoded" ||
        !/^[1-9]\d{0,2}$/.test(req.headers.get("content-length") || "")) return invalid();
    const form = new URLSearchParams(await req.text());
    const csrf = form.get("csrf") || "";
    const cookie = req.cookies.get(cookieName)?.value || "";
    if ([...form].length !== 2 || !/^[a-f0-9]{64}$/.test(csrf) || !/^[a-f0-9]{64}$/.test(cookie) ||
        !timingSafeEqual(Buffer.from(cookie), Buffer.from(binding(url.search, csrf)))) return invalid();
    const redirect = new URL(redirectUri);
    redirect.searchParams.set("iss", issuer);
    redirect.searchParams.set("state", input.state);
    if (form.get("choice") === "deny") redirect.searchParams.set("error", "access_denied");
    else if (form.get("choice") === "allow") {
      const email = getAdminSessionEmail(req.cookies.get(ADMIN_COOKIE_NAME)?.value || "");
      if (!email || !isAuthorizedAdminEmail(email)) return page(403, "<p>Sign in to staging admin and restart the connection.</p>");
      const subject = createHash("sha256").update(email.trim().toLowerCase()).digest("hex");
      redirect.searchParams.set("code", await issueCode(input.challenge, subject));
    } else return invalid();
    return new Response(null, { status: 303, headers: {
      ...protections, Location: redirect.href,
      "Set-Cookie": cookieName + "=; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=0",
    } });
  } catch {
    return page(403, "<p>Connection unavailable. Check the staging account and restart from ChatGPT.</p>");
  }
}
