"use client";
import { readSocialAttribution } from "@/lib/stats/social-client";
import Link from "next/link";
import {entryProfile, studioProfileId, studioProfile, type GroupOccasion, type StudioProfileId} from '@/lib/wedding/profiles';
import { untouchedSample } from "@/lib/wedding/examples";
import { StudioExample, MailedPrices } from "./StudioExample";
import { SampleTour } from "./SampleTour";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { AuthModal } from "@/components/AuthModal";
import { useAuth } from "@/context/AuthContext";
import {
  readWeddingAttributionPayload,
  trackWeddingLanding,
  trackWeddingFunnelEvent,
} from "@/lib/wedding/attribution-client";
import { CardPanel } from "./CardPanel";
import { isWeddingSampleHousehold, weddingAddressReady } from "@/lib/wedding/domain";
import { PeoplePanel, PrivateLink } from "./PeoplePanel";
import { WritingPanel } from "./WritingPanel";
import { Rates, ReviewPanel } from "./ReviewPanel";
import { SharingPanel } from "./SharingPanel";
import {
  errorMessage,
  postWedding,
  weddingRequest,
  WeddingRequestError,
  type Snapshot,
} from "./client";

const tabs = [
  "Your card",
  "Your people",
  "Your words",
  "Review & send",
] as const;
const nextStepLabels = [
  "Your card",
  "Your people",
  "Your words",
  "Review & send",
] as const;
type APIResult = Record<string, unknown> & Partial<Snapshot>;

