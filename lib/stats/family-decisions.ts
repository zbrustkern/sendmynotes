import { createHash } from "node:crypto";
import type { Firestore } from "firebase-admin/firestore";
import { REPORT_PRIVATE_COLLECTION_PATH } from "@/lib/admin-measurement-reconciliation";
import type { ReportReconciliationEntry } from "@/lib/contracts/admin-measurement-report";
import { type FamilyDecision, type FamilyParent, resolveFamilyDecision, validFamilyParent } from "./family-policy";

export type FamilyEvidence = { family?: boolean; legacy?: ReportReconciliationEntry };
type Environment = FamilyDecision["environment"];
type Store = { db: Firestore; environment: Environment };
// Never load order contents, manifest actors or audit records to classify a purchase.
const evidenceFields = [
  "id", "kind", "environment", "projectId", "revision", "decidedAt", "marked",
  "refundStatus", "refundedAmountInCents", "disputeStatus",
  "orderId", "classification", "paymentIntentId", "amountInCents", "currency", "liveMode",
];
export class FamilyError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function liveStore(): Promise<Store> {
  const { assertSafeRuntime, expectedProject } = await import("@/lib/admin-measurement-source");
  const { firestoreDb } = await import("@/lib/firebase-admin");
  assertSafeRuntime();
  return { db: firestoreDb, environment: expectedProject() === "sendmynotes-staging" ? "staging" : "production" };
}

function refs({ db, environment }: Store, parent: FamilyParent) {
  if (!validFamilyParent(parent.kind, parent.id)) throw new FamilyError(400, "Invalid order or batch.");
  const root = db.collection(REPORT_PRIVATE_COLLECTION_PATH).doc("report_" + environment);
  const key = createHash("sha256").update(environment + ":" + parent.id).digest("hex");
  return {
    legacy: root.collection("current").doc(key),
    current: root.collection("familyCurrent").doc(parent.kind + "_" + key),
    target: db.collection(parent.kind === "order" ? "orders" : "weddingBatches").doc(parent.id),
  };
}

type Manifest = ReportReconciliationEntry & { environment: Environment; projectId: string };
function evidence(environment: Environment, parent: FamilyParent, current?: FamilyDecision, legacy?: Manifest) {
  const projectId = environment === "staging" ? "sendmynotes-staging" : "sendmynotes-2a417";
  if ((current && (current.kind !== parent.kind || current.id !== parent.id || current.environment !== environment ||
      !Number.isSafeInteger(current.revision) || !Number.isFinite(current.decidedAt) || typeof current.marked !== "boolean")) ||
      (legacy && (legacy.orderId !== parent.id || legacy.environment !== environment || legacy.projectId !== projectId))) {
    throw new Error("Mismatched private classification evidence");
  }
  return { family: resolveFamilyDecision(current, legacy), legacy };
}

/** Direct private lookups stay independent of the legacy 100-row census. */
export async function readFamilyEvidence(parents: FamilyParent[], store?: Store, includeFinancialReview = false): Promise<Map<string, FamilyEvidence>> {
  const result = new Map<string, FamilyEvidence>();
  if (!parents.length) return result;
  const source = store ?? await liveStore();
  for (let start = 0; start < parents.length; start += 100) {
    const group = parents.slice(start, start + 100);
    const documents = group.flatMap(parent => {
      const { current, legacy } = refs(source, parent);
      return [current, legacy];
    });
    const snapshots = await source.db.getAll(...documents, {
      fieldMask: includeFinancialReview
        ? [...evidenceFields, "repeatBuyer.disputeResolutions", "repeatBuyer.processorFeeCents"]
        : evidenceFields,
    });
    group.forEach((p, i) => {
      const current = snapshots[2*i].data() as FamilyDecision | undefined;
      const legacy = snapshots[2*i+1].data() as Manifest | undefined;
      if (current || legacy) result.set(p.id, evidence(source.environment, p, current, legacy));
    });
  }
  return result;
}

export async function readFamilyDecisions(parents: FamilyParent[]): Promise<Map<string, boolean>> {
  const result = new Map<string, boolean>();
  for (const [id, entry] of await readFamilyEvidence(parents)) {
    if (entry.family !== undefined) result.set(id, entry.family);
  }
  return result;
}

export type FamilyChange = { marked: boolean; version: string; actor: string };
/** Compare both sources in the transaction. A CLI change since the panel opened also invalidates the edit. */
export async function familyState(parent: FamilyParent, change?: FamilyChange, store?: Store) {
  const source = store ?? await liveStore();
  const { environment, db } = source;
  const { legacy, current, target } = refs(source, parent);
  return db.runTransaction(async tx => {
    const [record, adminSnapshot, manifestSnapshot] = await tx.getAll(target, current, legacy, { fieldMask: [...evidenceFields, "paymentMode"] });
    const data = record.data();
    if (!data || (data.id && data.id !== parent.id) || (data.environment && data.environment !== environment) ||
        (environment === "staging" && data.paymentMode === "live")) {
      throw new FamilyError(404, "Order or batch not found in this environment.");
    }
    const admin = adminSnapshot.data() as FamilyDecision | undefined;
    const manifest = manifestSnapshot.data() as Manifest | undefined;
    const before = evidence(environment, parent, admin, manifest).family === true;
    const revision = admin?.revision ?? 0;
    const version = (n: number) => [environment, n, manifest?.revision ?? 0].join(":");
    if (!change) return { marked: before, version: version(revision) };
    if (!change.actor || change.version !== version(revision) || change.marked === before) {
      throw new FamilyError(409, "Classification changed. Reload before editing.");
    }
    const decision: FamilyDecision = {
      kind: parent.kind, id: parent.id, environment, revision: revision + 1,
      marked: change.marked, decidedAt: Date.now(),
    };
    if (resolveFamilyDecision(decision, manifest) !== change.marked) {
      throw new FamilyError(409, "Check the decision date in the reviewed manifest.");
    }
    tx.create(current.collection("revisions").doc(String(decision.revision)), {
      ...decision, before, after: change.marked, actor: change.actor, manifestRevision: manifest?.revision ?? null,
    });
    tx.set(current, decision);
    return { marked: change.marked, version: version(decision.revision) };
  });
}
