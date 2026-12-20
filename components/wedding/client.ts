import {studioBrowserHeaders} from "@/lib/wedding/diagnostic";
import {studioProfileFromPath} from '@/lib/wedding/profiles';
import { getFirebaseAuth } from "@/lib/firebase-client";

import {
  blankWeddingAddress,
  resolveWeddingNote,
  weddingResolvedFields,
  weddingApprovalFingerprint,
  weddingRowReady,
  type WeddingHousehold,
  type WeddingProject,
  type WeddingActor,
  type WeddingAddress,
  type WeddingCover,
  type WeddingReturnAddress,
  type WeddingTemplate,
} from "@/lib/wedding/domain";
// Mobile photo pickers can convert the bytes to JPEG while keeping the HEIC filename.
export function needsJpegCopy(file: Pick<File, "type" | "name">): boolean {
  if (/^image\/(jpeg|png|webp)$/i.test(file.type)) return false;
  return /^image\/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
}

export type Project = WeddingProject;
export type Person = WeddingHousehold;
export type Actor = WeddingActor;
export type Address = WeddingAddress;
export type Cover = WeddingCover;
export type Sender = WeddingReturnAddress;
export type Template = WeddingTemplate;
export type Member = {
  id: string;
  actorId?: string;
  role: string;
  canExport: boolean;
  canPay: boolean;
  revoked: boolean;
  label?: string;
};
export type Snapshot = {
  canResumeCheckout?: boolean;
  reviewSelectionVersion?: number;
  reviewSelection?: {id:string;revision:number}[] | null;
  project: Project;
  households: Person[];
  actor: Actor;
  members?: Member[];
  sessions?: {
    sessionId: string;
    actorId: string;
    current?: boolean;
    revoked?: boolean;
  }[];
  invites?: { inviteId: string; kind: string; expiresAt: number }[];
};
export type Action = (
  action: string,
  payload?: Record<string, unknown>,
) => Promise<Record<string, unknown>>;
export type PanelProps = {
  state: Snapshot;
  mutate: Action;
  refresh: () => Promise<void>;
  notify: (message: string) => void;
  signIn: () => void;
};
export const blankAddress = blankWeddingAddress();
export function pluralize(
  n: number,
  singular: string,
  plural = `${singular}s`,
): string {
  return `${n} ${n === 1 ? singular : plural}`;
}
export const dollars = (cents: number) =>
  Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    cents / 100,
  );
export const noteFor = resolveWeddingNote;
export const isReady = weddingRowReady;
export const resolved = weddingResolvedFields;
export const isApproved = (p: Project, h: Person) =>
  h.approvedFingerprint === weddingApprovalFingerprint(p, h);
export function formatAddress(row: { envelopeName: string; address: Address }) {
  const a = row.address || blankAddress;
  return [
    row.envelopeName,
    a.address1,
    a.address2,
    [a.city, a.state, a.zip].filter(Boolean).join(" "),
    a.country,
  ]
    .filter(Boolean)
    .join("\n");
}
// A later tab can change the same studio's HttpOnly cookie. Reject cross-project edits.
let activeProject = "";
export function scopeProject(projectId: string) { activeProject = projectId; }
export async function authHeaders(): Promise<Record<string, string>> {
  const headers:Record<string,string> = typeof location==='undefined'?{}:{'x-smn-studio':studioProfileFromPath(location.pathname)};
  if (activeProject) headers['x-smn-project'] = activeProject;
  let user;
  try {
    user = getFirebaseAuth().currentUser;
  } catch {
    return headers;
  }
  if(user) headers.Authorization="Bearer " + (await user.getIdToken());
  return headers;
}
export class WeddingRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
  }
}
export async function weddingRequest<T>(
  path: string,
  init: RequestInit = {},
  restoringProject = false,
): Promise<T> {
  const headers = new Headers(init.headers);
  for (const [k, v] of Object.entries(await authHeaders())) headers.set(k, v);
  // Restoration authenticates the backup session; the current cookie belongs to another project.
  if (restoringProject) headers.delete("x-smn-project");
  const res = await fetch("/api/wedding/" + path, {
    credentials: "same-origin",
    cache: "no-store",
    ...init,
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok)
    throw new WeddingRequestError(
      typeof data.error === "string"
        ? data.error
        : "This request could not be completed. Try again.",
      res.status,
      data.code,
    );
  return data as T;
}
export function postWedding<T>(path: string, body: Record<string, unknown>) {
  return weddingRequest<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(path==="project" && body.action==="create" ? studioBrowserHeaders() : {}) },
    body: JSON.stringify(body),
  }, path === "project" && body.action === "restoreProject");
}
export const errorMessage = (e: unknown) =>
  e instanceof Error ? e.message : "Please try again.";
export function scopedStudioImage(url:string) {
  if (!url.startsWith('/api/wedding/') || typeof location==='undefined') return url;
  const scoped=new URL(url,location.origin);
  scoped.searchParams.set('studio',studioProfileFromPath(location.pathname));
  return scoped.pathname+scoped.search;
}
export function safePreview(url: string | undefined) {
  return typeof url === "string" &&
    /^\/(?:presets\/[^/?#]+\.(?:jpg|png|webp)|wedding\/[^/?#]+\.(?:jpg|png|webp)|api\/wedding\/artwork\?id=[\w-]+)$/.test(
      url,
    )
    ? scopedStudioImage(url)
    : "/presets/thank-you-botanical.jpg";
}
