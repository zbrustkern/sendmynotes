import { stagingRuntime } from "./dot-probe";

type Env = Record<string, string | undefined>;
export const deployments = {
  staging: { environment: "staging", project: "sendmynotes-staging", issuer: "https://staging.sendmynotes.com" },
  production: { environment: "production", project: "sendmynotes-2a417", issuer: "https://sendmynotes.com" },
} as const;
export type ReportEnvironment = keyof typeof deployments;

// Host headers never choose a project, issuer or environment.
export function dotRuntime(env: Env = process.env) {
  if (env.DOT_REPORT_ENVIRONMENT === "production") {
    const binding = deployments.production;
    if (env.NODE_ENV !== "production" || env.K_SERVICE !== "sendmynotes" ||
        env.FIREBASE_PROJECT_ID !== binding.project || env.FIRESTORE_EMULATOR_HOST || env.FIREBASE_AUTH_EMULATOR_HOST) return null;
    for (const key of ["GCLOUD_PROJECT", "GOOGLE_CLOUD_PROJECT", "NEXT_PUBLIC_FIREBASE_PROJECT_ID"]) {
      if (env[key] !== undefined && env[key] !== binding.project) return null;
    }
    if (env.FIREBASE_CONFIG !== undefined) {
      try { if (JSON.parse(env.FIREBASE_CONFIG).projectId !== binding.project) return null; }
      catch { return null; }
    }
    return binding;
  }
  if (env.DOT_REPORT_ENVIRONMENT !== undefined && env.DOT_REPORT_ENVIRONMENT !== "staging") return null;
  return stagingRuntime(env) ? deployments.staging : null;
}

export function matchesIssuer(req: Request, issuer: string) {
  const url = new URL(req.url);
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? url.host;
  const scheme = req.headers.get("x-forwarded-proto") ?? url.protocol.slice(0, -1);
  return scheme === "https" && host.toLowerCase() === new URL(issuer).host &&
    !url.username && !url.password && !url.hash;
}