export function WeddingWorkspace({
  purchasingOpen,
  profile = "wedding",
  occasion,
  founderPreview = false,
  stagingReviewOnly = false,
}: {
  purchasingOpen: boolean;
  profile?: StudioProfileId;
  occasion?: GroupOccasion;
  founderPreview?: boolean;
  stagingReviewOnly?: boolean;
}) {
  const landing = entryProfile(profile, occasion);
  const [tourId,setTourId] = useState<string | null>(null);
  const starting = useRef(false);
  const [state, setState] = useState<Snapshot | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [notice, setNotice] = useState(""),
    [step, setStep] = useState(0),
    [auth, setAuth] = useState(false),
    [editId, setEditId] = useState<string | null>(null),
    [reviewNoteId, setReviewNoteId] = useState<string | null>(null),
    [newStart, setNewStart] = useState(false),
    [returnLink, setReturnLink] = useState(""),
    [returnInviteId, setReturnInviteId] = useState(""),
    [returnLinkSaved, setReturnLinkSaved] = useState(false),
    [recoveryLink, setRecoveryLink] = useState<{
      kind: "device" | "partner";
      link: string;
      inviteId: string;
    } | null>(null),
    [recoveryBusy, setRecoveryBusy] = useState(false),
    [recoveryEmailOpen, setRecoveryEmailOpen] = useState(false),
    [recoveryEmail, setRecoveryEmail] = useState(""),
    [recoveryEmailReview, setRecoveryEmailReview] = useState<string | null>(null),
    [recoveryEmailStatus, setRecoveryEmailStatus] = useState<{
      sent: boolean;
      sentTo?: string;
      warning?: string;
    } | null>(null),
    [estimate, setEstimate] = useState(String(landing.sampleSize)),
    [intl, setIntl] = useState("0");
  const studio = state && !newStart ? entryProfile(profile,state.project.occasion) : landing;
  const { loading: authLoading } = useAuth();
  const mounted = useRef(true),
    initialized = useRef(false),
    landingTracked = useRef(false),
    fragment = useRef<string | null>(null),
    paymentReturn = useRef(false),
    privateEntry = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const flushers = useRef(new Set<() => Promise<boolean>>());
  const registerFlush = useCallback((cb: () => Promise<boolean>) => {
    flushers.current.add(cb);
    return () => {
      flushers.current.delete(cb);
    };
  }, []);
  const flushAll = useCallback(async () => {
    for (const flush of Array.from(flushers.current)) {
      if (!(await flush())) return false;
    }
    return true;
  }, []);
  const apply = useCallback((data: APIResult) => {
    if (data.project && data.households && data.actor && mounted.current) {
      flushSync(() => setState(data as Snapshot));
    }
  }, []);
  const refresh = useCallback(async () => {
    const data = await weddingRequest<Snapshot>("project");
    apply(data);
  }, [apply]);
  const mutate = useCallback(
    async (action: string, payload: Record<string, unknown> = {}) => {
      try {
        const data = await postWedding<APIResult>("project", {
          action,
          ...payload,
        });
        apply(data);
        const project = data.project;
        if (project && action !== "create") {
          const demo = project.sampleProject === true ||
            data.households?.some(row => isWeddingSampleHousehold(row.id));
          const payloadScope = {
            projectId: project.id,
            sample: Boolean(demo),
            testActivity: data.testActivity === true || project.founderTest === true,
          };
          const options = { stagingReviewOnly, uniqueBy: project.id, persistent: true };
          let recipientMethod = data.recipientMethod;
          if (action === "saveProject" && data.frontSaved === true) {
            trackWeddingFunnelEvent("wedding_cover_saved", profile, payloadScope, options);
          }
          if (action === "importHouseholds" && typeof data.imported === "number" && data.imported > 0 && !data.replay) {
            trackWeddingFunnelEvent("wedding_list_imported", profile, {
              ...payloadScope,
              householdCount: data.imported,
            }, options);
            if (data.validImportedRecipient) recipientMethod = "import";
          }
          if (recipientMethod === "manual" || recipientMethod === "import" || recipientMethod === "recipient_link") {
            trackWeddingFunnelEvent("wedding_recipient_saved", profile, { ...payloadScope, recipientMethod }, options);
          }
          if (action === "approve" && data.approvedRealNote === true) {
            trackWeddingFunnelEvent("wedding_note_approved", profile, payloadScope, options);
          }
        }
        return data;
      } catch (e) {
        if (e instanceof WeddingRequestError && e.status === 409) {
          await refresh().catch(() => {});
        }
        throw e;
      }
    },
    [apply, profile, refresh, stagingReviewOnly],
  );
  const navigate = useCallback(
    async (n: number, alreadySaved = false) => {
      if (!alreadySaved && !(await flushAll())) return;
      if (n !== 2) setReviewNoteId(null);
      setStep(n);
      try {
        if (state)
          sessionStorage.setItem("wed-step-" + state.project.id, String(n));
      } catch {}
      requestAnimationFrame(() => heading.current?.focus());
    },
    [flushAll, state],
  );
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (location.hash) {
      fragment.current = new URLSearchParams(location.hash.slice(1)).get(
        "wedding",
      );
      if (fragment.current) privateEntry.current = true;
      history.replaceState(null, "", location.pathname + location.search);
    }
    const search = new URLSearchParams(location.search);
    if (["token", "discount", "code", "promo", "followupRef"].some(key => search.has(key))) {
      privateEntry.current = true;
    }
    if (search.get("return") === "payment") {
      paymentReturn.current = true;
      privateEntry.current = true;
      history.replaceState(null, "", location.pathname);
    }
    if (initialized.current || authLoading) return;
    initialized.current = true;
    const token = fragment.current;
    void (async () => {
      try {
        let data: Snapshot;
        if (token) {
          try {
            data = await postWedding<Snapshot>("project", {
              action: "redeem",
              token,
            });
            fragment.current = null;
          } catch (e) {
            if (
              e instanceof WeddingRequestError &&
              e.code === "project_required"
            ) {
              setNotice(
                "Start your cards to apply this tester invitation to your new project.",
              );
              return;
            }
            throw e;
          }
        } else data = await weddingRequest<Snapshot>("project");
        if(studioProfileId(data.project.profile)!==profile) {
          location.replace(studioProfile(data.project.profile).path);
          return;
        }
        apply(data);
        let initial = 0;
        try {
          initial =
            Number(sessionStorage.getItem("wed-step-" + data.project.id)) || 0;
        } catch {}
        setStep(
          paymentReturn.current || data.project.activeBatchId
            ? 3
            : Math.max(0, Math.min(3, initial)),
        );
      } catch (e) {
        if (
          !(e instanceof WeddingRequestError && [401, 404].includes(e.status))
        )
          setError(errorMessage(e));
      } finally {
        if (mounted.current) setLoading(false);
      }
    })();
  }, [apply, authLoading, profile]);

  const showingLanding = !loading && (!state || newStart);
  useEffect(() => {
    if (!showingLanding || state || error || privateEntry.current || landingTracked.current) return;
    landingTracked.current = true;
    trackWeddingLanding(profile, stagingReviewOnly, founderPreview);
  }, [error, founderPreview, profile, showingLanding, state, stagingReviewOnly]);

  async function saveReturnLink() {
    setBusy(true);
    setError("");
    try {
      if (!(await flushAll())) return;
      const result = await mutate("invite", {kind: "device"});
      if (typeof result.link !== "string" || !result.link) throw new Error("Could not create a return link.");
      setReturnLink(result.link);
      setReturnInviteId(String(result.inviteId || ""));
      setReturnLinkSaved(false);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function resetRecoveryEmailUi() {
    setRecoveryEmailOpen(false);
    setRecoveryEmailReview(null);
    setRecoveryEmailStatus(null);
  }

  async function issueQuickLink(kind: "device" | "partner") {
    if (!state || synthetic || state.actor.role !== "owner") return;
    setRecoveryBusy(true);
    setError("");
    resetRecoveryEmailUi();
    try {
      if (!(await flushAll())) return;
      const result = await mutate("invite", { kind });
      if (typeof result.link !== "string" || !result.link) {
        throw new Error("Could not create a private link.");
      }
      setRecoveryLink({
        kind,
        link: result.link,
        inviteId: String(result.inviteId || ""),
      });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setRecoveryBusy(false);
    }
  }

  function reviewRecoveryEmail() {
    const trimmed = recoveryEmail.trim().toLowerCase();
    if (!trimmed || !/^[^\s@<>()[\]\\,;:"']+@[^\s@<>()[\]\\,;:"']+\.[^\s@<>()[\]\\,;:"']{2,}$/.test(trimmed)) {
      setRecoveryEmailStatus({
        sent: false,
        warning: "Enter a valid email address before sending.",
      });
      return;
    }
    setRecoveryEmail(trimmed);
    setRecoveryEmailReview(trimmed);
    setRecoveryEmailStatus(null);
  }

  async function sendRecoveryEmail(targetEmail: string) {
    if (!state || synthetic || state.actor.role !== "owner") return;
    setRecoveryBusy(true);
    setError("");
    setRecoveryEmailStatus(null);
    try {
      if (!(await flushAll())) return;
      const result = await mutate("emailDeviceLink", {
        email: targetEmail,
        confirmed: true,
      });
      if (typeof result.link === "string" && result.link) {
        setRecoveryLink({
          kind: "device",
          link: result.link,
          inviteId: String(result.inviteId || ""),
        });
      }
      if (result.emailSent === true) {
        const sentTo =
          typeof result.sentTo === "string" && result.sentTo
            ? result.sentTo
            : targetEmail;
        setRecoveryEmailStatus({ sent: true, sentTo });
        setRecoveryEmailReview(null);
        setRecoveryEmailOpen(false);
      } else {
        setRecoveryEmailStatus({
          sent: false,
          warning:
            typeof result.emailWarning === "string" && result.emailWarning
              ? result.emailWarning
              : "We could not send the email just now. Copy your private link below instead.",
        });
        setRecoveryEmailReview(null);
      }
    } catch (e) {
      setRecoveryEmailStatus({
        sent: false,
        warning: errorMessage(e),
      });
    } finally {
      setRecoveryBusy(false);
    }
  }

  async function start(sample: boolean) {
    if (starting.current) return;
    starting.current = true;
    setBusy(true);
    setError("");
    try {
      if (!(await flushAll())) return;
      if (state) {
        const current = await weddingRequest<Snapshot>("project");
        if (current.project.id !== state.project.id || current.project.activeBatchId || current.actor.role !== "owner") {
          throw new Error("This project changed. Reopen it before starting another project.");
        }
        if (!untouchedSample(current.project,current.households) &&
            (!returnLink || !returnLinkSaved || !returnInviteId ||
             !current.invites?.some(i => i.inviteId === returnInviteId && i.expiresAt > Date.now()))) {
          apply(current);
          setTourId(null);
          setNewStart(false);
          setReturnLink(""); setReturnInviteId(""); setReturnLinkSaved(false);
          throw new Error("Your changes are saved. Get a return link under Start another project before switching.");
        }
      }
      const invited = Boolean(fragment.current);
      const d = await postWedding<APIResult>("project", {
        action: "create", sample,
        new: Boolean(state),
        occasion: state && !newStart ? state.project.occasion : occasion,
        attribution: readWeddingAttributionPayload(),
        socialAttribution: readSocialAttribution(),
      });
      const openTour = sample && d.projectCreated === true && !invited && !paymentReturn.current &&
        d.project && d.households && untouchedSample(d.project, d.households);
      setTourId(openTour ? d.project!.id : null);
      setStep(d.project?.activeBatchId ? 3 : sample ? 1 : 0);
      setNewStart(false);
      setEditId(null);
      setReviewNoteId(null);
      setReturnLink("");
      setReturnInviteId("");
      setReturnLinkSaved(false);
      setRecoveryLink(null);
      resetRecoveryEmailUi();
      setRecoveryEmail("");
      setNotice(sample || !d.projectCreated ? "" : "Your private card project is ready.");
      apply(d);
      if (fragment.current) {
        await mutate("redeem", { token: fragment.current });
        fragment.current = null;
      }
      if (d.projectCreated === true && d.project) {
        trackWeddingFunnelEvent(
          sample ? "wedding_sample_started" : "wedding_project_started",
          profile,
          {
            sample,
            projectId: d.project.id,
            testActivity: d.testActivity === true,
            ...(sample ? { householdCount: d.households?.length ?? studio.sampleSize } : {}),
          },
          { stagingReviewOnly, uniqueBy: d.project.id, persistent: true },
        );
      }
      if (!d.project) await refresh();
      window.scrollTo(0,0);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      starting.current = false;
      setBusy(false);
    }
  }

  async function finishSignIn() {
    setAuth(false);
    try {
      if (state) {
        await mutate("claim");
        setNotice("You're signed in! Pick up right where you left off.");
      }
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  const props = state
    ? { state, mutate, refresh, notify: setNotice, signIn: () => setAuth(true) }
    : null;
  const hasSampleRows = state?.households.some(row => isWeddingSampleHousehold(row.id));
  const synthetic = hasSampleRows && state?.households.every(row => isWeddingSampleHousehold(row.id));
  const untouched = state && untouchedSample(state.project,state.households);
  const validEstimate =
    /^\d{1,3}$/.test(estimate) &&
    +estimate >= 1 &&
    +estimate <= 250 &&
    /^\d{1,3}$/.test(intl) &&
    +intl <= +estimate;

  return (
    <main className="wed">
      <header className="wed-top">
        <Link href="/" className="wed-brand" aria-label="SendMyNotes Home">
          <span className="wed-brand-mark" aria-hidden="true">
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M15.707 21.293a1 1 0 0 1-1.414 0l-1.586-1.586a1 1 0 0 1 0-1.414l5.586-5.586a1 1 0 0 1 1.414 0l1.586 1.586a1 1 0 0 1 0 1.414z" />
              <path d="m18 13-1.375-6.874a1 1 0 0 0-.746-.776L3.235 2.028a1 1 0 0 0-1.207 1.207L5.35 15.879a1 1 0 0 0 .776.746L13 18" />
              <path d="m2.3 2.3 7.286 7.286" />
              <circle cx="11" cy="11" r="2" />
            </svg>
          </span>
          <span>SendMyNotes</span>
        </Link>
        <div className="wed-top-right">
          <span>{studio.label}</span>
        </div>
      </header>
      {loading ? (
        <p className="wed-notice" role="status">
          Opening your project…
        </p>
      ) : !state || newStart ? (
        <>
          <section className="wed-landing">
            <div>
              <h1>{studio.heading}</h1>
              <p>
                {studio.description}
              </p>
              <div className="wed-cta-stack">
                <div className="wed-actions">
                  <button
                    className="wed-primary"
                    onClick={() => void start(false)}
                    disabled={busy}
                  >
                    {studio.start}
                  </button>
                  <button
                    className="wed-quiet-btn"
                    onClick={() => void start(true)}
                    disabled={busy}
                  >
                    {profile === "wedding" ? "Preview a sample wedding" : "Explore a sample project"}
                  </button>
                  {state && (
                    <button onClick={() => setNewStart(false)}>
                      Back to my project
                    </button>
                  )}
                </div>
                <p className="wed-cta-micro">
                  Free to start · Pay when you’re ready to mail
                </p>
              </div>
              <MailedPrices profile={profile} quantity={studio.sampleSize}/>
              {stagingReviewOnly && (
                <p className="wed-meta">
                  Staging preview uses test payments and holds orders before
                  fulfillment.
                </p>
              )}
            </div>
            <StudioExample profile={profile} occasion={occasion}/>
          </section>
          <ul
            className="wed-trust-strip"
            aria-label="What makes every card feel personal"
          >
            {studio.trustItems.map((item) => (
              <li key={item.title} className="wed-trust-item">
                <strong>{item.title}</strong>
                <p>{item.body}</p>
              </li>
            ))}
          </ul>
          <section className="wed-how-it-works" aria-label="How it works">
            <h2>How it works</h2>
            <ol className="wed-how-grid">
              <li>
                <strong>1. Upload your {studio.artwork} or pick a design</strong>
                <p>
                  Fit or crop your front and add optional lettering.
                </p>
              </li>
              <li>
                <strong>
                  2. {occasion ? "Add a recipient" : profile === "kids" ? "Add your party guests" : "Import your " + studio.list}
                </strong>
                <p>
                  {occasion || profile === "kids" ? "Add names and gifts one at a time or import a list. Review each note before sending." : "Check the imported names and addresses, then review each note before sending."}
                </p>
              </li>
              <li>
                <strong>
                  3. We write, stamp and mail each card
                </strong>
                <p>
                  1–2 business days preparation + 2–7 business days estimated
                  domestic USPS transit.
                </p>
              </li>
            </ol>
            <div className="wed-how-proof">
              <picture>
                <source
                  srcSet="/wedding/hero-card-envelope.webp"
                  type="image/webp"
                />
                <img
                  src="/wedding/hero-card-envelope.jpg"
                  alt="Folded card beside a white envelope addressed in real blue ink"
                  width={960}
                  height={960}
                />
              </picture>
              <div>
                <strong>
                  Real-ink envelope addressing with your personal return address
                </strong>
                <p className="wed-meta">
                  Precision pen-holding equipment writes your words with real
                  ballpoint pens on folded 120 lb vellum cards — never printed
                  fonts. White envelopes carry your personal return address, a
                  First-Class stamp, and a Phoenix, Arizona postmark.
                </p>
              </div>
            </div>
          </section>
          <section className="wed-panel" aria-label="Batch price estimator">
            <h2>Estimate your cards</h2>
            <div className="wed-mini-grid">
              <label>
                Envelopes in your project
                <input
                  type="number"
                  min="1"
                  max="250"
                  value={estimate}
                  onChange={(e) => setEstimate(e.target.value)}
                />
              </label>
              <label>
                International envelopes
                <input
                  type="number"
                  min="0"
                  max={estimate}
                  value={intl}
                  onChange={(e) => setIntl(e.target.value)}
                />
              </label>
            </div>
            {validEstimate ? (
              <Rates selected={+estimate} international={+intl} />
            ) : (
              <p>
                Use 1–250 whole envelopes and include international cards in
                that total.
              </p>
            )}
          </section>
          {profile === "wedding" && (
            <section
              className="wed-first-card-callout"
              aria-label="Try one card first"
            >
              <h2>Want to hold one in your hands first?</h2>
              <p>
                Start your project, add your own address, and mail 1 card to
                yourself for <span className="wed-price">$9</span> before
                mailing your full list. Each checkout is priced by the cards
                selected in that order — for example, 100 domestic cards
                together cost <span className="wed-price">$650</span> (
                <span className="wed-price">$6.50</span> each), while mailing 1
                card first (<span className="wed-price">$9</span>) and 99 later
                (<span className="wed-price">$693</span>) totals{" "}
                <span className="wed-price">$702</span>.
              </p>
              <div className="wed-actions">
                <button
                  type="button"
                  className="wed-primary"
                  onClick={() => void start(false)}
                  disabled={busy}
                >
                  Start my thank-you cards
                </button>
              </div>
            </section>
          )}
          <section className="wed-faq" aria-label="Frequently asked questions">
            <h2>Frequently asked questions</h2>
            <div className="wed-faq-list">
              {studio.faqItems.map((item) => (
                <details key={item.question} className="wed-faq-item">
                  <summary>{item.question}</summary>
                  <p>{item.answer}</p>
                </details>
              ))}
            </div>
          </section>
        </>
      ) : tourId === state.project.id && untouched ? (
        <SampleTour state={state} busy={busy} action={state.project.occasion ? studio.start : "Start my own project"}
          start={()=>void start(false)} explore={()=>{setTourId(null); void navigate(1,true);}}/>
      ) : (
        props && (
          <Fragment key={state.project.id}>
            {occasion && !state.project.occasion && !state.project.activeBatchId && state.actor.role === "owner" && (
              <p className="wed-notice">Your saved Group project is open. To start Christmas thank-yous, {untouched ?
                <button onClick={()=>setNewStart(true)}>open the Christmas studio</button> :
                "save a return link under Start another project below."}</p>
            )}
            <h1 tabIndex={-1} ref={heading}>
              {tabs[step]}
            </h1>
            <nav className="wed-steps" aria-label="Card project steps">
              {tabs.map((name, i) => (
                <button
                  key={name}
                  aria-current={step === i ? "step" : undefined}
                  onClick={() => void navigate(i)}
                >
                  <span className="wed-step-num" aria-hidden="true">
                    {i + 1}
                  </span>
                  <span>{name}</span>
                </button>
              ))}
            </nav>
            {!synthetic && state.actor.role === "owner" && (
              <section
                className="wed-recovery-bar"
                aria-label="Save progress or share editing"
              >
                <div className="wed-recovery-bar-row">
                  <span className="wed-recovery-bar-label">
                    Switch devices or edit together anytime:
                  </span>
                  <div className="wed-recovery-bar-actions">
                    <button
                      type="button"
                      className="wed-recovery-btn"
                      disabled={recoveryBusy || busy}
                      onClick={() => void issueQuickLink("device")}
                    >
                      {recoveryBusy
                        ? "Saving…"
                        : "Continue on laptop / another device"}
                    </button>
                    {(profile === "wedding" || profile === "corporate") && (
                      <button
                        type="button"
                        className="wed-recovery-btn"
                        disabled={recoveryBusy || busy}
                        onClick={() => void issueQuickLink("partner")}
                      >
                        {profile === "wedding"
                          ? "Invite partner to help"
                          : "Invite co-editor"}
                      </button>
                    )}
                  </div>
                </div>
                {recoveryLink && (
                  <div className="wed-recovery-result">
                    <p className="wed-meta">
                      {recoveryLink.kind === "device"
                        ? "Saved! Open this private link in Safari, Chrome, or on your laptop within 7 days (works once)."
                        : profile === "wedding"
                          ? "Saved! Share this private link with your partner to edit together within 7 days (works once)."
                          : "Saved! Share this private link with your co-editor within 7 days (works once)."}
                    </p>
                    {recoveryLink.kind === "device" && recoveryEmailStatus?.sent && (
                      <p className="wed-notice" role="status">
                        Sent a private link to {recoveryEmailStatus.sentTo} — open
                        it on your laptop or in Safari within 7 days (works
                        once). Your copyable link is also below as a backup.
                      </p>
                    )}
                    {recoveryLink.kind === "device" &&
                      recoveryEmailStatus &&
                      !recoveryEmailStatus.sent && (
                        <div className="wed-notice" role="alert">
                          <p>{recoveryEmailStatus.warning}</p>
                          <div className="wed-actions">
                            <button
                              type="button"
                              className="wed-recovery-btn"
                              disabled={recoveryBusy || busy}
                              onClick={() => {
                                setRecoveryEmailOpen(true);
                                setRecoveryEmailReview(null);
                                setRecoveryEmailStatus(null);
                              }}
                            >
                              Retry email
                            </button>
                          </div>
                        </div>
                      )}
                    <PrivateLink link={recoveryLink.link} />
                    {recoveryLink.kind === "device" && (
                      <div className="wed-recovery-email-box">
                        {!recoveryEmailOpen ? (
                          <div className="wed-actions">
                            <button
                              type="button"
                              className="wed-recovery-btn"
                              disabled={recoveryBusy || busy}
                              onClick={() => {
                                setRecoveryEmailOpen(true);
                                setRecoveryEmailReview(null);
                                if (recoveryEmailStatus && !recoveryEmailStatus.sent) {
                                  setRecoveryEmailStatus(null);
                                }
                              }}
                            >
                              Email myself this private link
                            </button>
                          </div>
                        ) : !recoveryEmailReview ? (
                          <div className="wed-notice">
                            <label>
                              Your email address
                              <input
                                type="email"
                                autoComplete="email"
                                placeholder="you@example.com"
                                value={recoveryEmail}
                                disabled={recoveryBusy || busy}
                                onChange={(e) => setRecoveryEmail(e.target.value)}
                              />
                            </label>
                            <p className="wed-meta">
                              One-time transactional link only — no marketing
                              emails, and no guest names or addresses are
                              included.
                            </p>
                            <div className="wed-actions">
                              <button
                                type="button"
                                className="wed-primary"
                                disabled={recoveryBusy || busy || !recoveryEmail.trim()}
                                onClick={() => reviewRecoveryEmail()}
                              >
                                Review email
                              </button>
                              <button
                                type="button"
                                className="wed-link-btn"
                                disabled={recoveryBusy}
                                onClick={() => {
                                  setRecoveryEmailOpen(false);
                                  setRecoveryEmailReview(null);
                                }}
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="wed-notice">
                            <p>
                              Send a one-time private link to{" "}
                              <strong>{recoveryEmailReview}</strong>? Anyone who
                              opens it can access your project.
                            </p>
                            <div className="wed-actions">
                              <button
                                type="button"
                                className="wed-primary"
                                disabled={recoveryBusy || busy}
                                onClick={() =>
                                  void sendRecoveryEmail(recoveryEmailReview)
                                }
                              >
                                {recoveryBusy
                                  ? "Sending…"
                                  : `Confirm & send to ${recoveryEmailReview}`}
                              </button>
                              <button
                                type="button"
                                className="wed-link-btn"
                                disabled={recoveryBusy}
                                onClick={() => setRecoveryEmailReview(null)}
                              >
                                Edit email
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                    <div className="wed-actions">
                      <button
                        type="button"
                        className="wed-link-btn"
                        disabled={recoveryBusy}
                        onClick={() => {
                          setRecoveryLink(null);
                          resetRecoveryEmailUi();
                        }}
                      >
                        Hide link
                      </button>
                      {recoveryLink.inviteId && (
                        <button
                          type="button"
                          className="wed-link-btn"
                          disabled={recoveryBusy}
                          onClick={async () => {
                            setRecoveryBusy(true);
                            setError("");
                            try {
                              await mutate("revokeInvite", {
                                inviteId: recoveryLink.inviteId,
                              });
                              setRecoveryLink(null);
                              resetRecoveryEmailUi();
                              setNotice("Private link revoked.");
                            } catch (e) {
                              setError(errorMessage(e));
                            } finally {
                              setRecoveryBusy(false);
                            }
                          }}
                        >
                          Revoke this link
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </section>
            )}
            {hasSampleRows && !synthetic && (
              <p className="wed-notice">This list includes fictional sample recipients. Only your own recipients can be purchased.</p>
            )}
            {synthetic && (
              <p className="wed-notice">
                You’re exploring fictional recipients.{" "}
                {untouched && state.actor.role === "owner" ? <>
                  <button disabled={busy} onClick={() => void start(false)}>Start my own project</button>{" "}
                  <button disabled={busy} onClick={() => void start(true)}>Open a fresh sample</button>
                </> : "Save your return link below before starting another project."}
              </p>
            )}
            {step === 0 && (
              <CardPanel {...props} registerFlush={registerFlush} onContinue={() => navigate(1, true)} />
            )}
            {step === 1 && (
              <PeoplePanel
                {...props}
                editId={editId}
                onEdit={setEditId}
                registerFlush={registerFlush}
                stagingReviewOnly={stagingReviewOnly}
              />
            )}
            {step === 2 && (
              <WritingPanel
                {...props}
                onAddRecipients={() => void navigate(1)}
                reviewNoteId={reviewNoteId}
                registerFlush={registerFlush}
                onReview={() => navigate(3, true)}
              />
            )}
            {step === 3 && (
              <ReviewPanel
                {...props}
                onAddRecipients={() => void navigate(1)}
                onEditReturnAddress={async () => {
                  await navigate(0);
                  requestAnimationFrame(() => {
                    const details = document.getElementById("wed-return-address") as HTMLDetailsElement | null;
                    if (details) {
                      details.open = true;
                      details.querySelector("input")?.focus();
                    }
                  });
                }}
                paymentReturn={paymentReturn.current}
                fixRow={row=>{
                  if (!weddingAddressReady(row)) {setEditId(row.id); void navigate(1);return;}
                  setReviewNoteId(row.id);
                  void navigate(2);
                }}
                purchasingOpen={purchasingOpen}
                stagingReviewOnly={stagingReviewOnly}
              />
            )}
            {step > 0 && step < 3 && (step !== 2 || state.households.length > 0) && (
              <div className="wed-actions">
                <button
                  className="wed-primary"
                  onClick={() => void navigate(step + 1)}
                >
                  Continue to {nextStepLabels[step + 1]} →
                </button>
              </div>
            )}
            {!purchasingOpen && (
              <p className="wed-meta">
                {stagingReviewOnly
                  ? "Writing and review are open. Staging checkout is currently closed."
                  : "Writing and review are open. Checkout is currently paused."}
              </p>
            )}
            <SharingPanel {...props} beforeInvite={flushAll} />
            {!untouched && !state.project.activeBatchId && state.actor.role === "owner" && (
              <details className="wed-panel">
                <summary>Start another project</summary>
                {returnLink ? <>
                    <PrivateLink link={returnLink}/>
                    <label><input type="checkbox" checked={returnLinkSaved} onChange={e => setReturnLinkSaved(e.target.checked)} /> I saved my private return link.</label>
                  </> : <>
                    <p>Save a private link to reopen this project. The link can be used once within seven days.</p>
                    <button type="button" disabled={busy} onClick={() => void saveReturnLink()}>Get my return link</button>
                  </>}
                <button type="button" disabled={busy || !(returnLink && returnLinkSaved)}
                  onClick={() => void start(false)}>Start a new blank project</button>
                <button type="button" disabled={busy || !(returnLink && returnLinkSaved)}
                  onClick={() => void start(true)}>Open a fresh sample</button>
                {occasion !== state.project.occasion && <button type="button" disabled={busy || !(returnLink && returnLinkSaved)}
                  onClick={() => setNewStart(true)}>Choose {landing.label}</button>}
              </details>
            )}
          </Fragment>
        )
      )}
      {error && (
        <p role="alert" className="wed-notice">
          {error}{" "}
          <button
            onClick={() =>
              void refresh()
                .then(() => setError(""))
                .catch((e) => setError(errorMessage(e)))
            }
          >
            Retry
          </button>
        </p>
      )}
      {notice && (
        <p role="status" className="wed-notice">
          {notice}
        </p>
      )}
      <footer className="wed-footer" aria-label="Site links and support">
        <nav className="wed-footer-links" aria-label="Footer links">
          <Link href="/send">Send a single card</Link>
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
          <Link href="/return-policy">Return policy</Link>
        </nav>
        <p className="wed-footer-contact">
          Questions? Email{" "}
          <a href={`mailto:${studio.supportEmail}`}>{studio.supportEmail}</a>
        </p>
      </footer>
      {auth && (
        <AuthModal
          isOpen={auth}
          onClose={() => setAuth(false)}
          onSuccess={() => void finishSignIn()}
          title="Sign in to your card project"
          subtitle="Your project stays saved while you verify your account."
        />
      )}
    </main>
  );
}
