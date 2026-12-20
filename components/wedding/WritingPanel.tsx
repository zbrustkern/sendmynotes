"use client";
import { useState, useEffect, useRef } from "react";
import {
  weddingWordingIssues,
  weddingAddressReady,
  weddingOverflow,
  weddingNoteFit,
  weddingApprovalFingerprint,
} from "@/lib/wedding/domain";
import { studioProfile } from '@/lib/wedding/profiles';
import { weddingFontDisplayName } from "@/lib/wedding/fonts";
import {
  errorMessage,
  isApproved,
  isReady,
  noteFor,
  pluralize,
  resolved,
  type Person,
  type Project,
  type PanelProps,
} from "./client";
import { handFont } from "./CardPanel";
import { canRetryOriginalRevision, SaveStatus, useWeddingDraft } from "./useWeddingDraft";
import { DraftAssistant } from "./DraftAssistant";

const BRIDAL_STARTERS = [
  {
    id: "classic-heartfelt",
    label: "Classic & Heartfelt",
    body: "Thank you so much for celebrating our wedding day with us and for your thoughtful gift. Having you there made the day unforgettable, and we are so grateful for your love and support.",
    signOff: "With love,",
  },
  {
    id: "warm-modern",
    label: "Warm & Modern",
    body: "We're still smiling thinking back on our wedding weekend—thank you so much for celebrating with us and for your generous gift! We feel so lucky to have you in our corner as we start this next chapter.",
    signOff: "Warmly,",
  },
  {
    id: "honeymoon-fund",
    label: "Cash / Honeymoon Fund",
    body: "Thank you so much for celebrating our wedding with us and for your generous gift toward our next adventure together. We can't wait to put it toward making memories on our honeymoon and beyond!",
    signOff: "With gratitude,",
  },
] as const;

const GROUP_STARTERS = [
  { id: "thinking-of-you", label: "Thinking of you", body: "You have been on my mind, and I wanted to send a little hello. I hope this note brings a bright moment to your day.", signOff: "Warmly," },
  { id: "keep-in-touch", label: "Keep in touch", body: "I would love to hear how you are doing. Here is a little note to say I am thinking of you and hoping we can catch up soon.", signOff: "Warmly," },
  { id: "client-note", label: "A client note (optional)", body: "I wanted to reach out with a personal note. Please feel free to get in touch whenever I can be helpful.", signOff: "Best," },
] as const;

type SharedNoteReview = {
  projectId: string;
  projectRevision: number;
  templateId: string | null;
  recipients: { id: string; revision: number; fingerprint: string; name: string; greeting: string; note: string }[];
  exceptions: { id: string; name: string; reason: string }[];
};

/** Approval is bound to these displayed notes, never a newly computed selection. */
export function captureSharedNoteReview(project: Project, rows: Person[], ids: string[], templateId: string | null): SharedNoteReview {
  const review: SharedNoteReview = { projectId: project.id, projectRevision: project.revision, templateId, recipients: [], exceptions: [] };
  for (const id of new Set(ids)) {
    const row = rows.find(r => r.id === id);
    if (!row) continue;
    const reason = row.paidBatchId || project.paidHouseholds?.[row.id] ? "Purchased card — wording is locked."
      : row.excluded ? "Skipped card."
      : row.bodyOverride !== null || row.signOffOverride !== null ? "Personal wording — review this note individually."
      : row.templateId !== templateId ? "Uses a different shared template."
      : weddingWordingIssues(project, row).join(" ");
    if (reason) review.exceptions.push({ id, name: row.envelopeName || "Unnamed recipient", reason });
    else review.recipients.push({ id, revision: row.revision, fingerprint: weddingApprovalFingerprint(project, row), name: row.envelopeName, greeting: resolved(project, row).greeting, note: noteFor(project, row) });
  }
  return review;
}

export function sharedNoteReviewChanged(review: SharedNoteReview, project: Project, rows: Person[]) {
  if (project.id !== review.projectId || project.revision !== review.projectRevision) return true;
  return review.recipients.some(displayed => {
    const row = rows.find(r => r.id === displayed.id);
    return !row || row.revision !== displayed.revision || row.paidBatchId || project.paidHouseholds?.[row.id] || row.excluded ||
      row.templateId !== review.templateId || row.bodyOverride !== null || row.signOffOverride !== null ||
      weddingWordingIssues(project, row).length > 0 || weddingApprovalFingerprint(project, row) !== displayed.fingerprint;
  });
}

const filters = [
  "All",
  "Needs review",
  "Missing gift",
  "Cash gift",
  "Personalized",
  "Waiting for address",
  "Ready",
] as const;
type Filter = (typeof filters)[number];

function match(filter: Filter, p: Project, r: Person) {
  switch (filter) {
    case "Needs review":
      return !isApproved(p, r);
    case "Missing gift":
      return !r.gift.trim();
    case "Cash gift":
      return /\b(cash|check|cheque|money)\b/i.test(r.gift);
    case "Personalized":
      return (
        r.bodyOverride !== null ||
        r.signOffOverride !== null ||
        r.greeting !== null
      );
    case "Waiting for address":
      return !weddingAddressReady(r);
    case "Ready":
      return isReady(p, r);
    default:
      return true;
  }
}

