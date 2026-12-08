import { parseRange } from "./social-report";

const dayMs = 86_400_000;
const isoDay = (day: number) => new Date(day).toISOString().slice(0, 10);

export function parseBusinessRange(params: URLSearchParams, asOf: Date) {
  return parseRange(params, { allowFuture: false, now: asOf.getTime() });
}

/** Derive adjacent Chicago dates, not fixed-length intervals across DST boundaries. */
export function businessWindows(since: string, until: string, asOf: Date) {
  const range = parseBusinessRange(new URLSearchParams({ since, until }), asOf);
  if (!range) throw new RangeError("invalid_date_range");
  const in_progress = range.end > asOf.getTime();
  const current = { ...range, end: Math.min(range.end, asOf.getTime()), in_progress };
  if (in_progress) return { current, previous: null };

  const first = Date.parse(since);
  const length = Date.parse(until) - first + dayMs;
  const previous = parseBusinessRange(new URLSearchParams({
    since: isoDay(first - length),
    until: isoDay(first - dayMs),
  }), asOf);
  if (!previous || previous.end !== current.start) throw new RangeError("invalid_date_range");
  return { current, previous: { ...previous, in_progress: false } };
}
