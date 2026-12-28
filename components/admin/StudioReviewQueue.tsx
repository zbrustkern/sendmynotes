"use client";

import React, { useEffect, useState } from "react";
import type { listWeddingReviews, weddingReviewDetail } from "@/lib/wedding/review";

type Page = Awaited<ReturnType<typeof listWeddingReviews>> & {sampleAvailable: boolean};
type Detail = Awaited<ReturnType<typeof weddingReviewDetail>>;
const base = "/api/admin/wedding/batches?reviews=1";
const example: Detail = {preparation:null, cards:["accepted","quarantined","quarantined"].map((status,i) =>
  ({ordinal:i+1, attempts:1, status, diagnostic:null}))};

export function ReviewCards({detail}:{detail:Detail}) {
  return <div className="space-y-2 border-l-2 border-amber-300 pl-3 text-stone-800">
    {detail.preparation && <p>Shared preparation blocked · {detail.preparation}</p>}
    <ul className="max-h-72 overflow-auto divide-y divide-amber-100">
      {detail.cards.map((c,i) => <li key={i} className="py-1">
        <strong>Card {c.ordinal || "?"}</strong> · {c.status} · {c.attempts} {c.attempts === 1 ? "attempt" : "attempts"}
        {(c.status === "quarantined" || c.diagnostic) && <span className="block text-rose-800">{c.diagnostic || "No diagnostic recorded"} · Keep blocked</span>}
      </li>)}
    </ul>
    <p>Check each uncertain submission with the supplier. Keep accepted cards out of retries. Acceptance alone does not confirm mailing.</p>
  </div>;
}

export function StudioReviewQueue() {
  const [page,setPage] = useState<Page>();
  const [after,setAfter] = useState("");
  const [selected,setSelected] = useState<string>();
  const [detail,setDetail] = useState<Detail>();
  const [failed,setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    setDetail(undefined);
    const url = base + (selected ? "&batchId=" + encodeURIComponent(selected) : "&after=" + encodeURIComponent(after));
    fetch(url,{cache:"no-store",signal:controller.signal}).then(async res => {
      if (!res.ok) throw Error();
      const data = await res.json();
      if (!controller.signal.aborted) selected ? setDetail(data) : setPage(data);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  },[after,selected]);
  return <section className="rounded-xl border border-amber-200 bg-amber-50/60 p-4 text-xs text-stone-800 space-y-3">
    <h3 className="font-semibold text-sm">Studio fulfillment review</h3>
    {failed && <p role="alert">Review unavailable. Refresh before drawing conclusions.</p>}
    {!page && !failed && <p>Checking open cases…</p>}
    {page && <>
      {page.incomplete && <p role="status" className="font-semibold text-amber-900">Scan incomplete or stale. Some envelopes may be missing.</p>}
      <p>Last full scan · {page.completedAt ? new Date(page.completedAt).toLocaleString() : "Awaiting first pass"}</p>
      {!page.rows.length && !page.incomplete && <p>No open cases found.</p>}
      {page.rows.map(row => <div key={row.batchId} className="space-y-2 break-words">
        <button type="button" className="text-left font-semibold underline underline-offset-2"
          aria-expanded={row.batchId === selected} onClick={() => setSelected(selected === row.batchId ? undefined : row.batchId)}>
          {row.batchId} · {row.affected} affected · {Math.max(0,Math.floor((Date.now()-row.since)/60000))} min open
        </button>
        <p>{row.founder && "Founder test · "}{row.preparation ? "Preparation" : "Submission"} · Alert {row.alert}
          {row.pending && " · Update pending"} {row.incidentId && " · " + row.incidentId}</p>
        {selected === row.batchId && (detail ? <ReviewCards detail={detail}/> : !failed && <p>Loading envelopes…</p>)}
      </div>)}
      {after && <button type="button" className="underline mr-4" onClick={() => {setAfter("");setSelected(undefined);}}>First cases</button>}
      {page.next && <button type="button" className="underline" onClick={() => {setAfter(page.next!);setSelected(undefined);}}>More cases</button>}
      {page.sampleAvailable && <details className="bg-white p-3 rounded-lg">
        <summary className="cursor-pointer font-medium">Preview the three-card example · synthetic data only</summary>
        <p className="py-2">Example founder test · 2 affected · Alerts disabled</p>
        <ReviewCards detail={example}/>
      </details>}
    </>}
  </section>;
}
