"use client";

import {useState} from "react";
import {analyzeHandwryttenFit, type FoldedOrientation} from "@/lib/handwrytten-text-policy";
import {weddingFontCssFamily} from "@/lib/wedding/fonts";

export const cardFormats = {
  portrait: {title:"Portrait",size:"4.25 × 5.5 in",fold:"Opens from the side", back:"/aster-blanche-backplate.png"},
  landscape: {title:"Landscape",size:"5.5 × 4.25 in",fold:"Top fold · opens upward", back:"/aster-blanche-landscape-backplate.png"},
} as const;

type Face = "Front" | "Outside back" | "Inside";
export function CardFaces({orientation,front,note,font,caption,frontOverlay,onFrontLoad,onFrontError,show,trimGuide=false}:{
  onFrontLoad?:()=>void; onFrontError?:()=>void; trimGuide?:boolean;show?:"Front"|"Inside";orientation:FoldedOrientation;front:string;note:string;font:string;caption?:string;frontOverlay?:React.ReactNode;
}){
  const [selected,setFace] = useState<Face>("Front");
  const face = show ?? selected;

  const format=cardFormats[orientation];
  const fit=analyzeHandwryttenFit(note,font,orientation);
  return <div className="wed-face-view">
    {!show && <div className="wed-face-tabs" role="group" aria-label="Card sides">
      {(["Front","Outside back","Inside"] as const).map(label=>
        <button key={label} type="button" aria-pressed={face===label} onClick={()=>setFace(label)}>{label}</button>)}
    </div>}
    <figure className="wed-card-figure">
      <div className={'wed-card-face wed-card-'+orientation} aria-label={format.title+' '+face}>
        {face==="Inside"
          ? <pre className="wed-inside-lines" style={{fontFamily:weddingFontCssFamily(font)}}>{(show ? note : fit.previewLines.join("\n")) || 'Your note will appear here.'}</pre>
          : face==="Front" && frontOverlay ? frontOverlay : <img key={face==="Front"?front:format.back} onLoad={face==="Front"?onFrontLoad:undefined} onError={face==="Front"?onFrontError:undefined} src={face==="Front"?front:format.back} alt={face==="Front"?format.title+" card front":"Upright Aster & Blanche stationery mark on the outside back"} />}
        {face==="Front" && trimGuide && <span className="wed-art-safe" aria-hidden="true" />}
      </div>
      <figcaption>{format.title} · {format.size} · {face==="Inside"?"Handwriting layout preview":face==="Outside back"?"The back carries our house stationery mark, Aster & Blanche Press of Lake Forest, Illinois.":caption || "Card front"}</figcaption>
    </figure>

  </div>;
}


export function EnvelopeProof({fontFamily, returnAddressText, recipientAddress}: {
  fontFamily: string; returnAddressText: string; recipientAddress: string;
}) {
  return (
    <div
      className="wed-envelope-proof"
      aria-label="Illustrative white envelope proof"
    >
      <div className="wed-envelope-top">
        <div className="wed-envelope-return" style={{ fontFamily }}>
          {returnAddressText}
        </div>
        <div className="wed-envelope-stamp" aria-hidden="true">
          USPS
          <br />
          Stamp
        </div>
      </div>
      <div className="wed-envelope-recipient" style={{ fontFamily }}>
        {recipientAddress}
      </div>
    </div>
  );
}
