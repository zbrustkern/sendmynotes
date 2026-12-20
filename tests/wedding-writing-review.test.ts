import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as domain from "../lib/wedding/domain";
import * as profiles from "../lib/wedding/profiles";
import * as fonts from "../lib/wedding/fonts";
import type { Snapshot } from "../components/wedding/client";

// Run the component and real draft hook locally; no browser, API or provider is used.
const compile = (path: string) => ts.transpileModule(fs.readFileSync(path, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const panelCode = compile("components/wedding/WritingPanel.tsx") + "\nexports.TestRowWriter = RowWriter;";
const draftCode = compile("components/wedding/useWeddingDraft.tsx");
const tick = () => new Promise(resolve => setImmediate(resolve));
type Node = { type: unknown; props: Record<string, any> };
const nodes = (tree: any): Node[] => !tree || typeof tree !== "object" ? [] : Array.isArray(tree) ? tree.flatMap(nodes) : [tree, ...nodes(tree.props?.children)];
const label = (value: any): string => Array.isArray(value) ? value.map(label).join("") : typeof value === "string" || typeof value === "number" ? String(value) : value?.props ? label(value.props.children) : "";
const button = (tree: any, text: string) => {
  const found = nodes(tree).find(n => n.type === "button" && label(n.props.children) === text);
  assert(found, `Missing button: ${text}`);
  return found;
};
const person = (id: string, patch: Partial<domain.WeddingHousehold> = {}) => ({
  ...domain.newWeddingHousehold(id), envelopeName: `${id} Example`, firstName: id, insideName: id,
  identityConfirmed: true, insideNameConfirmed: true, ...patch,
});
function fixture(): Snapshot {
  return {
    project: { id: "synthetic-writing", revision: 7, ownerId: "synthetic", profile: "corporate", sharedBody: "A little hello from me to you.", signOff: "Warmly,\nTaylor", handwriting: "hwDavid", cover: { kind: "preset", id: "fixture", url: "/fixture.png" }, returnAddress: { ...domain.blankWeddingAddress(), firstName: "", lastName: "" }, templates: [{ id: "other", name: "Another note", body: "A different note.", signOff: "Taylor", revision: 1 }], purchasedCount: 1, householdCount: 7, activeBatchId: null, writingMode: "shared", createdAt: 1, updatedAt: 1, expiresAt: 2, claimedAt: null, paidHouseholds: { Frozen: "synthetic-paid" } },
    households: [person("Alex"), person("Dana", { greeting: "Hello Dana!" }), person("Personal", { bodyOverride: "Exact personal words.\nDo keep these.", signOffOverride: "P." }), person("Skipped", { excluded: true }), person("Paid", { paidBatchId: "synthetic-paid" }), person("Frozen"), person("Other", { templateId: "other" }), person("NeedsGreeting", { insideNameConfirmed: false })],
    actor: { projectId: "synthetic-writing", actorId: "synthetic", role: "owner", verified: true, pilot: false },
  };
}
function harness(initial = fixture(), rowOnly = false, firstSaveConflict?: string) {
  const slots: any[] = [], effects: (() => void)[] = [];
  let cursor = 0, state = initial, tree: any, reviewCalls = 0;
  const calls: { action: string; payload: any }[] = [], notices: string[] = [];
  let failApproval = false, deferMutationRender = false;
  const react = {
    useRef(value: any) { const i = cursor++; return slots[i] ?? (slots[i] = { current: value }); },
    useState(value: any) { const i = cursor++; if (!(i in slots)) slots[i] = typeof value === "function" ? value() : value; return [slots[i], (next: any) => { slots[i] = typeof next === "function" ? next(slots[i]) : next; }]; },
    useCallback(fn: any, deps: any[]) { const i = cursor++, prev = slots[i]; if (!prev || deps.some((d, n) => d !== prev.deps[n])) slots[i] = { deps, fn }; return slots[i].fn; },
    useEffect(effect: any, deps: any[]) { const i = cursor++, prev = slots[i]; if (!prev || deps.some((d, n) => d !== prev.deps[n])) effects.push(() => { prev?.cleanup?.(); slots[i] = { deps, cleanup: effect() }; }); },
  };
  class WeddingRequestError extends Error { status = 409; }
  const client = { errorMessage: (e: Error) => e.message, WeddingRequestError, isApproved: (p: domain.WeddingProject, r: domain.WeddingHousehold) => r.approvedFingerprint === domain.weddingApprovalFingerprint(p, r), isReady: domain.weddingRowReady, noteFor: domain.resolveWeddingNote, resolved: domain.weddingResolvedFields, pluralize: (n: number, text: string) => `${n} ${text}${n === 1 ? "" : "s"}` };
  const modules: Record<string, any> = { "./diagnostic": require("../components/wedding/diagnostic"), react, "react/jsx-runtime": { jsx: (type: any, props: any) => ({ type, props }), jsxs: (type: any, props: any) => ({ type, props }) }, "@/lib/wedding/domain": domain, "@/lib/wedding/profiles": profiles, "@/lib/wedding/fonts": fonts, "./client": client, "./CardPanel": { handFont: () => "cursive" }, "./DraftAssistant": { DraftAssistant: "draft-assistant" } };
  const load = (code: string) => {
    const exports: Record<string, any> = {};
    vm.runInNewContext(code, { exports, module: { exports }, require: (name: string) => { assert(name in modules, `Unmocked module ${name}`); return modules[name]; }, console, window: { addEventListener() {}, removeEventListener() {} }, document: { getElementById: () => null }, requestAnimationFrame: (fn: () => void) => fn(), setTimeout: () => 1, clearTimeout() {}, sessionStorage: { getItem: () => null, setItem() {} } });
    return exports;
  };
  modules["./useWeddingDraft"] = load(draftCode);
  const exports = load(panelCode);
  const props = {
    state, notify: (message: string) => notices.push(message), registerFlush: () => () => {}, onAddRecipients() {}, signIn() {}, refresh: async () => {}, onReview: () => { reviewCalls++; },
    mutate: async (action: string, payload: any) => {
      calls.push({ action, payload });
      if (action === "approve") {
        if (failApproval) throw new Error("The server rejected a stale review.");
        assert.equal(payload.projectRevision, state.project.revision);
        for (const id of payload.ids) assert.equal(payload.revisions[id], state.households.find(r => r.id === id)!.revision);
        state = { ...state, project: { ...state.project, revision: state.project.revision + 1 }, households: state.households.map(r => payload.ids.includes(r.id) ? { ...r, revision: r.revision + 1, approvedFingerprint: domain.weddingApprovalFingerprint(state.project, r) } : r) };
      } else if (action === "saveHousehold") {
        const row = state.households.find(r => r.id === payload.id)!;
        assert.equal(payload.revision, row.revision);
        state = {...state, project:{...state.project, revision:state.project.revision+1}, households:state.households.map(r => r.id===row.id ? {...r,...payload.patch,revision:r.revision+1,approvedFingerprint:null} : r)};
      } else if (action === "saveProject") {
        if (firstSaveConflict) {
          const code = firstSaveConflict;
          firstSaveConflict = undefined;
          throw Object.assign(new WeddingRequestError("Blocked"), {code});
        }
        assert.equal(payload.revision, state.project.revision);
        state = { ...state, project: { ...state.project, ...payload.patch, revision: state.project.revision + 1 } };
      } else throw new Error(`Unexpected mock action ${action}`);
      if (!deferMutationRender) render(); // Also exercise callers that render after the promise resolves.
      return state;
    },
  };
  function render() { cursor = 0; props.state = state; tree = rowOnly ? exports.TestRowWriter({...props, row:state.households[0],individual:true,beforePersonal:async()=>true,register:()=>{},sharedDirty:false,hasNext:false,busy:false,onAcceptSuggestion:()=>{},onApprove:async()=>{
    const row=state.households[0];
    await props.mutate("approve",{ids:[row.id],revisions:{[row.id]:row.revision},projectRevision:state.project.revision});
  }}) : exports.WritingPanel(props); while (effects.length) effects.shift()!(); return tree; }
  return { render, calls, notices, exports, get state() { return state; }, get reviewCalls() { return reviewCalls; }, setState(next: Snapshot) { state = next; }, failApproval() { failApproval = true; }, deferMutationRender() { deferMutationRender = true; }, async click(text: string) { const b = button(render(), text); assert(!b.props.disabled, `${text} is disabled`); b.props.onClick(); await tick(); return render(); } };
}

async function main() {
  for(const closing of ["With gratitude,\nTaylor","With gratitude,\r\nTaylor"]){
    const solo=harness(fixture(),true);
    nodes(solo.render()).find(n=>n.type==="textarea" && n.props["aria-label"]==="Personal sign-off")!.props.onChange({target:{value:closing}});
    assert(label(solo.render()).includes("Unsaved wording preview"));
    assert(label(solo.render()).includes("Personalized note"));
    await solo.click("Approve this note");
    assert.deepEqual(solo.calls.map(c=>c.action),["saveHousehold","approve"]);
    assert.equal(solo.calls[0].payload.patch.signOffOverride,closing);
    assert.equal(solo.calls[1].payload.revisions.Alex,2);
    assert(domain.resolveWeddingNote(solo.state.project,solo.state.households[0]).endsWith("With gratitude,\nTaylor"));
  }
  const h = harness(), before = structuredClone(h.state);
  const snapshot = h.exports.captureSharedNoteReview(before.project, before.households, before.households.map(r => r.id), null);
  assert.deepEqual(Array.from(snapshot.recipients, (r: any) => r.id), ["Alex", "Dana"]);
  assert.equal(snapshot.recipients[0].note, "Dear Alex,\n\nA little hello from me to you.\n\nWarmly,\nTaylor");
  assert.equal(snapshot.recipients[1].note, "Hello Dana!\n\nA little hello from me to you.\n\nWarmly,\nTaylor");
  assert.equal(snapshot.exceptions.length, 6);
  assert.equal(h.exports.sharedNoteReviewChanged(snapshot, before.project, before.households), false);
  for (const patch of [{ revision: 2 }, { insideName: "Changed" }, { bodyOverride: "Personal now" }, { excluded: true }, { paidBatchId: "paid" }, { templateId: "other" }, { identityConfirmed: false }]) {
    assert.equal(h.exports.sharedNoteReviewChanged(snapshot, before.project, before.households.map(r => r.id === "Alex" ? { ...r, ...patch } : r)), true);
  }
  assert.equal(h.exports.sharedNoteReviewChanged(snapshot, { ...before.project, revision: 8 }, before.households), true);
  // A new recipient must never enter an existing review silently.
  assert.equal(h.exports.sharedNoteReviewChanged(snapshot, before.project, [...before.households, person("New")]), false);
  assert.equal(snapshot.recipients.length, 2);

  let tree = await h.click("Review shared notes (2)");
  const reviewSection = nodes(tree).find(n => n.type === "section" && n.props["aria-labelledby"] === "wed-shared-preview")!;
  assert(reviewSection);
  assert(label(reviewSection).includes("Alex Example"));
  assert(label(reviewSection).includes("Dana Example"));
  assert(nodes(reviewSection).some(n => n.type === "pre" && n.props.children === snapshot.recipients[1].note));
  button(reviewSection, "Approve 2 and continue to Review");
  assert.equal(h.calls.length, 0, "Showing a preview never approves");
  await h.click("Approve 2 and continue to Review");
  assert.equal(h.reviewCalls, 1);
  assert.deepEqual(Array.from(h.calls[0].payload.ids), ["Alex", "Dana"]);
  assert.equal(h.calls[0].payload.projectRevision, 7);
  assert.equal(h.calls[0].payload.mode, "shared");
  assert.equal(h.state.households.find(r => r.id === "Alex")!.addressConfirmed, false, "Approval does not require or manufacture an address");
  for (const id of ["Personal", "Skipped", "Paid", "Frozen", "Other", "NeedsGreeting"]) assert.deepEqual(h.state.households.find(r => r.id === id), before.households.find(r => r.id === id));

  const stale = harness();
  await stale.click("Review shared notes (2)");
  stale.setState({ ...stale.state, households: stale.state.households.map(r => r.id === "Alex" ? { ...r, revision: 2, insideName: "Updated Alex" } : r) });
  tree = stale.render();
  assert.equal(button(tree, "Approve 2 and continue to Review").props.disabled, true);
  assert(label(tree).includes("A saved note or recipient changed"));
  await stale.click("Review updated notes");
  await stale.click("Approve 2 and continue to Review");
  assert.equal(stale.calls[0].payload.revisions.Alex, 2);

  const rejected = harness();
  await rejected.click("Review shared notes (2)");
  rejected.failApproval();
  await rejected.click("Approve 2 and continue to Review");
  assert.equal(rejected.reviewCalls, 0);
  assert(label(rejected.render()).includes("The server rejected a stale review."));

  const approved = fixture();
  approved.households = Array.from({length:12}, (_,i)=>person("Person"+i,{
    bodyOverride: i<2 || i>=10 ? null : "Personal message", excluded:i===10,
    paidBatchId:i===11 ? "paid" : undefined,
  }));
  for(const r of approved.households) r.approvedFingerprint=domain.weddingApprovalFingerprint(approved.project,r);
  const changes = harness(approved);
  const typeShared = (field:string,value:string) => {
    nodes(changes.render()).find(n=>n.type==="textarea" && n.props["aria-label"]===field)!.props.onChange({target:{value}});
    return label(changes.render());
  };
  assert.match(typeShared("Your shared note","Changed shared body."),/2 cards will need approval again/);
  assert.match(typeShared("Sign-off","With gratitude,\nSam"),/10 cards will need approval again/);
  assert.equal(changes.calls.length,0);
  await changes.click("Discard changes");
  assert.equal(changes.calls.length,0);
  typeShared("Your shared note","Changed shared body.");
  await changes.click("Save wording");
  assert.equal(changes.calls.length,1);
  assert.match(typeShared("Sign-off","With gratitude,\nSam"),/8 cards will need approval again/);
  await changes.click("Save wording");
  assert.equal(changes.state.project.signOff,"With gratitude,\nSam");
  for (const code of ["project_switched", "checkout_reserved", "revision_conflict"]) {
    const reopened = harness(structuredClone(approved), false, code);
    nodes(reopened.render()).find(n=>n.type==="textarea" && n.props["aria-label"]==="Your shared note")!.props.onChange({target:{value:"Keep my edit."}});
    await reopened.click("Save wording");
    const retry = button(reopened.render(), "Save wording");
    if (code === "revision_conflict") {
      assert(retry.props.disabled, "An actual competing edit requires explicit conflict resolution");
      continue;
    }
    assert(!retry.props.disabled, "Reopening the original project must allow explicit confirmation again");
    await reopened.click("Save wording");
    assert.equal(reopened.calls[0].payload.revision, reopened.calls[1].payload.revision);
    assert.equal(reopened.state.project.sharedBody, "Keep my edit.");
  }
  const personalClosing = person("Iris",{signOffOverride:"With gratitude,\r\nSam"});
  assert.ok(domain.resolveWeddingNote(approved.project,personalClosing).endsWith("With gratitude,\nSam"));
  assert.ok(domain.weddingWordingIssues(approved.project,{...personalClosing,signOffOverride:"[Your Name]"}).length);
  assert.ok(domain.weddingWordingIssues(approved.project,{...personalClosing,bodyOverride:" \u200B "}).length);

  const editing = harness();
  editing.deferMutationRender();
  tree = editing.render();
  nodes(tree).find(n => n.type === "textarea" && n.props["aria-label"] === "Your shared note")!.props.onChange({ target: { value: "New words that will be saved before review." } });
  await editing.click("Review shared notes");
  assert.equal(editing.calls[0].action, "saveProject");
  tree = editing.render();
  assert(nodes(tree).some(n => n.type === "pre" && String(n.props.children).includes("New words that will be saved before review.")));
  await editing.click("Approve 2 and continue to Review");
  assert.equal(editing.calls[1].payload.projectRevision, 8);

  const flushing = harness();
  tree = await flushing.click("Review shared notes (2)");
  nodes(tree).find(n => typeof n.type === "function" && n.type.name === "RowWriter")!.props.register(async () => {
    flushing.setState({ ...flushing.state, households: flushing.state.households.map(r => r.id === "Alex" ? { ...r, revision: 2, greeting: "Hi Alex!" } : r) });
    flushing.render();
    return true;
  });
  await flushing.click("Approve 2 and continue to Review");
  assert.equal(flushing.calls.length, 0, "A row changed during flush cannot be approved under its old preview");
  assert.equal(flushing.reviewCalls, 0);

  const doubleTap = harness();
  tree = await doubleTap.click("Review shared notes (2)");
  const approve = button(tree, "Approve 2 and continue to Review");
  approve.props.onClick();
  approve.props.onClick();
  await tick();
  assert.equal(doubleTap.calls.length, 1, "Same-tick approval taps share one in-flight action");
  assert.equal(doubleTap.reviewCalls, 1);

  const mixed = harness();
  await mixed.click("Select 5 shown");
  tree = await mixed.click("Review selected shared notes");
  assert(label(tree).includes("Personal wording — review this note individually."));
  assert(label(tree).includes("Uses a different shared template."));
  assert(label(tree).includes("Confirm the inside greeting."));
  button(tree, "Approve 2 and continue to Review");
  assert(label(tree).includes("Thinking of you"));
  assert(label(tree).includes("A client note (optional)"));
  assert(!label(tree).includes("After a meeting"));
  console.log("PASS shared writing: exact named previews, explicit counted approval, Review callback, saved draft and stale-review fences, individual exceptions, paid locks, and personal Group starters.");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
