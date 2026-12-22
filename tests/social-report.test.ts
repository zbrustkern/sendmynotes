import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import {
  parseRange,
  socialReport,
  type Parent,
  type Fact,
  type Evidence,
} from "../lib/stats/social-report";
import { checkoutMeasurement } from "../lib/stats/social-checkout";
import { socialHandler } from "../lib/stats/social-handler";
import { readEvidence } from "../lib/stats/social-source";
import type { SocialTouch } from "../lib/stats/social-touch";

const range = (since: string, until = since) =>
  parseRange(new URLSearchParams({ since, until }))!;
const window = range("2026-12-07", "2027-01-05");
assert.equal(window.start, Date.parse("2026-12-07T06:00Z"));
assert.equal(window.end, Date.parse("2027-01-06T06:00Z"));
for (const [d, h] of [
  ["2026-03-08", 23],
  ["2026-11-01", 25],
] as const)
  assert.equal(range(d).end - range(d).start, h * 3600000);
assert(range("2027-01-01", "2027-01-31"));
assert.equal(range("2027-01-01", "2027-02-01"), null);
const t = window.start + 86400000;
const cutovers = { sessions: t, checkout_starts: t, orders: t };
function touch(
  utmSource: "instagram" | "facebook",
  utmContent: string,
  landingPath: string,
): SocialTouch {
  return {
    utmSource,
    utmMedium: "organic_social",
    utmCampaign: "first_30_days",
    utmContent,
    landingPath,
    observedAt: t,
  };
}
const bio = touch("instagram", "bio", "/"),
  studio = touch("facebook", "personal_intro", "/thank-you");
const open = touch("instagram", "w1_open_reel", "/send/group"),
  kids = touch("facebook", "w1_intro_sun", "/thank-you/kids-birthday");
function parent(id: string, last: SocialTouch, cents = 900): Parent {
  return {
    kind: id.startsWith("wb_") ? "batch" : "order",
    id,
    createdAt: t,
    checkoutStartedAt: t,
    checkoutLineageId: id,
    socialAttribution: { state: "tagged", last },
    paymentMode: "live",
    founderTest: false,
    stripePaymentId: "pi_" + id,
    paymentIntentId: "pi_" + id,
    capturedCents: cents,
    amountInCents: cents,
  };
}
function cap(p: Parent): Fact {
  return {
    factType: "capture",
    provider: "stripe",
    providerObjectId: "pi_" + p.id,
    orderId: p.kind === "batch" ? "" : p.id,
    operationId: p.id,
    commercialKind: "paid_customer",
    amountCents: p.amountInCents!,
    currency: "usd",
    livemode: true,
    occurredAt: t,
  };
}
function adjust(f: Fact, id: string, cents: number): Fact {
  return {
    ...f,
    factType: "refund",
    providerObjectId: id,
    paymentIntentId: f.providerObjectId,
    amountCents: cents,
    providerRelationshipStatus: "linked",
    providerRefundStatus: "succeeded",
    occurredAt: window.end + 86400000,
  };
}
const one = parent("one", bio),
  batch = parent("wb_batch", studio, 2700),
  a = cap(one),
  b = cap(batch);
const evidence: Evidence = {
  asOf: window.end + 2 * 86400000,
  cutovers,
  landings: [bio, bio, studio, open, kids].map((l) => ({
    ...l,
    receivedAt: t,
  })),
  parents: [one, { ...one, id: "replaced" }, batch, parent("wb_kids", kids)],
  facts: [
    a,
    b,
    adjust(a, "re_a", 100),
    adjust(a, "re_b", 100),
    adjust(a, "re_b", 100),
    ...[1, 2, 3].map((i) => adjust(b, "re_s" + i, 900)),
  ],
};
const run = (e: Partial<Evidence> = {}) =>
  socialReport(window, { ...evidence, ...e });
