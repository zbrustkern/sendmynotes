// Fixed-size per-process budgets bound work *before* network or Firestore.
// No caller-controlled keys or IP storage. Keep the shared report limiter separate.
const limits = { authorize: 30, token: 90, revoke: 30, mcp: 240, anonymous: 60 };
type Route = keyof typeof limits;
export function publicBudget(clock = Date.now) {
  const buckets = new Map<Route, { at: number; credits: number }>();
  return (route: Route) => {
    const now = clock(), capacity = limits[route];
    const bucket = buckets.get(route) ?? { at: now, credits: capacity };
    bucket.credits = Math.min(capacity, bucket.credits + Math.max(0, now - bucket.at) * capacity / 60000);
    bucket.at = Math.max(bucket.at, now);
    buckets.set(route, bucket);
    if (bucket.credits < 1) return false;
    bucket.credits--;
    return true;
  };
}
export const admitPublic = publicBudget();
export function throttled() {
  return Response.json({ error: "temporarily_unavailable" }, { status: 429, headers: {
    "Retry-After": "2", "Cache-Control": "private, no-store", Pragma: "no-cache", "X-Content-Type-Options": "nosniff",
  } });
}
