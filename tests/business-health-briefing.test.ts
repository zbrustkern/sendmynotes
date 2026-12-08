import { test } from "node:test";
import assert from "node:assert/strict";
import { briefingOutcome, planBriefing, trendEligible } from "../lib/stats/business-health-briefing";
import { fixtureReport } from "./business-health-fixture";

const monday = new Date("2026-12-07T14:00:00Z");
test("one founder delivery per environment and local date, even on a late retry", () => {
  const plan = planBriefing(monday, "staging")!;
  assert.equal(plan.time, "08:00");
  assert.deepEqual(plan.daily, { since: "2026-12-06", until: "2026-12-06" });
  assert.deepEqual(plan.weekly, { since: "2026-11-30", until: "2026-12-06" });
  const sent = new Set([plan.runId]);
  assert.equal(planBriefing(new Date("2026-12-08T05:59:59Z"), "staging", { time: "23:59" }, sent), null);
  assert(planBriefing(monday, "production", {}, sent));
  assert.equal(planBriefing(monday, "staging", { paused: true }), null);
  assert.equal(planBriefing(monday, "staging", { weekdays: [0, 2] }), null);
  assert.equal(planBriefing(new Date("2026-12-08T06:00:00Z"), "staging", {}, sent)!.weekly, null);
  assert.throws(() => planBriefing(monday, "staging", { time: "24:00" }));
});

test("custom review day still reads the last completed Monday through Sunday", () => {
  const plan = planBriefing(new Date("2027-01-03T15:00:00Z"), "staging", {
    weeklyDay: 0, time: "09:00", trendFloor: 12, weekdays: [0],
  })!;
  assert.equal(plan.trendFloor, 12);
  assert.equal(plan.time, "09:00");
  assert.deepEqual(plan.daily, { since: "2027-01-02", until: "2027-01-02" });
  assert.deepEqual(plan.weekly, { since: "2026-12-21", until: "2026-12-27" });
});

test("Chicago DST changes leave Sunday with one date and Monday with one seven-day review", () => {
  for (const [instant, start, end] of [
    ["2026-03-09T13:00:00Z", "2026-03-02", "2026-03-08"],
    ["2026-11-02T14:00:00Z", "2026-10-26", "2026-11-01"],
  ]) {
    const plan = planBriefing(new Date(instant), "staging")!;
    assert.deepEqual(plan.daily, { since: end, until: end });
    assert.deepEqual(plan.weekly, { since: start, until: end });
  }
});

test("trend threshold applies to both periods, requiring complete and comparable evidence", () => {
  const row = { paid_orders: 20, unresolved_orders: 0, in_progress: false, scope: "all", status: "complete", value: 500 } as const;
  assert(trendEligible(row, row));
  assert(trendEligible({ ...row, paid_orders: 12, value: 0 }, row, 12));
  assert(!trendEligible(row, null));
  assert(!trendEligible(row, { ...row, value: 0 }));
  for (const change of [{ paid_orders: 19 }, { in_progress: true }, { scope: "ordinary_only" as const },
    { unresolved_orders: 1 }, { status: "partial" as const }, { value: null }]) {
    assert(!trendEligible(row, { ...row, ...change }));
    assert(!trendEligible({ ...row, ...change }, row));
  }
});

test("one combined result uses only the newest snapshot and labels failed branches", () => {
  const plan = planBriefing(monday, "staging")!;
  const daily = fixtureReport(plan.daily.since);
  const weekly = fixtureReport(plan.weekly!.since, plan.weekly!.until);
  weekly.operations_now.as_of = "2026-12-08T17:00:01.000Z";
  assert.deepEqual(briefingOutcome(plan, { daily, weekly }), {
    daily: "available", weekly: "available", operationsFrom: "weekly",
  });
  assert.deepEqual(briefingOutcome(plan, { daily }), {
    daily: "available", weekly: "Report unavailable", operationsFrom: "daily",
  });
  assert.deepEqual(briefingOutcome(plan, { daily: { ...daily, environment: "production" }, weekly }), {
    daily: "Report unavailable", weekly: "available", operationsFrom: "weekly",
  });
  assert.deepEqual(briefingOutcome(plan, { daily: weekly, weekly: daily }), briefingOutcome(plan));
  assert.equal(briefingOutcome(plan).operationsFrom, null);
  const tuesday = planBriefing(new Date("2026-12-08T14:00:00Z"), "staging")!;
  assert.equal(briefingOutcome(tuesday, { weekly }).weekly, null);
});
