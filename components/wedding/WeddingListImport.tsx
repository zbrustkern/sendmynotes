"use client";
import { useEffect, useRef, useState } from "react";
import {
  canonicalFields,
  maxWeddingFileBytes,
  type FieldMapping,
  type WeddingImportPreview,
  type WeddingImportRow,
} from "@/lib/wedding/import-contract";
import {importWording, importNotePreview, incomingDetailsDiffer} from "@/lib/wedding/import-wording";
import type {WeddingProject} from "@/lib/wedding/domain";
import { reviewImport, recipientKey, importAddress } from "@/lib/wedding/recipient-review";
import { prepareWeddingAiExcerpt } from "@/lib/wedding/ai-schema";
import { errorMessage, pluralize, postWedding, weddingRequest } from "./client";

import {studioProfile, type StudioProfileId} from '@/lib/wedding/profiles';
const baseFields = {
  sourceId: "Stable row ID",
  firstName: "First name",
  lastName: "Last name",
  additionalGuest: "Additional guest",
  envelopeName: "Name on envelope",
  insideNames: "Greeting name inside",
  street1: "Street address",
  street2: "Apartment or unit",
  city: "City",
  state: "State or region",
  zip: "Postal code",
  country: "Country",
  gift: "Gift",
  giver: "Gift giver",
  giftId: "Gift ID",
  body: "Message (body or complete letter)",
  status: "Thank-you status",
};
const editFields = [
  "envelopeName",
  "insideNames",
  "gift",
  "body",
  "street1",
  "street2",
  "city",
  "state",
  "zip",
  "country",
] as const;

type ExistingHousehold = {
  sourceHouseholdId?: string;
  envelopeName: string;
  insideName: string;
  greeting?: string | null;
  signOffOverride?: string | null;
  gift: string;
  bodyOverride: string | null;
  address: {
    address1: string;
    address2: string;
    city: string;
    state: string;
    zip: string;
    country: string;
  };
};

type Props = {
  profile?:StudioProfileId;
  projectId?:string;
  project:WeddingProject;
  existingHouseholds?: ExistingHousehold[];
  onApply: (rows: WeddingImportRow[], importId: string) => Promise<void>;
  onClose?: () => void;
  headers?: () => Promise<Record<string, string>>;
  verified?: boolean;
  onSignIn?: () => void;
  focusPaste?: boolean;
  onPasteFocused?: () => void;
};

function proseRow(id: string, source: string): WeddingImportRow {
  return {
    id,
    source,
    sourceId: "",
    sources: [source],
    envelopeName: "",
    insideNames: "",
    firstName: "",
    lastName: "",
    street1: "",
    street2: "",
    city: "",
    state: "",
    zip: "",
    country: "",
    gift: "",
    body: "",
    alreadyThanked: false,
    guestCount: 1,
    issues: ["Review the envelope name and address."],
  };
}

function rowLabel(row: WeddingImportRow) {
  return row.envelopeName || row.source;
}

