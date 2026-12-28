import { studioExamples } from "@/lib/wedding/examples";
import { weddingFontCssFamily } from "@/lib/wedding/fonts";
import { entryProfile, type GroupOccasion, type StudioProfileId } from "@/lib/wedding/profiles";
import { STUDIO_RATE_COPY } from "@/lib/wedding/profiles";
import { quoteWeddingBatch } from "@/lib/wedding-pricing";
import { dollars } from "./client";

// Original sample artwork. Both the loose sheet and folded proof use the same drawing.
function Painting() {
  return <svg viewBox="0 0 170 220" role="img" aria-label="A child's painting of a sunny garden">
    <rect width="170" height="220" fill="#fffcf0"/>
    <g strokeLinecap="round" strokeLinejoin="round" fill="none">
      <path stroke="#83c3e8" strokeWidth="14" opacity=".42" d="M14 36l97-19L11 55l85-15-86 30 134-17-81 24 91-8"/>
      <g stroke="#ffc024" strokeWidth="4"><circle cx="130" cy="33" r="17" fill="#ffdc47"/>
        <path d="M131 5l-1 7m-16 6-7-9m0 22-8-2m17 19-6 9m20-3 1 10m15-14 9 8m-3-24 9-1m-15-16 7-8"/></g>
      <path stroke="#598eaf" strokeWidth="3" d="M20 64q9-5 14 5 2-11 11-10m10-22q6-5 12 1 3-8 10-7"/>
      <path fill="#7fbb56" stroke="#6da645" strokeWidth="6" d="M-4 183q55-27 93-7t85-6v54H-3Z"/>
      {[ [35,121,15,"#e55565"],[84,95,22,"#ed7659"],[137,129,16,"#9c79be"] ].map(([x,y,r,color],i)=>
        <g key={i} transform={`translate(${x} ${y}) rotate(${i===1?4:-6})`}>
          <path stroke="#579244" strokeWidth="5" d={`M0 0q-4 38 3 ${184-Number(y)}`}/>
          <path fill="#62aa50" d="M0 43q-24-2-19-13Q-4 29 0 43M0 54Q4 34 21 35Q20 50 0 54"/>
          {Array.from({length:6},(_,k)=><ellipse key={k} transform={`rotate(${60*k+3})`} cy={-Number(r)*.75} rx={Number(r)*.5} ry={Number(r)*.81} fill={String(color)} opacity=".88"/>)}
          <circle r={Number(r)*.55} fill="#ffd445"/>
        </g>)}
      <path stroke="#397b42" strokeWidth="3" d="M14 201l-3-8 6 5 3-10m43 13-2-6 6 4 1-10m67 17-5-9 8 5 4-9"/>
    </g>
  </svg>;
}

export function StudioExample({profile,occasion}: {profile:StudioProfileId;occasion?:GroupOccasion}) {
  const studio = entryProfile(profile,occasion);
  const kids = profile === "kids";
  const example = studioExamples(profile,!!occasion)[1];
  const cover = occasion ? "/presets/thank-you-laurel-wreath.jpg" :
    profile === "wedding" ? "/presets/thank-you-botanical.jpg" : "/presets/thinking-of-you-misty-pines.jpg";
  return <figure className={"wed-example " + (kids ? "wed-example-kids" : "")}>
    <div className="wed-example-stage">
      {kids && <div className="wed-sketch"><Painting/></div>}
      <div className="wed-folded">{kids ? <Painting/> :
        <img src={cover} alt={occasion ? "Laurel wreath card" : profile === "wedding" ? "Wedding thank-you with wildflowers" : "Pine forest card"}/>}</div>
      <div className="wed-example-note" style={{fontFamily:weddingFontCssFamily(studio.suggestedFonts[0])}}>
        <span>Dear {example.inside},</span>
        <span>{example.body}</span>
        <span>{studio.sampleSignOff}</span>
      </div>
    </div>
    <figcaption>Illustrative preview · {kids ? "Their drawing, the folded card and the note inside" : "Card front and handwritten inside"}</figcaption>
  </figure>;
}

// The price example and editable estimate are independent of the 100-guest tour.
export const WEDDING_EXAMPLE_QUANTITY = 5;

export function WeddingIntroduction() {
  const wedding = entryProfile("wedding");
  const total = quoteWeddingBatch(WEDDING_EXAMPLE_QUANTITY).subtotalCents;
  return <>
    <h1>{wedding.heading}</h1>
    <p>{wedding.description}</p>
    <p><strong>{WEDDING_EXAMPLE_QUANTITY} cards for {dollars(total)}</strong> including U.S. mailing and tax. You can send just one.</p>
  </>;
}

export function MailedPrices({profile,quantity}: {profile: StudioProfileId;quantity:number}) {
  const counts = profile === "kids" ? [5,8,12,20] : [quantity];
  return <div className="wed-pricing-bar" aria-label="Domestic mailing prices">
    <strong>{STUDIO_RATE_COPY}</strong>{" "}
    {profile !== "wedding" && <div className="wed-example-prices">{counts.map(n=>
      <span key={n}>{n} {profile === "kids" ? "guests" : "cards"} <strong className="wed-price">{dollars(quoteWeddingBatch(n).subtotalCents)}</strong></span>
    )}</div>}
    <span className="wed-meta">Up to 250 cards per order · Addressing and tax included.</span>{" "}
    <span className="wed-meta">Allow 1–2 business days for preparation. Domestic USPS delivery typically takes another 2–7 business days.</span>
  </div>;
}
