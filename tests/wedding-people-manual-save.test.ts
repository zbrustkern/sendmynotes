import * as importWording from "../lib/wedding/import-wording";
import * as review from "../lib/wedding/recipient-review";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import ts from "typescript";
import * as domain from "../lib/wedding/domain";
import * as mailing from "../lib/mailing-destinations";
import * as profiles from "../lib/wedding/profiles";

// Execute the actual form and autosave hook against local React hooks and a
// revision-checking transport. No browser, account, or network is involved.
type Node = { type: any; props: any };
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
const compile = (path: string) => ts.transpileModule(fs.readFileSync(path, "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
const nodes = (tree: any): Node[] => !tree || typeof tree !== "object" ? []
  : Array.isArray(tree) ? tree.flatMap(nodes) : [tree, ...nodes(tree.props?.children)];
const content = (tree: any): string => tree == null || typeof tree === "boolean" ? ""
  : typeof tree !== "object" ? String(tree)
    : Array.isArray(tree) ? tree.map(content).join("") : content(tree.props?.children);
class RequestError extends Error { constructor(message: string, readonly status: number) { super(message); } }
const complete = (id = "manual") => ({
  ...domain.newWeddingHousehold(id), envelopeName: "Avery Fictional", firstName: "Avery", lastName: "Fictional", insideName: "Avery",
  address: { address1: "12 Fictional Lane", address2: "", city: "Boston", state: "MA", zip: "02108", country: "US" },
});

function harness(initial = complete(), locked = false) {
  const slots: any[] = [], effects: Array<() => void> = [], timers = new Map<number, () => void>();
  let cursor = 0, timerId = 0, row = structuredClone(initial), done = 0, tree: Node;
  let hold = false, release: (() => void) | undefined, rejectNext = false;
  const calls: Array<{ action: string; id: string; revision: number; patch: any }> = [];
  const register = { current: async () => true };
  const react = {
    useState(value: any) {
      const i = cursor++;
      if (!(i in slots)) slots[i] = typeof value === "function" ? value() : value;
      return [slots[i], (next: any) => { slots[i] = typeof next === "function" ? next(slots[i]) : next; }];
    },
    useRef(value: any) { const i = cursor++; return slots[i] ?? (slots[i] = { current: value }); },
    useCallback(callback: any, deps: any[]) {
      const i = cursor++, previous = slots[i];
      if (!previous || deps.some((value, index) => value !== previous.deps[index])) slots[i] = { deps, callback };
      return slots[i].callback;
    },
    useEffect(effect: any, deps: any[]) {
      const i = cursor++, previous = slots[i];
      if (!previous || deps.some((value, index) => value !== previous.deps[index])) effects.push(() => {
        previous?.cleanup?.(); slots[i] = { deps, cleanup: effect() };
      });
    },
  };
  const clients = {
    blankAddress: domain.blankWeddingAddress(), errorMessage: (error: any) => error.message || "Error",
    WeddingRequestError: RequestError, pluralize: (count: number, noun: string) => `${count} ${noun}${count === 1 ? "" : "s"}`,
    formatAddress: (value: any) => [value.envelopeName, value.address?.address1, value.address?.city, value.address?.state, value.address?.zip, value.address?.country].filter(Boolean).join("\n"),
  };
  const modules: Record<string, any> = {
    "./diagnostic": require("../components/wedding/diagnostic"),
    "@/lib/wedding/import-wording": importWording,
    "@/lib/wedding/recipient-review": review, react, "react/jsx-runtime": { jsx: (type: any, props: any) => ({ type, props }), jsxs: (type: any, props: any) => ({ type, props }) },
    "./client": clients, "@/lib/wedding/domain": domain, "@/lib/wedding/profiles": profiles,
    "@/lib/mailing-destinations": mailing,
    "@/context/AuthContext": { useAuth: () => ({ user: null, account: null }) },
    "./WeddingListImport": { default: "ListImport" }, "./AddressFields": { AddressFields: "AddressFields" },
  };
  function load(path: string, suffix = "") {
    const exports: Record<string, any> = {};
    const context = vm.createContext({
      exports, module: { exports }, Error, console,
      require: (name: string) => { if (!(name in modules)) throw Error(`Unexpected dependency: ${name}`); return modules[name]; },
      setTimeout: (callback: () => void) => { const id = ++timerId; timers.set(id, callback); return id; },
      clearTimeout: (id: number) => timers.delete(id),
      window: { addEventListener() {}, removeEventListener() {} },
      crypto: { randomUUID: () => "new-recipient-fixture" },
    });
    vm.runInContext(compile(path) + suffix, context);
    return exports;
  }
  modules["./useWeddingDraft"] = load("components/wedding/useWeddingDraft.tsx");
  const components = load("components/wedding/PeoplePanel.tsx", "\nexports.__PersonForm = PersonForm;");
  const form = components.__PersonForm;
  const mutate = async (action: string, input: any) => {
    calls.push(structuredClone({ action, ...input }));
    if (hold) { hold = false; await new Promise<void>((resolve) => { release = resolve; }); }
    if (rejectNext) { rejectNext = false; throw new RequestError("Changed on another device.", 409); }
    assert.equal(input.revision, row.revision, "saves must use the last successful revision");
    row = { ...row, ...structuredClone(input.patch), revision: row.revision + 1 };
    return { households: [row] };
  };
  function render() {
    cursor = 0;
    tree = form({ row, existing: true, locked, profile: "corporate", register, mutate, onDone: () => { done++; } });
    while (effects.length) effects.shift()!();
    return tree;
  }
  async function settle() { await tick(); render(); await tick(); render(); }
  render();
  return {
    calls, register, render, settle, row: () => row, done: () => done,
    text: () => content(tree),
    sender() {
      const { useReturnAddress, returnAddressIssue } = load("components/wedding/ReturnAddress.tsx");
      slots.length = 0;
      const project = { returnAddress: { ...domain.blankWeddingAddress(), firstName: "", lastName: "" }, revision: 1 };
      return {
        issue: returnAddressIssue,
        render() {
          cursor = 0;
          const draft = useReturnAddress(project, async (action: string, input: any) => {
            calls.push({ action, ...input });
            Object.assign(project, input.patch, { revision: project.revision + 1 });
            return { project };
          });
          while (effects.length) effects.shift()!();
          return draft;
        },
      };
    },
    field(label: string) {
      const wrapper = nodes(tree).find((node) => node.type === "label" && content(node).trim().startsWith(label));
      assert.ok(wrapper, `field ${label} exists`);
      return nodes(wrapper).find((node) => node.type === "input")!;
    },
    edit(label: string, value: string) { this.field(label).props.onChange({ target: { value } }); render(); },
    toggle(label: string, checked: boolean) { this.field(label).props.onChange({ target: { checked } }); render(); },
    async autosave() { const pending = [...timers.values()]; timers.clear(); pending.forEach((callback) => callback()); await settle(); },
    async submit() { tree.props.onSubmit({ preventDefault() {} }); await settle(); },
    holdNext() { hold = true; }, release() { assert.ok(release); release(); },
    conflictNext() { rejectNext = true; },
    status: () => nodes(tree).find((node) => node.type === modules["./useWeddingDraft"].SaveStatus)!.props.draft,
    addressErrors: () => nodes(tree).find(node=>node.type==="AddressFields")!.props.issues.join(" "),
    disabled: () => nodes(tree).find((node) => node.type === "fieldset")!.props.disabled,
    panel(profile: profiles.StudioProfileId, households: domain.WeddingHousehold[] = []) {
      slots.length = 0;
      const state = { project: { id: "local_project", profile, paidHouseholds: {} as Record<string, string> }, households, actor: { verified: false } };
      let editId: string | null = null;
      const panelProps = {
        state, mutate, notify() {}, signIn() {}, onEdit(id: string | null) { editId = id; }, registerFlush: () => () => {},
      };
      return {
        state,
        render() {
          cursor = 0;
          const panel = components.PeoplePanel({ ...panelProps, editId });
          while (effects.length) effects.shift()!();
          return panel;
        },
        form: (panel: Node) => nodes(panel).find((node) => node.type === form),
      };
    },
    initialPanel(profile: profiles.StudioProfileId) {
      return this.panel(profile).render();
    },
  };
}

async function main() {
  let checks = 0;
  async function check(label: string, run: () => Promise<void>) { await run(); checks++; console.log(`PASS ${label}`); }
  await check("Card and Review share a US sender draft that becomes ready after the first save", async () => {
    const h = harness();
    const sender = h.sender();
    const draft = sender.render();
    assert.ok(sender.issue(draft.value));
    draft.update({ ...complete().address, country: "", firstName: "Sam", lastName: "" });
    const edited = sender.render();
    assert.equal(edited.dirty, true);
    assert.equal(await edited.flush(), true);
    const saved = sender.render();
    assert.equal(saved.dirty, false);
    assert.equal(saved.value.country, "US");
    assert.equal(h.calls[0].patch.returnAddress.country, "US");
    assert.equal(sender.issue(saved.value), "");
    for (const key of ["firstName", "address1", "city", "state", "zip", "country"])
      assert.ok(sender.issue({ ...saved.value, [key]: "" }), key);
    assert.ok(sender.issue({ ...saved.value, state: "Invalid" }));
  });
  await check("explicit Save confirms a valid manual recipient after autosave is clean", async () => {
    const h = harness();
    h.edit("Name on the envelope", "Avery Fictional II");
    await h.autosave();
    assert.equal(h.calls.length, 1);
    assert.equal(h.calls[0].patch.identityConfirmed, false);
    assert.equal(h.calls[0].patch.addressConfirmed, false);
    assert.equal(h.status().dirty, false);
    await h.submit();
    assert.equal(h.calls.length, 2, "clean autosave still needs an explicit confirmation mutation");
    assert.equal(h.calls[1].revision, 2);
    assert.equal(h.row().identityConfirmed, true);
    assert.equal(h.row().insideNameConfirmed, true);
    assert.equal(h.row().addressConfirmed, true);
    assert.equal(h.done(), 1);
  });
  await check("blank recipients stay local and cannot be submitted", async () => {
    const h = harness(domain.newWeddingHousehold("unfinished"));
    h.edit(profiles.studioProfile("corporate").detail, "A memory for later");
    assert.equal(await h.register.current(), false);
    await h.settle();
    assert.equal(h.calls.length, 0);
    assert.equal(h.row().envelopeName, "");
    assert.equal(h.row().identityConfirmed, false);
    assert.equal(h.row().addressConfirmed, false);
    await h.submit();
    assert.equal(h.done(), 0, "incomplete save keeps field statuses visible");
    assert.equal(h.row().addressConfirmed, false);
  });
  await check("words may be reviewed while the address remains an incomplete draft", async () => {
    const h = harness({ ...complete(), address: domain.blankWeddingAddress() });
    await h.submit();
    assert.equal(h.row().identityConfirmed, true);
    assert.equal(h.row().insideNameConfirmed, true);
    assert.equal(h.row().addressConfirmed, false);
    assert.equal(h.done(), 0);
    assert.match(h.addressErrors(), /country/i);
  });
  await check("invalid fields stay unconfirmed with their precise reason", async () => {
    for (const [variant, issue] of [
      [{ ...complete(), address: { ...complete().address, state: "invalid" } }, /Select a valid region/],
      [{ ...complete(), address: { ...complete().address, zip: "" } }, /Postal code is required/],
      [{ ...complete(), address: { ...complete().address, zip: "6270" } }, /five-digit ZIP/],
      [{ ...complete(), address: { ...complete().address, zip: "6270", country: "" } }, /five-digit ZIP/],
      [{ ...complete(), firstName: "A".repeat(81) }, /at most 80 characters/],
      [{ ...complete(), firstName: "   " }, /first name|entire label/i],
    ] as const) {
      const h = harness(variant);
      await h.submit();
      assert.equal(h.row().addressConfirmed, false);
      assert.equal(h.done(), 0);
      assert.match(h.text()+" "+h.addressErrors(), issue);
    }
  });
  await check("manual confirmation waits for in-flight autosave and uses its new revision", async () => {
    const h = harness();
    h.edit("Name on the envelope", "Avery Fictional II");
    h.holdNext();
    await h.autosave();
    assert.equal(h.calls.length, 1);
    await h.submit();
    assert.equal(h.calls.length, 1, "explicit save waits for the first write");
    h.release();
    await h.settle();
    assert.equal(h.calls.length, 2);
    assert.equal(h.calls[1].revision, 2);
    assert.equal(h.row().identityConfirmed, true);
    assert.equal(h.row().addressConfirmed, true);
  });
  await check("imported and guest-provided rows retain their explicit review controls", async () => {
    for (const external of [
      { ...complete(), provenance: [{ sourceRowId: "Sheet 1 · 2" }] } as any,
      { ...complete(), addressEvidence: "recipient_submitted" as const },
      { ...complete(), pendingAddress: { address: complete().address, submittedAt: 1, requestId: "guest" } },
    ]) {
      const h = harness(external);
      assert.ok(h.field("Envelope name looks right"));
      assert.ok(h.field("Mailing address looks right"));
      await h.submit();
      assert.equal(h.row().identityConfirmed, false);
      assert.equal(h.row().addressConfirmed, false);
      assert.deepEqual(h.row().pendingAddress, external.pendingAddress);
    }
  });
  await check("import review requires the sender to confirm each field", async () => {
    const h = harness({ ...complete(), provenance: [{ sourceRowId: "Sheet 1 · 2" }] } as any);
    h.toggle("Envelope name looks right", true);
    h.toggle("Greeting name looks right", true);
    h.toggle("Mailing address looks right", true);
    await h.submit();
    assert.equal(h.row().identityConfirmed, true);
    assert.equal(h.row().insideNameConfirmed, true);
    assert.equal(h.row().addressConfirmed, true);
    assert.equal(h.done(), 1);
    const invalid = harness({ ...complete(), address: { ...complete().address, zip: "" }, provenance: [{ sourceRowId: "Sheet 1 · 3" }] } as any);
    assert.equal(invalid.field("Mailing address looks right").props.disabled, true);
  });
  await check("saving recipient details preserves the exact finished personal message", async () => {
    const initial = { ...complete(), greeting: "", bodyOverride: "Dear Avery,\n\nA line, exactly as written.\n\nWarmly,\nMorgan", signOffOverride: "" };
    const h = harness(initial);
    await h.submit();
    assert.equal(h.row().greeting, initial.greeting);
    assert.equal(h.row().bodyOverride, initial.bodyOverride);
    assert.equal(h.row().signOffOverride, initial.signOffOverride);
    assert.ok(h.calls.every((call) => !["greeting", "bodyOverride", "signOffOverride", "approvedFingerprint"].some((field) => field in call.patch)));
  });
  await check("paid locks disable and guard both row and project-paid forms", async () => {
    for (const h of [harness({ ...complete(), paidBatchId: "batch_paid" }), harness(complete(), true)]) {
      assert.equal(h.disabled(), true);
      await h.submit();
      assert.equal(h.calls.length, 0);
      assert.equal(h.done(), 0);
    }
  });
  await check("a revision conflict keeps edits visible and does not report confirmation", async () => {
    const h = harness();
    h.conflictNext();
    await h.submit();
    assert.equal(h.status().status, "conflict");
    assert.equal(h.done(), 0);
    assert.equal(h.row().identityConfirmed, false);
    assert.equal(h.row().addressConfirmed, false);
  });
  await check("Kids begins with manual entry while Wedding and Group lead with import", async () => {
    for (const profile of ["kids", "wedding", "corporate"] as const) {
      const panel = harness().initialPanel(profile);
      const actions = nodes(panel).find((node) => node.type === "div" && node.props.className === "wed-actions")!;
      const buttons = nodes(actions).filter((node) => node.type === "button");
      assert.equal(buttons[0].props.className, "wed-primary");
      assert.match(content(buttons[0]), profile === "kids" ? /^Add a recipient$/ : /^Upload your/);
      assert.ok(buttons.some((button) => content(button) === "Paste from spreadsheet"));
      assert.equal(nodes(panel).some((node) => node.type === "ListImport"), profile !== "kids");
    }
  });
  await check("manual entry opens before contacts and existing envelopes without an empty search panel", async () => {
    for (const profile of ["wedding", "corporate", "kids"] as const) {
      for (const rows of [[], [complete()]]) {
        const panel = harness().panel(profile, rows);
        const add = nodes(panel.render()).find(node => node.type === "button" && content(node) === "Add a recipient")!;
        await add.props.onClick();
        const view = panel.render();
        const order = nodes(view);
        const formIndex = order.indexOf(panel.form(view)!);
        assert.ok(formIndex >= 0);
        assert.ok(order.findIndex(node => node.type === "summary" && content(node).includes("saved contacts")) > formIndex);
        const search = order.findIndex(node => node.props.type === "search");
        assert.ok(rows.length ? search > formIndex : search === -1);
        assert.equal(order.some(node => node.type === "ListImport"), false);
      }
    }
  });
  await check("the quick-check filter honors explicit greetings and greeting review holds", async () => {
    const ready = (id: string): domain.WeddingHousehold => ({
      ...complete(id), envelopeName: id, identityConfirmed: true, addressConfirmed: true, insideNameConfirmed: true,
    });
    const rows: domain.WeddingHousehold[] = [
      { ...ready("Finished message"), greeting: "", insideName: "", insideNameConfirmed: false },
      { ...ready("Custom greeting"), greeting: "Hello friend!", insideName: "", insideNameConfirmed: false },
      { ...ready("Missing inside name"), insideName: "", insideNameConfirmed: false },
      { ...ready("Greeting needs review"), greeting: "Hello friend!", greetingNeedsReview: true },
      ready("Ready inherited greeting"),
    ];
    const panel = harness().panel("corporate", rows);
    let view = panel.render();
    const label = nodes(view).find((node) => node.type === "label" && content(node).includes("Show recipients needing a quick check"))!;
    nodes(label).find((node) => node.type === "input")!.props.onChange({ target: { checked: true } });
    view = panel.render();
    const list = nodes(view).find((node) => node.type === "ul" && node.props.className === "wed-list wed-scroll")!;
    assert.deepEqual(nodes(list).filter((node) => node.type === "button").map(content), ["Missing inside name", "Greeting needs review"]);
  });
  await check("a newly added autosaved row receives a project paid lock while its form stays open", async () => {
    const panel = harness().panel("kids");
    let view = panel.render();
    await nodes(view).find((node) => node.type === "button" && content(node) === "Add a recipient")!.props.onClick();
    view = panel.render();
    const newForm = panel.form(view)!;
    assert.ok(newForm);
    assert.equal(newForm.props.existing, false);
    assert.equal(newForm.props.locked, false);
    const saved = { ...complete(newForm.props.row.id), revision: 2 };
    panel.state.households = [saved];
    view = panel.render();
    assert.equal(panel.form(view)!.props.row, saved, "the still-open add form receives its autosaved row");
    panel.state.project.paidHouseholds[saved.id] = "paid_elsewhere";
    view = panel.render();
    assert.equal(panel.form(view)!.props.existing, false, "the form remains in add mode with no selected source");
    assert.equal(panel.form(view)!.props.locked, true, "the project paid map locks an autosaved new row too");
    assert.equal(panel.form(view)!.props.row.paidBatchId, null, "the project lock must not depend on row.paidBatchId");
  });
  await check("legacy inside names survive unrelated saves; newly entered salutations become explicit greetings", async () => {
    for(const name of ["Jamie", "Hi Jamie,", "Hello Jamie,", "Hey Jamie,", "To Jamie,", "Dearest Jamie,"]) {
      const h=harness({...complete(),insideName:name});
      await h.submit();
      assert.equal(h.row().insideName,name);
      assert.equal(h.row().greeting,null);
    }
    const h=harness();
    h.edit("Greeting name inside","Hi Jamie,");
    await h.submit();
    assert.equal(h.row().greeting,"Hi Jamie,");
  });
  console.log(`Passed ${checks} focused People form checks.`);
}
main().catch((error) => { console.error(error); process.exitCode = 1; });
