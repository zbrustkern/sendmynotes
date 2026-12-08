import { createHmac } from "node:crypto";
import { dotProbeHandler } from "./dot-probe";
import { loadDotProbeStore } from "./dot-probe-store";

// The MCP client never receives the internal credential. No network hop, forwarding or redirects.
export async function readProbe(since: string, until: string): Promise<Response> {
  const pepper = process.env.DOT_PROBE_KEY_SHA256 || "";
  const token = createHmac("sha256", pepper).update("dot:staging:phase0:backend:v1").digest("base64url");
  const url = new URL("https://staging.sendmynotes.com/api/stats/business-health");
  url.search = new URLSearchParams({ since, until }).toString();
  return dotProbeHandler(loadDotProbeStore)(new Request(url, {
    headers: { Authorization: "Bearer " + token },
  }));
}
