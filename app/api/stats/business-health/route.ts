import { handleBusinessHealth, rejectBusinessMethod } from "@/lib/stats/business-health-handler";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const GET = handleBusinessHealth;
export const HEAD = rejectBusinessMethod;
export const OPTIONS = rejectBusinessMethod;
export const POST = rejectBusinessMethod;
export const PUT = rejectBusinessMethod;
export const PATCH = rejectBusinessMethod;
export const DELETE = rejectBusinessMethod;
