"use client";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { loadCoverLettering, layoutTreatment, renderLetteringSvg } from "@/lib/wedding/cover-lettering-client";
import {
  studioArtworkPresets,
  weddingArtworkPreset,
  type ArtworkComposition,
  type WeddingArtworkPresetOption,
} from "@/lib/wedding/artwork-policy";
import type {FoldedOrientation} from "@/lib/handwrytten-text-policy";
import {CropSurface} from "./CropSurface";
import {cropGeometry, fitCrop, letteringIssue, readEditorDraft, type EditorDraft} from "@/lib/wedding/cover-editor";
import {CardFaces,cardFormats} from "./CardFaces";
import {entryProfile} from '@/lib/wedding/profiles';
import { useAuth } from "@/context/AuthContext";
import { useUploadStudioAccess } from "@/lib/upload/useUploadStudioAccess";
import {
  LEGACY_WEDDING_FONTS,
  WEDDING_BRIDAL_FONTS,
  WEDDING_DEFAULT_FONT_ID,
  WEDDING_SELECTABLE_FONT_IDS,
  weddingFontCssFamily,
  weddingFontDisplayName,
} from "@/lib/wedding/fonts";
import { ReturnAddress, useReturnAddress } from "./ReturnAddress";
import {
  needsJpegCopy,
  noteFor,
  errorMessage,
  pluralize,
  postWedding,
  safePreview,
  scopedStudioImage,
  weddingRequest,
  WeddingRequestError,
  type Cover,
  type PanelProps,
  type Project,
} from "./client";

export const handFont = weddingFontCssFamily;

const activityLabels = {
  upload: "Uploading and checking your image…",
  proof: "Preparing your proof…",
  save: "Saving your card…",
  generate: "Creating your artwork…",
  load: "Loading your design…",
} as const;
type Activity = keyof typeof activityLabels;

type Asset = { assetId: string; url: string; orientation?: FoldedOrientation; composition?:ArtworkComposition; warning?:string; sourcePresetId?:string };
type Meta = {
  provider?: string;
  model?: string;
  imageModel?: string;
  available?: boolean;
  imageStepUpRequired?: boolean;
  remaining?: { images: number };
  resetsAt?: number;
};

// Focus and mobile sticky actions can move over the front when the current step is reselected.
export function revealCoveredCard(preview: HTMLElement | null) {
  const face = preview?.querySelector(".wed-card-face");
  if (!face) return;
  const box = face.getBoundingClientRect();
  const visible = (y: number) => face.contains(document.elementFromPoint(box.left + box.width / 2, y));
  if (!visible(box.top + 4) || !visible(box.bottom - 4)) preview?.scrollIntoView({block:"start"});
}