export default function WeddingListImport({
  onApply,
  onClose,
  profile = "wedding",
  projectId,
  project,
  existingHouseholds = [],
  verified = false,
  onSignIn,
  focusPaste = false,
  onPasteFocused,
}: Props) {
  const studio=studioProfile(profile);
  const fields=profile==='corporate'?{...baseFields,additionalGuest:'Additional recipient',gift:'Personal detail',giver:'Contact',giftId:'Detail ID',status:'Card status'}:baseFields;
  const previewKey=projectId?'smn-import-preview-'+projectId:'smn-wedding-import-preview';
  const [file, setFile] = useState<File | null>(null),
    [paste, setPaste] = useState(""),
    [pasteFormat, setPasteFormat] = useState("tsv"),
    [pasteOpen, setPasteOpen] = useState(focusPaste);
  const [preview, setPreview] = useState<WeddingImportPreview | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [rows, setRows] = useState<WeddingImportRow[]>([]),
    [rowId, setRowId] = useState(""),
    [sheetNames, setSheetNames] = useState<string[]>([]);
  const [maps, setMaps] = useState<Record<string, FieldMapping>>({}),
    [sourceIndex, setSourceIndex] = useState<number | null>(null);
  const [excerpt, setExcerpt] = useState(""),
    [deferred, setDeferred] = useState<number[]>([]),
    [includeUS, setIncludeUS] = useState(true);
  const [assigned, setAssigned] = useState<Record<string, string>>({}),
    [smart, setSmart] = useState<
      { name: string; gift: string; memory: string }[]
    >([]);
  const [meta, setMeta] = useState<{ provider?: string; model?: string }>({}),
    [consent, setConsent] = useState(false);
  const aiKeys = useRef(new Map<string, string>()),
    mounted = useRef(true),
    pasteRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    mounted.current = true;
    void weddingRequest<{ provider?: string; model?: string }>("ai")
      .then((m) => mounted.current && setMeta(m))
      .catch(() => {});
    return () => {
      mounted.current = false;
    };
  }, []);

  useEffect(() => {
    if (!focusPaste) return;
    if (!pasteOpen) {
      setPasteOpen(true);
      return;
    }
    const field = pasteRef.current;
    if (!field || busy) return;
    field.focus({ preventScroll: true });
    field.scrollIntoView({ block: "center" });
    onPasteFocused?.();
  }, [focusPaste, pasteOpen, busy, onPasteFocused]);

  const aiKey = (scope: string) => {
    const existing = aiKeys.current.get(scope);
    if (existing) return existing;
    const k = crypto.randomUUID();
    aiKeys.current.set(scope, k);
    return k;
  };

  async function work(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  useEffect(()=>{
    if(error) document.getElementById("wed-import-error")?.scrollIntoView({block:"center"});
    else if(preview) document.getElementById("wed-import-review")?.scrollIntoView({block:"start"});
  },[error,preview]);

  function show(p: WeddingImportPreview, selected?: string[]) {
    setPreview(p);
    setRows(p.rows);
    setMaps(Object.fromEntries(p.sheets.map((s) => [s.name, s.mapping])));
    setSheetNames(selected || p.sheets.map((s) => s.name));
    setRowId("");
    setSourceIndex(null);
    setExcerpt("");
    setSmart([]);
    setConsent(false);
    setDeferred([]);
    setAssigned({});
    setIncludeUS(true);
  }

  async function upload(body: File | string, format: string) {
    if (!["csv", "tsv", "vcf", "txt", "xlsx"].includes(format))
      throw Error("Choose CSV, TSV, vCard, plain text or XLSX.");
    if (
      (typeof body === "string" ? new Blob([body]).size : body.size) >
      maxWeddingFileBytes
    )
      throw Error("Choose a list up to 5 MB.");
    const p = await weddingRequest<WeddingImportPreview>(
      "import?format=" + format,
      {
        method: "POST",
        body,
        headers: { "Content-Type": "application/octet-stream" },
      },
    );
    show(p);
    try {
      sessionStorage.setItem(previewKey, p.importId);
    } catch {}
  }

  async function restore() {
    let id = "";
    try {
      id = sessionStorage.getItem(previewKey) || "";
    } catch {}
    if (!id)
      throw Error(
        "No recent file preview on this device. Choose a file to start.",
      );
    show(
      await weddingRequest<WeddingImportPreview>(
        "import?id=" + encodeURIComponent(id),
      ),
    );
  }

  function choosePassage(i: number) {
    setSourceIndex(i);
    setExcerpt("");
    setSmart([]);
    setConsent(false);
    setRowId("");
  }

  const putRow = (r: WeddingImportRow) => {
    setRows((current) =>
      current.some((x) => x.id === r.id)
        ? current.map((x) => (x.id === r.id ? r : x))
        : [...current, r],
    );
    setRowId(r.id);
  };

  function startManual() {
    if (sourceIndex === null) return;
    const id = "prose_" + (preview?.importId.slice(0, 16) || "") + "_" + sourceIndex;
    const existing = rows.find((r) => r.id === id);
    const newRow = existing || proseRow(id, "Passage " + (sourceIndex + 1));
    putRow(newRow);
    setDeferred((d) => d.filter((n) => n !== sourceIndex));
  }

  const review = reviewImport(rows, existingHouseholds, includeUS);
  const matches = review.flatMap(({row,existing,duplicate}) => {
    if (!existing || duplicate) return [];
    const prior = existingHouseholds.find(r => r.sourceHouseholdId === row.sourceId ||
      r.sourceHouseholdId === row.id || recipientKey(r.envelopeName,r.address) === recipientKey(row.envelopeName,importAddress(row)));
    if (!prior) return [];
    const changed=incomingDetailsDiffer(row,prior);
    return [{id:row.id,name:prior.envelopeName,changed}];
  });
  const additions = review.filter(item => !item.existing && !item.duplicate);
  const repeatedRows = review.filter(item => item.duplicate);
  const preserved = review.filter(item => item.existing);
  const usRows = additions.filter(item => item.likelyUS);
  const overCapacity = existingHouseholds.length + additions.length > 250;
  const current = rows.find((r) => r.id === rowId);
  const prepared = prepareWeddingAiExcerpt(excerpt);
  const permittedSmart = Boolean(meta.provider && meta.model);

  async function apply() {
    if (!preview) return;
    if (!additions.length || overCapacity) return;
    if (additions.some(({row})=>importWording(row).conflict)) throw Error("Choose which greeting to use for each conflicting note.");
    let selected = additions.map(({row}) => ({
      ...row,
      firstName: row.firstName || row.envelopeName,
      sourceId: row.sourceId && rows.filter(other => other.sourceId===row.sourceId).length > 1 ? row.id : row.sourceId,
    }));
    if (selected.some((r) => !r.envelopeName.trim()))
      throw Error(
        "Give each selected recipient an envelope name, or leave its passage for later.",
      );
    for (const x of preview.exceptions) {
      if (!x.gift || !assigned[x.source]) continue;
      selected = selected.map((r) =>
        r.id === assigned[x.source]
          ? {
              ...r,
              gift: [r.gift, x.gift].filter(Boolean).join("; "),
              sources: [...r.sources, x.source],
            }
          : r,
      );
    }
    // Stable guest IDs preserve prior edits. Identical reviews replay safely.
    const hash = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(JSON.stringify(selected)),
    );
    const version = Array.from(new Uint8Array(hash).slice(0, 12), (v) =>
      v.toString(16).padStart(2, "0"),
    ).join("");
    await onApply(selected, preview.importId + "_" + version);
  }

  return (
    <div className="wed-list-import">
      <h3>Import your {studio.list}</h3>
      <p className="wed-meta">Only share your private project with people you trust. Importing your list never sends a card.</p>
      <p className="wed-meta">
        {profile === "wedding" ? "Use an export from Zola, The Knot, Joy or Minted, or choose a spreadsheet." : "Choose a spreadsheet with names, addresses and optional personal notes."} CSV, TSV, XLSX, VCF and text files up to 5 MB.
      </p>
      <div className="wed-actions">
        <a className="wed-button" href="/templates/recipient-list-template.csv" download>
          Download CSV template
        </a>
      </div>
      <p className="wed-meta">
        Replace the example rows with your {studio.recipient}s. Give each row a unique Row ID
        and keep it the same if you import that person again. Format postal codes
        as text to keep leading zeros.
      </p>
      <p className="wed-meta">
        Leave the message blank to use your shared note. A message body uses the inside greeting and shared closing. A complete letter keeps its own wording. Check the rendered note below before confirming.
      </p>
      <fieldset disabled={busy}>
        <label>
          Choose a file
          <input
            id="wed-import-file"
            type="file"
            accept=".csv,.tsv,.vcf,.xlsx,.txt"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
          />
        </label>
        <div className="wed-actions">
          <button
            type="button"
            className="wed-primary"
            disabled={!file}
            onClick={() =>
              file &&
              void work(() =>
                upload(file, file.name.split(".").pop()!.toLowerCase()),
              )
            }
          >
            Check file
          </button>
          {!preview && (
            <button type="button" onClick={() => void work(restore)}>
              Reopen last file preview
            </button>
          )}
        </div>
        <details
          open={pasteOpen}
          onToggle={(e) => setPasteOpen(e.currentTarget.open)}
        >
          <summary>Paste from spreadsheet or notes instead</summary>
          <label>
            Format
            <select
              value={pasteFormat}
              onChange={(e) => setPasteFormat(e.target.value)}
            >
              <option value="tsv">Copied spreadsheet cells</option>
              <option value="csv">Comma-separated list</option>
              <option value="txt">Plain text notes</option>
            </select>
          </label>
          <label>
            List contents
            <textarea
              ref={pasteRef}
              rows={4}
              value={paste}
              placeholder="Paste rows from a spreadsheet or notes…"
              onChange={(e) => setPaste(e.target.value)}
            />
          </label>
          <button
            type="button"
            disabled={!paste.trim()}
            onClick={() => void work(() => upload(paste, pasteFormat))}
          >
            Check pasted list
          </button>
        </details>
      </fieldset>
      {busy && <p role="status">Working on your list…</p>}
      {error && (
        <p id="wed-import-error" role="alert" className="wed-notice">
          {error}
        </p>
      )}
      {preview && (
        <fieldset disabled={busy}>
          <legend id="wed-import-review">Review your imported list</legend>
          <p>
            {pluralize(preview.counts.sourceRows, "source row")} · {pluralize(rows.length, "envelope")}
            {preview.exceptions.length > 0 && " · " + pluralize(preview.exceptions.length, "notice") + " below"}
          </p>
          {!!preserved.length && (
            <details open>
              <summary>
                {pluralize(preserved.length, studio.recipient)}{" "}
                {preserved.length === 1 ? "is" : "are"} already in this project
              </summary>
              <p>
                Their saved names, notes and addresses will be kept. Open a
                recipient under Your people to make a correction.
              </p>
              {matches.some((m) => m.changed) && (
                <ul className="wed-list wed-scroll">
                  {matches
                    .filter((m) => m.changed)
                    .map((m) => (
                      <li key={m.id}>{m.name} · incoming details differ</li>
                    ))}
                </ul>
              )}
            </details>
          )}
          {!!preview.sheets.length && (
            <details>
              <summary>Review sheet and column matches</summary>
              {preview.sheets.map((sheet) => (
                <section key={sheet.name}>
                  <label>
                    <input
                      type="checkbox"
                      checked={sheetNames.includes(sheet.name)}
                      onChange={(e) =>
                        setSheetNames((s) =>
                          e.target.checked
                            ? [...s, sheet.name]
                            : s.filter((n) => n !== sheet.name),
                        )
                      }
                    />
                    {sheet.name}
                  </label>
                  <div>
                    {sheet.headers.map((h, i) => (
                      <label key={h}>
                        {h}
                        {sheet.example[i] && (
                          <small> · {sheet.example[i].slice(0, 80)}</small>
                        )}
                        <select
                          value={maps[sheet.name]?.[h] || ""}
                          onChange={(e) =>
                            setMaps(
                              (m) =>
                                ({
                                  ...m,
                                  [sheet.name]: {
                                    ...m[sheet.name],
                                    [h]: e.target.value,
                                  },
                                }) as Record<string, FieldMapping>,
                            )
                          }
                        >
                          <option value="">Leave out</option>
                          {canonicalFields.map((f) => (
                            <option key={f} value={f}>
                              {fields[f]}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>
                  {(permittedSmart || !verified) && sheet.headers.length <= 40 && (
                    <details>
                      <summary>Suggest column matches</summary>
                      <p>
                        Send only these column headings to SendMyNotes&apos;
                        writing assistant for suggested field names.
                      </p>
                      <p>{sheet.headers.join(" · ")}</p>
                      {!verified && onSignIn ? (
                        <button type="button" onClick={onSignIn}>
                          Sign in to use AI helper
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={!permittedSmart}
                          onClick={() =>
                            void work(async () => {
                              const r = await postWedding<{
                                mapping: FieldMapping;
                              }>("ai", {
                                action: "map",
                                headers: sheet.headers,
                                consent: true,
                                idempotencyKey: aiKey(
                                  "headers:" + JSON.stringify(sheet.headers),
                                ),
                              });
                              setMaps((m) => ({
                                ...m,
                                [sheet.name]: {
                                  ...m[sheet.name],
                                  ...r.mapping,
                                },
                              }));
                            })
                          }
                        >
                          Share these headings for suggestions
                        </button>
                      )}
                    </details>
                  )}
                </section>
              ))}
              <p>
                Refreshing the preview rebuilds the rows from these column
                matches.
              </p>
              <button
                type="button"
                disabled={!sheetNames.length}
                onClick={() =>
                  void work(async () =>
                    show(
                      await postWedding<WeddingImportPreview>(
                        "import?action=map",
                        {
                          importId: preview.importId,
                          mappings: maps,
                          sheets: sheetNames,
                        },
                      ),
                      sheetNames,
                    ),
                  )
                }
              >
                Refresh preview
              </button>
            </details>
          )}
          {!!preview.excerpts.length && (
            <section>
              <h4>Plain text notes</h4>
              <p>
                Choose one passage to work through. You can leave uncertain
                names or details for later.
              </p>
              <label>
                Passage
                <select
                  value={sourceIndex ?? ""}
                  onChange={(e) => choosePassage(Number(e.target.value))}
                >
                  <option value="" disabled>
                    Choose a passage
                  </option>
                  {preview.excerpts.map((text, i) => (
                    <option key={i} value={i}>
                      {i + 1}. {text.slice(0, 54)}
                      {deferred.includes(i) ? " · Later" : ""}
                    </option>
                  ))}
                </select>
              </label>
              {sourceIndex !== null && (
                <>
                  <blockquote style={{ whiteSpace: "pre-wrap" }}>
                    {preview.excerpts[sourceIndex]}
                  </blockquote>
                  <div className="wed-actions">
                    <button type="button" onClick={startManual}>
                      Enter this recipient myself
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setDeferred((d) => [...new Set([...d, sourceIndex])]);
                        setSourceIndex(null);
                        setRowId("");
                      }}
                    >
                      Leave this passage for later
                    </button>
                  </div>
                  {(permittedSmart || !verified) && (
                    <details>
                      <summary>Get help with this passage</summary>
                      <fieldset disabled={!verified || !permittedSmart}>
                        <label>
                          Select a short excerpt to share
                          <textarea
                            value={excerpt}
                            maxLength={1600}
                            onChange={(e) => {
                              setExcerpt(e.target.value);
                              setSmart([]);
                              setConsent(false);
                            }}
                          />
                        </label>
                        <p>
                          Copy an excerpt from this passage. Review the exact
                          text going to SendMyNotes&apos; writing assistant for
                          name and detail suggestions.
                        </p>
                        <pre style={{ whiteSpace: "pre-wrap" }}>{prepared}</pre>
                        <label>
                          <input
                            type="checkbox"
                            checked={consent}
                            onChange={(e) => setConsent(e.target.checked)}
                          />
                          Share this excerpt for suggestions
                        </label>
                      </fieldset>
                      {!verified && onSignIn ? (
                        <button type="button" onClick={onSignIn}>
                          Sign in to use AI helper
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={
                            !permittedSmart ||
                            !consent ||
                            !prepared ||
                            !preview.excerpts[sourceIndex].includes(
                              excerpt.trim(),
                            )
                          }
                          onClick={() =>
                            void work(async () => {
                              const result = await postWedding<{
                                suggestions: {
                                  name: string;
                                  gift: string;
                                  memory: string;
                                }[];
                              }>("ai", {
                                action: "map",
                                excerpt: prepared,
                                consent: true,
                                idempotencyKey: aiKey("excerpt:" + prepared),
                              });
                              setSmart(result.suggestions);
                            })
                          }
                        >
                          Suggest fields
                        </button>
                      )}
                      {smart.map((s, i) => (
                        <div key={i}>
                          <p>
                            {s.name} · {s.gift}
                            {s.memory && " · " + s.memory}
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              const id =
                                "prose_" +
                                preview.importId.slice(0, 16) +
                                "_" +
                                sourceIndex +
                                "_" +
                                i;
                              const r =
                                rows.find((x) => x.id === id) ||
                                proseRow(id, "Passage " + (sourceIndex + 1));
                              putRow({
                                ...r,
                                envelopeName: s.name,
                                firstName: s.name,
                                gift: s.gift,
                                memory: s.memory,
                              });
                            }}
                          >
                            Use this suggestion
                          </button>
                        </div>
                      ))}
                    </details>
                  )}
                </>
              )}
            </section>
          )}
          {!!preview.exceptions.length && (
            <section>
              <h4>Rows needing a quick check</h4>
              {preview.exceptions.map((x, i) => (
                <div key={i}>
                  <p>
                    {x.source} · {x.reason}
                  </p>
                  {x.gift && (
                    <label>
                      Assign this detail to
                      <select
                        value={assigned[x.source] || ""}
                        onChange={(e) =>
                          setAssigned((a) => ({
                            ...a,
                            [x.source]: e.target.value,
                          }))
                        }
                      >
                        <option value="">Leave for later</option>
                        {rows.map((r) => (
                          <option key={r.id} value={r.id}>
                            {rowLabel(r)}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
              ))}
            </section>
          )}
          {!!rows.length && (
            <>
              {!!usRows.length && <label>
                <input type="checkbox" checked={includeUS} onChange={e=>setIncludeUS(e.target.checked)} />
                Use United States for {usRows.length} missing {usRows.length===1?"country":"countries"} with a U.S. state and ZIP
              </label>}
              <p role="status">
                {additions.length} new · {additions.filter(item=>item.addressIssue).length} addresses to check ·{" "}
                {additions.filter(({row})=>!row.insideNames && !row.body.trim()).length} greetings to complete ·{" "}
                {preserved.length} already in project · {repeatedRows.length} duplicates in file
              </p>
              {review.some(r=>r.international && !r.existing && !r.duplicate) &&
                <p>International mailing adds $5 per eligible envelope when selected for payment.</p>}
              {!!review.length && <>
                <h4>Check your envelopes and greetings</h4>
                <p className="wed-meta">Confirming the list accepts these suggestions. You’ll approve the notes separately. Gifts and details are for your reference.</p>
                <ul className="wed-list wed-scroll">
                  {review.map(({row,existing,duplicate,status,invalidZip,international})=><li key={row.id}>
                    <small>{row.sources.join(", ") || row.source} · {status}</small>
                    <div><button type="button" onClick={()=>{setRowId(row.id);requestAnimationFrame(()=>document.getElementById("wed-row-editor")?.focus());}}>
                      {rowLabel(row)} · Edit incoming row
                    </button></div>
                    {!existing && !duplicate && <>
                      <pre className="wed-letter">{importNotePreview(row, project)}</pre>
                      {row.gift && <small>For reference: {row.gift}</small>}
                      {importWording(row).conflict && <p role="alert">The inside greeting and message greeting differ. Choose which wording to keep.</p>}
                      {!!row.body.trim() && <div>
                        <label>Message wording
                        <select value={row.messageMode || ""} onChange={e=>putRow({...row,messageMode:(e.target.value || undefined) as WeddingImportRow["messageMode"]})}>
                          <option value="">Suggested wording — review above</option>
                          <option value="body">Use inside greeting and message body</option>
                          <option value="letter">Keep complete letter exactly as supplied</option>
                        </select>
                        </label>
                        <small>Body uses the inside greeting. Complete letter adds nothing.</small>
                        {row.messageMode!=="letter" && <label>
                          Closing
                          <select value={row.closingMode || ""} onChange={e=>putRow({...row,messageMode:"body",closingMode:(e.target.value || undefined) as WeddingImportRow["closingMode"]})}>
                            <option value="">Suggested closing — review above</option>
                            <option value="shared">Add shared closing</option>
                            <option value="included">Closing already included — add nothing</option>
                          </select>
                        </label>}
                      </div>}
                      <small>{[row.street1,row.street2,row.city,row.state,row.zip,row.country].filter(Boolean).join(" ")}
                        {invalidZip && " · Enter a five-digit ZIP or ZIP+4 for a U.S. address"}
                        {international && " · +$5 international mailing"}{row.alreadyThanked && " · Already thanked"}
                      </small>
                    </>}
                  </li>)}
                </ul>
              </>}
              <label>
                Review a recipient
                <select
                  value={rowId}
                  onChange={(e) => setRowId(e.target.value)}
                >
                  <option value="">Choose a recipient</option>
                  {rows
                    .map((r) => (
                      <option value={r.id} key={r.id}>
                        {rowLabel(r)} · {r.source}

                      </option>
                    ))}
                </select>
              </label>
              {current && (
                <section id="wed-row-editor" tabIndex={-1}>
                  <p>
                    {current.sources.join(", ")}
                  </p>
                  {editFields.map((f) => (
                    <label key={f}>
                      {fields[f]}
                      {f === "body" ? (
                        <>
                          <textarea
                            value={current[f]}
                            onChange={(e) =>
                              putRow({ ...current, [f]: e.target.value, messageMode:undefined, closingMode:undefined })
                            }
                          />
                          <small>
                            Enter a body or a complete letter and check the wording preview. Leave blank to use the shared note.
                          </small>
                        </>
                      ) : (
                        <input
                          value={current[f]}
                          onChange={(e) => {
                            const value = e.target.value;
                            putRow(
                              f === "envelopeName"
                                ? {
                                    ...current,
                                    envelopeName: value,
                                    firstName: value,
                                    lastName: "",
                                  }
                                : { ...current, [f]: value, ...(f==="insideNames" ? {messageMode:undefined, closingMode:undefined} : {}) },
                            );
                          }}
                        />
                      )}
                    </label>
                  ))}
                  <label>
                    <input
                      type="checkbox"
                      checked={current.alreadyThanked}
                      onChange={(e) =>
                        putRow({ ...current, alreadyThanked: e.target.checked })
                      }
                    />
                    Already thanked · skip this card
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setRows((rs) => rs.filter((r) => r.id !== current.id));
                      setRowId("");
                    }}
                  >
                    Leave this recipient out
                  </button>
                </section>
              )}
              <div className="wed-actions">
                <button
                  type="button"
                  className="wed-primary"
                  disabled={overCapacity || additions.length===0}
                  onClick={() => void work(apply)}
                >
                  Confirm and add {pluralize(additions.length, "envelope")}
                </button>
              </div>
              {overCapacity && (
                <p>
                  You can add {Math.max(0,250-existingHouseholds.length)} more envelopes. Leave out extra rows to fit this 250-envelope project.
                </p>
              )}
            </>
          )}
        </fieldset>
      )}
      {onClose && (
        <button type="button" disabled={busy} onClick={onClose}>
          Close import
        </button>
      )}
    </div>
  );
}
