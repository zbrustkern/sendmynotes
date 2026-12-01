"use client";
import { useEffect, useRef, useState } from "react";
import type {ArtworkComposition} from "@/lib/wedding/artwork-policy";
import type {FoldedOrientation} from "@/lib/handwrytten-text-policy";
import {CardFaces,cardFormats} from "./CardFaces";
import {studioProfile} from '@/lib/wedding/profiles';
import { useAuth } from "@/context/AuthContext";
import { useUploadStudioAccess } from "@/lib/upload/useUploadStudioAccess";
import {
  LEGACY_WEDDING_FONTS,
  WEDDING_BRIDAL_FONTS,
  WEDDING_DEFAULT_FONT_ID,
  WEDDING_FONT_CATEGORIES,
  weddingFontCssFamily,
  weddingFontDisplayName,
} from "@/lib/wedding/fonts";
import { AddressFields } from "./AddressFields";
import { SaveStatus, useWeddingDraft } from "./useWeddingDraft";
import { trackWeddingFunnelEvent } from "@/lib/wedding/attribution-client";
import {
  blankAddress,
  noteFor,
  errorMessage,
  pluralize,
  postWedding,
  safePreview,
  weddingRequest,
  WeddingRequestError,
  type Cover,
  type PanelProps,
  type Project,
  type Sender,
} from "./client";

const presets = [
  {
    id: "preset-thankyou-laurel",
    title: "Laurel wreath",
    url: "/presets/thank-you-laurel-wreath.jpg",
  },
  {
    id: "preset-thankyou-botanical",
    title: "Botanical",
    url: "/presets/thank-you-botanical.jpg",
  },
  {
    id: "preset-love-roses",
    title: "Garden roses",
    url: "/presets/love-roses.jpg",
  },
];

export const handFont = weddingFontCssFamily;

const BRIDAL_SAMPLE_NOTE =
  "Dear Aunt Sarah,\n\nThank you so much for celebrating with us and for the lovely linen napkins. We think of you every time we set the table!\n\nWith love,\nClaire & Jordan";

type Asset = { assetId: string; url: string; orientation?: FoldedOrientation; composition?:ArtworkComposition; warning?:string };
type Meta = {
  provider?: string;
  model?: string;
  imageModel?: string;
  available?: boolean;
  imageStepUpRequired?: boolean;
  remaining?: { images: number };
  resetsAt?: number;
};