export function CardPanel({
  state,
  mutate,
  notify,
  signIn,
  registerFlush,
  onContinue,
}: { registerFlush: (cb: () => Promise<boolean>) => () => void; onContinue?: () => Promise<void> } & PanelProps) {
  const p = state.project;
  const latest = useRef(p);
  if (p.revision >= latest.current.revision) latest.current = p;
  const savedFormat = p.cover.orientation || "portrait";
  const savedCrop = p.cover.composition;
  const [orientation,setOrientation] = useState<FoldedOrientation>(savedFormat);

  const sampleNote = state.households[0] ? noteFor(p,state.households[0]) : [p.sharedBody,p.signOff].filter(Boolean).join("\n\n");
  const profile = entryProfile(p.profile, p.occasion);
  const galleryPresets = studioArtworkPresets(p.profile, orientation);
  const { user, loading: authLoading } = useAuth();
  const studio = useUploadStudioAccess(user, authLoading);
  const [asset, setAsset] = useState<Asset | null>(null),
    [original, setOriginal] = useState<Asset | null>(null),
    [fit, setFit] = useState<"cover"|"contain">("contain"),
    [zoom, setZoom] = useState(1),
    [lettering, setLettering] = useState(""),
    [treatment, setTreatment] = useState<ArtworkComposition["lettering"]["treatment"]>("classic-serif"),
    [x, setX] = useState(0),
    [y, setY] = useState(0),
    [dragging, setDragging] = useState(false);
  const [prompt, setPrompt] = useState(""),
    [consent, setConsent] = useState(false),
    [activity, setActivity] = useState<Activity | null>(null),
    [error, setError] = useState(""),
    [needsAuth, setNeedsAuth] = useState(false),
    [meta, setMeta] = useState<Meta>({});
  const busy = activity !== null;
  const [modified, setModified] = useState(false);
  const [viewportHeight,setViewportHeight]=useState<number|null>(null);
  useEffect(()=>{const viewport=window.visualViewport;const update=()=>setViewportHeight(viewport?.height || window.innerHeight);update();viewport?.addEventListener('resize',update);window.addEventListener('resize',update);return ()=>{viewport?.removeEventListener('resize',update);window.removeEventListener('resize',update);};},[]);
  const [tool,setTool] = useState<'Crop'|'Format'|'Text'|'Preview card'|'Change image'|null>(null);
  const [showTrim,setShowTrim] = useState(false);
  const [proofView,setProofView] = useState<{key:string;proof:Asset}|null>(null);
  const [replacementFailed,setReplacementFailed]=useState(false);
  const [loadedFront,setLoadedFront]=useState("");
  const controls=useRef<HTMLDivElement>(null);
  const filePicker=useRef<HTMLInputElement>(null);
  const designs=useRef<HTMLDetailsElement>(null);
  useEffect(()=>{
    if (!tool || tool==="Preview card") return;
    controls.current?.focus({preventScroll:true});
    if (tool === "Crop" && preview.current) {
      preview.current.scrollIntoView({block:"start"});
    } else controls.current?.scrollIntoView({block:"start"});
  },[tool]);
  const formats = useRef<EditorDraft['formats']>({});
  const coverKey = JSON.stringify([p.cover.id,p.cover.orientation,p.cover.composition]);
  const editBase = useRef(coverKey);
  if (!asset) editBase.current = coverKey;
  const crop:ArtworkComposition = {orientation,fit,zoom:fit==='contain'?1:zoom,x:fit==='contain'?0:x,y:fit==='contain'?0:y,lettering:{text:lettering,treatment}};
  const draftKey=JSON.stringify([(original || asset)?.assetId,crop]);
  const visibleProof=proofView?.key===draftKey ? proofView.proof : null;
  const needsProof = asset && modified && (!visibleProof || tool !== "Preview card");
  const waitingForProof=!!visibleProof && !needsProof && loadedFront!==visibleProof.url;
  const people = p.profile === "wedding" ? "guests" : "recipients";
  const nextStep = (state.households.length ? "view " : "add ") + people;
  const primaryAction = needsProof ? "Review card proof" : visibleProof && modified ? "Accept proof and " + nextStep : "Save card and " + nextStep;
  const editor = useRef<HTMLElement>(null);
  const preview = useRef<HTMLDivElement>(null);
  // Returning from People can focus the heading with the action bar still over the photo.
  useEffect(() => {
    if (p.cover.kind !== "upload") return;
    const frame = requestAnimationFrame(() => revealCoveredCard(preview.current));
    return () => cancelAnimationFrame(frame);
  }, [p.cover.kind, p.cover.id]);
  const problem = useRef<HTMLDivElement>(null);
  const working = useRef(false);
  // A phone sender can prepare a proof from below the return address.
  // Bring the new proof into view before asking them to accept it.
  useEffect(() => {
    if (tool !== "Preview card") return;
    editor.current?.scrollIntoView({block:"start"});
    preview.current?.focus({preventScroll:true});
  }, [tool, visibleProof]);
  useEffect(() => {
    if (error) problem.current?.scrollIntoView({block:"center"});
  }, [error]);
  const prepared = useRef<{key: string; proof: Asset} | null>(null);
  const [letteringReady, setLetteringReady] = useState(false);
  useEffect(()=>{ void loadCoverLettering().then(()=>setLetteringReady(true)).catch(()=>setError("Lettering preview is unavailable. Your final front can still be prepared.")); },[]);
  useEffect(()=>{if(!asset)setOrientation(savedFormat);},[savedFormat,asset]);
  const [sourceSize, setSourceSize] = useState({width: 1, height: 1});
  const [aiIntent, setAiIntent] = useState(() => crypto.randomUUID());

  const refreshAI = () =>
    weddingRequest<Meta>("ai")
      .then(setMeta)
      .catch(() => {});
  useEffect(() => {
    void refreshAI();
  }, [state.actor.verified, state.actor.pilot]);
  useEffect(() => {
    setConsent(false);
    setAiIntent(crypto.randomUUID());
  }, [asset?.assetId]);

  async function work(fn: () => Promise<void>, action: Activity = "save") {
    if (working.current) return;
    working.current = true;
    setActivity(action);
    setError("");
    setNeedsAuth(false);
    try {
      await fn();
      if(action==="upload" || action==="generate") setReplacementFailed(false);
    } catch (e) {
      if(action==="upload" || action==="generate") setReplacementFailed(true);
      setError(errorMessage(e));
      setNeedsAuth(
        e instanceof WeddingRequestError &&
          (e.code === "ai_sign_in_required" || e.code === "unauthorized"),
      );
    } finally {
      working.current = false;
      setActivity(null);
    }
  }

  async function intake(file: File,format: FoldedOrientation,fitMode:"cover"|"contain"="contain"){
    const form = new FormData();
    form.append("file",file);
    const a = await weddingRequest<Asset>(`artwork?orientation=${format}&fit=${fitMode}`,{method:"POST",body:form});
    return {...a,orientation:format};
  }
  function resetControls(crop?:ArtworkComposition){
    setFit(crop?.fit || "contain");setZoom(crop?.zoom || 1);setX(crop?.x || 0);setY(crop?.y || 0);setLettering(crop?.lettering?.text || "");setTreatment(crop?.lettering?.treatment || "classic-serif");setModified(false);
  }
  const uploadArtworkFile = (file:File) => work(async()=>{
    if (needsJpegCopy(file)) {
      throw new Error("This photo is in HEIC format. Save a JPEG copy and choose it here. Your current design is unchanged.");
    }
    const a = await intake(file,orientation);
    formats.current={};setOriginal(a);setAsset(a);resetControls();setModified(true);setTool("Crop");
  }, "upload");
  function savedSource():Asset {
    const trustedId=p.cover.sourcePresetId;
    const id=trustedId && weddingArtworkPreset(trustedId) ? trustedId : p.cover.id;
    return {assetId:id,url:weddingArtworkPreset(id,savedFormat) || p.cover.url,orientation:savedFormat};
  }
  function beginEditing(){
    if(asset)return;
    let history:EditorDraft|null=null;
    try{history=readEditorDraft(sessionStorage.getItem(`smn-card-history-${p.id}`),coverKey);}catch{}
    // Always use the verified project source for a saved front. Session history
    // only supplies local control settings for the matching saved cover.
    const source=savedSource();
    if(history)formats.current=history.formats;
    setAsset(source);setOriginal(source);setOrientation(savedFormat);resetControls(savedCrop);
  }
  function applyCrop(value:ArtworkComposition){setFit(value.fit);setZoom(value.zoom);setX(value.x);setY(value.y);setModified(true);}
  async function changeFormat(format:FoldedOrientation){
    if(format===orientation)return;
    const source=original || asset || savedSource();
    const previous=asset?crop:{...crop,...savedCrop,orientation:savedFormat};
    formats.current[orientation]=previous;
    // Keep the sender’s words when switching back to a previously edited format.
    const next={...(formats.current[format] || fitCrop(previous)), orientation:format, lettering:previous.lettering};
    setAsset(source);setOriginal(source);setOrientation(format);resetControls(next);setModified(true);
  }
  async function preparePreset(card:WeddingArtworkPresetOption, format:FoldedOrientation){
    const a={assetId:card.id,url:card.url,orientation:format};
    setReplacementFailed(false);formats.current={};setAsset(a);setOriginal(a);resetControls();setModified(true);setTool('Crop');
  }
  function cancelArtwork(){
    setReplacementFailed(false);
    try { sessionStorage.removeItem(`smn-card-draft-${p.id}`); } catch {}
    formats.current={};prepared.current=null;setProofView(null);setAsset(null);setOriginal(null);setOrientation(savedFormat);resetControls(savedCrop);setTool(null);
  }

  const receivedHandoff=useRef(false);
  useEffect(()=>{
    try {
      const key=`smn-${p.profile || "wedding"}-studio-proof`;
      const pending = JSON.parse(sessionStorage.getItem(key) || "null");
      if(!pending || pending.projectId!==p.id) return;
      sessionStorage.removeItem(key);
      if(!/^art_[a-f0-9]{64}$/.test(pending.assetId) || pending.url!=="/api/wedding/artwork?id="+pending.assetId) return;
      const format=pending.orientation==="landscape"?"landscape":"portrait";
      const sourceId=pending.assetId;
      const source={assetId:sourceId,url:pending.url};
      receivedHandoff.current=true;formats.current={};setAsset(source);setOriginal(source);setOrientation(format);resetControls(pending.composition);setModified(true);setTool('Crop');
    } catch {}
  },[p.id,p.profile]);

  const restoredDraft = useRef(false);
  useEffect(()=>{
    try {
      if(receivedHandoff.current)return;
      const draft=readEditorDraft(sessionStorage.getItem(`smn-card-draft-${p.id}`),coverKey);
      if (draft) {
        formats.current=draft.formats;
        setOriginal(draft.source); setAsset(draft.source); setOrientation(draft.crop.orientation); resetControls(draft.crop); setModified(true);setTool('Crop');
      }
    } catch {} finally { restoredDraft.current=true; }
  },[p.id]);
  useEffect(()=>{
    if (!restoredDraft.current || !asset || !original || !modified) return;
    try { sessionStorage.setItem(`smn-card-draft-${p.id}`,JSON.stringify({version:1,coverKey:editBase.current,source:original,crop,formats:{...formats.current,[orientation]:crop}})); } catch {}
  },[p.id,asset,original,modified,orientation,fit,zoom,x,y,lettering,treatment]);

  const openStudio = async () => {
    if (!(await senderDraft.flush())) return;
    const fresh = await weddingRequest<{ project: Project }>("project");
    sessionStorage.setItem("wed-step-"+fresh.project.id,"0");
    sessionStorage.setItem(
      `smn-${fresh.project.profile || "wedding"}-studio-handoff`,
      JSON.stringify({
        id: fresh.project.id,
        revision: fresh.project.revision,
        profile: fresh.project.profile || "wedding",
        orientation,
      }),
    );
    location.assign(`/create/upload?returnTo=${fresh.project.profile || "wedding"}`);
  };

  const saveCover = async (cover: Cover) => {
    const saved = await mutate("saveProject", { revision: latest.current.revision, patch: { cover } });
    latest.current = saved.project as Project;
    setAsset(null);
    setOriginal(null);
    setProofView(null);setModified(false);setTool(null);
    try {
      if(original)sessionStorage.setItem(`smn-card-history-${p.id}`,JSON.stringify({version:1,coverKey:JSON.stringify([latest.current.cover.id,latest.current.cover.orientation,latest.current.cover.composition]),source:original,crop,formats:{...formats.current,[orientation]:crop}}));
    }catch{}
    try { sessionStorage.removeItem(`smn-card-draft-${p.id}`); } catch { /* Storage can be unavailable in private browsing. */ }
    notify("Your card front is saved.");
    requestAnimationFrame(() => preview.current?.scrollIntoView({block:"start"}));
  };

  const senderDraft = useReturnAddress(p, mutate, latest);
  async function commitFront(confirmDefault: boolean) {
    if (!(await senderDraft.flush())) throw new Error("Save your return address before continuing.");
    const current = latest.current;
    if (asset && editBase.current !== coverKey) throw new Error("The saved front changed. Cancel your edits and open the latest front.");
    if (!asset || !modified) {
      if (confirmDefault && current.cover.kind === "preset" && !current.measuredProgress?.frontSaved) {
        await saveCover({kind: "preset", id: current.cover.id, url: current.cover.url});
      }
      if(asset)cancelArtwork();
      return;
    }
    if (!visibleProof) throw new Error("Preview your card before accepting these changes.");
    await saveCover({kind: "upload", id: visibleProof.assetId, url: visibleProof.url, orientation});
    prepared.current = null;
  }
  async function previewCard(){
    if (!asset || !modified) {setProofView(null);setTool('Preview card');return;}
    if (editBase.current !== coverKey) throw new Error("This front has changed. Reload before preparing another proof.");
    const issue=textError;
    if(issue)throw new Error(issue);
    const source=original || asset;
    const key=draftKey;
    if(prepared.current?.key!==key){
      const sourceField=weddingArtworkPreset(source.assetId) ? {presetId:source.assetId} : {assetId:source.assetId};
      const controller = new AbortController();
      const timeout = setTimeout(()=>controller.abort(), 45000);
      const proof=await weddingRequest<Asset>("artwork", {
        method:"POST", signal:controller.signal, headers:{"Content-Type":"application/json"},
        body:JSON.stringify({action:"compose",...sourceField,...crop}),
      }).catch(error=>{
        if (controller.signal.aborted) throw new Error("Your proof took too long. Your edits are here. Choose Review card proof to retry.");
        throw error;
      }).finally(()=>clearTimeout(timeout));
      prepared.current={key,proof};
    }
    setProofView(prepared.current);setShowTrim(false);setTool('Preview card');
  }

  const flushFront = useRef<() => Promise<boolean>>(async () => true);
  flushFront.current = async () => {
    if (working.current || replacementFailed || waitingForProof) return false;
    if (asset && modified) {
      setError(`Tap “${primaryAction}” to ${needsProof ? "review your changes" : "save your front"} before leaving.`);
      return false;
    }
    let saved = false;
    await work(async () => { await commitFront(false); saved = true; });
    return saved;
  };
  useEffect(() => registerFlush(() => flushFront.current()), [registerFlush]);

  const activeFontId = p.handwriting || WEDDING_DEFAULT_FONT_ID;
  const allFonts = [...WEDDING_BRIDAL_FONTS,...Object.values(LEGACY_WEDDING_FONTS)];
  const shortlist = WEDDING_SELECTABLE_FONT_IDS;
  const suggested: readonly string[] = profile.suggestedFonts;
  const ordered = [...suggested.filter(id => shortlist.includes(id)), ...shortlist.filter(id => !suggested.includes(id))];
  const choices = ordered.map(id=>allFonts.find(f=>f.id===id)!);
  const isBridalFont = shortlist.includes(activeFontId);
  const previewSource = original || asset;
  const sourceUrl = previewSource ? (weddingArtworkPreset(previewSource.assetId) ? weddingArtworkPreset(previewSource.assetId,orientation)! : scopedStudioImage(`/api/wedding/artwork?id=${previewSource.assetId}&source=1`)) : "";
  useEffect(()=>setSourceSize({width:1,height:1}),[sourceUrl]);
  let letteringSvg = "";
  let textError=letteringIssue(lettering);
  if (lettering && letteringReady && !textError) {
    try { const canvas=orientation === "portrait" ? {width:1275,height:1650} : {width:1650,height:1275}; letteringSvg=renderLetteringSvg(layoutTreatment(lettering,treatment,canvas),canvas); } catch(e) {textError=errorMessage(e);}
  }
  const quality=cropGeometry(sourceSize,crop);
  const fallback=orientation==='landscape' && previewSource && weddingArtworkPreset(previewSource.assetId) && weddingArtworkPreset(previewSource.assetId,'landscape')===weddingArtworkPreset(previewSource.assetId,'portrait');
  const ratio = orientation === "portrait" ? 1275/1650 : 1650/1275;
  const imageRatio = sourceSize.width/sourceSize.height;
  const scale = fit === "cover" ? Math.max(ratio/imageRatio, 1) * zoom : Math.min(ratio/imageRatio, 1);
  const imageWidth = imageRatio * scale / ratio * 100;
  const imageHeight = scale * 100;
  return (
    <div className="wed-columns">
      <section ref={editor} className="wed-panel wed-cover-editor" style={viewportHeight?{'--wed-editor-height':`${viewportHeight}px`} as CSSProperties:undefined}>
        <h2>Your card preview</h2>
        <div ref={preview} id="wed-artwork-proof" className="wed-editor-preview" tabIndex={-1}>
          <CardFaces key={tool==='Preview card' ? `proof-${visibleProof?.assetId || p.cover.id}` : 'editing'} orientation={asset ? orientation : savedFormat} show={tool==='Preview card'?undefined:'Front'} trimGuide={tool==='Text' && showTrim} front={safePreview(tool==='Preview card' ? (visibleProof?.url || p.cover.url) : (asset?.url || p.cover.url))} note={sampleNote} font={p.handwriting} caption={tool==='Preview card' && visibleProof ? "Card proof · review before saving" : asset && modified ? "Live preview" : "Saved card front"}
            onFrontLoad={()=>{if(tool==="Preview card" && visibleProof)setLoadedFront(visibleProof.url);}}
            onFrontError={()=>{setLoadedFront("");setError("The front could not load. Reload or choose a different image to try again.");}}
            frontOverlay={asset && previewSource && !(tool==='Preview card' && (visibleProof || !modified)) ? <CropSurface active={tool==='Crop' && !busy && sourceSize.width>1} crop={crop} source={sourceSize} onChange={applyCrop}>
              <img key={sourceUrl} draggable={false} src={sourceUrl} alt="Live preview of your card front" onError={()=>setError("This image could not load. Your draft is kept. Retry by choosing another tool, or reload to try again.")} onLoad={e=>setSourceSize({width:e.currentTarget.naturalWidth,height:e.currentTarget.naturalHeight})} style={{width:`${imageWidth}%`,height:`${imageHeight}%`,left:`${(100-imageWidth)*(1+(fit === "contain" ? 0 : x))/2}%`,top:`${(100-imageHeight)*(1+(fit === "contain" ? 0 : y))/2}%`}} />
              {letteringSvg && <span className="wed-live-lettering" aria-label={lettering} dangerouslySetInnerHTML={{__html:letteringSvg}} />}
            </CropSurface> : undefined} />
          <div role="status" aria-atomic="true" className="wed-editor-status">
            {waitingForProof && <span>Loading your proof…</span>}
            {activity && <span>{activityLabels[activity]}</span>}
          </div>
          {(visibleProof?.warning || asset?.warning) && <p className="wed-notice" role="status">{visibleProof?.warning || asset?.warning}</p>}
        </div>
        <div className="wed-actions wed-choose-front">
          <button type="button" disabled={busy} onClick={()=>filePicker.current?.click()}>{p.profile==="kids"?"Upload a photo or drawing":"Upload your photo"}</button>
          <button type="button" disabled={busy} onClick={()=>{
            setTool("Change image");
            requestAnimationFrame(()=>{
              const list=designs.current;
              if(!list)return;
              list.open=true;
              list.querySelector("summary")?.focus({preventScroll:true});
              list.scrollIntoView({block:"start"});
            });
          }}>Browse designs</button>
        </div>
        <div className="wed-editor-toolbar" role="group" aria-label="Edit card front">
          {(['Crop','Format','Text','Preview card'] as const).map(label=><button key={label} type="button" disabled={busy} aria-pressed={tool===label} onClick={()=>{if(label==='Preview card'){void work(previewCard,"proof");}else{beginEditing();setTool(label);}}}>{label}</button>)}
        </div>
        <button className="wed-change-image" type="button" disabled={busy} aria-expanded={tool==='Change image'} onClick={()=>setTool(tool==='Change image'?(asset?'Crop':null):'Change image')}>Change image</button>
        {error && <div ref={problem} role="alert" className="wed-notice">{error} {needsAuth && <button onClick={signIn}>Sign in</button>}</div>}
        {replacementFailed && <div className="wed-notice">Try another image or <button type="button" onClick={()=>{setError("");setReplacementFailed(false);}}>Keep current front</button></div>}
        <div ref={controls} tabIndex={-1} className="wed-editor-controls">
        {tool==='Format' && <>
        <fieldset disabled={busy}><legend>Choose the folded card format</legend>
          <div className="wed-format-picker" role="group" aria-label="Card orientation">
            {(Object.keys(cardFormats) as FoldedOrientation[]).map(format=>
              <button type="button" key={format} aria-pressed={orientation===format} onClick={()=>void work(()=>changeFormat(format),"load")}>
                <span aria-hidden="true" className={"wed-format-icon "+format}/>
                <strong>{cardFormats[format].title}</strong><small>{cardFormats[format].size}<br/>{cardFormats[format].fold}</small>
              </button>)}
          </div>
        </fieldset>
        {fallback && <p className="wed-meta">This design uses its portrait original. Fit keeps the whole design; Crop lets you fill the wider card.</p>}
        </>}
        <div hidden={tool!=='Change image'}>
        <div
          className={`wed-dropzone${dragging ? " wed-dropzone-active" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            if (!busy) setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            if (busy) return;
            const f = e.dataTransfer.files?.[0];
            if (f) void uploadArtworkFile(f);
          }}
        >
          <strong>{profile.artworkLabel}</strong>
          <p className="wed-meta">
            Choose a finished design or photo. JPG, PNG, or WebP
            up to 15 MB.
          </p>
          <label className="wed-file-picker">
            {activity === "upload" ? "Uploading image…" : "Choose image"}
            <input
              ref={filePicker} type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void uploadArtworkFile(f);
              }}
            />
          </label>
        </div>

        </div>
        <div hidden={tool!=='Change image'}>
        <details open ref={designs}><summary>Choose a stationery design</summary>
        <div className="wed-thumbs">
          {galleryPresets.map((card) => (
            <button
              key={card.id}
              aria-pressed={(original?.assetId || p.cover.sourcePresetId || p.cover.id) === card.id}
              disabled={busy}
              onClick={() =>
                void work(() => preparePreset(card,orientation),"load")
              }
            >
              <img src={card.url} loading="lazy" decoding="async" alt="" />
              {card.title}
            </button>
          ))}
        </div>

        </details>
        {studio.state === "active" && (
          <div className="wed-actions">
            <button disabled={busy} onClick={() => void work(openStudio,"load")}>
              Open my account Upload Studio
            </button>
          </div>
        )}

        </div>
        {asset && tool==='Crop' && <fieldset disabled={busy}>
          <legend>Crop your image</legend>
          <div className="wed-crop-options" role="group" aria-label="Image fit">
            <button type="button" aria-pressed={fit==='contain'} onClick={()=>applyCrop(fitCrop(crop))}>Fit whole photo</button>
            <button type="button" aria-pressed={fit==='cover'} onClick={()=>applyCrop({...crop,fit:'cover'})}>Fill card</button>
          </div>
          <p className="wed-meta">{fit==="contain" ? "Your whole image is visible. Choose Fill card to zoom or move it." : "Drag, pinch, or use the arrow keys to position the image."}</p>
          {fit==="cover" && <label>Zoom · {zoom.toFixed(2)}×<input type="range" min="1" max="3" step=".01" value={zoom} onChange={e=>applyCrop({...crop,fit:'cover',zoom:+e.target.value})}/></label>}
          {fit==='cover' && <div className="wed-mini-grid">{([['Horizontal position',x,setX],['Vertical position',y,setY]] as const).map(([label,value,set])=><label key={label}>{label}<input type="range" min="-1" max="1" step=".02" value={value} onChange={e=>{set(+e.target.value);setModified(true);}}/></label>)}</div>}
          {sourceSize.width>1 && quality.ppi<200 && <p className="wed-notice" role="status">This crop may look soft in print (about {quality.ppi} ppi). Try less zoom or Fit whole photo. Your prepared proof includes the final quality check.</p>}
        </fieldset>}
        {asset && tool==='Text' && <fieldset disabled={busy}>
          <legend>Front lettering</legend>
          <label>Optional front lettering<textarea rows={3} value={lettering} aria-invalid={!!textError} aria-describedby="wed-lettering-help" placeholder={p.occasion?'A Christmas thank-you':p.profile==='kids'?'Thank you for celebrating!':'A note for you'} onChange={e=>{setLettering(e.target.value);setModified(true);}}/></label>
          <p className="wed-meta" id="wed-lettering-help">Up to 40 characters on three lines. Your words print exactly as entered.</p>
          <div className="wed-lettering-styles" role="group" aria-label="Lettering style">
            {([['classic-serif','Classic serif'],['gentle-arch','Gentle arch'],['playful-stack','Playful stack']] as const).map(([id, label]) =>
              <button key={id} type="button" aria-pressed={treatment===id}
                onClick={()=>{setTreatment(id);setModified(true);}}>{label}</button>
            )}
          </div>
          {textError && <p className="wed-notice" role="alert">{textError} Edit your words or choose another style, then prepare a new proof.</p>}
          {!letteringReady && <button type="button" onClick={()=>void work(async()=>{await loadCoverLettering();setLetteringReady(true);},"load")}>Retry lettering preview</button>}
          <label className="wed-safe-toggle"><input type="checkbox" checked={showTrim} onChange={e=>setShowTrim(e.target.checked)}/>Show trim guide</label>
          {showTrim && <p className="wed-meta">Keep lettering inside the line, ¼ inch from trim. The line will not print.</p>}
        </fieldset>}
        {tool==='Crop' && fit==='cover' && <p className="wed-meta">Fill may trim the edges. Choose Fit whole photo to keep the entire image.</p>}
        {tool==='Preview card' && <p className="wed-meta" role="status">{visibleProof?'Check the front, inside and back. You can still edit your card.':'Your saved front is shown. Compare all three sides before continuing.'}</p>}
        </div>

        <div className="wed-actions">
          <div className="wed-front-next">
            <span className="wed-front-hint">
              {activity === "upload" || activity === "generate" ? "Next, review your card proof" :
                needsProof || activity === "proof" ? "Then save your card and " + nextStep :
                visibleProof ? "Happy with your proof?" : "Up next · Your people"}
            </span>
            <button type="button" className="wed-primary" disabled={busy || waitingForProof || replacementFailed} onClick={() => void work(async () => {
              if (needsProof) { await previewCard(); return; }
              await commitFront(true);
              await onContinue?.();
            }, needsProof ? "proof" : "save")}>
              {activity ? activityLabels[activity] : primaryAction}
            </button>
          </div>
          {asset && <button disabled={busy} onClick={cancelArtwork}>Cancel changes</button>}
        </div>
        <details>
          <summary>Create a custom cover with AI</summary>
          <fieldset
            disabled={!state.actor.verified || busy || meta.available === false}
          >
            <label>
              Describe your design or photo treatment
              <textarea
                value={prompt}
                maxLength={1000}
                onChange={(e) => {
                  setPrompt(e.target.value);
                  setConsent(false);
                  setAiIntent(crypto.randomUUID());
                }}
              />
            </label>
            {meta.provider && (
              <p className="wed-meta">
                AI cover helper.{" "}
                {asset
                  ? "Your selected photo and description will be shared to generate a cover."
                  : "Only your design description will be shared to generate a cover."}
              </p>
            )}
            <label>
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              Share this description{asset ? " and the selected photo" : ""} to
              generate a cover.
            </label>
          </fieldset>
          {!state.actor.verified ? (
            <button type="button" onClick={signIn}>
              Sign in to use AI helper
            </button>
          ) : (
            <button
              type="button"
              disabled={
                busy ||
                !consent ||
                !prompt.trim() ||
                meta.available === false ||
                meta.remaining?.images === 0 ||
                !meta.provider
              }
              onClick={() =>
                void work(async () => {
                  const a = await postWedding<Asset>("ai", {
                    action: "image",
                    orientation,
                    prompt,
                    assetId: asset?.assetId,
                    consent: true,
                    idempotencyKey: aiIntent,
                  });
                  formats.current={};setAsset({...a,orientation});setOriginal(a);resetControls(a.composition);setModified(true);setTool("Crop");
                  void refreshAI();
                  setConsent(false);
                  setAiIntent(crypto.randomUUID());
                }, "generate")
              }
            >
              Generate artwork
            </button>
          )}
          {meta.available === false && (
            <p className="wed-notice">
              AI artwork is temporarily unavailable. You can still upload a
              finished front or choose a design.
            </p>
          )}
          {meta.remaining && (
            <p className="wed-meta">
              {pluralize(meta.remaining.images, "artwork request")} remaining
              {meta.resetsAt
                ? " · resets " + new Date(meta.resetsAt).toLocaleString()
                : ""}
            </p>
          )}
        </details>
      </section>

      <section className="wed-note">
        <h2>On every card</h2>

        <h3>Handwriting style</h3>
        <p className="wed-meta">
          Your message is written in real pen and ink. Approvals cover your words.
          Changing handwriting can change line breaks. Check the fit again in Your words.
        </p>
        <div role="radiogroup" aria-label="Handwriting style">
          <div className="wed-font-grid">
                {choices.map((font) => {
                  const checked = activeFontId === font.id;
                  return (
                    <button
                      key={font.id}
                      type="button"
                      role="radio"
                      aria-checked={checked}
                      className="wed-font-swatch"
                      disabled={busy}
                      onClick={() =>
                        void work(async () => {
                          if (!(await senderDraft.flush())) return;
                          const saved = await mutate("saveProject", {
                            revision: latest.current.revision,
                            patch: { handwriting: font.id },
                          });
                          latest.current = saved.project as Project;
                        })
                      }
                    >
                      <span
                        className="wed-font-sample"
                        style={{ fontFamily: font.cssFontFamily }}
                      >
                        {p.occasion ? "Thank you for Christmas!" : p.profile === "corporate" ? "Thinking of you" : p.profile === "kids" ? "Thanks for coming!" : "Thank you so much"}
                      </span>
                      <span className="wed-font-head">
                        <span className="wed-font-label">
                          {font.displayName}
                        </span>
                        {checked && (
                          <span className="wed-font-check">✓ Selected</span>
                        )}
                      </span>
                      <span className="wed-font-vibe">{font.vibe}</span>
                    </button>
                  );
                })}
          </div>
        </div>
        {!isBridalFont && (
          <p className="wed-meta">
            Current style: {weddingFontDisplayName(activeFontId)} (saved from an
            earlier session — choose any style above to switch).
          </p>
        )}

        <h3>Inside pen &amp; ink preview</h3>
        <p className="wed-meta">{state.households.length
          ? "Showing the note for the first recipient on your list."
          : "Your shared wording will appear here as you write."}</p>
        <pre
          className="wed-letter wed-letter-preview"
          style={{ fontFamily: handFont(activeFontId) }}
        >
          {sampleNote || "Your note will appear here."}
        </pre>

        <ReturnAddress senderDraft={senderDraft} font={handFont(activeFontId)} />
      </section>
    </div>
  );
}
