import type { Firestore } from "firebase-admin/firestore";
import { businessWindows } from "./business-health-range";
import { readBusinessPeriod } from "./business-health-source";
import { readBusinessOperations } from "./business-health-operations";
import { safeReport } from "./business-health-schema";

export async function buildBusinessHealth(db: Firestore, since: string, until: string, asOf: Date, deadlineMs: number): Promise<object> {
  const { previous } = businessWindows(since, until, asOf);
  const [now, prior, ops] = await Promise.all([
    readBusinessPeriod(db, since, until, asOf, deadlineMs),
    previous ? readBusinessPeriod(db, previous.since, previous.until, asOf, deadlineMs).catch(() => null) : null,
    readBusinessOperations(db, asOf, deadlineMs),
  ]);
  const result = {
    schema_version: 1, environment: "staging", timezone: "America/Chicago",
    generated_at: new Date().toISOString(), as_of: asOf.toISOString(),
    current: now.period, previous: prior?.period ?? null, operations_now: ops.operations_now,
    coverage: { current: now.coverage, previous: prior?.coverage ?? null, operations_now: ops.coverage },
    attention_codes: [...new Set([...now.attention_codes, ...(prior?.attention_codes ?? []),
      ...ops.attention_codes, ...(previous && !prior ? ["previous_unavailable"] : [])])].sort(),
  };
  const wire = JSON.parse(JSON.stringify(result));
  if (!safeReport(wire, since, until)) throw Error("report_unavailable");
  return wire;
}
