"use client";

import React, { useEffect, useState } from "react";
import type { ReissueTarget } from "@/lib/wedding/reconciliation";

type Props = {
  target: ReissueTarget;
  sample: boolean;
  pending?: string | null;
  expiresAt?: number | null;
  refresh?: () => void;
};
const button = "rounded-lg border border-stone-300 bg-white px-3 py-2 text-xs font-semibold text-stone-800 disabled:opacity-50";
const primary = "rounded-lg bg-stone-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-40";

export function StudioReissue({target, sample, pending, expiresAt, refresh}:Props) {
  const [open,setOpen] = useState(false);
  const [verified,setVerified] = useState(false);
  const [reference,setReference] = useState(sample ? "DEMO-0001" : "");
  const [confirmed,setConfirmed] = useState(false);
  const [busy,setBusy] = useState(false);
  const [issue,setIssue] = useState("");
  const [demoQueued,setDemoQueued] = useState(false);
  const [preview,setPreview] = useState<{key:string;reviewedAt:number;proof:string}>();
  const label = "card " + target.ordinal;
  const [now,setNow] = useState(Date.now);
  const validExpiry = typeof expiresAt === "number" && Number.isSafeInteger(expiresAt) && expiresAt > 0 && expiresAt <= 8640000000000000;
  useEffect(() => {
    if (!pending || !validExpiry || expiresAt <= now) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(60_000,expiresAt - now));
    return () => clearTimeout(timer);
  },[pending,validExpiry,expiresAt,now]);

  function reset() {
    setOpen(false);
    setPreview(undefined);
    setVerified(false);
    setConfirmed(false);
    setIssue("");
    if (!sample) setReference("");
  }

  async function act(action:"preview"|"approve"|"cancel") {
    setBusy(true);
    setIssue("");
    try {
      if (sample) {
        // The example never issues a network request, including on confirmation.
        if (action === "preview") setPreview({key:"demo",reviewedAt:Date.now(),proof:"demo"});
        else { setDemoQueued(action === "approve"); reset(); }
        return;
      }
      const key = action === "cancel" ? pending : preview?.key ?? crypto.randomUUID();
      const evidence = {reference,evidence:"supplier_confirmed_no_order_or_charge"};
      const response = await fetch("/api/admin/wedding/reissue",{
        method:"POST",cache:"no-store",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({action,...target,key,...(action === "cancel" ? {} : evidence),
          ...(action === "approve" ? {...preview,confirmBillable:confirmed} : {})}),
      });
      const data = await response.json();
      if (!response.ok) {
        setIssue(data.error || "Refresh this case to check the current status.");
        return;
      }
      if (action === "preview" && key) setPreview({key,reviewedAt:data.reviewedAt,proof:data.proof});
      else { reset(); refresh?.(); }
    } catch {
      setIssue("Could not verify the result. Refresh the case before taking any further action.");
    } finally { setBusy(false); }
  }

  return <div className="mt-2 space-y-2">
    {pending || demoQueued ? <div className="rounded-lg bg-sky-50 p-3 text-sky-950 space-y-2">
      <p role="status">{sample ? "Simulation complete. No order created." :
        !validExpiry ? "Approval time unavailable. Refresh this case before proceeding." :
        expiresAt <= now ? "Approval expired. Refresh after the next worker check or cancel the expired approval." :
        "One reissue approved. Waiting for the worker. Approval expires " + new Date(expiresAt).toLocaleString() + "."}</p>
      <button className={button} type="button" disabled={busy} onClick={()=>act("cancel")}>
        {sample ? "Reset example" : "Cancel approval for " + label}
      </button>
    </div> : !open ?
      <button type="button" className={button} onClick={()=>setOpen(true)}>
        {sample ? "Practice reissuing " : "Review reissue for "}{label}
      </button> :
      <div className="rounded-lg bg-white p-3 ring-1 ring-stone-200 space-y-3">
        <h4 className="font-semibold text-sm">{sample ? "Practice only · " : ""}Card {target.ordinal} · attempt {target.attempts}</h4>
        {!preview ? <>
          <label className="block space-y-1">Private case reference
            <input value={reference} disabled={sample || busy} autoComplete="off" maxLength={48}
              onChange={e=>setReference(e.target.value)} className="block w-full rounded border px-2 py-2 text-base"/>
          </label>
          <p>Use a fresh reference for each attempt with 6–48 letters, numbers, dashes or underscores. Leave out personal details and email text.</p>
          <label className="flex gap-2 items-start">
            <input type="checkbox" checked={verified} disabled={busy} onChange={e=>setVerified(e.target.checked)}/>
            <span>Handwrytten confirmed no order, pending work or charge for this specific attempt.</span>
          </label>
        </> : <>
          <p>Currently blocked. Approval allows one attempt within 30 minutes using the original note, artwork and addresses. Other cards stay unchanged.</p>
          <p className="font-medium">The supplier may charge for one physical card. The customer pays nothing extra. No new receipt.</p>
          <label className="flex gap-2 items-start">
            <input type="checkbox" checked={confirmed} disabled={busy} onChange={e=>setConfirmed(e.target.checked)}/>
            <span>{sample ? "Practice approving" : "I authorize"} one billable submission for {label} only.</span>
          </label>
        </>}
        <div className="flex gap-2 flex-wrap">
          {preview ? <button type="button" className={primary} disabled={!confirmed || busy} onClick={()=>act("approve")}>
            {sample ? "Simulate approval for " : "Approve one reissue for "}{label}
          </button> : <button type="button" className={primary}
            disabled={busy || !verified || !/^[A-Za-z0-9_-]{6,48}$/.test(reference)} onClick={()=>act("preview")}>Preview reissue</button>}
          <button type="button" className={button} disabled={busy} onClick={reset}>Back</button>
        </div>
      </div>}
    {issue && <p role="alert" className="text-rose-800">{issue}</p>}
  </div>;
}
