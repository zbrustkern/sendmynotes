import { dotRuntime } from "./dot-runtime";
import { probeStoreProject, type ProbeStore } from "./dot-probe";

/** Lazy SDK initialization: disabled/local requests never initialize credentials. */
export async function loadDotProbeStore(): Promise<ProbeStore> {
  const binding = dotRuntime();
  if (!binding) throw new Error("unsafe_runtime");
  const { getApps, getApp, initializeApp } = await import("firebase-admin/app");
  const { getFirestore } = await import("firebase-admin/firestore");
  const apps = getApps();
  const existing = apps.find(entry => entry.name === "[DEFAULT]");
  if (existing && existing.options.projectId !== binding.project) throw new Error("unsafe_runtime");
  // A report cold start must never initialize the application's default Admin app.
  const name = "dot-report-" + binding.environment;
  const app = apps.some(entry => entry.name === name)
    ? getApp(name)
    : initializeApp({ projectId: binding.project }, name);
  if (app.options.projectId !== binding.project) throw new Error("unsafe_runtime");
  const db = getFirestore(app);
  if (probeStoreProject(db) !== binding.project) throw new Error("unsafe_runtime");
  return { db, projectId: app.options.projectId, isMock: false };
}
