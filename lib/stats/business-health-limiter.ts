import type { ReportEnvironment } from "./dot-runtime";
import type { Firestore } from "firebase-admin/firestore";

const windowMs = 60_000;
const limit = 20;
export const reportConfigPath = "system_config/dot_reporting";
export const limitPath = (environment: ReportEnvironment) => "business_health_limits/" + environment + "_dot_business_health";
export const reportLimitPath = limitPath("staging");

/** One transaction covers the live kill switch and the shared consumer budget.
 * Firestore's read timestamp is authoritative even across hosts and transaction retries.
 * TTL is housekeeping only. The rolling window is enforced on every admission.
 */
export async function admitBusinessRead(db: Firestore, deadlineMs: number, clock = Date.now, environment: ReportEnvironment = "staging") {
  const config = db.doc(reportConfigPath);
  const bucket = db.doc(limitPath(environment));
  return db.runTransaction(async tx => {
    if (clock() >= deadlineMs) throw Error("deadline");
    const [settings, counter] = await tx.getAll(config, bucket);
    const now = counter.readTime.toMillis();
    const policy = settings.data();
    if (!Number.isSafeInteger(now) || now < 0 || now >= deadlineMs || clock() >= deadlineMs ||
        policy?.disabled !== false || !Number.isSafeInteger(policy.expiresAt) || policy.expiresAt <= now) {
      throw Error("report_unavailable");
    }
    const prior = counter.exists ? counter.data()?.acceptedAt : [];
    if (!Array.isArray(prior) || prior.length > limit ||
        prior.some(t => !Number.isSafeInteger(t) || t < 0 || t > now)) throw Error("invalid_limit");
    const acceptedAt = prior.filter(t => t > now - windowMs);
    if (acceptedAt.length >= limit) return false;
    acceptedAt.push(now);
    tx.set(bucket, { acceptedAt, expiresAt: new Date(now + 2 * windowMs) });
    return true;
  }, { maxAttempts: 5 });
}
