import { DOT_PROBE_PROJECT, probeStoreProject, type ProbeStore } from "./dot-probe";

/** Lazy SDK initialization: disabled/local requests never initialize credentials. */
export async function loadDotProbeStore(): Promise<ProbeStore> {
  const { getApps, getApp, initializeApp } = await import("firebase-admin/app");
  const { getFirestore } = await import("firebase-admin/firestore");
  const apps = getApps();
  const existing = apps.find(entry => entry.name === "[DEFAULT]");
  if (existing && existing.options.projectId !== DOT_PROBE_PROJECT) throw new Error("unsafe_runtime");
  // A probe cold start must never initialize the application's default Admin app.
  const name = "smn42-dot-proof";
  const app = apps.some(entry => entry.name === name)
    ? getApp(name)
    : initializeApp({ projectId: DOT_PROBE_PROJECT }, name);
  if (app.options.projectId !== DOT_PROBE_PROJECT) throw new Error("unsafe_runtime");
  const db = getFirestore(app);
  if (probeStoreProject(db) !== DOT_PROBE_PROJECT) throw new Error("unsafe_runtime");
  return { db, projectId: app.options.projectId, isMock: false };
}
