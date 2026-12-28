// Run only offline suites. Hosted acceptance has separate environment and payment controls.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const reportSuites = readdirSync("tests").filter(name =>
  /^(second-card-|business-health-|dot-|social-).*\.test\.ts$/.test(name)
).sort();
reportSuites.push("receipt-templates.test.ts", "order-access-email.test.ts");
const env = Object.fromEntries(["PATH", "TMPDIR", "TMP", "TEMP", "LANG"].filter(key => process.env[key]).map(key => [key, process.env[key]]));
function run(command, args) {
  const dir = mkdtempSync(join(tmpdir(), "smn-ci-"));
  try {
    const result = spawnSync(command, args, {
      env: {
        ...env, NODE_ENV: "test", NODE_OPTIONS: "--require=" + resolve("tests/support/deny-external-network.cjs"),
        SMN_TEST_DATA_DIR: dir, USE_MOCK_FIRESTORE: "true", ALLOW_LOCAL_MOCK_PAYMENTS: "true",
      },
      stdio: "inherit",
    });
    if (result.error) throw result.error;
    if (result.status !== 0) throw Error(`Failed: ${command} ${args.join(" ")}`);
  } finally {
    rmSync(dir, {recursive: true, force: true});
  }
}
run(process.execPath, ["--import", "tsx", "docs/sprints/evidence/SPRINT-0045/baseline.cjs", "--require-safe"]);
for (const suite of ["test:all", "test:account", "test:wedding"]) run("npm", ["run", suite]);
for (const file of [...reportSuites, "handwrytten-batch-transport.test.ts", "handwrytten-pacing.test.ts", "multi-send-fulfillment.test.ts", "muse-capture-fee.test.ts", "entry-context.test.ts", "personal-gallery.test.tsx", "personal-editor-cancel.test.tsx", "personal-greeting-acknowledgement.test.ts", "multi-send-checkout-route.test.ts", "multi-send-payment-pipeline.test.ts", "large-order.test.tsx", "personal-checkout-review.test.tsx", "free-order-safety.test.ts"]) {
  console.log("\n" + file);
  run(process.execPath, ["--import", "tsx", join("tests", file)]);
}
