import { execFileSync } from "node:child_process";

async function main() {
  const [project, action] = process.argv.slice(2);
  const modes = ["dry-run", "apply", "verify", "enable", "rollback"] as const;
  const mode = modes.find(value => value === action);
  if (!["sendmynotes-staging", "sendmynotes-2a417"].includes(project) || !mode) {
    throw new Error("Usage: second-card-history.ts <project-id> <dry-run|apply|verify|enable|rollback>");
  }
  if (process.env.FIRESTORE_EMULATOR_HOST) throw new Error("An emulator override is active.");
  process.env.FIREBASE_PROJECT_ID = process.env.GOOGLE_CLOUD_PROJECT = project;
  process.env.STAGING_REVIEW_ONLY = String(project === "sendmynotes-staging");
  // Match both App Hosting manifests. Read pinned versions privately, exactly as supplied to the serving app.
  if (mode !== "rollback") {
    for (const [name, secret] of [["PROMOTION_PRIVATE_KEY", "promotion-private-key"], ["POST_PURCHASE_SENDER_HMAC_KEY", "post-purchase-sender-hmac-key"]]) {
      const encoded = execFileSync("gcloud", ["secrets", "versions", "access", "1", "--secret", secret, "--project", project, "--format=get(payload.data)"], {encoding: "utf8", stdio: ["ignore", "pipe", "ignore"]});
      process.env[name] = Buffer.from(encoded.trim(), "base64url").toString("utf8");
    }
    process.env.POST_PURCHASE_SENDER_HMAC_KEY_VERSION = "1";
  }
  const { isFirestoreMock } = await import("../lib/firebase-admin");
  if (isFirestoreMock) throw new Error("No deployed Firestore connection.");
  const { runHistoryMigration } = await import("../lib/second-card/history-migration");
  const result = await runHistoryMigration(mode);
  console.log(JSON.stringify({ project, mode, ...result }));
  if (mode === "verify" && "staleOrMissing" in result && (result.staleOrMissing || result.ambiguous || result.unexplained)) process.exitCode = 1;
}
main().catch(error => {
  const message = error instanceof Error && /^(Usage:|Paid-history|No deployed|An emulator)/.test(error.message) ? error.message : "Paid-history operation failed. Check project authentication, secret access and database availability.";
  console.error(message);
  process.exitCode = 1;
});
