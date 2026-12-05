import { getSystemConfig, setSystemConfig } from "../firebase-admin";

const configId = "second_card_session_offer";

export async function readSecondCardDiscountEnabled(): Promise<boolean> {
  const config = await getSystemConfig<{ enabled?: boolean }>(configId);
  if (typeof config?.enabled === "boolean") return config.enabled;
  const project = process.env.FIREBASE_PROJECT_ID;
  return project === "sendmynotes-2a417" || (project === "sendmynotes-staging" && process.env.STAGING_REVIEW_ONLY === "true");
}

export async function setSecondCardDiscountEnabled(enabled: boolean) {
  await setSystemConfig(configId, { enabled, updatedAt: Date.now() });
}
