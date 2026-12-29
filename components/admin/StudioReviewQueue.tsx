"use client";

import { StudioReissue } from "./StudioReissue";
import React, { useEffect, useState } from "react";
import type { listWeddingReviews, weddingReviewDetail } from "@/lib/wedding/review";

type Page = Awaited<ReturnType<typeof listWeddingReviews>> & {sampleAvailable: boolean};
type Detail = Awaited<ReturnType<typeof weddingReviewDetail>>;
const base = "/api/admin/wedding/batches?reviews=1";
const example: Detail = {preparation:null, cards:["accepted","quarantined","quarantined"].map((status,i) =>
  ({ordinal:i+1, attempts:1, status, diagnostic:null}))};

export function ReviewCards({detail, sample=false, refresh}:{detail:Detail;sample?:boolean;refresh?:()=>void}) {
  return <div className="space-y-2 border-l-2 border-amber-300 pl-3 text-stone-800">
    {detail.preparation && <p>Shared preparation blocked · {detail.preparation}</p>}
    <ul className="max-h-[65vh] overflow-auto divide-y divide-amber-100">
      {detail.cards.map((c,i) => <li key={c.ordinal || i} className="py-3">
        <strong>Card {c.ordinal || "?"}</strong> · {c.status} · {c.attempts} {c.attempts === 1 ? "attempt" : "attempts"}
        {c.status === "quarantined" && <span className="block text-rose-800">
          {c.diagnostic || "No diagnostic recorded"} · {c.pending ? "Awaiting worker" : "Keep blocked pending confirmation"}
        </span>}
        {c.status !== "quarantined" && c.diagnostic && !["mailed","accepted"].includes(c.status) &&
          <span className="block text-rose-800">{c.diagnostic}</span>}
        {c.diagnostic?.startsWith("Supplier acceptance conflict") && ["accepted","mailed"].includes(c.status) &&
          <strong className="block text-rose-800">{c.diagnostic}</strong>}
        {c.diagnostic?.startsWith("Refund conflict") && <strong className="block text-rose-800">Check the refund and supplier acceptance together.</strong>}
        {c.status === "quarantined" && (sample || c.reissue) &&
          <StudioReissue sample={sample} target={c.reissue ?? {batchId:"demo",householdId:"demo",ordinal:c.ordinal,attempts:1,stateVersion:1,fence:1}}
            pending={c.pending} expiresAt={c.expiresAt} refresh={refresh}/>}
      </li>)}
    </ul>
    <p>Check each uncertain submission with the supplier. Keep accepted cards out of retries. Acceptance alone does not confirm mailing.</p>
  </div>;
}

// This separate, operator-initiated check never gets a target or action.
// The three-card practice flow itself stays entirely in the browser.
function StagingReissueCheck() {
  const [state,setState] = useState<"idle"|"checking"|"locked"|"unknown">("idle");
  async function verify() {
    setState("checking");
    try {
      const response = await fetch("/api/admin/wedding/reissue", {
        method:"POST", credentials:"same-origin", mode:"same-origin", redirect:"error",
        cache:"no-store", headers:{"Content-Type":"application/json"}, body:"{}",
      });
      const locked = response.status === 423 && response.headers.get("cache-control")?.includes("no-store") &&
        (await response.json()).error === "Reissue is disabled.";
      setState(locked ? "locked" : "unknown");
    } catch {
      setState("unknown");
    }
  }
  return <div className="space-y-1">
    <button type="button" className="rounded-lg border border-stone-300 bg-white px-3 py-2 font-semibold"
      disabled={state === "checking"} onClick={verify}>Check staging reissue lock</button>
    <p>Sends an empty request with no card or approval details.</p>
    <p role="status">{state === "checking" ? "Checking the server…" :
      state === "locked" ? "Confirmed. The server blocked reissue (HTTP 423)." :
      state === "unknown" ? "Could not verify the lock. Check your sign-in and the staging configuration." : ""}</p>
  </div>;
}

export function StudioReviewQueue() {
  const [page,setPage] = useState<Page>();
  const [after,setAfter] = useState("");
  const [selected,setSelected] = useState<string>();
  const [detail,setDetail] = useState<Detail>();
  const [version,setVersion] = useState(0);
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
  },[after,selected,version]);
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
          aria-expanded={row.batchId === selected} onClick={() => {setDetail(undefined);setSelected(selected === row.batchId ? undefined : row.batchId);}}>
          {row.batchId} · {row.affected} affected · {Math.max(0,Math.floor((Date.now()-row.since)/60000))} min open
        </button>
        <p>{row.founder && "Founder test · "}{row.preparation ? "Preparation" : "Submission"} · Alert {row.alert}
          {row.pending && " · Update pending"} {row.incidentId && " · " + row.incidentId}</p>
        {selected === row.batchId && (detail ? <ReviewCards key={row.batchId} detail={detail} refresh={()=>setVersion(v=>v+1)}/> : !failed && <p>Loading envelopes…</p>)}
      </div>)}
      {after && <button type="button" className="underline mr-4" onClick={() => {setAfter("");setSelected(undefined);}}>First cases</button>}
      {page.next && <button type="button" className="underline" onClick={() => {setAfter(page.next!);setSelected(undefined);}}>More cases</button>}
      {page.sampleAvailable && <StagingReissueCheck/>}
      {page.sampleAvailable && <details className="bg-white p-3 rounded-lg">
        <summary className="cursor-pointer font-medium">Preview the three-card example · synthetic data only</summary>
        <p className="py-2">Practice with cards 2 and 3. Card 1 is already accepted. No mail, payment or saved approval.</p>
        <ReviewCards detail={example} sample/>
      </details>}
    </>}
  </section>;
}
