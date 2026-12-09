import { scope } from "@/lib/stats/dot-oauth";
import { dotRuntime } from "@/lib/stats/dot-runtime";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export function GET() {
  const headers = { "Cache-Control": "private, no-store" };
  const binding = dotRuntime();
  if (!binding || process.env.DOT_REPORT_ENABLED !== "true" ||
      process.env.DOT_MCP_ENABLED !== "true") {
    return new Response(null, { status: 404, headers });
  }
  const { issuer } = binding;
  return Response.json({
    issuer,
    authorization_endpoint: issuer + "/api/dot/oauth/authorize",
    token_endpoint: issuer + "/api/dot/oauth/token",
    revocation_endpoint: issuer + "/api/dot/oauth/revoke",
    response_types_supported: ["code"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [scope, "offline_access"],
    authorization_response_iss_parameter_supported: true,
    client_id_metadata_document_supported: true,
  }, { headers });
}
