import assert from "node:assert/strict";
import { withSafeTestHarness } from "../lib/testing/safe-harness";
import { ADMIN_COOKIE_NAME, generateAdminSessionToken } from "../lib/admin-auth";
import {
  assertWeddingRuntime,
  isWeddingFounderCohortCookie,
  isWeddingFounderCohortRequest,
  weddingStorageEnvironment,
} from "../lib/wedding/server";

async function main() {
  await withSafeTestHarness(async () => {
    // 1. Storage environment resolves to production when staging flags are absent
    const prevStaging = process.env.STAGING_REVIEW_ONLY;
    const prevProject = process.env.FIREBASE_PROJECT_ID;
    const prevNextProject = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
    const prevService = process.env.K_SERVICE;
    delete process.env.STAGING_REVIEW_ONLY;
    process.env.FIREBASE_PROJECT_ID = "sendmynotes-2a417";
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = "sendmynotes-2a417";
    delete process.env.K_SERVICE;
    assert.equal(weddingStorageEnvironment(), "production");

    // 2. Founder cohort cookie/request verification
    const adminToken = generateAdminSessionToken("zbrustkern@gmail.com");
    assert.equal(isWeddingFounderCohortCookie(adminToken), true);
    assert.equal(isWeddingFounderCohortCookie("forged.token"), false);

    const anonReq = new Request("https://sendmynotes.com/api/wedding/project");
    const founderReq = new Request("https://sendmynotes.com/api/wedding/project", {
      headers: { cookie: `${ADMIN_COOKIE_NAME}=${encodeURIComponent(adminToken)}` },
    });
    assert.equal(isWeddingFounderCohortRequest(anonReq), false);
    assert.equal(isWeddingFounderCohortRequest(founderReq), true);

    // Restore env
    if (prevStaging !== undefined) process.env.STAGING_REVIEW_ONLY = prevStaging;
    if (prevProject !== undefined) process.env.FIREBASE_PROJECT_ID = prevProject;
    if (prevNextProject !== undefined) process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID = prevNextProject;
    if (prevService !== undefined) process.env.K_SERVICE = prevService;

    // Non-production runtime passes normally
    assertWeddingRuntime(anonReq);
    console.log("wedding prod blockers: dynamic storageEnv and founder cohort auth passed");
  });
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
