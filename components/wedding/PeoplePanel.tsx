"use client";
import { useEffect, useRef, useState } from "react";
import { SaveStatus, useWeddingDraft } from "./useWeddingDraft";
import { useAuth } from "@/context/AuthContext";
import {entryProfile, type GroupOccasion, type StudioProfileId} from '@/lib/wedding/profiles';
import { greetingName, suggestGreetingName, validUsZip, invalidUsZip, recipientKey, usCandidate } from "@/lib/wedding/recipient-review";
import { newWeddingHousehold, weddingAddressReady, isWeddingSampleHousehold } from "@/lib/wedding/domain";
import { validateMailingAddress } from "@/lib/mailing-destinations";
import type { WeddingImportRow } from "@/lib/wedding/import-contract";
import {importWording, importedGreeting, explicitSalutation} from "@/lib/wedding/import-wording";
import WeddingListImport from "./WeddingListImport";
import { AddressFields } from "./AddressFields";
import {
  authHeaders,
  blankAddress,
  errorMessage,
  formatAddress,
  pluralize,
  type Person,
  type PanelProps,
} from "./client";

export function PrivateLink({ link }: { link: string }) {
  const url = new URL(
    link,
    typeof window === "undefined" ? "https://sendmynotes.com" : location.origin,
  );
  const [copied, setCopied] = useState(false);
  return (
    <div className="wed-notice">
      <label>
        Private link
        <input
          value={url.href}
          readOnly
          onFocus={(e) => e.currentTarget.select()}
        />
      </label>
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url.href);
            setCopied(true);
          } catch {
            setCopied(false);
          }
        }}
      >
        {copied ? "Copied" : "Copy link"}
      </button>
    </div>
  );
}

export function importPatch(r: WeddingImportRow, rows: WeddingImportRow[]) {
  const repeated =
    r.sourceId &&
    rows.filter((other) => other.sourceId === r.sourceId).length > 1;
  const {messageMode, closingMode, ...source} = r;
  const wording = importWording(r);
  if (wording.conflict) throw Error("Choose which greeting to use before importing this note.");
  return {
    ...source,
    sourceId: repeated ? r.id : r.sourceId || r.id,
    sourceRowId: r.source,
    firstName: r.firstName || r.envelopeName,
    addressConfirmed: Boolean(r.street1 && r.city && r.zip && r.country && (r.country !== "US" || validUsZip(r.zip)) && validateMailingAddress(r).valid),
    identityConfirmed: Boolean(r.envelopeName),
    insideNameConfirmed: Boolean(r.insideNames),
    body: wording.bodyOverride || "",
    insideNames: wording.insideName,
    ...(wording.greeting !== null ? {greeting: wording.greeting} : {}),
    ...(wording.signOffOverride !== null ? {signOffOverride: wording.signOffOverride} : {}),
  };
}

type RecipientDetails = Pick<Person, "envelopeName" | "firstName" | "lastName" | "address">;

function envelopeIssues(row: RecipientDetails): string[] {
  const issues: string[] = [];
  if (!row.envelopeName.trim()) issues.push("Enter the name on the envelope.");
  if (!(row.firstName || row.envelopeName).trim()) issues.push("Enter the printed first name or entire label.");
  if (Array.from(row.firstName || row.envelopeName).length > 80)
    issues.push("Use at most 80 characters for the first name or entire label.");
  if (Array.from(row.lastName).length > 80)
    issues.push("Use at most 80 characters for the last name.");
  return issues;
}

function addressIssues(row: RecipientDetails): string[] {
  const a = row.address;
  const issues = validateMailingAddress({
    street1: a.address1, street2: a.address2, city: a.city,
    state: a.state, zip: a.zip, country: a.country,
  }).errors;
  if (invalidUsZip(a)) issues.unshift("Enter a five-digit ZIP or ZIP+4 for a U.S. address.");
  // Show all missing fields even before the sender chooses a country. The
  // group-card mailing contract also requires a postal code for every country.
  if (!a.address1.trim() && !issues.includes("Street address is required.")) issues.push("Street address is required.");
  if (!a.city.trim() && !issues.includes("City is required.")) issues.push("City is required.");
  if (!a.zip.trim() && !issues.includes("Postal code is required.")) issues.push("Postal code is required.");
  return issues;
}

