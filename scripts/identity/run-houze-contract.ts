import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import { buildVantaAssessmentReport, signAthleteHouzeBody } from "../../src/lib/athlete-houze-reporter";

const repo = process.env.ATHLETE_HOUZE_REPO;
if (!repo) {
  throw new Error("Set ATHLETE_HOUZE_REPO to the Athlete Houze checkout. Production was not called.");
}

const secret = "synthetic-houze-contract-secret";
const report = buildVantaAssessmentReport({
  sourceRecordId: "rep-synthetic-0001",
  repCaptureId: "11111111-1111-4111-8111-111111111111",
  sourceAthleteId: "11111111-1111-4111-8111-111111111111",
  externalAthleteId: "houze-synthetic-athlete",
  occurredAt: "2026-11-03T17:00:00.000Z",
  movementId: "first-step-acceleration",
  totalScore: 72,
  confidenceScore: 80,
  analysisStatus: "complete",
  manualReviewRequired: false,
  environment: "local",
});
const rawBody = JSON.stringify(report);
const now = Math.floor(Date.now() / 1000);
const signature = signAthleteHouzeBody(rawBody, now, secret);
const wrongSignature = createHmac("sha256", "other-secret").update(`${now}.`).update(rawBody).digest("hex");
mkdirSync("tmp", { recursive: true });
const inputPath = "tmp/houze-contract-input.json";
writeFileSync(inputPath, JSON.stringify({ secret, rawBody, signature, wrongSignature, now }));

const child = spawnSync(
  "npx",
  ["tsx", "--tsconfig", "tsconfig.json", `${process.cwd()}/scripts/identity/houze-contract-eval.ts`, `${process.cwd()}/${inputPath}`],
  {
    cwd: repo,
    env: { ...process.env, ATHLETE_HOUZE_REPO: repo },
    encoding: "utf8",
    shell: true,
  },
);
const line = (child.stdout ?? "").trim().split(/\r?\n/).filter((entry) => entry.startsWith("{")).at(-1);
const parsed = line ? JSON.parse(line) as Record<string, unknown> : { runner: "failed" };
const passed = Boolean(
  parsed.valid && parsed.forged && parsed.expired && parsed.schema && parsed.revoked && parsed.mismatch,
);
const houzeTests = spawnSync(
  "npx",
  ["vitest", "run", "src/lib/intelligence-spine/ingest-identity.test.ts", "--reporter=dot"],
  { cwd: repo, encoding: "utf8", shell: true },
);
const evidence = {
  evidenceClass: "CROSS-APP CONTRACT",
  receiverContacted: false,
  productionCalled: false,
  receiver: "Athlete Houze authenticateAppReportRequest, validateAppReport, resolveAthleteIdentity",
  signature: "HMAC-SHA256 over timestamp.body, header x-ah-signature sha256=",
  replay: "Timestamps outside 300 seconds fail AUTH_REPLAY. A second valid signature inside the window is accepted; ingest dedupes on sourceApp plus idempotencyKey.",
  pairing: "A claimed Houze athlete id does not auto-link. A revoked or disconnected mapping stays unresolved. A claimed id that disagrees with the linked athlete is a conflict.",
  consent: "Vanta sends consentScope support_team. The receiver maps that to consent.sharingScope. The wire schema has no separate revoked-consent value.",
  results: parsed,
  runnerStatus: child.status,
  houzeIdentityTestsExit: houzeTests.status,
  passed: passed && houzeTests.status === 0,
};
writeFileSync("docs/identity-migration/houze-contract.json", `${JSON.stringify(evidence, null, 2)}\n`);
console.log(JSON.stringify({ passed: evidence.passed, schemaErrors: parsed.schemaErrors ?? null }));
if (!evidence.passed) {
  console.error((child.stderr ?? "").slice(0, 1000));
  console.error((houzeTests.stderr ?? "").slice(0, 400));
  process.exit(1);
}