function fitMessage(status: string): { label: string; tone: string } {
  if (status === "ok") {
    return {
      label: "Fits comfortably",
      tone: "wed-pill wed-pill-ready",
    };
  }
  if (status === "cozy") {
    return {
      label: "Getting snug — trim a few words",
      tone: "wed-pill wed-pill-warn",
    };
  }
  if (status === "unsupported_chars") {
    return {
      label: "Remove emojis or special symbols",
      tone: "wed-pill wed-pill-warn",
    };
  }
  return {
    label: "Too long for this card — trim slightly",
    tone: "wed-pill wed-pill-warn",
  };
}

function signOffNeedsName(signOff: string): boolean {
  const trimmed = signOff.trim();
  return trimmed.length > 0 && /,$/.test(trimmed);
}

function signOffExampleName(profile?: string): string {
  if (profile === "kids") return "Robin";
  if (profile === "corporate") return "Morgan";
  return "Alex & Jordan";
}

type WritingProps = PanelProps & {
  reviewNoteId?:string|null;
  registerFlush: (cb: () => Promise<boolean>) => () => void;
  onContinueToReview?: () => void;
  onReview?: () => void | Promise<void>;
  onAddRecipients: () => void;
};

export function WritingPanel(props: WritingProps) {
  const {
    state: { project: p, households },
    notify,
    registerFlush,
    onContinueToReview,
    onReview,
    onAddRecipients,
  } = props;
  const studio = studioProfile(p.profile);
  const continueToReview = onReview || onContinueToReview;
  const starters = !p.profile || p.profile==='wedding' ? BRIDAL_STARTERS : p.profile === 'corporate' ? GROUP_STARTERS : [
    {id:'shared-thanks',label:'After the party',body:studio.sampleBody,signOff:'Your friend,'},
    {id:'party-gift',label:'A birthday gift',body:'Thank you for my birthday present! It made my day feel extra special.',signOff:'Thank you,'},
  ];
  const cursorKey = "wed-cursor-" + p.id;
  const [current, setCurrent] = useState(() => {
      if(props.reviewNoteId) return props.reviewNoteId;
      try {
        return sessionStorage.getItem(cursorKey) || "";
      } catch {
        return "";
      }
    }),
    [filter, setFilter] = useState<Filter>(() => {
      if(props.reviewNoteId) return "All";
      try {
        return (
          filters.find(
            (f) => f === sessionStorage.getItem(cursorKey + "-filter"),
          ) || "All"
        );
      } catch {
        return "All";
      }
    });
  const [query, setQuery] = useState(""),
    [template, setTemplate] = useState(""),
    [selected, setSelected] = useState<Set<string>>(new Set()),
    [subset, setSubset] = useState<{body:string;signOff:string} | null>(null),
    [preview, setPreview] = useState<SharedNoteReview | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [count, setCount] = useState(0),
    [last, setLast] = useState<string | null>(null);
  const [mode, setMode] = useState(props.reviewNoteId ? "individual" : p.writingMode || "shared"),
    [newName, setNewName] = useState(""),
    [lastAssignment, setLastAssignment] = useState<
      { id: string; previous: string | null; appliedRevision: number }[]
    >([]);
  const [showAI, setShowAI] = useState(false),
    [suggestions, setSuggestions] = useState<Record<string, string>>({});
  const rowFlush = useRef<() => Promise<boolean>>(async () => true);
  const focusOnArrival = useRef<string | null>(props.reviewNoteId || null);
  const latest = useRef(props.state);
  latest.current = props.state;
  const working = useRef(false);
  const mutate: PanelProps["mutate"] = async (action, payload) => {
    const result = await props.mutate(action, payload);
    if (result.project && result.households) {
      latest.current = {
        ...latest.current,
        project: result.project as Project,
        households: result.households as Person[],
      };
    }
    return result;
  };
  const group = p.templates.find((t) => t.id === template);
  const inherited = {
    body: group?.body ?? p.sharedBody,
    signOff: group?.signOff ?? p.signOff,
  };
  const [overflowAllow, setOverflowAllow] = useState("");
  // Compare the resolved wording just as the server does. A second field
  // can widen the affected set while an edit is still pending.
  const affectedCount = (value: typeof inherited) => {
    const next = group
      ? {...p, templates:p.templates.map(t=>t.id===group.id ? {...t,...value} : t)}
      : {...p,sharedBody:value.body,signOff:value.signOff};
    return households.filter(r => r.templateId === (template || null) && !r.excluded &&
      !r.paidBatchId && !p.paidHouseholds?.[r.id] && isApproved(p,r) &&
      weddingApprovalFingerprint(next,r) !== r.approvedFingerprint).length;
  };
  const shared = useWeddingDraft(
    inherited,
    p.revision,
    async (value, revision) => {
      if (!value.body.replace(/[\s\u200B-\u200D\u2060\uFEFF]/g,""))
        throw new Error("Write a shared message before saving.");
      const patch = group
        ? {
            templates: p.templates.map((t) =>
              t.id === group.id ? { ...t, ...value } : t,
            ),
          }
        : { sharedBody: value.body, signOff: value.signOff };
      const over = weddingOverflow({ ...p, ...patch }, households);
      if (over.length && overflowAllow !== JSON.stringify(value))
        throw new Error(
          "Review the cards over the writing limit before saving this wording.",
        );
      const count = affectedCount(value);
      const r = await mutate("saveProject", { revision, patch });
      if (count) props.notify("Your shared wording changed. Review and approve " + pluralize(count,"card") + " again.");
      return (r.project as Project).revision;
    },
    value => affectedCount(value) > 0,
    `smn-wording:${p.id}:shared:${template}`, "note",
  );
  useEffect(
    () =>
      registerFlush(
        async () => (await shared.flush()) && (await rowFlush.current()),
      ),
    [registerFlush, shared.flush],
  );
  const visible = households.filter(
    (r) =>
      !r.excluded &&
      !r.paidBatchId &&
      !p.paidHouseholds?.[r.id] &&
      match(filter, p, r) &&
      [r.envelopeName, r.gift, r.insideName]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  const person = visible.find((r) => r.id === current) || visible[0];
  useEffect(() => {
    if (person?.id && focusOnArrival.current === person.id) {
      const heading = document.getElementById("wed-current-writer");
      heading?.focus({preventScroll:true});
      heading?.scrollIntoView({block:"start"});
      focusOnArrival.current = null;
    }
  }, [person?.id, current]);
  const selectedRows = visible.filter((r) => selected.has(r.id));
  const uncustomized = selectedRows.filter(r => r.bodyOverride === null && r.signOffOverride === null);
  const matchesShared = (r:Person) =>
      r.templateId === (template || null) &&
      r.bodyOverride === null &&
      r.signOffOverride === null &&
      weddingWordingIssues(p, r).length === 0;
  const reviewable = visible.filter(r => matchesShared(r) && !isApproved(p,r));
  const sharedCandidates = visible.filter(
    (r) =>
      r.templateId === (template || null) &&
      r.bodyOverride === null &&
      r.signOffOverride === null,
  );
  const sharedUnapproved = sharedCandidates.filter((r) => !isApproved(p, r));
  const sharedBlockingIssues = Array.from(
    new Set(sharedUnapproved.flatMap((r) => weddingWordingIssues(p, r))),
  );
  const sharedDisabledReason = !households.some(
    (r) => !r.excluded && !r.paidBatchId && !p.paidHouseholds?.[r.id],
  )
    ? "Add at least one recipient to review and approve shared notes."
    : sharedBlockingIssues.length > 0
      ? `To approve shared notes: ${sharedBlockingIssues.join(" ")}`
      : sharedCandidates.length > 0 && sharedUnapproved.length === 0
        ? "All matching shared notes in this view are already approved."
        : visible.length > 0
          ? "No unapproved recipients in this view use this shared wording."
          : "No recipients match the current filter.";
  const over = weddingOverflow(
    {
      ...p,
      ...(group
        ? {
            templates: p.templates.map((t) =>
              t.id === group.id ? { ...t, ...shared.value } : t,
            ),
          }
        : { sharedBody: shared.value.body, signOff: shared.value.signOff }),
    },
    households,
  );
  const openRows = households.filter(r=>!r.excluded && !r.paidBatchId && !p.paidHouseholds?.[r.id]);
  const totalNotes = openRows.length;
  const progress = openRows.filter(r=>isApproved(p,r)).length;
  const affected = shared.dirty ? affectedCount(shared.value) : 0;
  const editShared = (next:typeof inherited) => {
    setPreview(null);
    shared.update(next);
  };
  const readyToSendCount = openRows.filter(r=>isReady(p,r)).length;
  const progressPct = totalNotes ? Math.round(progress / totalNotes * 100) : 0;
  const progressSummary = `${progress} of ${totalNotes} notes approved`;
  const defaultReaders = openRows.filter(r => r.templateId === (template || null) && r.bodyOverride === null).length;
  const previewChanged = preview ? sharedNoteReviewChanged(preview, p, households) : false;
  const showPreview = (ids = selectedRows.map(r => r.id), templateId = template || null) => {
    const snapshot = latest.current;
    setPreview(captureSharedNoteReview(snapshot.project, snapshot.households, ids, templateId));
    requestAnimationFrame(() => document.getElementById("wed-shared-preview")?.focus());
  };

  const goto = (id: string) => {
    focusOnArrival.current = id;
    setCurrent(id);
    try {
      sessionStorage.setItem(cursorKey, id);
    } catch {}
  };
  const work = async (fn: () => Promise<void>) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      working.current = false;
      setBusy(false);
    }
  };
  async function changeMode(m: "individual" | "shared") {
    if (!(await shared.flush()) || !(await rowFlush.current())) return false;
    await mutate("saveProject", {
      revision: latest.current.project.revision,
      patch: { writingMode: m },
    });
    setMode(m);
    return true;
  }
  async function approve(row: Person) {
    if (!(await shared.flush()) || !(await rowFlush.current())) return;
    const active =
      latest.current.households.find((r) => r.id === row.id) || row;
    await mutate("approve", {
      ids: [active.id],
      revisions: { [active.id]: active.revision },
      projectRevision: latest.current.project.revision,
      mode: "individual",
    });
    setPreview(null);
    setLast(active.id);
    setCount((c) => c + 1);
    notify("Saved " + active.envelopeName + "’s card.");
    const others = visible.filter(
      (r) => r.id !== active.id && !isApproved(p, r),
    );
    if (others[0]) goto(others[0].id);
  }
  async function assign(tid: string | null) {
    const old = new Map(selectedRows.map((r) => [r.id, r.templateId]));
    const result = await mutate("assignTemplate", {
      ids: selectedRows.map((r) => r.id),
      revisions: Object.fromEntries(
        selectedRows.map((r) => [r.id, r.revision]),
      ),
      templateId: tid,
    });
    const installed = (result.households as Person[]).filter((r) =>
      old.has(r.id),
    );
    setLastAssignment(
      installed.map((r) => ({
        id: r.id,
        previous: old.get(r.id) ?? null,
        appliedRevision: r.revision,
      })),
    );
    notify("Wording assigned to " + pluralize(installed.length, "recipient") + ".");
  }
  async function undoAssignment() {
    for (const previous of new Set(lastAssignment.map((a) => a.previous))) {
      const groupRows = lastAssignment.filter((a) => a.previous === previous);
      const ids = groupRows.map((a) => a.id);
      await mutate("assignTemplate", {
        ids,
        revisions: Object.fromEntries(
          groupRows.map((a) => [a.id, a.appliedRevision]),
        ),
        templateId: previous,
      });
      setLastAssignment((left) => left.filter((a) => !ids.includes(a.id)));
    }
  }
  const addRecipients = !households.length && (
    <section className="wed-panel">
      <h2>Add your first recipients</h2>
      <p>Upload your {studio.list} or add one person to preview their greeting and personalize their card.</p>
      <button type="button" className="wed-primary" onClick={onAddRecipients}>Add recipients</button>
    </section>
  );
  return (
    <>
      {addRecipients}
      <div className="wed-progress-wrap">
        <div className="wed-progress-head">
          <strong>{progressSummary}</strong>
          <div className="wed-actions" style={{ margin: 0 }}>
            <span className="wed-meta">{readyToSendCount} ready to send</span>
            {readyToSendCount > 0 && continueToReview && (
              <button
                type="button"
                className="wed-primary"
                onClick={() => void work(async () => {
                  if ((await shared.flush()) && (await rowFlush.current())) await continueToReview?.();
                })}
              >
                Review &amp; send →
              </button>
            )}
          </div>
        </div>
        <div
          className="wed-progress-bar"
          role="progressbar"
          aria-label="Notes approved"
          aria-valuenow={progressPct}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div
            className="wed-progress-bar-fill"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>
      <div className="wed-actions">
        <button
          aria-pressed={mode === "shared"}
          onClick={() => void work(async () => { await changeMode("shared"); })}
        >
          Shared note
        </button>
        <button
          aria-pressed={mode === "individual"}
          onClick={() => void work(async () => { await changeMode("individual"); })}
        >
          Personal notes
        </button>
      </div>
      {mode === "shared" && openRows.some(row => row.gift.trim()) && (
        <p className="wed-meta">
          Everyone using this note gets the same wording. Choose Personal notes to add a detail for one recipient.
        </p>
      )}
      <div
        className={
          "wed-columns" + (mode === "individual" ? " wed-personal-mode" : "")
        }
      >
        <section className="wed-panel">
          <h2>
            {mode === "shared" ? "Your shared wording" : "Your writing list"}
          </h2>
          {mode === "shared" && (
            <>
              <label>
                Edit shared wording for
                <select
                  value={template}
                  onChange={async (e) => {
                    const v = e.target.value;
                    if (await shared.flush()) {
                      setTemplate(v);
                      setPreview(null);
                    }
                  }}
                >
                  <option value="">Project default</option>
                  {p.templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
              <p className="wed-meta">This body applies to {pluralize(defaultReaders, "recipient")} using this wording. Each person keeps their greeting and any personal wording.</p>
              <details><summary>Choose a different starter note</summary>
              <div
                className="wed-starter-pills"
                role="group"
                aria-label="Starter note templates"
              >
                {starters.map((starter) => (
                  <button
                    key={starter.id}
                    type="button"
                    onClick={() => {
                      editShared({
                        ...shared.value,
                        body: starter.body,
                        signOff: shared.value.signOff.trim() || starter.signOff,
                      });
                    }}
                  >
                    {starter.label}
                  </button>
                ))}
              </div>
              </details>
              <label>
                Your shared note
                <textarea
                  aria-label="Your shared note"
                  rows={4}
                  value={shared.value.body}
                  onChange={(e) => {
                    editShared({ ...shared.value, body: e.target.value });
                  }}
                />
              </label>
              <label>
                Sign-off
                <textarea
                  aria-label="Sign-off"
                  rows={2}
                  placeholder={studio.defaultSignOff + " Your name"}
                  value={shared.value.signOff}
                  onChange={(e) => {
                    editShared({ ...shared.value, signOff: e.target.value });
                  }}
                />
              </label>
              {signOffNeedsName(shared.value.signOff) && (
                <p className="wed-meta">
                  Add your names to the sign-off (e.g., {shared.value.signOff.trim()}{" "}
                  {signOffExampleName(p.profile)}) so recipients know who the card is from.
                </p>
              )}
              {over.length > 0 && shared.dirty && (
                <div className="wed-notice">
                  <strong>
                    {pluralize(over.length, "card")} may need trimming to fit
                    comfortably
                  </strong>
                  <ul>
                    {over.map((r) => (
                      <li key={r.id}>
                        {r.envelopeName} · {r.lines} of {r.maxLines} lines
                      </li>
                    ))}
                  </ul>
                  <button
                    onClick={() => {
                      setOverflowAllow(JSON.stringify(shared.value));
                      shared.update({ ...shared.value });
                    }}
                  >
                    Keep wording and review these cards
                  </button>
                </div>
              )}
              {shared.dirty && <p role="status">Unsaved shared wording. Card previews and approval counts still describe the saved version until you save.</p>}
              {affected > 0 && <div id="wed-confirm-shared" className="wed-notice" role="status" tabIndex={-1}>
                <p>{pluralize(affected,"card")} will need approval again if you save this wording.</p>
                <div className="wed-actions">
                  <button type="button" disabled={busy || shared.status==="saving" || (shared.status==="conflict" && !canRetryOriginalRevision(shared))}
                    onClick={()=>void shared.confirmSave()}>Save wording</button>
                  <button type="button" disabled={busy || shared.status==="saving"}
                    onClick={()=>shared.useTheirs()}>Discard changes</button>
                </div>
              </div>}
              <SaveStatus
                draft={shared}
                confirmWording={affected > 0}
                other={
                  <pre className="wed-letter">
                    {shared.server.body + "\n\n" + shared.server.signOff}
                  </pre>
                }
              />
              {!busy && !shared.dirty && !reviewable.length && (
                <p className={sharedBlockingIssues.length > 0 ? "wed-notice" : "wed-meta"} role="status">
                  {sharedDisabledReason}
                </p>
              )}
              <button className="wed-primary" disabled={busy || (!shared.dirty && !reviewable.length)} onClick={() => void work(async () => {
                if (!(await shared.flush()) || !(await rowFlush.current())) return;
                const snapshot = latest.current;
                const ids = new Set(visible.map(r=>r.id));
                const reviewedIds = snapshot.households.filter(r=>ids.has(r.id) && r.templateId === (template || null) &&
                  r.bodyOverride === null && r.signOffOverride === null && !isApproved(snapshot.project,r) && !weddingWordingIssues(snapshot.project,r).length).map(r=>r.id);
                setSelected(new Set(reviewedIds));
                showPreview(reviewedIds);
              })}>Review shared notes{shared.dirty ? "" : ` (${reviewable.length})`}</button>
              {preview && (
                <section className="wed-notice" aria-labelledby="wed-shared-preview">
                  <h3 tabIndex={-1} id="wed-shared-preview">Review {pluralize(preview.recipients.length, "shared note")}</h3>
                  <p>These are the exact words for the named recipients below, including each greeting and sign-off. You can approve a note while waiting for an address.</p>
                  <ul className="wed-list wed-scroll">
                    {preview.recipients.map((r, index) => (
                      <li key={r.id}>
                        <details open={index === 0}>
                          <summary>{r.name} · {r.greeting || "No greeting"}</summary>
                          <pre className="wed-letter wed-letter-preview" style={{fontFamily:handFont(p.handwriting)}} aria-label={`Exact note for ${r.name}`}>{r.note}</pre>
                        </details>
                      </li>
                    ))}
                  </ul>
                  {preview.exceptions.length > 0 && <>
                    <p>{pluralize(preview.exceptions.length, "selected recipient")} will not be included in this approval:</p>
                    <ul>{preview.exceptions.map(r => <li key={r.id}>
                      <strong>{r.name}</strong> · {r.reason}{" "}
                      {openRows.some(row => row.id === r.id) && <button type="button" disabled={busy} onClick={() => void work(async () => {
                        if (!(await changeMode("individual"))) return;
                        setFilter("All");
                        setQuery("");
                        goto(r.id);
                        setPreview(null);
                      })}>Review individually</button>}
                    </li>)}</ul>
                  </>}
                  {previewChanged && <p role="alert">A saved note or recipient changed. Review the updated notes before approving.</p>}
                  {!preview.recipients.length && !previewChanged && (
                    <p className="wed-meta" role="status">
                      Resolve the items listed above or review personal notes individually before approving.
                    </p>
                  )}
                  <div className="wed-actions">
                    <button
                      type="button"
                      className="wed-primary"
                      disabled={!preview.recipients.length || busy || previewChanged}
                      onClick={() => void work(async () => {
                        const displayed = preview;
                        if (!(await shared.flush()) || !(await rowFlush.current())) return;
                        if (sharedNoteReviewChanged(displayed, latest.current.project, latest.current.households)) {
                          throw new Error("A saved note or recipient changed. Review the updated notes before approving.");
                        }
                        await mutate("approve", {
                          ids: displayed.recipients.map(r => r.id),
                          revisions: Object.fromEntries(displayed.recipients.map(r => [r.id, r.revision])),
                          projectRevision: displayed.projectRevision,
                          mode: "shared",
                        });
                        setPreview(null);
                        notify(pluralize(displayed.recipients.length, "shared note") + " approved.");
                        await continueToReview?.();
                      })}
                    >Approve {preview.recipients.length} and continue to Review</button>
                    {previewChanged && <button type="button" disabled={busy} onClick={() => void work(async () => {
                      if ((await shared.flush()) && (await rowFlush.current()))
                        showPreview([...preview.recipients, ...preview.exceptions].map(r => r.id), preview.templateId);
                    })}>Review updated notes</button>}
                  </div>
                </section>
              )}
              {p.templates.length < 4 && (
                <details>
                  <summary>Create another shared template</summary>
                  <label>
                    Template name
                    <input
                      maxLength={50}
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                    />
                  </label>
                  <button
                    disabled={!newName.trim() || busy}
                    onClick={() =>
                      void work(async () => {
                        if (!(await shared.flush())) return;
                        await mutate("saveProject", {
                          revision: latest.current.project.revision,
                          patch: {
                            templates: [
                              ...latest.current.project.templates,
                              {
                                id: crypto.randomUUID(),
                                name: newName.trim(),
                                body: shared.value.body,
                                signOff: shared.value.signOff,
                                revision: 1,
                              },
                            ],
                          },
                        });
                        setNewName("");
                      })
                    }
                  >
                    Create template
                  </button>
                </details>
              )}
            </>
          )}
          <label>
            Search recipients
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <label>
            Show recipients
            <select
              value={filter}
              onChange={async (e) => {
                const v = e.target.value as Filter;
                if (await rowFlush.current()) {
                  setFilter(v);
                  try {
                    sessionStorage.setItem(cursorKey + "-filter", v);
                  } catch {}
                }
              }}
            >
              {filters.filter(f=>p.profile!=="corporate" || !["Missing gift","Cash gift"].includes(f)).map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </label>
          {visible.length > 0 && <div className="wed-actions">
            <button
              onClick={() => {
                setSelected(new Set(visible.map((r) => r.id)));
                setPreview(null);
              }}
            >
              Select {visible.length} shown
            </button>
            <button
              onClick={() => {
                setSelected(new Set());
                setPreview(null);
              }}
            >
              Clear selection
            </button>
          </div>}
          <ul className="wed-list wed-scroll">
            {visible.map((r) => (
              <li key={r.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={selected.has(r.id)}
                    onChange={(e) => {
                      const set = new Set(selected);
                      if (e.target.checked) set.add(r.id);
                      else set.delete(r.id);
                      setSelected(set);
                      setPreview(null);
                    }}
                  />
                  {r.envelopeName}
                  {isReady(p,r) ? " · ready to send" : isApproved(p,r) ? " · note approved, needs address" : ""}
                </label>
              </li>
            ))}
          </ul>
          {mode === "shared" && (
            <>
              <div className="wed-actions">
                <button
                  disabled={!selectedRows.length || busy}
                  onClick={() =>
                    void work(async () => {
                      if ((await shared.flush()) && (await rowFlush.current())) showPreview();
                    })
                  }
                >
                  Review selected shared notes
                </button>
                {p.templates.length > 0 && (
                  <button
                    disabled={busy || !selectedRows.length}
                    onClick={() => void work(() => assign(template || null))}
                  >
                    Assign this template to selected recipients
                  </button>
                )}
                {lastAssignment.length > 0 && (
                  <button
                    disabled={busy}
                    onClick={() => void work(undoAssignment)}
                  >
                    Undo template assignment
                  </button>
                )}
              </div>
              {selectedRows.length > 0 && (<details>
                <summary>Write different wording for selected recipients</summary>
                <p>Applies to {pluralize(uncustomized.length,"selected recipient")} using shared wording. {selectedRows.length - uncustomized.length} personal notes are protected.</p>
                {subset ? <>
                  <label>Note for selected recipients<textarea rows={4} value={subset.body} onChange={e=>setSubset({...subset, body:e.target.value})}/></label>
                  <label>Sign-off for selected recipients<textarea rows={2} value={subset.signOff} onChange={e=>setSubset({...subset,signOff:e.target.value})}/></label>
                  <button disabled={busy || !uncustomized.length || !subset.body.trim()} onClick={()=>void work(async()=>{
                    if (!(await shared.flush()) || !(await rowFlush.current())) return;
                    const result=await mutate("applySelectedWording",{
                      ids:uncustomized.map(r=>r.id),revisions:Object.fromEntries(uncustomized.map(r=>[r.id,r.revision])),
                      projectRevision:latest.current.project.revision, ...subset,
                    });
                    setTemplate(String(result.templateId ?? "")); setSubset(null); setSelected(new Set(uncustomized.map(r=>r.id)));
                    showPreview(uncustomized.map(r=>r.id), String(result.templateId || "") || null);
                  })}>Apply to {pluralize(uncustomized.length,"selected recipient")}</button>
                  <button onClick={()=>setSubset(null)}>Cancel wording edit</button>
                </> : <button disabled={!uncustomized.length} onClick={()=>setSubset({...shared.value})}>Write a group note</button>}
              </details>)}
            </>
          )}
          <div className="wed-actions">
            <button
              disabled={!person && !selected.size}
              onClick={async () => {
                if ((await shared.flush()) && (await rowFlush.current()))
                  setShowAI(!showAI);
              }}
            >
              Draft personal note ideas (AI)
            </button>
          </div>
          {showAI && (
            <DraftAssistant
              {...props}
              mutate={mutate}
              ids={
                selectedRows.length
                  ? selectedRows
                      .filter((r) => r.bodyOverride === null)
                      .map((r) => r.id)
                      .slice(0, 100)
                  : person
                    ? [person.id]
                    : []
              }
              onSuggestions={(items) =>
                setSuggestions(
                  Object.fromEntries(items.map((s) => [s.id, s.text])),
                )
              }
            />
          )}
        </section>
        <section className="wed-note">
          <h2>Personalize this card</h2>
          {person ? (
            <>
              <label>
                Recipient
                <select
                  value={person.id}
                  onChange={async (e) => {
                    const id = e.target.value;
                    if (await rowFlush.current()) goto(id);
                  }}
                >
                  {visible.map((r) => (
                    <option value={r.id} key={r.id}>
                      {r.envelopeName}
                    </option>
                  ))}
                </select>
              </label>
              <RowWriter
                key={person.id}
                {...props}
                mutate={mutate}
                row={person}
                individual={mode === "individual"}
                beforePersonal={shared.flush}
                register={(cb) => {
                  rowFlush.current = cb;
                }}
                onApprove={() => work(() => approve(person))}
                sharedDirty={shared.dirty}
                hasNext={visible.some(r => r.id !== person.id && !isApproved(p, r))}
                busy={busy}
                suggestion={suggestions[person.id]}
                onAcceptSuggestion={() =>
                  setSuggestions((s) => {
                    const n = { ...s };
                    delete n[person.id];
                    return n;
                  })
                }
              />
              <div className="wed-actions">
                <button
                  disabled={visible.length < 2}
                  onClick={() =>
                    void work(async () => {
                      if (await rowFlush.current())
                        goto(
                          visible[
                            (visible.indexOf(person) + 1) % visible.length
                          ].id,
                        );
                    })
                  }
                >
                  Skip for now →
                </button>
                {last && openRows.some(r=>r.id===last && isApproved(p,r)) && (
                  <button
                    onClick={() =>
                      void work(async () => {
                        const r = latest.current.households.find(
                          (h) => h.id === last,
                        );
                        if (r) {
                          await mutate("undoApproval", {
                            id: r.id,
                            ids: [r.id],
                            revision: r.revision,
                            revisions: { [r.id]: r.revision },
                          });
                          goto(r.id);
                          setLast(null);
                          setCount((c) => Math.max(0, c - 1));
                        }
                      })
                    }
                  >
                    Undo approval
                  </button>
                )}
              </div>
              {count > 0 && count % 10 === 0 && (
                <p role="status">
                  10 more done! Everything auto-saves — take a breather anytime.
                </p>
              )}
            </>
          ) : (
            <p>Add a recipient or choose a different filter to write a card.</p>
          )}
        </section>
      </div>
      {error && (
        <p role="alert" className="wed-notice">
          {error}
        </p>
      )}
    </>
  );
}

function RowWriter({
  individual,
  beforePersonal,
  state: { project: p },
  row,
  mutate,
  register,
  onApprove,
  sharedDirty,
  hasNext,
  busy,
  suggestion,
  onAcceptSuggestion,
}: PanelProps & {
  row: Person;
  individual: boolean;
  beforePersonal: () => Promise<boolean>;
  register: (cb: () => Promise<boolean>) => void;
  onApprove: () => Promise<void>;
  sharedDirty: boolean;
  hasNext: boolean;
  busy: boolean;
  suggestion?: string;
  onAcceptSuggestion: () => void;
}) {
  const [personal, setPersonal] = useState(
      individual || row.bodyOverride !== null || row.signOffOverride !== null,
    ),
    [restore, setRestore] = useState(false);
  useEffect(() => {
    if (individual) setPersonal(true);
  }, [individual]);
  const draft = useWeddingDraft(
    {
      greeting: row.greeting,
      bodyOverride: row.bodyOverride,
      signOffOverride: row.signOffOverride,
      memory: row.memory,
    },
    row.revision,
    async (patch, revision) => {
      const r = await mutate("saveHousehold", { id: row.id, revision, patch });
      return (r.households as Person[]).find((h) => h.id === row.id)!.revision;
    },
    undefined,
    `smn-wording:${p.id}:row:${row.id}`, "note",
  );
  useEffect(() => {
    register(draft.flush);
    return () => register(async () => true);
  }, [draft.flush, register]);
  const [editingGreeting,setEditingGreeting]=useState(false);
  const view = { ...row, ...draft.value },
    fields = resolved(p, view),
    note = noteFor(p, view),
    fit = weddingNoteFit(p, view),
    issues = weddingWordingIssues(p, view),
    fontName = weddingFontDisplayName(p.handwriting),
    fitBadge = fitMessage(fit.status);
  if (editingGreeting && !fields.greeting) issues.push("Write a greeting or select Leave greeting blank.");

  return (
    <>
      <h3 className="wed-active-recipient" id="wed-current-writer" tabIndex={-1}>
        {row.envelopeName}
      </h3>
      <div className="wed-pills" style={{ marginBottom: "0.5rem" }}>
        <span className="wed-pill wed-pill-neutral">
          {row.gift
            ? `${studioProfile(p.profile).detail}: ${row.gift}`
            : "No detail listed"}
        </span>
        <span
          className={
            weddingAddressReady(row)
              ? "wed-pill wed-pill-ready"
              : "wed-pill wed-pill-warn"
          }
        >
          {weddingAddressReady(row)
            ? "Address ready"
            : "Waiting for address — you can write now"}
        </span>
      </div>
      <div className="wed-pills">
        <span className="wed-pill wed-pill-neutral">{fontName}</span>
        <span className={fitBadge.tone}>{fitBadge.label}</span>
      </div>
      <pre
        className="wed-letter wed-letter-preview"
        style={{ fontFamily: handFont(p.handwriting) }}
        aria-label="Live folded A2 card preview"
      >
        {note || "Your finished note will appear here."}
      </pre>
      <p className="wed-meta">
        {fit.wrappedLines}/{fit.maxLines} lines · {fontName}
      </p>
      <label>
        A detail you remember (for reference only)
        <textarea
          rows={2}
          value={draft.value.memory}
          onChange={(e) =>
            draft.update({ ...draft.value, memory: e.target.value })
          }
        />
      </label>
      {draft.value.greeting===null && (!row.insideNameConfirmed || row.greetingNeedsReview) &&
        <p className="wed-notice">Write the full greeting below, choose a blank greeting, or confirm names in Your people.</p>}
      <label>
        Greeting
        <select
          value={
            editingGreeting ? "custom" : draft.value.greeting === null
              ? "names"
              : draft.value.greeting === ""
                ? "none"
                : "custom"
          }
          onChange={(e) => {
            setEditingGreeting(e.target.value==="custom");
            draft.update({
              ...draft.value,
              greeting:
                e.target.value === "names"
                  ? null
                  : e.target.value === "none"
                    ? ""
                    : fields.greeting || "Dear "+row.envelopeName+",",
            });
          }}
        >
          <option value="names">Use recipient’s greeting</option>
          <option value="custom">Write a greeting</option>
          <option value="none">Leave greeting blank</option>
        </select>
      </label>
      {(editingGreeting || draft.value.greeting !== "") && (
        <label>
          Inside greeting
          <input
            value={draft.value.greeting ?? fields.greeting}
            placeholder="Dear Alex,"
            onChange={(e) => {
              setEditingGreeting(true);
              draft.update({ ...draft.value, greeting: e.target.value });
            }}
          />
        </label>
      )}
      {!personal && draft.value.bodyOverride === null ? (
        <button
          onClick={async () => {
            if (await beforePersonal()) setPersonal(true);
          }}
        >
          Personalize this card
        </button>
      ) : (
        <>
          <label>
            Your words
            <textarea
              aria-label="Your words"
              rows={4}
              value={draft.value.bodyOverride ?? fields.body}
              onChange={(e) =>
                draft.update({ ...draft.value, bodyOverride: e.target.value })
              }
            />
          </label>
          <label>
            Personal sign-off
            <textarea
              rows={2}
              aria-label="Personal sign-off"
              value={draft.value.signOffOverride ?? fields.signOff}
              onChange={(e) =>
                draft.update({
                  ...draft.value,
                  signOffOverride: e.target.value,
                })
              }
            />
          </label>
          <button onClick={() => setRestore(true)}>
            Use shared note again
          </button>
          {restore && (
            <div className="wed-notice">
              <p>This replaces the personal note and sign-off with:</p>
              <pre className="wed-letter">
                {resolved(p, {
                  ...row,
                  bodyOverride: null,
                  signOffOverride: null,
                }).body +
                  "\n" +
                  resolved(p, {
                    ...row,
                    bodyOverride: null,
                    signOffOverride: null,
                  }).signOff}
              </pre>
              <button
                onClick={() => {
                  draft.update({
                    ...draft.value,
                    bodyOverride: null,
                    signOffOverride: null,
                  });
                  setRestore(false);
                  setPersonal(false);
                }}
              >
                Replace my wording
              </button>
              <button onClick={() => setRestore(false)}>Keep my wording</button>
            </div>
          )}
        </>
      )}
      {(draft.dirty || sharedDirty) && <p role="status" className="wed-notice">Unsaved wording preview. Approval counts describe saved notes until these changes are saved.</p>}
      <p className="wed-meta">
        {draft.value.bodyOverride === null && draft.value.signOffOverride === null && draft.value.greeting === null
          ? "Using shared note"
          : "Personalized note"}
      </p>
      {suggestion && (
        <div className="wed-notice">
          <h3>Suggested note</h3>
          <pre className="wed-letter">{suggestion}</pre>
          <button
            onClick={() => {
              draft.update({ ...draft.value, bodyOverride: suggestion });
              setPersonal(true);
              onAcceptSuggestion();
            }}
          >
            Use these words for this card
          </button>
        </div>
      )}
      <SaveStatus
        draft={draft}
        other={
          <pre className="wed-letter">
            {noteFor(p, { ...row, ...draft.server })}
          </pre>
        }
      />
      {signOffNeedsName(fields.signOff) && (
        <p className="wed-meta">
          Tip: add your names to the sign-off (e.g., {fields.signOff.trim()}{" "}
          {signOffExampleName(p.profile)}) before approving.
        </p>
      )}
      {issues.length > 0 && (
        <p className="wed-notice" role="status">
          To approve this card: {issues.join(" ")}
        </p>
      )}
      {isApproved(p, row) && !draft.dirty && !sharedDirty ? (
        <p className="wed-pill wed-pill-ready" role="status">Note approved ✓</p>
      ) : (
        <button
          className="wed-primary"
          disabled={busy || !!issues.length}
          onClick={() => void (async () => {
            if (await draft.flush()) await onApprove();
          })()}
        >
          {hasNext ? "Looks great — next card →" : "Approve this note"}
        </button>
      )}
    </>
  );
}
