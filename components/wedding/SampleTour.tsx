"use client";
import { useEffect, useRef, useState } from "react";
import { weddingFontCssFamily } from "@/lib/wedding/fonts";
import { CardFaces, EnvelopeProof } from "./CardFaces";
import { formatAddress, noteFor, type Snapshot } from "./client";
import { entryProfile, type GroupOccasion, type StudioProfileId } from "@/lib/wedding/profiles";
import { studioExamples } from "@/lib/wedding/examples";
import { blankWeddingAddress, newWeddingHousehold } from "@/lib/wedding/domain";
import { weddingArtworkPreset } from "@/lib/wedding/artwork-policy";

// Walking through the example card is read-only. Only create a database project
// when someone asks to edit a list or starts their own cards.
export function samplePreview(profile: StudioProfileId, occasion?: GroupOccasion): Pick<Snapshot,"project"|"households"> {
  const studio = entryProfile(profile, occasion);
  const id = occasion ? "preset-thankyou-laurel" : profile === "kids" ? "preset-bday-balloons-arch" :
    profile === "corporate" ? "preset-thinking-misty-pines" : "preset-thankyou-botanical";
  const households = Object.entries(studioExamples(profile, Boolean(occasion))).map(([n,example]) => ({
    ...newWeddingHousehold("sample_"+n.padStart(3,"0")), envelopeName:example.name, insideName:example.inside,
    insideNameConfirmed:true, gift:example.gift, bodyOverride:example.body,
    address:{address1:(100+Number(n))+" Example Lane",address2:"",city:"Chicago",state:"IL",zip:"60601",country:"US"},
  }));
  return {households,project:{
    id:"tour", revision:1, ownerId:"", profile, occasion, sampleProject:true, sharedBody:studio.sampleBody,
    signOff:studio.sampleSignOff, handwriting:studio.suggestedFonts[0], cover:{id,kind:"preset",url:weddingArtworkPreset(id,"portrait")!},
    returnAddress:{...blankWeddingAddress(),firstName:"",lastName:""}, templates:[], purchasedCount:0,
    activeBatchId:null, householdCount:households.length,writingMode:"shared",createdAt:0,updatedAt:0,expiresAt:0,claimedAt:null,
  }};
}

export function SampleTour({ state, start, explore, busy, action, back }: {
  state: Pick<Snapshot,"project"|"households">; start: () => void; explore: () => void; busy: boolean; action: string; back?: () => void;
}) {
  const {project, households} = state;
  const [page, setPage] = useState(0);
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { title.current?.focus(); }, [page]);
  // End on a complete domestic address. Index by seed ID, never list order.
  const numbers = project.profile === "wedding" ? [1,2,7,3] : [1,2];
  const rows = numbers.map(n => households.find(row => row.id === "sample_" + String(n).padStart(3,"0")));
  const envelope = page === numbers.length + 1;
  const row = rows[Math.max(0, Math.min(page-1, rows.length-1))];
  if (!row) return <button onClick={explore}>Explore the list</button>;
  const sender = project.profile === "kids" ? "Robin Reed" : project.profile === "wedding" ? "Alex & Jamie" : "Morgan Ellis";
  return <section className="wed-tour" aria-label="Sample cards">
    <div className="wed-tour-copy">
      <span className="wed-example-label">Fictional sample · {page+1} of {numbers.length+2}</span>
      <h1 tabIndex={-1} ref={title}>{!page ? "A card to open" : envelope ? "Ready for the mailbox" : "For " + row.insideName}</h1>
      <p>{!page ? "Open the card to see how the words change for each person." :
        envelope ? "A separate envelope for each person, with your own return address." : row.gift}</p>
    </div>
    <div className="wed-tour-proof">
      {envelope ? <EnvelopeProof fontFamily={weddingFontCssFamily(project.handwriting)}
        returnAddressText={sender+"\n10 Example Lane\nChicago, IL 60601"} recipientAddress={formatAddress(row)}/> :
        <CardFaces orientation="portrait" front={project.cover.url} note={noteFor(project,row)}
          show={page ? "Inside" : "Front"} font={project.handwriting} caption="Folded card preview"/>}
    </div>
    <div className="wed-tour-controls">
      {back && <button onClick={back}>Back to studio</button>}
      {page > 0 && !envelope && <details className="wed-transcript">
        <summary>Read in plain text</summary>
        <p>{noteFor(project,row)}</p>
      </details>}
      <div className="wed-actions">
        {page > 0 && <button disabled={busy} onClick={()=>setPage(page-1)}>Back</button>}
        {envelope ? <button disabled={busy} className="wed-primary" onClick={start}>{action}</button> :
          <button className="wed-primary" onClick={()=>setPage(page+1)}>
            {!page ? "Open the card" : page === rows.length ? "See the envelope" : "Next note"}
          </button>}
      </div>
      <div className="wed-actions">
        {!envelope && <button disabled={busy} className="wed-link-btn" onClick={start}>Start my own project</button>}
        <button disabled={busy} className="wed-link-btn" onClick={explore}>Explore the list</button>
      </div>
    </div>
  </section>;
}
