import type { Transaction } from "firebase-admin/firestore";
import { firestoreDb } from "../firebase-admin";
import { plannedRecipientIdentity, type ProjectPricePlan } from "../wedding-pricing";
import { digest } from "./finance";
import type { WeddingHousehold, WeddingProject } from "./domain";
import { WeddingError, weddingProjectRef } from "./server";

async function readPlanReview(tx: Transaction, projectId: string, requestedRate: number) {
  const ref = weddingProjectRef(projectId);
  const project = (await tx.get(ref)).data() as WeddingProject | undefined;
  if (!project) throw new WeddingError("not_found", "Project not found.", 404);
  const current = project.pricePlan;
  const snapshots = await tx.get(ref.collection("households").limit(251));
  if (snapshots.size > 250) throw new WeddingError("plan_limit", "A project plan can include up to 250 envelopes.");
  const recipients: Record<string, string> = Object.create(null);
  const rows: {id: string; name: string}[] = [];
  for (const doc of snapshots.docs) {
    const row = {...doc.data(), id: doc.id} as WeddingHousehold;
    if (row.excluded || row.paidBatchId || project.paidHouseholds?.[row.id]) continue;
    if (!row.envelopeName?.trim() || !row.firstName?.trim())
      throw new WeddingError("missing_recipient", "Give every planned envelope a recipient name, or exclude that row first.");
    recipients[row.id] = plannedRecipientIdentity(row);
    rows.push({id: row.id, name: row.envelopeName});
  }
  for (const id of current?.spentIds ?? []) recipients[id] = current!.recipients[id];
  const count = Object.keys(recipients).length;
  if (!rows.length || count > 250) throw new WeddingError("plan_count", "Include between one and 250 named envelopes with at least one unpaid card.");
  if (![650,700,750,900].includes(requestedRate))
    throw new WeddingError("invalid_rate", "Choose the agreed project price before reviewing the list.");
  if (current && current.expiresAt > Date.now() && requestedRate > current.unitCents)
    throw new WeddingError("higher_rate", "The existing lower project price must be honored.");
  const unitCents = requestedRate;
  const digestId = digest([projectId, current?.revision ?? 0, recipients, unitCents, project.activeBatchId ?? null]);
  return {ref, project, recipients, preview: {
    projectId, rows, count, unitCents, digestId, currentRevision: current?.revision ?? 0,
    spent: current?.spentIds.length ?? 0, activeCheckout: !!project.activeBatchId, expiresAt: current?.expiresAt ?? project.expiresAt,
  }};
}

export function inspectProjectPricePlan(projectId: string, requestedRate: number) {
  return firestoreDb.runTransaction(async tx => (await readPlanReview(tx, projectId, requestedRate)).preview);
}

export async function approveProjectPricePlan(projectId: string, expectedDigest: string, expiresAt: number, actor: string, requestedRate: number) {
  return firestoreDb.runTransaction(async tx => {
    const {ref, project, preview, recipients} = await readPlanReview(tx, projectId, requestedRate);
    if (preview.activeCheckout) throw new WeddingError("checkout_active", "Finish or cancel the active checkout before changing the plan.", 409);
    if (preview.digestId !== expectedDigest) throw new WeddingError("plan_changed", "The list changed. Review the current recipients before approving.", 409);
    if (!Number.isSafeInteger(expiresAt) || expiresAt <= Date.now() || expiresAt > project.expiresAt)
      throw new WeddingError("invalid_term", "Choose a future end time within the project's term. Extend the project first for a longer term.");
    const plan: ProjectPricePlan = {revision: preview.currentRevision + 1, unitCents: preview.unitCents,
      expiresAt, recipients: {...recipients}, spentIds: project.pricePlan?.spentIds ?? []};
    tx.update(ref, {pricePlan: plan, revision: project.revision + 1, updatedAt: Date.now()});
    tx.create(ref.collection("pricePlanApprovals").doc(String(plan.revision)), {
      ...plan, actor, approvedAt: Date.now(), projectId, approvedListHash: expectedDigest,
    });
    return {count: preview.count, unitCents: plan.unitCents, expiresAt, revision: plan.revision};
  });
}
