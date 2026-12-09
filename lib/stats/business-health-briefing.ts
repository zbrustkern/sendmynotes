import { safeReport } from "./business-health-schema";

// A pure reference for the private Dot schedule. No polling, delivery or persistence on GET.
export const briefingDefaults = {
  weekdays: [0, 1, 2, 3, 4, 5, 6], // Sunday = 0
  time: "08:00", weeklyDay: 1, trendFloor: 20, paused: false,
};
const chicago = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit",
});
type Window = { since: string; until: string };
type Environment = "staging" | "production";

/** Pass the original scheduled instant even when a retry runs after midnight. */
export function planBriefing(scheduledFor: Date, environment: Environment,
  changes: Partial<typeof briefingDefaults> = {}, delivered: ReadonlySet<string> = new Set()) {
  const settings = { ...briefingDefaults, ...changes };
  const weekday = (n: number) => Number.isInteger(n) && n >= 0 && n <= 6;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(settings.time) || !weekday(settings.weeklyDay) ||
      !settings.weekdays.every(weekday) || !Number.isSafeInteger(settings.trendFloor) || settings.trendFloor < 1) {
    throw RangeError("invalid_briefing_settings");
  }
  const date = chicago.format(scheduledFor);
  const day = new Date(date).getUTCDay();
  // The subscription has one fixed founder. This key stays in the private client.
  const runId = "sendmynotes:founder:" + environment + ":" + date;
  if (settings.paused || !settings.weekdays.includes(day) || delivered.has(runId)) return null;
  const offset = (days: number) => new Date(Date.parse(date) - days * 86_400_000).toISOString().slice(0, 10);
  const sunday = day || 7;
  return {
    runId, environment, time: settings.time, trendFloor: settings.trendFloor,
    daily: { since: offset(1), until: offset(1) },
    weekly: day === settings.weeklyDay ? { since: offset(sunday + 6), until: offset(sunday) } : null,
  };
}

type TrendInput = {
  paid_orders: number; unresolved_orders: number; in_progress: boolean;
  scope: "all" | "ordinary_only"; status: "complete" | "unavailable" | "partial"; value: number | null;
};
export function trendEligible(current?: TrendInput | null, previous?: TrendInput | null, floor = 20) {
  return !!current && !!previous && Number.isSafeInteger(floor) && floor > 0 &&
    current.scope === previous.scope && previous.value !== null && previous.value > 0 &&
    [current, previous].every(row => row.status === "complete" && row.in_progress === false &&
      row.unresolved_orders === 0 && Number.isSafeInteger(row.paid_orders) && row.paid_orders >= floor &&
      Number.isFinite(row.value));
}

/** Inputs are the results of this run's fresh calls only. Never fall back to a prior response. */
export function briefingOutcome(plan: NonNullable<ReturnType<typeof planBriefing>>,
  reads: { daily?: unknown; weekly?: unknown } = {}) {
  function snapshot(window: Window, data: unknown) {
    if (!safeReport(data, window.since, window.until, plan.environment)) return null;
    const result = data as { environment: string; current: { in_progress: boolean }; operations_now: { as_of: string } };
    return result.environment === plan.environment && !result.current.in_progress ? result.operations_now.as_of : null;
  }
  const daily = snapshot(plan.daily, reads.daily);
  const weekly = plan.weekly && snapshot(plan.weekly, reads.weekly);
  return {
    daily: daily ? "available" : "Report unavailable",
    weekly: !plan.weekly ? null : weekly ? "available" : "Report unavailable",
    operationsFrom: weekly && (!daily || weekly > daily) ? "weekly" : daily ? "daily" : null,
  };
}
