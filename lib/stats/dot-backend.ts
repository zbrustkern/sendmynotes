import { handleBusinessHealth } from "./business-health-handler";
import { dotRuntime } from "./dot-runtime";

// No network hop or OAuth token passthrough. Both transports share one limiter.
export async function readReport(since: string, until: string): Promise<Response> {
  const binding = dotRuntime();
  if (!binding) throw Error("unsafe_runtime");
  const token = process.env.DOT_REPORT_INTERNAL_KEY;
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) throw Error("report_unavailable");
  const url = new URL("/api/stats/business-health", binding.issuer);
  url.search = new URLSearchParams({ since, until }).toString();
  return handleBusinessHealth(new Request(url, { headers: { Authorization: "Bearer " + token } }));
}
