"use client";
import { STUDIO_RATE_COPY, STUDIO_TIMING } from "@/lib/wedding/profiles";
import { readSocialAttribution } from "@/lib/stats/social-client";
import Link from "next/link";
import {entryProfile, studioProfileId, studioProfile, type GroupOccasion, type StudioProfileId} from '@/lib/wedding/profiles';
import { untouchedSample, untouchedEmptyProject } from "@/lib/wedding/examples";
import { StudioExample, MailedPrices, WeddingIntroduction, WEDDING_EXAMPLE_QUANTITY } from "./StudioExample";
import { SampleTour, samplePreview } from "./SampleTour";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { AuthModal } from "@/components/AuthModal";
import { useAuth } from "@/context/AuthContext";
import {
  readWeddingAttributionPayload,
  trackWeddingLanding,
  trackWeddingFunnelEvent,
} from "@/lib/wedding/attribution-client";
import { CardPanel, revealCoveredCard } from "./CardPanel";
import { isWeddingSampleHousehold, weddingAddressReady } from "@/lib/wedding/domain";
import { PeoplePanel, PrivateLink } from "./PeoplePanel";
import { WritingPanel } from "./WritingPanel";
import { Rates, ReviewPanel } from "./ReviewPanel";
import { SharingPanel } from "./SharingPanel";
import {
  scopeProject,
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
  const [confirmExamples, setConfirmExamples] = useState(false);
  const [leaveSaved,setLeaveSaved] = useState<string | null>(null);
  const [tourId,setTourId] = useState<string | null>(null);
  const starting = useRef(false);
  const [startChoice,setStartChoice] = useState<{sample:boolean; projectId:string} | null>(null);
  const choiceRef = useRef<HTMLElement>(null);
  useEffect(() => { if (startChoice) choiceRef.current?.focus(); }, [startChoice]);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const receiptEmail = useRef("");
  const [saved, setSaved] = useState<{id:string;count:number;updatedAt:number;occasion?:GroupOccasion}[]|null>(null);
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
    [estimate, setEstimate] = useState(String(profile === "wedding" ? WEDDING_EXAMPLE_QUANTITY : landing.sampleSize)),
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
  const [startLimited, setStartLimited] = useState(false);
  const [projectSwitched, setProjectSwitched] = useState(false);
  const refreshSequence = useRef(0);
  const apply = useCallback((data: APIResult) => {
    ++refreshSequence.current; // A mutation supersedes any earlier read.
    if (data.project && data.households && data.actor && mounted.current) {
      scopeProject(data.project.id);
      flushSync(() => setState(data as Snapshot));
    }
  }, []);
  const refresh = useCallback(async () => {
    const sequence = ++refreshSequence.current;
    try {
      const data = await weddingRequest<Snapshot>("project");
      if (sequence === refreshSequence.current) apply(data);
    } catch (e) {
      if (e instanceof WeddingRequestError && e.code === "project_switched") setProjectSwitched(true);
      throw e;
    }
  }, [apply]);
  const mutate = useCallback(
    async (action: string, payload: Record<string, unknown> = {}) => {
      try {
        const data = await postWedding<APIResult>("project", {
          action,
          ...payload,
          ...(["saveProject","saveHousehold","importHouseholds","finishSample"].includes(action)
            ? { socialAttribution: readSocialAttribution() } : {}),
        });
        apply(data);
        if (["saveProject","saveHousehold","importHouseholds","finishSample"].includes(action)) setStartLimited(false);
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
        if (e instanceof WeddingRequestError && ["project_rate_limit","device_full"].includes(e.code ?? "")) {
          setStartLimited(true);
          setError(e.message);
          document.getElementById("wed-saved-projects")?.setAttribute("open", "");
          requestAnimationFrame(() => document.getElementById("wed-saved-projects")?.scrollIntoView({block:"center"}));
        }
        if (e instanceof WeddingRequestError && e.status === 409) {
          if (e.code === "project_switched") setProjectSwitched(true);
          await refresh().catch(() => {});
        }
        throw e;
      }
    },
    [apply, profile, refresh, stagingReviewOnly],
  );
  const navigate = useCallback(
    async (n: number, alreadySaved = false, fromHistory = false) => {
      if (!alreadySaved && !(await flushAll())) {
        if(fromHistory) history.pushState({...history.state,smnStudioStep:step},"",location.href);
        return;
      }
      if(state?.project.activeBatchId && n!==3) {
        setError("Resume payment or cancel checkout before editing.");
        document.getElementById("wed-batch-actions")?.scrollIntoView({block:"center"});
        return;
      }
      if (n === 2 && state?.households.length===0) {
        setError("Add a recipient before writing notes.");
        setStep(1);
        return;
      }
      setError("");
      if (n !== 2) setReviewNoteId(null);
      if (!fromHistory && history.state?.smnStudioStep !== n) {
        try { history.pushState({ ...history.state, smnStudioStep: n }, "", location.href); }
        catch { /* Storage-restricted browsers can still navigate in the studio. */ }
      }
      setStep(n);
      try {
        if (state)
          sessionStorage.setItem("wed-step-" + state.project.id, String(n));
      } catch {}
      requestAnimationFrame(() => {
        heading.current?.focus();
        if (n === 0 && state?.project.cover.kind === "upload") {
          revealCoveredCard(document.getElementById("wed-artwork-proof"));
        }
      });
    },
    [flushAll, state, step],
  );
  useEffect(() => {
    if (!state || loading || newStart || tourId) return;
    // Seed the initial step once. Never store project IDs, addresses or payment data.
    if (!Number.isInteger(history.state?.smnStudioStep)) {
      try { history.replaceState({ ...history.state, smnStudioStep: step }, "", location.href); } catch {}
    }
    const onBack = (event: PopStateEvent) => {
      const target = event.state?.smnStudioStep;
      if (!Number.isInteger(target) || target < 0 || target > 3 || target === step) return;
      if (state.project.activeBatchId || document.getElementById("wed-locked-review")) return;
      void navigate(target, false, true);
    };
    window.addEventListener("popstate", onBack);
    return () => window.removeEventListener("popstate", onBack);
  }, [state, loading, newStart, tourId, step, navigate]);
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
      if (fragment.current || location.hash === "#resume") privateEntry.current = true;
      history.replaceState({...history.state}, "", location.pathname + location.search);
    }
    const search = new URLSearchParams(location.search);
    if (search.get("resume")==="1") {
      privateEntry.current=true;
      search.delete("resume");
      history.replaceState({...history.state},"",location.pathname+(search.size?"?"+search.toString():""));
    }
    if (["token", "discount", "code", "promo", "followupRef"].some(key => search.has(key))) {
      privateEntry.current = true;
    }
    if (search.get("return") === "payment") {
      paymentReturn.current = true;
      privateEntry.current = true;
      for(const key of ['return','payment_intent','payment_intent_client_secret','redirect_status']) search.delete(key);
      history.replaceState({...history.state}, "", location.pathname+(search.size?'?'+search.toString():''));
    }
    if (initialized.current || authLoading) return;
    scopeProject("");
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
        if(studioProfileId(data.project.profile)!==profile || (token && data.project.occasion!==occasion)) {
          location.replace(entryProfile(data.project.profile,data.project.occasion).path+"#resume");
          return;
        }
        apply(data);
        // A public visit offers a choice. A refresh, private handoff or open
        // checkout must still restore the sender's workspace directly.
        const publicVisit = (profile === "kids" || profile === "wedding") &&
          !data.project.activeBatchId && history.state?.smnStudioStep == null;
        if(!privateEntry.current && (data.project.occasion !== occasion || search.has("utm_campaign") || publicVisit)) setNewStart(true);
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

  useEffect(() => {
    if(error) errorRef.current?.focus();
  },[error]);
  useEffect(() => {
    function restorePage(event:PageTransitionEvent) {
      if (event.persisted) location.reload();
    }
    window.addEventListener("pageshow",restorePage);
    return () => window.removeEventListener("pageshow",restorePage);
  },[]);
  const listing = useRef(false);
  const [listStatus,setListStatus] = useState<"idle"|"loading"|"failed">("idle");
  async function listSavedProjects() {
    if (listing.current) return;
    listing.current=true;
    setListStatus("loading");
    try {
      const response = await postWedding<{saved:typeof saved}>("project",{action:"savedProjects"});
      setSaved(response.saved);
      setListStatus("idle");
    } catch {
      setListStatus("failed");
    } finally {listing.current=false;}
  }
  async function savedProjects(id: string, confirmed=false) {
    if (busy) return;
    if (startLimited && !confirmed) {setLeaveSaved(id);return;}
    if (!startLimited && !(await flushAll())) return;
    setBusy(true);
    setError("");
    try {
      const response = await postWedding<Snapshot>("project",{action:"restoreProject",projectId:id});
      const path=entryProfile(response.project.profile,response.project.occasion).path;
      // A fresh workspace clears unsaved component state from the previous project.
      location.replace(path+"?resume=1");
    } catch(e) { setError(errorMessage(e)); }
    finally {setBusy(false);}
  }
  useEffect(()=>{
    const back=(event:PopStateEvent)=>{setTourId(event.state?.smnStudioTour ? "preview" : null);};
    window.addEventListener('popstate',back);
    return ()=>window.removeEventListener('popstate',back);
  },[]);
  const showingLanding = !loading && (!state || newStart);
  useEffect(() => {
    if (!showingLanding || state || error || privateEntry.current || landingTracked.current) return;
    landingTracked.current = true;
    trackWeddingLanding(profile, stagingReviewOnly, founderPreview);
  }, [error, founderPreview, profile, showingLanding, state, stagingReviewOnly]);

  function resumeCurrentProject() {
    if (!state) return;
    const path = entryProfile(state.project.profile, state.project.occasion).path;
    if (location.pathname !== path) { location.assign(path); return; }
    history.replaceState({...history.state, smnStudioTour:false, smnStudioStep:step}, "", path);
    setTourId(null);
    setNewStart(false);
    setError("");
  }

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

  async function useRealList() {
    if (!state || starting.current) return;
    starting.current = true;
    setBusy(true);
    setError("");
    try {
      if (!(await flushAll())) return;
      await mutate("finishSample", {confirmed:true, projectId:state.project.id, revision:state.project.revision});
      setConfirmExamples(false);
      setEditId(null);
      setReviewNoteId(null);
      setNotice("Your list is ready. We kept your design and shared edits.");
      await navigate(1, true);
    } catch (e) {
      setConfirmExamples(false);
      setError(errorMessage(e));
    } finally {
      starting.current = false;
      setBusy(false);
    }
  }

  async function start(sample: boolean, confirmedProjectId?: string) {
    if (starting.current) return;
    starting.current = true;
    setBusy(true);
    setError("");
    try {
      if (!(await flushAll())) return;
      let keepCurrent = false;
      if (state) {
        const current = await weddingRequest<Snapshot>("project");
        if (current.project.id !== state.project.id || current.actor.role !== "owner") {
          throw new Error("This project changed. Reopen it before starting another project.");
        }
        keepCurrent = !(untouchedSample(current.project,current.households) || untouchedEmptyProject(current.project,current.households));
        if (keepCurrent && confirmedProjectId !== current.project.id) {
          setStartChoice({sample,projectId:current.project.id});
          return;
        }
      }
      setStartChoice(null);
      const invited = Boolean(fragment.current);
      const d = await postWedding<APIResult>("project", {
        action: "create", sample,
        new: Boolean(state),
        previousProjectId: state?.project.id,
        keepCurrent: keepCurrent && !(returnLink && returnLinkSaved && returnInviteId),
        occasion: state && !newStart ? state.project.occasion : occasion,
        attribution: readWeddingAttributionPayload(),
        socialAttribution: readSocialAttribution(),
      });
      setStartLimited(false);
      setTourId(null);
      setConfirmExamples(false);
      receiptEmail.current = "";
      setSaved(null);
      const initialStep=d.project?.activeBatchId ? 3 : sample ? 1 : 0;
      history.replaceState({...history.state,smnStudioStep:initialStep,smnStudioTour:false,smnStudioPayment:false},"",location.href);
      setStep(initialStep);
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
      if(e instanceof WeddingRequestError && e.code==='device_full') {
        setStartLimited(true);
        document.getElementById('wed-saved-projects')?.setAttribute('open','');
        void listSavedProjects();
      }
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
      {startChoice && state?.project.id===startChoice.projectId && (
        <section ref={choiceRef} tabIndex={-1} aria-labelledby="start-title" className="wed-notice">
          <h2 id="start-title">{startChoice.sample ? "Open a fresh sample?" : "Start a new project?"}</h2>
          <p>You can reopen your current project under Saved projects on this browser while your private session is valid.</p>
          <div className="wed-actions">
            <button type="button" disabled={busy} onClick={()=>setStartChoice(null)}>Keep current project</button>
            <button type="button" className="wed-primary" disabled={busy}
              onClick={()=>void start(startChoice.sample,startChoice.projectId)}>
              {startChoice.sample ? "Yes, open a sample" : "Yes, start new"}
            </button>
          </div>
        </section>
      )}
      {projectSwitched && state && <div role="alert" className="wed-notice">
        Another tab opened a different project. Your unsaved edits remain in this tab.
        <button type="button" disabled={busy} onClick={() => void (async () => {
          setBusy(true);
          try {
            const restored = await postWedding<Snapshot>("project", {action:"restoreProject", projectId:state.project.id});
            if (restored.project.id !== state.project.id) throw new Error("Could not reopen this project.");
            apply(restored);
            setProjectSwitched(false);
            setError("");
          } catch (e) { setError(errorMessage(e)); }
          finally { setBusy(false); }
        })()}>Reopen this project</button>
      </div>}
      {error && <p role="alert" ref={errorRef} tabIndex={-1} className="wed-notice">
        {error}{" "}
        {startLimited && <button type="button" onClick={() => {
          const savedList = document.getElementById("wed-saved-projects");
          savedList?.setAttribute("open", "");
          savedList?.querySelector("summary")?.focus();
        }}>View saved projects</button>}{" "}
        <button onClick={()=>setError("")}>Dismiss</button>
        {state && <button onClick={resumeCurrentProject}>Resume current project</button>}
      </p>}
      {leaveSaved && <section role="alertdialog" aria-labelledby="leave-saved-title" className="wed-notice">
        <h2 id="leave-saved-title">Leave these unsaved changes?</h2>
        <p>Your last saved work stays available. These unsaved changes will be left behind.</p>
        <button onClick={()=>setLeaveSaved(null)}>Keep editing</button>
        <button onClick={()=>{const id=leaveSaved;setLeaveSaved(null);void savedProjects(id,true);}}>Open saved project</button>
      </section>}
      {!loading && <details id="wed-saved-projects" className="wed-project-switch" onToggle={event=>{
        if (event.currentTarget.open && !saved) void listSavedProjects();
      }}>
        <summary>Saved projects on this browser</summary>
        {state && state.actor.role==='owner' && <div>
          <p>Save your private return link before switching projects. It can be used once within seven days.</p>
          {returnLink ? <>
            <PrivateLink link={returnLink}/>
            <label><input type="checkbox" checked={returnLinkSaved} onChange={e => setReturnLinkSaved(e.target.checked)} /> I saved my private return link and can use it to reopen this project.</label>
          </> : <button disabled={busy} onClick={()=>void saveReturnLink()}>Get my private return link</button>}
        </div>}
        {listStatus==="loading" && <p role="status">Loading saved projects…</p>}
        {listStatus==="failed" && <button type="button" onClick={()=>void listSavedProjects()}>Try loading saved projects again</button>}
        {saved?.length===0 && <p>No other saved projects in this studio.</p>}
        {saved?.map(item=><button type="button" disabled={busy} key={item.id}
          onClick={()=>void savedProjects(item.id)}>
          {entryProfile(profile,item.occasion).label} · {item.count} cards · {new Date(item.updatedAt).toLocaleString()}
        </button>)}
      </details>}
      {loading ? (
        <section className="wed-landing">
          <div>
            {profile === "wedding" ? <WeddingIntroduction /> : <h1>{landing.heading}</h1>}
            <p role="status">{profile === "wedding" ? "Checking for a saved project…" : "Opening your project…"}</p>
          </div>
        </section>
      ) : tourId === "preview" ? (
        <SampleTour state={samplePreview(profile,occasion)} action={landing.start} busy={busy}
          start={()=>void start(false)} explore={()=>void start(true)} back={()=>history.back()}/>
      ) : !state || newStart ? (
        <>
          {state?.canResumeCheckout ? <div className="wed-notice" role="status">
            You have a checkout in progress.{" "}
            <a href={entryProfile(profile,state.project.occasion).path}>Resume checkout</a>
          </div> : state && <div className="wed-notice">You also have a saved {entryProfile(profile,state.project.occasion).label} project.
            {" "}<button type="button" onClick={resumeCurrentProject}>Continue saved project</button></div>}
          <section className="wed-landing">
            <div>
              {profile === "wedding" ? <WeddingIntroduction /> : <>
                <h1>{studio.heading}</h1>
                <p>{studio.description}</p>
              </>}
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
                    onClick={() => {history.pushState({...history.state,smnStudioTour:true},"",location.href);setTourId("preview");}}
                    disabled={busy}
                  >
                    {profile === "wedding" ? "Preview a sample wedding" : "Explore a sample project"}
                  </button>
                  {state && (
                    <button onClick={resumeCurrentProject}>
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
                  {STUDIO_TIMING}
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
                Cards in this order
                <input
                  type="number"
                  min="1"
                  max="250"
                  value={estimate}
                  onChange={(e) => setEstimate(e.target.value)}
                />
              </label>
              <label>
                International cards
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
                Use 1–250 whole cards and include international cards in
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
                mailing your full list. Each order starts at $9 per card.
                Mailing 100 domestic cards together costs $710. Mailing one first
                and 99 later costs $712 in total.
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
      ) : (
        props && (
          <Fragment key={state.project.id}>
            {state.actor.role==="owner" && !synthetic && (
              <div className="wed-project-switch wed-meta">
                {state.households.length} cards · Saved {new Date(state.project.updatedAt).toLocaleDateString()}
                {" · "}<button type="button" disabled={busy} onClick={()=>void start(false)}>Start new</button>
              </div>
            )}
            {step < 3 && <details className="wed-order-rule"><summary>{STUDIO_RATE_COPY}</summary>
              Up to 250 per order. Eligible international envelopes add $5 each. {STUDIO_TIMING}
            </details>}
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
                <details><summary>Continue on another device or invite help</summary>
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
              </details></section>
            )}
            {hasSampleRows && (
              <section className="wed-notice">
                <p>Only your own recipients can be mailed cards. Remove the examples to make room for up to 250 recipients.</p>
                {state.actor.role === "owner" && !state.project.activeBatchId && (confirmExamples ? <>
                  <p role="alert">Remove all fictional recipients and any changes to those examples? Your own recipients, cover and shared edits will stay in this project.</p>
                  <button type="button" disabled={busy} onClick={() => void useRealList()}>Remove examples and use my list</button>{" "}
                  <button type="button" disabled={busy} onClick={() => setConfirmExamples(false)}>Keep examples</button>
                </> : <button type="button" disabled={busy} onClick={() => setConfirmExamples(true)}>
                  {synthetic ? "Start my own project" : "Remove sample recipients"}
                </button>)}
              </section>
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
                key={state.project.id+":"+state.actor.actorId}
                {...props}
                onAddRecipients={() => void navigate(1)}
                registerFlush={registerFlush}
                paymentReturn={paymentReturn.current}
                receiptEmail={receiptEmail}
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
                <button type="button" disabled={busy}
                  onClick={() => void start(false)}>Start a new blank project</button>
                <button type="button" disabled={busy}
                  onClick={() => void start(true)}>Open a fresh sample</button>
                {occasion !== state.project.occasion && <button type="button" disabled={busy}
                  onClick={() => setNewStart(true)}>Choose {landing.label}</button>}
              </details>
            )}
          </Fragment>
        )
      )}
      {notice && (
        <p role="status" className="wed-notice">
          {notice}
        </p>
      )}
      <footer className="wed-footer" aria-label="Site links and support">
        <nav className="wed-footer-links" aria-label="Footer links">
          <Link href="/">Send a single card</Link>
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