const results = run();
for (const flags of [
  { purchaseMeasurement: { reason: "known_refund" } },
  { refundedCents: 100 },
  { reviewedRefundStatus: "full" },
  { reviewedDispute: true },
]) {
  const flagged = run({
    landings: [],
    parents: [{ ...one, ...flags }],
    facts: [a],
  }).rows[0];
  assert.equal(Reflect.get(flagged, "unresolved_orders"), 1);
  assert.equal(Reflect.get(flagged, "revenue_usd"), 0);
}
const partial = run({
  cutovers: { ...cutovers, checkout_starts: t + 3600000 },
});
assert.equal(partial.rows[3].checkout_starts, null);
assert.equal(partial.rows[2].checkout_starts, 1);
assert.equal(
  run({
    parents: [
      {
        ...one,
        socialAttribution: undefined,
        attribution: { ...bio, utmSource: "tiktok" as never, capturedAt: t },
      },
    ],
    facts: [a],
    landings: [],
  }).rows.length,
  0,
);
assert.equal(
  Reflect.get(
    run({
      parents: [
        {
          ...one,
          paymentMethod: "PROMO_CODE",
          amountInCents: 0,
          status: "MAILED",
        },
      ],
      facts: [],
      landings: [],
    }).rows[0],
    "excluded_free_orders",
  ),
  1,
);
assert.equal(results.coverage.sessions.status, "partial");
assert.deepEqual(
  results.rows.map((r) => r.utm_content),
  ["personal_intro", "w1_intro_sun", "bio", "w1_open_reel"],
);
function totals(rows: Record<string, unknown>[]) {
  return [
    "sessions",
    "checkout_starts",
    "paid_orders",
    "gross_revenue_usd",
    "refunds",
    "refund_usd",
    "revenue_usd",
    "dispute_usd",
  ].map((k) => rows.reduce((sum, r) => sum + Number(r[k]), 0));
}
assert.deepEqual(totals(results.rows), [5, 3, 1, 36, 2, 29, 7, 0]);
assert.deepEqual(
  totals(
    run({
      parents: evidence.parents.map((p) =>
        p === batch ? { ...p, family: true } : p,
      ),
    }).rows,
  ),
  [5, 3, 1, 9, 1, 2, 7, 0],
);
const dispute = { ...adjust(a, "dp_1", 400), factType: "dispute" };
assert.deepEqual(
  totals(
    run({
      facts: [
        a,
        dispute,
        dispute,
        { ...adjust(a, "re_fail", 100), providerRefundStatus: "failed" },
      ],
    }).rows,
  ),
  [5, 3, 1, 9, 0, 0, 5, 4],
);
assert.equal(
  totals(run({ facts: [a, dispute, adjust(a, "too_much", 800)] }).rows)[2],
  0,
);
const ex: Parent[] = [
  {
    ...one,
    isTest: true,
    amountInCents: 0,
    completedAt: t,
    paymentMethod: "PROMO_CODE",
  },
  {
    ...one,
    id: "free",
    completedAt: t,
    amountInCents: 0,
    paymentMethod: "PROMO_CODE",
  },
  { ...parent("fam", bio), family: true },
  { ...parent("admin", bio), origin: "ADMIN_COMP" },
  { ...parent("uncertain", bio), legacy: "unresolved" },
];
const excluded = run({ parents: ex, facts: ex.slice(2).map(cap), landings: [] })
  .rows[0];
for (const field of [
  "excluded_test_orders",
  "excluded_free_orders",
  "excluded_friends_family_orders",
  "excluded_other_orders",
  "unresolved_orders",
])
  assert.equal(Reflect.get(excluded, field), 1);
// The free replacement shares the test lineage and cannot also be a live start.
assert.equal(excluded.checkout_starts, 2);
assert.equal(excluded.excluded_test_checkout_starts, 1);
const direct = {
  ...one,
  socialAttribution: { state: "no_utm", landingPath: "/account/private" },
};
const anon = run({ landings: [], parents: [direct], facts: [a, b] }).rows;
assert.deepEqual(
  anon.map((r) => [
    r.bucket,
    r.utm_campaign,
    r.landing_page,
    r.sessions,
    r.checkout_starts,
  ]),
  [
    ["no_utm", null, null, null, null],
    ["unknown", null, null, null, null],
  ],
);
assert.equal(
  run({
    parents: [
      {
        ...one,
        socialAttribution: {
          state: "other",
          last: { ...bio, utmSource: "other", utmMedium: "other" },
        },
      },
    ],
    landings: [],
    facts: [a],
  }).rows.length,
  0,
);
const future = range("2027-02-03");
const next = socialReport(future, {
  ...evidence,
  parents: [],
  facts: [],
  landings: [
    { ...bio, utmCampaign: "new_series", receivedAt: future.start },
    { ...bio, receivedAt: future.start },
    { ...bio, receivedAt: future.end },
  ],
});
assert.equal(next.rows.length, 2);
assert.equal(next.rows[1].utm_campaign, "new_series");
assert.equal(next.rows[0].sessions, 1);
const hostile = run({
  landings: [
    {
      ...bio,
      utmContent: "hello@example.test",
      utmCampaign: "123456789",
      landingPath: "/order/secret",
      receivedAt: t,
    },
  ],
  parents: [],
  facts: [],
});
assert.equal(hostile.rows[0].utm_content, "other");
assert(
  !/secret|example|123456789|pi_|re_s|wb_batch|Lineage|sessionId|paymentIntentId/.test(
    JSON.stringify([results, hostile]),
  ),
);

