import { mcpHandler } from "@/lib/stats/dot-mcp";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const handler = mcpHandler({
  verifyAccess: async token => (await import("@/lib/stats/dot-oauth")).verifyAccess(token),
  readReport: async (since, until) => (await import("@/lib/stats/dot-backend")).readReport(since, until),
});
export const POST = handler;
export const GET = handler;
export const HEAD = handler;
export const OPTIONS = handler;
export const PUT = handler;
export const PATCH = handler;
export const DELETE = handler;
