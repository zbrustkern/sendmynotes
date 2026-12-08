import { rejectMethod, socialHandler } from "@/lib/stats/social-handler";
import { loadSocialEvidence } from "@/lib/stats/social-source";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const GET = socialHandler(loadSocialEvidence);
export const HEAD = rejectMethod;
export const OPTIONS = rejectMethod;
export const PUT = rejectMethod;
export const POST = rejectMethod;
export const DELETE = rejectMethod;
export const PATCH = rejectMethod;