export function CardPanel({
  state,
  mutate,
  notify,
  signIn,
  registerFlush,
}: { registerFlush: (cb: () => Promise<boolean>) => () => void } & PanelProps) {
  const p = state.project;
  const latest = useRef(p);
  latest.current = p;
  const savedFormat = p.cover.orientation || "portrait";
  const savedCrop = p.cover.composition;
  const [orientation,setOrientation] = useState<FoldedOrientation>(savedFormat);
  useEffect(()=>setOrientation(savedFormat),[savedFormat]);
  const sampleNote = state.households[0] ? noteFor(p,state.households[0]) : [p.sharedBody,p.signOff].filter(Boolean).join("\n\n");
  const profile = studioProfile(p.profile);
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
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [needsAuth, setNeedsAuth] = useState(false),
    [meta, setMeta] = useState<Meta>({});
  const [modified, setModified] = useState(false);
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

  async function work(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNeedsAuth(false);
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
      setNeedsAuth(
        e instanceof WeddingRequestError &&
          (e.code === "ai_sign_in_required" || e.code === "unauthorized"),
      );
    } finally {
      setBusy(false);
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
    const a = await intake(file,orientation);
    setOriginal(a);setAsset(a);resetControls();
  });
  async function compose(source:Asset,format:FoldedOrientation){
    const a = await postWedding<Asset>("artwork",{action:"compose",assetId:source.assetId,orientation:format,
      fit,zoom:fit==="contain"?1:zoom,x:fit==="contain"?0:x,y:fit==="contain"?0:y,lettering:{text:lettering,treatment}});
    setAsset({...a,orientation:format});setModified(false);
  }
  async function changeFormat(format:FoldedOrientation){
    if(format===orientation) return;
    const source = original || (p.cover.kind==="upload"?{assetId:p.cover.id,url:p.cover.url}:null);
    if(source){
      if(!original && savedCrop){
        const next=await postWedding<Asset>("artwork",{action:"compose",assetId:source.assetId,...savedCrop,orientation:format});
        setAsset({...next,orientation:format});resetControls(savedCrop);
      } else await compose(source,format);
      setOriginal(source);
    } else {
      const preset=presets.find(item=>item.id===p.cover.id);
      if(!preset) throw new Error("Upload a card front to change its format.");
      await preparePreset(preset,format);
    }
    setOrientation(format);
  }
  async function preparePreset(card:typeof presets[number], format:FoldedOrientation){
    const proof=await postWedding<Asset>("artwork",{action:"compose",presetId:card.id,orientation:format,fit:"contain",zoom:1,x:0,y:0,lettering:""});
    const a={...proof,orientation:format};
    setAsset(a);setOriginal(a);resetControls();
  }
  function cancelArtwork(){
    setAsset(null);setOriginal(null);setOrientation(savedFormat);resetControls(savedCrop);
  }

  useEffect(()=>{
    try {
      const key=`smn-${p.profile || "wedding"}-studio-proof`;
      const pending = JSON.parse(sessionStorage.getItem(key) || "null");
      if(!pending || pending.projectId!==p.id) return;
      sessionStorage.removeItem(key);
      if(!/^art_[a-f0-9]{64}$/.test(pending.assetId) || pending.url!=="/api/wedding/artwork?id="+pending.assetId) return;
      const format=pending.orientation==="landscape"?"landscape":"portrait";
      setAsset(pending);setOriginal(pending);setOrientation(format);resetControls(pending.composition);
    } catch {}
  },[p.id,p.profile]);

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
    if (!(await senderDraft.flush())) return;
    await mutate("saveProject", { revision: latest.current.revision, patch: { cover } });
    trackWeddingFunnelEvent("wedding_cover_saved", {
      coverKind: cover.kind,
      presetId: cover.kind === "preset" ? cover.id : undefined,
      projectId: p.id,
    });
    setAsset(null);
    setOriginal(null);
    notify("Your card front is saved.");
  };

  const senderDraft = useWeddingDraft<Sender>(
    p.returnAddress || {
      ...blankAddress,
      country: "US",
      firstName: "",
      lastName: "",
    },
    p.revision,
    async (value, revision) => {
      const r = await mutate("saveProject", {
        revision,
        patch: { returnAddress: { ...value, country: "US" } },
      });
      return (r.project as Project).revision;
    },
  );
  useEffect(
    () => registerFlush(async()=>{
      if (asset || busy) {
        setError(busy ? "Your card is being prepared. Continue when the proof is ready." : "Save this card front or cancel your changes before continuing.");
        document.getElementById("wed-artwork-proof")?.focus(); return false;
      }
      return senderDraft.flush();
    }),
    [registerFlush, senderDraft.flush, asset, busy],
  );

  const activeFontId = p.handwriting || WEDDING_DEFAULT_FONT_ID;
  const allFonts = [...WEDDING_BRIDAL_FONTS,...Object.values(LEGACY_WEDDING_FONTS)];
  const suggestions:readonly string[] = profile.suggestedFonts;
  const fontGroups = p.profile && p.profile !== 'wedding' ? [
    {label:'Suggested for '+profile.label.toLowerCase(),choices:suggestions.map(id=>allFonts.find(f=>f.id===id)!)},
    {label:'More handwriting styles',choices:allFonts.filter(f=>!suggestions.includes(f.id))},
  ] : WEDDING_FONT_CATEGORIES.map(label=>({label,choices:WEDDING_BRIDAL_FONTS.filter(f=>f.category===label)}));
  const isBridalFont = fontGroups.some(g=>g.choices.some(f=>f.id===activeFontId));

  const returnName = [senderDraft.value.firstName, senderDraft.value.lastName]
    .filter(Boolean)
    .join(" ")
    .trim();
  const returnReady = Boolean(
    returnName &&
      senderDraft.value.address1?.trim() &&
      senderDraft.value.city?.trim() &&
      senderDraft.value.state?.trim() &&
      senderDraft.value.zip?.trim(),
  );
  const returnPreviewText = [
    returnName || "Your name",
    senderDraft.value.address1?.trim() || "123 Maple Street",
    senderDraft.value.address2?.trim(),
    [
      senderDraft.value.city?.trim() || "Chicago",
      senderDraft.value.state?.trim() || "IL",
      senderDraft.value.zip?.trim() || "60601",
    ]
      .filter(Boolean)
      .join(" "),
  ]
    .filter(Boolean)
    .join("\n");

  return (
    <div className="wed-columns">
      <section className="wed-panel">
        <h2>Your card front</h2>
        <fieldset disabled={busy}><legend>Choose the folded card format</legend>
          <div className="wed-format-picker" role="group" aria-label="Card orientation">
            {(Object.keys(cardFormats) as FoldedOrientation[]).map(format=>
              <button type="button" key={format} aria-pressed={orientation===format} onClick={()=>void work(()=>changeFormat(format))}>
                <span aria-hidden="true" className={"wed-format-icon "+format}/>
                <strong>{cardFormats[format].title}</strong><small>{cardFormats[format].size}<br/>{cardFormats[format].fold}</small>
              </button>)}
          </div>
        </fieldset>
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
          <label>
            Choose image
            <input
              type="file"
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

        {asset && (
          <>
            <div id="wed-artwork-proof" tabIndex={-1}>
              <CardFaces orientation={asset.orientation || orientation} front={safePreview(asset.url)} note={sampleNote} font={p.handwriting} caption={modified?"Previous proof · update to see your edits":"Prepared card front"}/>
              {asset.warning && <p className="wed-notice" role="status">{asset.warning}</p>}
              {modified && <p className="wed-notice" role="status">Your settings have changed. Update the proof to see the finished front.</p>}
            </div>
            <fieldset disabled={busy}>
              <legend>Fit and lettering</legend>
              <label>
                Fit
                <select
                  aria-label="Fit"
                  value={fit}
                  onChange={(e) => {
                    setFit(e.target.value === "cover" ? "cover" : "contain");
                    setModified(true);
                  }}
                >
                  <option value="cover">Fill and crop</option>
                  <option value="contain">Fit entire image</option>
                </select>
              </label>
              {fit==="cover" && <>
              <label>
                Zoom
                <input
                  type="range"
                  min="1"
                  max="2"
                  step=".05"
                  value={zoom}
                  onChange={(e) => {
                    setZoom(+e.target.value);
                    setModified(true);
                  }}
                />
              </label>
              <div className="wed-mini-grid">
                {(
                  [
                    ["Horizontal position", x, setX],
                    ["Vertical position", y, setY],
                  ] as const
                ).map(([label, v, set]) => (
                  <label key={label}>
                    {label}
                    <input
                      type="range"
                      min="-1"
                      max="1"
                      step=".05"
                      value={v}
                      onChange={(e) => {
                        set(+e.target.value);
                        setModified(true);
                      }}
                    />
                  </label>
                ))}
              </div>
              </>}
              <label>
                Optional front lettering
                <input
                  maxLength={40}
                  placeholder={p.profile === "corporate" ? "A message from our team" : p.profile === "kids" ? "Thank you for celebrating!" : "Thank you · Claire & Jordan · Oct 12"}
                  value={lettering}
                  onChange={(e) => {
                    setLettering(e.target.value);
                    setModified(true);
                  }}
                />
              </label>
            </fieldset>
            <div className="wed-actions">
              <button
                className="wed-primary"
                disabled={busy}
                onClick={() =>
                  void work(async () => {
                    if(modified) {await compose(original || asset,orientation);return;}
                    await saveCover({kind:"upload",id:asset.assetId,url:asset.url,orientation});
                  })
                }
              >
                {modified ? "Update print proof" : "Save reviewed card front"}
              </button>
              <button
                disabled={busy}
                onClick={cancelArtwork}
              >
                Cancel changes
              </button>
            </div>
          </>
        )}

        {!asset && <div id="wed-artwork-proof" tabIndex={-1}>
          <CardFaces orientation={savedFormat} front={safePreview(p.cover.url)} note={sampleNote} font={p.handwriting} caption="Saved card front"/>
          {p.cover.kind==="upload" && <button type="button" disabled={busy} onClick={()=>{
            const current={assetId:p.cover.id,url:p.cover.url,orientation:savedFormat};
            setAsset(current);setOriginal(current);resetControls(savedCrop);
          }}>Edit saved front</button>}
        </div>}
        <details><summary>Choose a stationery design</summary>
        <div className="wed-thumbs">
          {presets.map((card) => (
            <button
              key={card.id}
              aria-pressed={p.cover?.id === card.id}
              disabled={busy}
              onClick={() =>
                void work(() => preparePreset(card,orientation))
              }
            >
              <img src={card.url} alt="" />
              {card.title}
            </button>
          ))}
        </div>

        </details>
        {studio.state === "active" && (
          <div className="wed-actions">
            <button disabled={busy} onClick={() => void work(openStudio)}>
              Open my account Upload Studio
            </button>
          </div>
        )}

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
                AI cover helper
                {meta.imageModel || meta.model
                  ? ` · ${meta.imageModel || meta.model}`
                  : ""}
                .{" "}
                {asset
                  ? "Your selected photo and description will be shared."
                  : "Only the design description will be shared."}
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
                  setAsset({...a,orientation});setOriginal(a);resetControls(a.composition);
                  void refreshAI();
                  setConsent(false);
                  setModified(false);
                  setAiIntent(crypto.randomUUID());
                })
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
        {error && (
          <div role="alert" className="wed-notice">
            {error} {needsAuth && <button onClick={signIn}>Sign in</button>}
          </div>
        )}
        {busy && <p role="status">Preparing your card…</p>}
      </section>

      <section className="wed-note">
        <h2>On every card</h2>

        <h3>Handwriting style</h3>
        <p className="wed-meta">
          Written with real ballpoint ink on 120 lb vellum A2 cards.
        </p>
        <div role="radiogroup" aria-label="Handwriting style">
          {fontGroups.map(({label:category,choices}) => (
            <div key={category}>
              <h4 className="wed-font-group-title">{category}</h4>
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
                          await mutate("saveProject", {
                            revision: p.revision,
                            patch: { handwriting: font.id },
                          });
                        })
                      }
                    >
                      <span
                        className="wed-font-sample"
                        style={{ fontFamily: font.cssFontFamily }}
                      >
                        Thank you so much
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
          ))}
        </div>
        {!isBridalFont && (
          <p className="wed-meta">
            Current style: {weddingFontDisplayName(activeFontId)} (saved from an
            earlier session — choose any style above to switch).
          </p>
        )}

        <h3>Inside pen &amp; ink preview</h3>
        <pre
          className="wed-letter wed-letter-preview"
          style={{ fontFamily: handFont(activeFontId) }}
        >
          {!p.profile || p.profile === "wedding" ? BRIDAL_SAMPLE_NOTE : `Dear Robin,\n\n${profile.sampleBody}\n\n${profile.sampleSignOff}`}
        </pre>

        <details open={!returnReady}>
          <summary>
            <span>Your return address</span>
            <span
              className={
                returnReady
                  ? "wed-pill wed-pill-ready"
                  : "wed-pill wed-pill-warn"
              }
            >
              {returnReady ? `${returnName} ✓` : "Required before mailing"}
            </span>
          </summary>
          <div
            className="wed-return-preview"
            style={{ fontFamily: handFont(activeFontId) }}
            aria-label="Live return address preview"
          >
            {returnPreviewText}
          </div>
          <div className="wed-mini-grid">
            <label>
              Names on your envelope
              <input
                placeholder="e.g., Claire & Jordan Miller or The Millers"
                value={senderDraft.value.firstName}
                onChange={(e) =>
                  senderDraft.update({
                    ...senderDraft.value,
                    firstName: e.target.value,
                  })
                }
              />
            </label>
            <label>
              Last name (optional — skip if included above)
              <input
                value={senderDraft.value.lastName}
                onChange={(e) =>
                  senderDraft.update({
                    ...senderDraft.value,
                    lastName: e.target.value,
                  })
                }
              />
            </label>
          </div>
          <AddressFields
            domestic
            value={senderDraft.value}
            onChange={(a) => senderDraft.update({ ...senderDraft.value, ...a })}
          />
          <SaveStatus
            draft={senderDraft}
            other={
              <p>
                {Object.values(senderDraft.server).filter(Boolean).join(", ")}
              </p>
            }
          />
        </details>
      </section>
    </div>
  );
}
