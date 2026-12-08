import { probeRange, stagingRuntime } from "./dot-probe";
import { issuer as ISSUER, isStagingIssuer, resource as RESOURCE, scope as SCOPE } from "./dot-oauth";

type Env = Record<string, string | undefined>;
const versions = ["2025-11-25", "2025-06-18", "2025-03-26"];
const headers = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const keys = (v: Record<string, unknown>, allowed: string[]) => Object.keys(v).every(k => allowed.includes(k));
function reply(status: number, body: unknown, extra = {}) {
  return Response.json(body, { status, headers: { ...headers, ...extra } });
}
export function enabled(env: Env) {
  return stagingRuntime(env) && env.DOT_PROBE_ENABLED === "true" && env.DOT_MCP_ENABLED === "true";
}
export function protectedResource(env: Env = process.env) {
  if (!enabled(env)) return reply(503, { error: "probe_unavailable" });
  return reply(200, { resource: RESOURCE, authorization_servers: [ISSUER], scopes_supported: [SCOPE], bearer_methods_supported: ["header"] });
}
export function rejectMcpMethod() { return reply(405, { error: "method_not_allowed" }, { Allow: "POST" }); }
// Limit streamed input rather than trusting Content-Length supplied by the caller.
async function body(req: Request): Promise<unknown> {
  const reader = req.body?.getReader();
  if (!reader) throw Error();
  const chunks: Uint8Array[] = []; let length = 0;
  let expired = false;
  const timer = setTimeout(() => { expired = true; void reader.cancel().catch(() => {}); }, 5000);
  try {
    while (true) {
      const part = await reader.read(); if (part.done) break;
      length += part.value.byteLength;
      if (length > 16384) { await reader.cancel(); throw Error(); }
      chunks.push(part.value);
    }
    if (expired) throw Error();
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } finally { clearTimeout(timer); reader.releaseLock(); }
}
function safeProbe(v: unknown, since: string, until: string) {
  const fields = ["schema_version", "environment", "synthetic", "timezone", "since", "until", "nonce", "paid_orders", "cards_purchased", "gross_cents"];
  return object(v) && Object.keys(v).length === fields.length && keys(v, fields) &&
    v.schema_version === 0 && v.environment === "staging" && v.synthetic === true &&
    v.timezone === "America/Chicago" && v.since === since && v.until === until &&
    [v.nonce, v.paid_orders, v.cards_purchased, v.gross_cents].every(n => typeof n === "number" && Number.isSafeInteger(n) && n >= 0) && (v.nonce as number) > 0;
}
const tool = {
  name: "get_business_health", description: "Read the disposable synthetic staging business health probe for a Chicago date range.",
  inputSchema: { type: "object", properties: { since: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" }, until: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" } }, required: ["since", "until"], additionalProperties: false },
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
};
export function mcpHandler(deps: {
  verifyAccess: (token: string) => Promise<boolean>;
  readProbe: (since: string, until: string) => Promise<Response>;
}, env: Env = process.env, clock: () => number = Date.now) {
  return async (req: Request): Promise<Response> => {
    if (!enabled(env)) return reply(503, { error: "probe_unavailable" });
    const url = new URL(req.url);
    if (!isStagingIssuer(req) || url.pathname !== "/mcp" || url.search || url.hash || url.username || url.password) return reply(400, { error: "invalid_request" });
    const origin = req.headers.get("origin");
    if (origin !== null && origin !== ISSUER && origin !== "https://chatgpt.com") return reply(403, { error: "origin_denied" });
    const token = /^Bearer ([A-Za-z0-9._~-]{20,4096})$/.exec(req.headers.get("authorization") || "")?.[1];
    try {
      if (!token || !await deps.verifyAccess(token)) return reply(401, { error: "unauthorized" }, {
        "WWW-Authenticate": `Bearer resource_metadata="${ISSUER}/.well-known/oauth-protected-resource/mcp", scope="${SCOPE}"`,
      });
    } catch { return reply(503, { error: "probe_unavailable" }); }
    if (req.method !== "POST") return rejectMcpMethod();
    if (req.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return reply(415, { error: "invalid_content_type" });
    const accept = (req.headers.get("accept") || "").split(",").map(x => x.split(";")[0].trim());
    if (!accept.includes("application/json") || !accept.includes("text/event-stream")) return reply(406, { error: "invalid_accept" });
    const version = req.headers.get("mcp-protocol-version");
    if (version !== null && !versions.includes(version)) return reply(400, { error: "invalid_protocol_version" });
    let msg: unknown;
    try { msg = await body(req); } catch { return reply(400, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse_error" } }); }
    if (!object(msg) || !keys(msg, ["jsonrpc", "id", "method", "params"]) || msg.jsonrpc !== "2.0" || typeof msg.method !== "string" ||
      (msg.id !== undefined && !(typeof msg.id === "number" && Number.isSafeInteger(msg.id)) && !(typeof msg.id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(msg.id))))
      return reply(400, { jsonrpc: "2.0", id: null, error: { code: -32600, message: "invalid_request" } });
    const id = msg.id;
    const result = (value: unknown) => reply(200, { jsonrpc: "2.0", id, result: value });
    const error = (code: number, message: string) => reply(200, { jsonrpc: "2.0", id: id ?? null, error: { code, message } });
    const input = msg.params ?? {};
    if (!object(input) || ("_meta" in input && !object(input._meta))) return error(-32602, "invalid_params");
    // Hosts can supply invocation metadata. Never log, forward, or echo it.
    const params = { ...input };
    delete params._meta;
    if (id === undefined) {
      if (msg.method === "notifications/initialized" && keys(params, [])) return new Response(null, { status: 202, headers });
      return reply(400, { error: "invalid_notification" });
    }
    switch (msg.method) {
      case "initialize":
        if (!keys(params, ["protocolVersion", "capabilities", "clientInfo"]) || typeof params.protocolVersion !== "string" || !object(params.capabilities) || !object(params.clientInfo)) return error(-32602, "invalid_params");
        return result({ protocolVersion: versions.includes(params.protocolVersion) ? params.protocolVersion : versions[0], capabilities: { tools: { listChanged: false } }, serverInfo: { name: "sendmynotes-staging-probe", version: "0.1.0" } });
      case "ping": return keys(params, []) ? result({}) : error(-32602, "invalid_params");
      case "tools/list": return keys(params, []) ? result({ tools: [tool] }) : error(-32602, "invalid_params");
      case "tools/call": {
        if (!keys(params, ["name", "arguments"]) || params.name !== tool.name || !object(params.arguments) || !keys(params.arguments, ["since", "until"]) || typeof params.arguments.since !== "string" || typeof params.arguments.until !== "string") return error(-32602, "invalid_params");
        const { since, until } = params.arguments;
        if (!probeRange(new URLSearchParams({ since, until }), clock())) return error(-32602, "invalid_date_range");
        try {
          const response = await deps.readProbe(since, until);
          if (!response.ok) throw Error();
          const data: unknown = await response.json();
          if (!safeProbe(data, since, until)) throw Error();
          return result({ content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: data, isError: false });
        } catch { return result({ content: [{ type: "text", text: "probe_unavailable" }], isError: true }); }
      }
      default: return error(-32601, "method_not_found");
    }
  };
}
