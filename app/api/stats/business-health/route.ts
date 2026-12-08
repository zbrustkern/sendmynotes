import { dotProbeHandler, rejectProbeMethod } from "@/lib/stats/dot-probe";
import { loadDotProbeStore } from "@/lib/stats/dot-probe-store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const GET = dotProbeHandler(loadDotProbeStore);
export const HEAD = rejectProbeMethod;
export const OPTIONS = rejectProbeMethod;
export const POST = rejectProbeMethod;
export const PUT = rejectProbeMethod;
export const PATCH = rejectProbeMethod;
export const DELETE = rejectProbeMethod;
