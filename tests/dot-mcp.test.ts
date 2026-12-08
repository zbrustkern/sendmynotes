import assert from "node:assert/strict";
import { mcpHandler, protectedResource } from "../lib/stats/dot-mcp";
const env = { NODE_ENV: "production", FIREBASE_PROJECT_ID: "sendmynotes-staging", K_SERVICE: "sendmynotes-staging", DOT_PROBE_ENABLED: "true", DOT_MCP_ENABLED: "true" };
const token = "fixture_oauth_token_123456789";
let reads = 0; let verifies = 0; let leak = false;
const handler = mcpHandler({ verifyAccess: async t => { verifies++; return t === token; }, readProbe: async (since, until) => {
  reads++; return Response.json({ schema_version: 0, environment: "staging", synthetic: true, timezone: "America/Chicago", since, until, nonce: reads, paid_orders: 2, cards_purchased: 4, gross_cents: 3600, ...(leak ? { secret: "CANARY_PRIVATE" } : {}) });
} }, env, () => Date.parse("2026-12-08T18:00:00Z"));
function request(msg: unknown, overrides: Record<string, string> = {}, method = "POST", url = "https://staging.sendmynotes.com/mcp") {
  return new Request(url, { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json", accept: "application/json, text/event-stream", ...overrides }, ...(method === "POST" ? { body: JSON.stringify(msg) } : {}) });
}
const call = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_business_health", arguments: { since: "2026-12-07", until: "2026-12-07" } } };
async function main() {
  let response = await handler(request(call, { authorization: "Bearer invalid_token_123456789" }));
  assert.equal(response.status, 401); assert.match(response.headers.get("www-authenticate")!, /oauth-protected-resource\/mcp/); assert.equal(reads, 0);
  response = await handler(request(call, { origin: "https://evil.example" })); assert.equal(response.status, 403); assert.equal(verifies, 1);
  assert.equal((await handler(request(call, {}, "POST", "https://staging.sendmynotes.com/mcp?token=CANARY_PRIVATE"))).status, 400);
  const proxy = { "x-forwarded-host": "staging.sendmynotes.com", "x-forwarded-proto": "https", authorization: "" };
  assert.equal((await handler(request(call, proxy, "POST", "http://localhost:8080/mcp"))).status, 401);
  for (const host of ["other.example", "staging.sendmynotes.com,other.example"]) {
    assert.equal((await handler(request(call, { ...proxy, "x-forwarded-host": host }))).status, 400);
  }
  assert.equal((await handler(request(call, { ...proxy, "x-forwarded-proto": "http" }))).status, 400);
  const init = await (await handler(request({ jsonrpc: "2.0", id: "init", method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test", version: "1" } } }))).json();
  assert.equal(init.result.protocolVersion, "2025-11-25");
  response = await handler(request({ jsonrpc: "2.0", method: "notifications/initialized" })); assert.equal(response.status, 202); assert.equal(await response.text(), "");
  const list = await (await handler(request({ jsonrpc: "2.0", id: 2, method: "tools/list", params: { _meta: { progressToken: "private_canary" } } }))).json(); assert(!JSON.stringify(list).includes("private_canary")); assert.equal(list.result.tools.length, 1); assert.equal(list.result.tools[0].name, "get_business_health");
  response = await handler(request(call, { origin: "https://chatgpt.com" })); const valid = await response.json(); assert.equal(valid.result.structuredContent.nonce, 1); assert.equal(response.headers.get("cache-control"), "private, no-store");
  for (const args of [{ since: "2026-02-30", until: "2026-03-01" }, { since: "2026-12-09", until: "2026-12-09" }, { since: "2026-12-07", until: "2026-12-07", url: "https://evil.example" }]) {
    const invalid = await (await handler(request({ ...call, params: { ...call.params, arguments: args } }))).json(); assert.equal(invalid.error.code, -32602);
  }
  assert.equal(reads, 1);
  assert.equal((await handler(request(call, {}, "GET"))).status, 405);
  assert.equal((await handler(request(call, { accept: "text/html" }))).status, 406);
  assert.equal((await handler(request(call, { "mcp-protocol-version": "2099-01-01" }))).status, 400);
  assert.equal((await handler(request({ ...call, padding: "x".repeat(17000) }))).status, 400);
  leak = true; const leaked = await (await handler(request(call))).text(); assert.ok(!leaked.includes("CANARY_PRIVATE")); assert.match(leaked, /probe_unavailable/);
  assert.equal((await mcpHandler({ verifyAccess: async () => true, readProbe: async () => { throw Error("CANARY_PRIVATE"); } }, { ...env, FIREBASE_PROJECT_ID: "production" })(request(call))).status, 503);
  assert.equal(protectedResource({ ...env, DOT_MCP_ENABLED: "false" }).status, 503);
  assert.equal((await protectedResource(env).json()).resource, "https://staging.sendmynotes.com/mcp");
  console.log("dot-mcp: protocol, authentication, isolation, input and output checks passed");
}
main().catch(() => { console.error("dot-mcp: test_failed"); process.exitCode = 1; });
