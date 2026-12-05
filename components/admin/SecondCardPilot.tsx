"use client";

import { useCallback, useEffect, useState } from "react";
import type { PilotReport, PilotScope } from "@/lib/second-card/report";

type Snapshot = { enabled: boolean; scope: PilotScope; rows: PilotReport; asOf: number };
const money = (cents: number) => (cents / 100).toLocaleString("en-US", {style:"currency", currency:"USD"});
const endpoint = "/api/admin/second-card";

export function SecondCardPilot() {
  const [data, setData] = useState<Snapshot>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    const res = await fetch(endpoint, {cache:"no-store"});
    if (!res.ok) throw new Error("Unable to load the second-card report.");
    const snapshot: Snapshot = await res.json();
    setData(snapshot);
  }, []);
  useEffect(() => { refresh().catch((e: Error) => setError(e.message)); }, [refresh]);
  async function change() {
    if (!data || busy) return;
    setBusy(true); setError("");
    try {
      const res = await fetch(endpoint, {method:"POST", headers:{"Content-Type":"application/json","x-smn-admin-action":"second-card-mode"}, body: JSON.stringify({enabled:!data.enabled})});
      if (!res.ok) throw new Error("The offer mode could not be saved.");
      setData({...data, enabled:!data.enabled});
      await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Unable to update the offer."); }
    finally { setBusy(false); }
  }
  return <section className="space-y-3 rounded-lg border bg-white p-4 text-stone-900" aria-labelledby="second-card-pilot">
    <h2 id="second-card-pilot" className="text-xl font-semibold">Same-session second cards</h2>
    {error && <p role="alert">{error} <button type="button" className="underline" onClick={() => { setError(""); refresh().catch((e:Error) => setError(e.message)); }}>Retry</button></p>}
    {!data && !error && <p role="status">Loading second-card activity…</p>}
    {data && <>
      <p className="text-sm">{data.scope === "staging_test" ? "Staging test payments" : "Live payments"} · As of {new Date(data.asOf).toLocaleString()}</p>
      <div className="flex flex-wrap items-center gap-3"><strong>New sessions · {data.enabled ? "$2 off the next order" : "Full price"}</strong>
        <button type="button" disabled={busy} onClick={change} className="rounded-lg border border-stone-400 px-3 py-2 text-sm font-semibold">
          {busy ? "Saving…" : data.enabled ? "Switch to full price" : "Enable $2 offer"}
        </button></div>
      <p className="text-sm text-stone-600">Issued invitations keep their original price and two-hour expiry.</p>
      <table className="w-full text-left text-sm tabular-nums"><thead><tr><th scope="col">Since launch</th><th scope="col">Full price</th><th scope="col">$2 offer</th></tr></thead><tbody>
        {(["issued","viewed","clicked","repeatSessions","paidOrders","reviewedIndependent","capturedCents","refundedCents","unresolvedAdjustments"] as const).map((field,i)=><tr key={field} className="border-t">
          <th className="py-2 pr-2 font-normal" scope="row">{["Eligible sessions","Saw invitation","Clicked","Sessions with a second payment","Captured second orders","Reviewed independent purchases","Gross captured","Confirmed refunds","Orders with unresolved adjustments"][i]}</th>
          {(["baseline","offer"] as const).map(mode=><td key={mode}>{field.endsWith("Cents") ? money(data.rows[mode][field]) : data.rows[mode][field]}</td>)}</tr>)}
      </tbody></table>
      <p className="text-sm text-stone-600">Each multi-send payment counts as one order. These periods describe observed behavior. Traffic and timing can affect the comparison.</p>
    </>}
  </section>;
}