function guestStatusBadge(
  r: Person,
  stagingReviewOnly: boolean,
): { label: string; tone: string } {
  if (r.paidBatchId) {
    return {
      label: stagingReviewOnly ? "Ordered (test)" : "Purchased",
      tone: "wed-pill wed-pill-ready",
    };
  }
  if (r.excluded) {
    return { label: "Skipped", tone: "wed-pill wed-pill-neutral" };
  }
  if (r.pendingAddress) {
    return { label: "Review recipient-submitted address", tone: "wed-pill wed-pill-info" };
  }
  const identityIssue = envelopeIssues(r)[0];
  if (identityIssue || !r.identityConfirmed) return { label: identityIssue || "Confirm envelope name", tone: "wed-pill wed-pill-warn" };
  if (r.greetingNeedsReview || (r.greeting === null && (!r.insideName.trim() || !r.insideNameConfirmed)))
    return { label: "Confirm inside greeting", tone: "wed-pill wed-pill-warn" };
  if (weddingAddressReady(r)) {
    return { label: "Address ready", tone: "wed-pill wed-pill-ready" };
  }
  return { label: addressIssues(r)[0] || "Confirm mailing address", tone: "wed-pill wed-pill-warn" };
}

export function PeoplePanel(
  props: PanelProps & {
    registerFlush: (save: () => Promise<boolean>) => () => void;
    editId: string | null;
    onEdit: (id: string | null) => void;
    stagingReviewOnly?: boolean;
  },
) {
  const {
    state,
    mutate,
    notify,
    editId,
    onEdit,
    signIn,
    stagingReviewOnly = false,
  } = props;
  const studio=entryProfile(state.project.profile, state.project.occasion);
  const manualFirst = state.project.profile === "kids" || !!state.project.occasion;
  const [adding, setAdding] = useState(false),
    [importing, setImporting] = useState(() => state.households.length === 0 && !manualFirst),
    [focusPaste, setFocusPaste] = useState(false),
    [search, setSearch] = useState(""),
    [issuesOnly, setIssuesOnly] = useState(false);
  const [link, setLink] = useState(""),
    [error, setError] = useState(""),
    [contact, setContact] = useState("");
  const { account, user } = useAuth();
  const formSave = useRef<() => Promise<boolean>>(async () => true);
  const [newId, setNewId] = useState("");
  useEffect(
    () => props.registerFlush(() => formSave.current()),
    [props.registerFlush],
  );
  const source = state.households.find((r) => r.id === editId);
  const editedRow = source || state.households.find((r) => r.id === newId);
  const locked = (r: Person) => !!(r.paidBatchId || state.project.paidHouseholds?.[r.id]);
  const [prefill, setPrefill] = useState<Person | null>(null);
  const visible = state.households
    .filter(
      (r) =>
        (!issuesOnly ||
          !weddingAddressReady(r) ||
          (r.greeting === null && (!r.insideName.trim() || !r.insideNameConfirmed)) ||
          r.greetingNeedsReview ||
          envelopeIssues(r).length > 0 ||
          !r.identityConfirmed ||
          r.pendingAddress) &&
        (r.envelopeName + " " + r.insideName + " " + r.gift)
          .toLowerCase()
          .includes(search.toLowerCase()),
    );
  const work = async (fn: () => Promise<void>) => {
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  async function newRow() {
    if (!(await formSave.current())) return false;
    setImporting(false);
    setFocusPaste(false);
    setNewId("wh_" + crypto.randomUUID());
    onEdit(null);
    setPrefill(null);
    setAdding(true);
    setLink("");
    return true;
  }
  async function apply(rows: WeddingImportRow[], importId: string) {
    await mutate("importHouseholds", {
      importId,
      projectRevision: state.project.revision,
      rows: rows.map((r) => importPatch(r, rows)),
    });
    setImporting(false);
    setFocusPaste(false);
    setShowSaved(true);
    notify("Your recipient list has been saved.");
  }

  const requestAddressButton = (
    <button
      type="button"
      onClick={() =>
        void work(async () => {
          if (!source) return;
          const r = await mutate("invite", {
            kind: "address",
            householdId: source.id,
          });
          setLink(String(r.link));
        })
      }
    >
      Create a private link to text them
    </button>
  );

  const editor = useRef<HTMLElement>(null);
  const [showSaved, setShowSaved] = useState(false);
  useEffect(() => {
    if (!showSaved) return;
    editor.current?.scrollIntoView({ block: "center" });
    setShowSaved(false);
  }, [showSaved]);
  useEffect(() => {
    if (adding || source?.id) editor.current?.scrollIntoView({ block: "start" });
  }, [adding, newId, source?.id]);

  const savedContacts = (
    <details>
      <summary>Add from your saved contacts</summary>
      {user ? (
        <>
          <label>
            Contact
            <select
              value={contact}
              onChange={(e) => setContact(e.target.value)}
            >
              <option value="">Choose a saved address</option>
              {account?.savedAddresses?.map((a) => (
                <option key={a.id} value={a.id}>
                  {[a.firstName, a.lastName].join(" ")} · {a.city}
                </option>
              ))}
            </select>
          </label>
          <button
            disabled={!contact}
            onClick={async () => {
              const a = account?.savedAddresses?.find(
                (a) => a.id === contact,
              );
              if (!a) return;
              if (!(await newRow())) return;
              setPrefill({
                ...newWeddingHousehold("new"),
                envelopeName: [a.firstName, a.lastName]
                  .filter(Boolean)
                  .join(" "),
                insideName: a.firstName,
                firstName: a.firstName,
                lastName: a.lastName,
                address: {
                  address1: a.street1,
                  address2: a.street2 || "",
                  city: a.city,
                  state: a.state,
                  zip: a.zip,
                  country: a.country || "",
                },
              });
            }}
          >
            Review this recipient
          </button>
        </>
      ) : (
        <button onClick={signIn}>Sign in to use saved contacts</button>
      )}
    </details>
  );
  const reviewRows = state.households.filter(r => !r.excluded && r.identityConfirmed && !locked(r) && !isWeddingSampleHousehold(r.id));
  const needsUS = reviewRows.filter(r=>!r.pendingAddress && usCandidate(r.address));
  const needsGreeting = reviewRows.filter(r=>r.greeting===null && !r.insideNameConfirmed && !r.greetingNeedsReview &&
      (greetingName(r.insideName) || suggestGreetingName(r.envelopeName)));
  const [confirming,setConfirming]=useState(false);
  const corrections = (rows:Person[], field:"country"|"greeting") => rows.length > 0 && (
    <details className="wed-notice">
      <summary>{field==="country" ? "Check U.S. addresses" : "Check suggested greetings"} ({rows.length})</summary>
      <ul className="wed-list wed-scroll wed-suggestions">
        {rows.map(r=><li key={r.id}>
          <strong>{r.envelopeName}</strong>
          <div>{field==="country" ? formatAddress({...r,address:{...r.address,country:"US"}})
            : "Dear "+(greetingName(r.insideName) || suggestGreetingName(r.envelopeName))+","}</div>
          <button type="button" onClick={()=>onEdit(r.id)}>Edit</button>
        </li>)}
      </ul>
      <button disabled={confirming} type="button" onClick={()=>void work(async()=>{
        setConfirming(true);
        try {
          await mutate("confirmSuggestions",{projectRevision:state.project.revision, ids:rows.map(r=>r.id),[field]:true});
          notify(field==="country"?"U.S. addresses confirmed.":"Greetings confirmed. Review the notes in Words.");
        }finally{ setConfirming(false); }
      })}>{field==="country"?"Confirm United States for these addresses":"Confirm these greetings"}</button>
    </details>
  );
  const envelopeList = (
    <section className="wed-panel">
      <h2>{pluralize(state.households.length, "envelope")}</h2>
      {!adding && !source && <>{corrections(needsUS,"country")}{corrections(needsGreeting,"greeting")}</>}
      <label>
        Find a recipient
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      <label>
        <input
          type="checkbox"
          checked={issuesOnly}
          onChange={(e) => setIssuesOnly(e.target.checked)}
        />
        Show recipients needing a quick check
      </label>
      {!visible.length && (
        <p>
          {state.households.length
            ? "No matching recipients."
            : "Add your first recipient or upload your list above."}
        </p>
      )}
      <ul className="wed-list wed-scroll">
        {visible.map((r) => {
          const badge = guestStatusBadge(locked(r) ? { ...r, paidBatchId: r.paidBatchId || "locked" } : r, stagingReviewOnly);
          return (
            <li key={r.id}>
              <button
                onClick={async () => {
                  if (!(await formSave.current())) return;
                  setAdding(false);
                  setPrefill(null);
                  setLink("");
                  onEdit(r.id);
                }}
              >
                {r.envelopeName || "Unnamed recipient"}
              </button>
              <span className={badge.tone}>{badge.label}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );

  return (
    <>
      <p className="wed-meta">One card per envelope. Send up to 250 cards in one order.</p>
      <div className="wed-actions">
        {manualFirst && (
          <button className="wed-primary" onClick={newRow}>Add a recipient</button>
        )}
        <button
          className={manualFirst ? undefined : "wed-primary"}
          onClick={() => {
            setFocusPaste(false);
            setImporting(true);
            requestAnimationFrame(() => document.getElementById("wed-import-file")?.focus());
          }}
        >
          Upload your {studio.list}
        </button>
        <button
          onClick={() => {
            setImporting(true);
            setFocusPaste(true);
          }}
        >
          Paste from spreadsheet
        </button>
        {!manualFirst && <button onClick={newRow}>Add a recipient</button>}
      </div>
      {importing && (
        <section className="wed-panel">
          <WeddingListImport
            profile={state.project.profile}
            projectId={state.project.id}
            project={state.project}
            existingHouseholds={state.households}
            onApply={apply}
            headers={authHeaders}
            verified={state.actor.verified}
            onSignIn={signIn}
            focusPaste={focusPaste}
            onPasteFocused={() => setFocusPaste(false)}
            onClose={() => {
              setImporting(false);
              setFocusPaste(false);
            }}
          />
        </section>
      )}
      {!adding && savedContacts}
      <div className="wed-columns">
        {!adding && envelopeList}
        <section className="wed-note" ref={editor}>
          {source && !locked(source) && !weddingAddressReady(source) && (
            <div className="wed-notice">
              <strong>Missing their address?</strong>
              <p>
                Share a private link so they can type it in themselves—you
                review it before sending.
              </p>
              {requestAddressButton}
              {link && <PrivateLink link={link} />}
            </div>
          )}
          {source || adding ? (
            <PersonForm
              key={source?.id || newId}
              row={
                editedRow || {
                  ...(prefill || {...newWeddingHousehold(newId), address:{...blankAddress, country:"US"}}),
                  id: newId,
                }
              }
              recipients={state.households}
              profile={state.project.profile}
              occasion={state.project.occasion}
              register={formSave}
              existing={!!source}
              locked={!!editedRow && locked(editedRow)}
              mutate={mutate}
              onDone={() => {
                setAdding(false);
                onEdit(null);
                setShowSaved(true);
                notify("Recipient saved.");
              }}
            />
          ) : (
            <>
              <h2>{state.households.length ? pluralize(state.households.length, "envelope") + " saved" : "Review an envelope"}</h2>
              <p>
                Choose a recipient to check the mailing address, greeting and personal details.
              </p>
              {state.households.length > 0 && <button type="button" onClick={newRow}>Add another recipient</button>}
            </>
          )}
          {source && !locked(source) && (
            <>
              {weddingAddressReady(source) && (
                <details>
                  <summary>Request an updated address</summary>
                  <p>
                    Share a private link. They can submit only their own
                    address, and you review it before sending.
                  </p>
                  {requestAddressButton}
                  {link && <PrivateLink link={link} />}
                </details>
              )}
              {source.pendingAddress && (
                <div className="wed-notice">
                  <h3>Address submitted for review</h3>
                  <pre className="wed-letter">
                    {formatAddress({
                      ...source,
                      address: source.pendingAddress.address,
                    })}
                  </pre>
                  <button
                    className="wed-primary"
                    onClick={() =>
                      void work(async () => {
                        await mutate("acceptAddress", {
                          id: source.id,
                          revision: source.revision,
                        });
                        notify("Address confirmed.");
                      })
                    }
                  >
                    Accept address
                  </button>
                </div>
              )}
            </>
          )}
          {error && (
            <p role="alert" className="wed-notice">
              {error}
            </p>
          )}
        </section>
        {adding && (
          <div>
            {savedContacts}
            {state.households.length > 0 && envelopeList}
          </div>
        )}
      </div>
    </>
  );
}

function PersonForm({
  recipients = [],
  profile,
  occasion,
  row,
  existing,
  locked = false,
  mutate,
  onDone,
  register,
}: {
  profile?:StudioProfileId;
  occasion?:GroupOccasion;
  row: Person;
  recipients?: Person[];
  existing: boolean;
  locked?: boolean;
  mutate: PanelProps["mutate"];
  onDone: () => void;
  register: React.MutableRefObject<() => Promise<boolean>>;
}) {
  const initial = {
    envelopeName: row.envelopeName,
    firstName: row.firstName,
    lastName: row.lastName,
    insideName: row.insideName,
    insideNameConfirmed: row.insideNameConfirmed,
    identityConfirmed: row.identityConfirmed,
    gift: row.gift,
    address: row.address,
    addressConfirmed: row.addressConfirmed,
    excluded: row.excluded,
  };
  const [busy, setBusy] = useState(false);
  const saving = useRef(false);
  const [showIssues, setShowIssues] = useState(false);
  const paid = locked || !!row.paidBatchId;
  const manual = !row.provenance.length && !row.pendingAddress && row.addressEvidence !== "recipient_submitted";
  const draft = useWeddingDraft(
    initial,
    row.revision,
    async (form, revision) => {
      if (paid) throw Error("Purchased cards cannot be edited.");
      if (!form.envelopeName.trim()) throw Error("Enter the name on the envelope.");
      const key = recipientKey(form.envelopeName, form.address);
      if(key && recipients.some(r=>r.id!==row.id && recipientKey(r.envelopeName,r.address)===key))
        throw Error("This name and address are already on your list. Check the existing envelope.");
      const patch = {
        ...form,
        // Leave legacy saved wording intact on unrelated address edits.
        insideName:form.insideName,
        ...(form.insideName !== row.insideName && row.greeting === null && explicitSalutation(form.insideName) ? {greeting:importedGreeting(form.insideName)} : {}),
        firstName: form.firstName || form.envelopeName,
        identityConfirmed: form.identityConfirmed && !envelopeIssues(form).length,
        insideNameConfirmed: form.insideNameConfirmed && !!greetingName(form.insideName),
        addressConfirmed: form.addressConfirmed && !envelopeIssues(form).length && !addressIssues(form).length,
      };
      const next = await mutate("saveHousehold", {
        id: row.id,
        revision,
        patch,
      });
      return (next.households as Person[]).find((h) => h.id === row.id)!
        .revision;
    },
    undefined, undefined, "recipient",
  );
  useEffect(() => {
    register.current = draft.flush;
    return () => {
      register.current = async () => true;
    };
  }, [register, draft.flush]);
  const form = draft.value;
  const nameProblems = envelopeIssues(form);
  const suggestedName = suggestGreetingName(form.envelopeName);
  const formRef=useRef<HTMLFormElement>(null);
  const mailingProblems = addressIssues(form);
  const canConfirmAddress = !nameProblems.length && !mailingProblems.length;
  const printedName = [form.firstName || form.envelopeName, form.lastName].filter(Boolean).join(" ");
  const edit = (patch: Partial<typeof initial>) =>
    draft.update({ ...form, ...patch });
  async function save() {
    if (paid || saving.current) return;
    saving.current = true;
    setShowIssues(true);
    if(nameProblems.length || mailingProblems.length || (row.greeting===null && !form.insideName.trim())) {
      if(typeof requestAnimationFrame!=="undefined") requestAnimationFrame(()=>{
        const invalid=formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
        invalid?.focus({preventScroll:true});
        invalid?.scrollIntoView({block:"center"});
      });
    }
    if(!form.envelopeName.trim()){ saving.current=false;return; }
    setBusy(true);
    try {
      // Always enqueue the explicit review, even after autosave has made the
      // draft clean. useWeddingDraft serializes it against any in-flight save.
      const reviewed = {
        ...form,
        identityConfirmed: manual ? !nameProblems.length : form.identityConfirmed && !nameProblems.length,
        insideNameConfirmed: (manual || form.insideNameConfirmed) && !!greetingName(form.insideName),
        addressConfirmed: canConfirmAddress && (manual || form.addressConfirmed),
      };
      draft.update(reviewed);
      if (await draft.flush()) {
        // Keep incomplete rows open so the precise holds remain visible. They
        // are still saved and can be left through normal panel navigation.
        if (reviewed.identityConfirmed && reviewed.addressConfirmed &&
            (row.greeting !== null || reviewed.insideNameConfirmed) && !row.greetingNeedsReview && !row.pendingAddress) onDone();
      }
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  return (
    <form ref={formRef}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <fieldset disabled={busy || paid}>
        <legend>{existing ? "Edit recipient" : "Add a recipient"}</legend>
        {paid && <p className="wed-notice">This purchased card is locked.</p>}
        <label>
          Name on the envelope
          <input
            autoFocus={!existing && !paid}
            aria-invalid={showIssues && nameProblems.length>0}
            placeholder={profile === "kids" ? "Sam Rivera" : profile === "corporate" ? "Morgan Rivera" : "Mr. & Mrs. David Rivera"}
            value={form.envelopeName}
            onChange={(e) =>
              edit({
                envelopeName: e.target.value,
                ...(!form.firstName || form.firstName === form.envelopeName && !form.lastName ? { firstName: e.target.value } : {}),
                identityConfirmed: false,
              })
            }
          />
          {showIssues && nameProblems[0] && <small className="wed-field-error">{nameProblems[0]}</small>}
        </label>
        <label>
          Greeting name inside
          <input aria-invalid={showIssues && row.greeting===null && !form.insideName.trim()}
            placeholder={profile === "kids" ? "Sam" : profile === "corporate" ? "Morgan" : "Uncle David & Aunt Maria"}
            value={form.insideName}
            onChange={(e) => edit({ insideName: e.target.value, insideNameConfirmed: false })}
          />
          {showIssues && row.greeting===null && !greetingName(form.insideName) && <small className="wed-field-error">Add a name or customize the greeting in Words.</small>}
          {row.greeting === null ? <small>
            Opens with: &ldquo;{form.insideName !== row.insideName ? importedGreeting(form.insideName) : form.insideName ? `Dear ${form.insideName},` : "…"}&rdquo;
          </small> : <small>This card keeps its custom greeting. Review the exact note in Write.</small>}
        </label>
        {row.greeting===null && !form.insideName.trim() && suggestedName &&
          <button type="button" onClick={()=>edit({insideName:suggestedName,insideNameConfirmed:true})}>Use “Dear {suggestedName},”</button>}
        <details>
          <summary>Envelope name as printed</summary>
          <label>
            First name or entire label
            <input
              value={form.firstName || form.envelopeName}
              onChange={(e) =>
                edit({ firstName: e.target.value, identityConfirmed: false })
              }
            />
          </label>
          <label>
            Last name (optional)
            <input
              value={form.lastName}
              onChange={(e) =>
                edit({ lastName: e.target.value, identityConfirmed: false })
              }
            />
          </label>
        </details>
        {!manual && <label>
          <input
            type="checkbox"
            checked={form.identityConfirmed}
            disabled={!!nameProblems.length}
            onChange={(e) => edit({ identityConfirmed: e.target.checked })}
          />
          Envelope name looks right:{" "}
          {printedName}
        </label>}
        {!manual && row.greeting === null && <label>
          <input
            type="checkbox"
            checked={form.insideNameConfirmed}
            disabled={!form.insideName.trim()}
            onChange={(e) => edit({ insideNameConfirmed: e.target.checked })}
          />
          Greeting name looks right
        </label>}
        <label>
          {entryProfile(profile, occasion).detail}
          <input
            placeholder={occasion ? "A red scarf or Christmas dinner" : profile === "corporate" ? "A memory, occasion or detail to include" : profile === "kids" ? "A present or a party memory" : "Linen napkins or honeymoon fund"}
            value={form.gift}
            onChange={(e) => edit({ gift: e.target.value })}
          />
        </label>
        <small>This detail is for reference. You can add it to the note in Words.</small>
        <AddressFields
          issues={showIssues ? mailingProblems : []}
          value={form.address || blankAddress}
          onChange={(a) => edit({ address: a, addressConfirmed: false })}
        />
        {!manual && <label>
          <input
            type="checkbox"
            checked={form.addressConfirmed}
            disabled={!canConfirmAddress}
            onChange={(e) => edit({ addressConfirmed: e.target.checked })}
          />
          Mailing address looks right
        </label>}
        <section aria-label="Recipient field status" className="wed-notice" aria-live="polite">
          {showIssues && <div>
            {nameProblems.map(issue => <p key={issue}>{issue}</p>)}
            {row.greetingNeedsReview && <p>Review the greeting in Write.</p>}
            {row.greeting === null && !form.insideName.trim() && <p>Enter a greeting name or customize the greeting in Write.</p>}
            {row.pendingAddress && <p>A submitted address is waiting for your review.</p>}
          </div>}
          <pre className="wed-letter">{formatAddress({ envelopeName: printedName, address: form.address }) || "Your envelope preview will appear here."}</pre>
        </section>
        <label>
          <input
            type="checkbox"
            checked={form.excluded}
            onChange={(e) => edit({ excluded: e.target.checked })}
          />
          Skip this card (already thanked or not sending)
        </label>
        <SaveStatus
          draft={draft}
          savedLabel={!form.envelopeName.trim() ? "Enter a recipient to begin." : (!form.addressConfirmed || !form.identityConfirmed || (row.greeting===null && !form.insideNameConfirmed)) ? "Draft · needs review" : undefined}
          other={
            <pre className="wed-letter">
              {[
                formatAddress(draft.server),
                draft.server.insideName,
                draft.server.gift,
              ]
                .filter(Boolean)
                .join("\n")}
            </pre>
          }
        />
        {draft.status==="error" && <button type="button" onClick={draft.useTheirs}>Discard unsaved edits</button>}
        {manual && <p className="wed-meta">Check the envelope above, then save. You can finish a partial address later.</p>}
        <button className="wed-primary" type="submit">
          Save recipient
        </button>
      </fieldset>
    </form>
  );
}
