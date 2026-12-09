const issuer = "https://staging.sendmynotes.com", resource = issuer + "/mcp";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { NextRequest } from "next/server";
import { authorize, consentQuery } from "../lib/stats/dot-consent";
import { clientId, redirectUri, scope } from "../lib/stats/dot-oauth";

const challenge = createHash("sha256").update("synthetic").digest("base64url");
const parameters = {
  client_id: clientId, redirect_uri: redirectUri, response_type: "code", resource,
  scope: scope + " offline_access", state: "test-return", code_challenge: challenge, code_challenge_method: "S256",
};

test("consent only accepts pinned ChatGPT client, redirect, resource and scope with PKCE", () => {
  const query = new URLSearchParams(parameters);
  assert.deepEqual(consentQuery(query), { challenge, state: "test-return" });
  for (const name of Object.keys(parameters)) {
    const invalid = new URLSearchParams(query);
    invalid.set(name, name === "state" ? "" : "invalid");
    assert.equal(consentQuery(invalid), null, name);
    const duplicate = new URLSearchParams(query);
    duplicate.append(name, query.get(name)!);
    assert.equal(consentQuery(duplicate), null);
  }
  query.set("scope", scope + " admin");
  assert.equal(consentQuery(query), null);
});

test("ChatGPT locale is optional, bounded and never changes the grant", () => {
  const q = new URLSearchParams({ ...parameters, scope, ui_locales: "en-US" });
  assert.deepEqual(consentQuery(q), { challenge, state: "test-return" });
  q.append("ui_locales", "en-US");
  assert.equal(consentQuery(q), null);
  q.set("ui_locales", "en-US&admin");
  assert.equal(consentQuery(q), null);
});

test("staging consent binds query to browser, rejects cross-site and unauthenticated POST, denies safely", async () => {
  const old = { ...process.env };
  const original = global.fetch;
  const url = issuer + "/api/dot/oauth/authorize?" + new URLSearchParams(parameters);
  try {
    assert.equal((await authorize(new NextRequest(url))).status, 404);
    Object.assign(process.env, { NODE_ENV: "production", DOT_REPORT_ENABLED: "true", DOT_MCP_ENABLED: "true",
      FIREBASE_PROJECT_ID: "sendmynotes-staging", K_SERVICE: "sendmynotes-staging" });
    global.fetch = async target => {
      assert.equal(target, clientId);
      return Response.json({ client_id: clientId, redirect_uris: [redirectUri], token_endpoint_auth_methods_supported: ["none"] });
    };
    const page = await authorize(new NextRequest(url));
    assert.equal(page.status, 200);
    assert.equal(page.headers.get("referrer-policy"), "strict-origin");
    const cookie = page.headers.get("set-cookie")!.split(";")[0];
    const csrf = (await page.text()).match(/name="csrf" value="([a-f0-9]+)"/)![1];
    function submit(choice: string, endpoint = url, origin = issuer) {
      const body = new URLSearchParams({ choice, csrf }).toString();
      return authorize(new NextRequest(endpoint, { method: "POST", body, headers: {
        cookie, origin, "content-length": String(body.length), "content-type": "application/x-www-form-urlencoded",
      }}));
    }
    assert.equal((await submit("allow", url, "null")).status, 400);
    assert.equal((await submit("allow", url, "https://untrusted.example")).status, 400);
    assert.equal((await submit("allow", url.replace("test-return", "altered"))).status, 400);
    assert.equal((await submit("allow")).status, 403);
    const denied = await submit("deny");
    assert.equal(denied.status, 303);
    const target = new URL(denied.headers.get("location")!);
    assert.equal(target.origin + target.pathname, redirectUri);
    assert.equal(target.searchParams.get("error"), "access_denied");
    assert.equal(target.searchParams.get("iss"), issuer);
    assert.equal(target.searchParams.has("code"), false);
  } finally { process.env = old; global.fetch = original; }
});
