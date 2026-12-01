"use client";
import {useState} from "react";

type PlanPreview = {projectId: string; rows: {id: string; name: string}[]; count: number; unitCents: number;
  digestId: string; spent: number; expiresAt: number; currentRevision: number; activeCheckout: boolean};
const endpoint = "/api/admin/wedding/batches";
const dollars = (cents: number) => (cents / 100).toLocaleString("en-US", {style:"currency", currency:"USD"});

export default function GroupPricePlan() {
  const [projectId, setProjectId] = useState("");
  const [preview, setPreview] = useState<PlanPreview | null>(null);
  const [term, setTerm] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function review() {
    setBusy(true); setMessage(""); setPreview(null);
    try {
      const response = await fetch(endpoint + "?pricePlanProject=" + encodeURIComponent(projectId.trim()), {cache:"no-store"});
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setPreview(data);
      setTerm(new Date(data.expiresAt).toISOString().slice(0,10));
    } catch (error) {setMessage(error instanceof Error ? error.message : "Could not review this project.");}
    finally {setBusy(false);}
  }
  async function approve() {
    if (!preview) return;
    setBusy(true); setMessage("");
    try {
      const endOfDay = Date.parse(term + "T23:59:59.999Z");
      const expiresAt = term === new Date(preview.expiresAt).toISOString().slice(0,10) ? preview.expiresAt : endOfDay;
      const response = await fetch(endpoint, {method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({action:"approve_price_plan",projectId:preview.projectId,digestId:preview.digestId,expiresAt})});
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setPreview(null); setMessage("Saved " + data.plan.count + " planned envelopes at " + dollars(data.plan.unitCents) + " each.");
    } catch (error) {setMessage(error instanceof Error ? error.message : "Could not save this price.");}
    finally {setBusy(false);}
  }

  return <section className="rounded-2xl border border-stone-200 bg-white p-4 space-y-3">
    <h3 className="font-semibold">Approve a project price</h3>
    <label className="flex flex-wrap items-center gap-2">Project ID
      <input className="border rounded px-2 py-1" value={projectId} disabled={busy} onChange={e=>{setProjectId(e.target.value);setPreview(null);}}/>
      <button type="button" className="underline" disabled={!projectId.trim() || busy} onClick={review}>Review list</button>
    </label>
    {preview && <><p>{preview.count} envelopes at {dollars(preview.unitCents)} each · {preview.spent} purchased at a saved rate</p>
      <details><summary>Review {preview.rows.length} unpaid recipients</summary><ul>{preview.rows.map(r=><li key={r.id}>{r.name}</li>)}</ul></details>
      <label className="flex flex-wrap gap-2">Through date (UTC) <input type="date" value={term} onChange={e=>setTerm(e.target.value)} /></label>
      {preview.activeCheckout ? <p>Finish or cancel the active checkout to change its plan.</p> :
        <button className="bg-stone-900 text-white rounded px-3 py-2" type="button" disabled={busy || !term} onClick={approve}>{preview.currentRevision ? "Approve updated list and term" : "Approve list and price"}</button>}
    </>}
    <p role="status">{message}</p>
  </section>;
}
