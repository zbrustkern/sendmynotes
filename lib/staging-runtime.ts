export function isStagingRuntime(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.STAGING_REVIEW_ONLY === 'true') return true;
  let configuredProject: string|undefined;
  try {configuredProject = JSON.parse(env.FIREBASE_CONFIG || '{}').projectId;} catch { /* fail closed */ }
  const project = (env.FIREBASE_PROJECT_ID || env.GOOGLE_CLOUD_PROJECT || env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || configuredProject || '').toLowerCase();
  if (project.includes('staging')) return true;
  if ((env.K_SERVICE || '').toLowerCase().includes('staging')) return true;
  return false;
}
