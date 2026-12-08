import { test } from "node:test";
import assert from "node:assert/strict";
import { safeReport } from "../lib/stats/business-health-schema";
import { fixtureReport } from "./business-health-fixture";

test("recursive report boundary rejects private keys, values and stale dates", () => {
  const valid = (v: unknown) => safeReport(v,"2026-12-07","2026-12-07");
  assert(valid(fixtureReport()));
  assert(!valid(fixtureReport("2026-12-06")));
  for (const change of [
    (v:any) => v.current.by_product[0].product = "EMAIL_CANARY",
    (v:any) => v.current.by_purchase_channel[0].utmCampaign = "CANARY",
    (v:any) => v.operations_now.probe.checked_at = "2026-02-30T00:00:00.000Z",
    (v:any) => v.operations_now.technicalDetails = "CANARY",
    (v:any) => v.coverage.current.sales.reason = "CANARY",
    (v:any) => v.coverage.current.sales.covered = 1.25,
    (v:any) => v.current.gross_cents = Number.MAX_SAFE_INTEGER + 1,
    (v:any) => v.attention_codes.push("CANARY"),
    (v:any) => delete v.previous,
    (v:any) => v.nonce = 8,
    (v:any) => v.environment = "production",
  ]) {
    const value = fixtureReport();
    change(value);
    assert(!valid(value));
  }
});
