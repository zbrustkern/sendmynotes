import { protectedResource } from "@/lib/stats/dot-mcp";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export function GET() { return protectedResource(); }