async function verify() {
  const secret = randomBytes(32).toString("base64url");
  const env = {
    SOCIAL_READER_ENABLED: "true",
    MUSE_SOCIAL_KEY_SHA256: createHash("sha256").update(secret).digest("hex"),
  };
  let reads = 0;
  const handler = socialHandler(async () => {
    reads++;
    return evidence;
  }, env);
  const valid = "since=2026-12-07&until=2027-01-05";
  const req = (key = secret, query = valid, method = "GET") =>
    new Request("https://example.test/api/stats/social?" + query, {
      method,
      headers: { authorization: "Bearer " + key },
    });
  for (const key of ["", "wrong", secret + "a"])
    assert.equal((await handler(req(key))).status, 401);
  for (const method of ["POST", "DELETE", "OPTIONS", "HEAD", "PATCH", "PUT"])
    assert.equal((await handler(req(secret, valid, method))).status, 405);
  for (const q of [
    "",
    valid + "&since=2026-12-07",
    valid + "&x=1",
    "since=2026-02-29&until=2026-03-01",
    "since=2026-12-08&until=2026-12-07",
  ])
    assert.equal((await handler(req(secret, q))).status, 400);
  assert.equal(reads, 0);
  const ok = await handler(req());
  assert.equal(ok.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await ok.json(), results);
  const fail = await socialHandler(async () => {
    throw Error(secret);
  }, env)(req());
  assert.equal(fail.status, 503);
  assert(!(await fail.text()).includes(secret));
  for (let i = 0; i < 14; i++) assert.equal((await handler(req())).status, 200);
  assert.equal((await handler(req())).status, 429);
  env.MUSE_SOCIAL_KEY_SHA256 = "0".repeat(64);
  assert.equal((await handler(req())).status, 401);
  // Read-only source fixture has no write methods. Late corrections must be fetched by intent.
  const store: Record<string, Record<string, any>> = {
    social_project_starts: {}, supplier_cost_allocations: {},
    system_config: { social_reporting: cutovers },
    social_landing_sessions: { visit: evidence.landings[0] },
    orders: { one: { ...one, checkoutStartedAt: window.start - 1 } },
    weddingBatches: { wb_batch: { ...batch, sampleBatch: false } },
    financial_facts: {
      fact_cap_pi_one: a,
      fact_cap_pi_wb_batch: b,
      re_late: adjust(a, "re_late", 100),
    },
  };
  function projected(source: any, mask?: string[]) {
    if (!source || !mask) return source;
    const result: Record<string, any> = {};
    for (const path of mask) {
      const parts = path.split(".");
      const value = parts.reduce((obj, field) => obj?.[field], source);
      if (value === undefined) continue;
      const key = parts.pop()!;
      parts.reduce((obj, field) => obj[field] ??= {}, result)[key] = value;
    }
    return result;
  }
  const doc = (c: string, id: string, fields?: string[]) => ({
    id,
    exists: !!store[c][id],
    data: () => projected(store[c][id], fields),
  });
  let quoteReads = 0;
  const db = {
    getAll: async (...refs: any[]) => {
      const mask = refs.pop().fieldMask;
      if (mask.includes("quote.lines")) {
        assert.deepEqual(mask, ["quote.lines"]);
        assert(refs.every((r) => r.c === "weddingBatches"));
        quoteReads += refs.length;
      }
      return refs.map((r) => doc(r.c, r.id, mask));
    },
    collection: (c: string) => {
      let fields: string[] | undefined;
      const checks: ((v: any) => boolean)[] = [];
      return {
        doc: (id: string) => ({ id, c, get: async () => doc(c, id) }),
        where(k: string, op: string, v: any) {
          checks.push((x) =>
            op === ">=" ? x[k] >= v : op === "<" ? x[k] < v : v.includes(x[k]),
          );
          return this;
        },
        select(...selected: string[]) {
          fields = selected;
          return this;
        },
        limit() {
          return this;
        },
        get: async () => {
          const docs = Object.keys(store[c])
            .filter((id) => checks.every((fn) => fn(store[c][id])))
            .map((id) => doc(c, id, fields));
          return { docs, size: docs.length };
        },
      };
    },
  };
  const data = await readEvidence(window, db as never, async () => new Map(), evidence.asOf);
  assert.deepEqual(
    totals(socialReport(window, data).rows),
    [1, 1, 2, 36, 1, 1, 35, 0],
  );
  assert.equal(quoteReads, 0, "modern batches need no line reads");
  for (const start of [t, window.start - 1]) {
    const old = { ...batch, checkoutStartedAt: start, socialAttribution: undefined };
    store.weddingBatches.wb_batch = old;
    const legacyDb = {
      ...db,
      getAll: async (...args: any[]) => {
        const docs = await db.getAll(...args);
        if (!args.at(-1).fieldMask.includes("quote.lines")) return docs;
        return docs.map((d) => ({
          ...d,
          data: () => ({
            quote: { lines: [{ householdId: "sample_private" }] },
          }),
        }));
      },
    };
    const legacy = await readEvidence(
      window,
      legacyDb as never,
      async () => new Map(), evidence.asOf,
    );
    const reduced = socialReport(window, legacy);
    assert.equal(
      legacy.parents.find((p) => p.kind === "batch")?.sampleBatch,
      true,
    );
    assert(!JSON.stringify([legacy, reduced]).includes("sample_private"));
    assert.equal(
      Reflect.get(
        reduced.rows.find((r) => r.bucket === "unknown")!,
        "excluded_test_orders",
      ),
      1,
    );
    assert.deepEqual(totals(reduced.rows), [1, 0, 1, 9, 1, 1, 8, 0]);
  }
  assert.equal(quoteReads, 2);
  const winter = { ...touch("instagram","g04_reel","/send/group/christmas-thank-you"), utmCampaign:"winter_thanks" };
  const sale = { ...parent("wb_winter",winter,4500), studioProfile:"corporate", sampleBatch:false,
    projectId:"wp_winter", quote:{count:5,mailingCents:0,totalCents:4500} };
  store.weddingProjects = {wp_winter:{profile:"corporate",occasion:"christmas-thank-you"}};
  store.social_project_starts = {wp_winter:{startedAt:t,profile:"corporate",occasion:"christmas-thank-you",
    socialAttribution:sale.socialAttribution}};
  store.weddingBatches = {wb_winter:sale};
  store.financial_facts = {fact_cap_pi_wb_winter:{...cap(sale),stripeFeeCents:180}};
  store.supplier_cost_allocations = {invoice:{orderId:sale.id,invoiceId:"private_invoice",
    totalSupplierCostCents:2500,currency:"usd",isEstimate:false,importedAt:1,allocatedAt:1}};
  const readWinter = async () => socialReport(window,await readEvidence(window,db as never,async()=>new Map(),evidence.asOf));
  const testWindow = await readWinter();
  const campaign = testWindow.rows.find(r=>r.utm_campaign==="winter_thanks" && r.utm_content==="g04_reel")!;
  assert.equal(campaign.utm_medium,"organic_social");
  assert.equal(campaign.landing_page,winter.landingPath);
  const [x] = campaign.by_studio;
  assert.deepEqual([x.studio,x.project_starts,x.checkout_starts,x.paid_orders,x.batch_2plus,x.batch_5plus,x.batch_10plus],
    ["christmas_thank_you",1,1,1,1,1,0]);
  assert.equal(x.order_distribution[0].contribution_cents,1820);
  assert.equal(x.order_distribution[0].international_count,0);
  assert.doesNotMatch(JSON.stringify(testWindow),/wp_winter|wb_winter|private_invoice/);
  store.financial_facts.re_late=adjust(cap(sale),"re_late",4500);
  const refunded = (await readWinter()).rows.find(r=>r.utm_campaign==="winter_thanks")!.by_studio[0];
  assert.deepEqual([refunded.paid_orders,refunded.batch_2plus,refunded.order_distribution[0].fully_refunded],[0,0,true]);
  const other = { ...parent("wb_kids",winter,9400),studioProfile:"kids", quote:{count:12,mailingCents:0} };
  const paid = { ...parent("paid",winter),attribution:{utmSource:"google",utmMedium:"cpc"},
    socialAttribution:{state:"other",last:{...winter,utmSource:"other",utmMedium:"other"}} };
  const mixed = run({parents:[other,paid],landings:[],facts:[cap(other),cap(paid)]});
  assert.equal(mixed.paid_attributed_orders[0].paid_orders,1);
  assert.equal(mixed.rows.length,1);
  const kidsSale=mixed.rows[0].by_studio[0];
  assert.deepEqual([kidsSale.studio,kidsSale.batch_10plus,kidsSale.order_distribution[0].cards_per_paid_order,
    kidsSale.order_distribution[0].contribution_cents],["kids_birthday",1,12,null]);
  assert.equal(mixed.rows[0].project_starts,null);
  assert.equal(mixed.coverage.project_starts.status,"unavailable");
  delete store.financial_facts.re_late;
  // Both the period query and the out-of-period capture-parent lookup enforce the mask.
  for (const start of [t, window.start - 1]) {
    const other = { state: "other", last: { ...winter, utmSource: "other", utmMedium: "other" } };
    for (const [attribution, paid] of [
      [{gclid:"example"},true], [{wbraid:"example"},true], [{gbraid:"example"},true],
      [{gclid:"example",fbclid:"example"},false],
      [{fbclid:"example",utmSource:"meta",utmMedium:"cpc",attributionV2:{schemaVersion:2,
        currentSessionTouch:{source:"meta",provenance:"click_id"}}},false],
      [{utmMedium:"cpc",attributionV2:{schemaVersion:2,currentSessionMissingReason:"consent_denied"}},false],
    ] as const) {
      store.weddingBatches.wb_winter={...sale,checkoutStartedAt:start,attribution,socialAttribution:other};
      assert.equal((await readWinter()).paid_attributed_orders.length,paid?1:0,JSON.stringify(attribution));
    }
    // The more recent paid touch must survive both Firestore projections.
    const latest = { ...other, last: { ...other.last, external: {source:"facebook",medium:"paid_social",click:"none"} } };
    const entry = {source:"instagram",medium:"organic_social",provenance:"utm"};
    store.weddingBatches.wb_winter={...sale,checkoutStartedAt:start,socialAttribution:latest,
      attribution:{attributionV2:{schemaVersion:2,currentSessionTouch:entry}}};
    const paidResult = await readWinter();
    assert.equal(paidResult.paid_attributed_orders[0]?.batch_5plus,1);
    assert.equal(paidResult.rows.some(r=>Reflect.get(r,"paid_orders") && r.bucket==="campaign"),false);
    store.weddingBatches.wb_winter={...sale,checkoutStartedAt:start,isRedacted:true};
    assert.equal((await readWinter()).rows.some(r=>Reflect.get(r,"paid_orders") && r.bucket==="campaign"),false);
  }
  store.weddingBatches.wb_winter=sale;
  store.financial_facts.bad_capture={...cap(sale),providerCaptureEventAt:t,providerObjectId:"bad"};
  store.supplier_cost_allocations.other={...store.supplier_cost_allocations.invoice,invoiceId:"other"};
  const collision=await readWinter();
  assert.equal(Reflect.get(collision.rows.find(r=>r.bucket==="unknown")!,"unresolved_orders"),1);
  const item=collision.rows.find(r=>r.utm_campaign==="winter_thanks")!.by_studio[0].order_distribution[0];
  assert.equal(item.fulfillment_cost_cents,null);
  assert.equal(item.estimated_fulfillment_cost_cents,null);
  assert.equal(item.estimated_contribution_cents,null);
  process.env.SOCIAL_CAPTURE_ENABLED="true";
  const original = checkoutMeasurement({key:"qa",raw:sale.socialAttribution,now:t,restricted:false});
  const later = t+86400000;
  assert.equal(checkoutMeasurement({key:"handoff",raw:{state:"no_utm"},now:later,prior:original,restricted:false}).socialAttribution?.state,"no_utm");
  const secondTouch = {state:"tagged",last:{...winter,utmContent:"second",observedAt:later}};
  for (const next of [secondTouch,{state:"other",last:{...secondTouch.last,utmSource:"other",utmMedium:"other"}}]) {
    const measurement=checkoutMeasurement({key:"repeat",raw:next,now:later,prior:original,restricted:false});
    assert.equal(measurement.socialAttribution?.state,next.state);
    assert.equal(measurement.checkoutStartedAt,t);
    assert.equal(measurement.checkoutLineageId,"qa");
    const first={...sale,...original,id:"wb_original"};
    const second={...sale,...measurement,createdAt:later};
    const report=(parents:Parent[])=>run({parents,landings:[],facts:[{...cap(sale),occurredAt:later}]});
    const forward=report([first,second]);
    assert.deepEqual(forward,report([second,first]));
    assert.equal(forward.rows[0].checkout_starts,1);
    assert.equal(forward.rows[0].utm_content,"g04_reel");
    if(next.state==="tagged"){
      assert.equal(forward.rows[1].utm_content,"second");
      assert.equal(forward.rows[1].by_studio[0].paid_orders,1);
    } else assert.equal(forward.rows.length,1);
    const mixed=report([{...second,paymentMode:"stripe_test"},first]).rows[0];
    assert.equal(mixed.excluded_test_checkout_starts,1);
    assert.equal(mixed.checkout_starts,0);
  }
  const mismatch=run({parents:[{...sale,capturedCents:4501}],facts:[cap(sale)],landings:[]}).rows[0];
  assert.equal(Reflect.get(mismatch,"unresolved_orders"),1);
  assert.equal(mismatch.by_studio[0].unresolved_orders,1);
  assert.equal(mismatch.by_studio[0].paid_orders,0);
  const retries=[0,1,2].map(i=>({...sale,id:"wb_resume_"+i,paymentMode:"stripe_test" as const,
    createdAt:t+i*60000,socialAttribution:{state:"tagged" as const,last:{...winter,observedAt:t+i*60000,
      utmCampaign:i?"qa_s47_muse":"qa_winter_thanks"}}}));
  const resumed=run({parents:retries.reverse(),landings:[],facts:[]}).rows;
  assert.equal(resumed.length,1);
  assert.equal(resumed[0].utm_campaign,"qa_winter_thanks");
  assert.equal(resumed[0].excluded_test_checkout_starts,1);
  assert.equal(resumed[0].checkout_starts,0);
  const noCost={...sale,internationalCount:0,allocationStatus:"missing" as const};
  const dozen={...other,studioProfile:"corporate",allocationStatus:"missing" as const,
    quote:{count:12,mailingCents:0,totalCents:9400}};
  const group=run({parents:[noCost,dozen],landings:[],facts:[{...cap(noCost),stripeFeeCents:161},
    {...cap(dozen),stripeFeeCents:303}]}).rows[0].by_studio[0];
  assert.deepEqual([group.paid_orders,group.batch_2plus,group.batch_5plus,group.batch_10plus,
    group.estimated_only_contribution_orders],[2,2,2,1,2]);
  assert.deepEqual(group.order_distribution.map(d=>d.estimated_contribution_cents).sort(),[1899,3241]);
  const masked=run({parents:[noCost],landings:[],facts:[],cutovers:{}}).rows[0].by_studio[0];
  assert.deepEqual([masked.unknown_card_count,masked.excluded_test_checkout_starts,masked.verified_contribution_orders],[null,null,null]);
  const invoice={...noCost,allocatedCostCents:2500,allocationStatus:"verified" as const};
  const verified=run({parents:[invoice],landings:[],facts:[{...cap(invoice),stripeFeeCents:161}]}).rows[0].by_studio[0];
  assert.equal(verified.order_distribution[0].contribution_cents,1839);
  assert.equal(verified.order_distribution[0].estimated_contribution_cents,null);
  const foreign = {...other,quote:{count:12,mailingCents:1000},studioProfile:"wedding"};
  const result = run({parents:[foreign], facts:[cap(foreign),adjust(cap(foreign),"partial",500)],landings:[]});
  const line=result.rows[0].by_studio[0].order_distribution[0];
  assert.deepEqual([line.international_count,line.revenue_cents,line.fully_refunded],[2,8900,false]);
  console.log(
    "Social report, Chicago boundaries, corrections, evidence reads, endpoint and privacy passed",
  );
}
verify().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
