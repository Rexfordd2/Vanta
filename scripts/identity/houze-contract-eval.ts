import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const root = process.env.ATHLETE_HOUZE_REPO;
if (!root) throw new Error("ATHLETE_HOUZE_REPO is required.");
const input = JSON.parse(readFileSync(process.argv[2] ?? "", "utf8")) as {
  secret: string;
  rawBody: string;
  signature: string;
  wrongSignature: string;
  now: number;
};

async function main() {
const auth = await import(pathToFileURL(`${root}/src/lib/intelligence-spine/auth.ts`).href);
const contract = await import(pathToFileURL(`${root}/src/lib/intelligence-spine/contract.ts`).href);
const identity = await import(pathToFileURL(`${root}/src/lib/intelligence-spine/identity.ts`).href);

process.env.APP_REPORT_HMAC_SECRET = input.secret;

function authResult(signature: string, nowMs: number, sourceHeader: string) {
  return auth.authenticateAppReportRequest({
    authorizationHeader: null,
    signatureHeader: `sha256=${signature}`,
    timestampHeader: String(input.now),
    sourceHeader,
    rawBody: input.rawBody,
    nowMs,
  });
}

const valid = authResult(input.signature, input.now * 1000, "vanta");
const forged = authResult(input.wrongSignature, input.now * 1000, "vanta");
const expired = authResult(input.signature, (input.now + 301) * 1000, "vanta");
const replayInsideWindow = authResult(input.signature, (input.now + 10) * 1000, "vanta");
const wrongScope = authResult(input.signature, input.now * 1000, "not-a-source");
const schema = contract.validateAppReport(JSON.parse(input.rawBody));

function mappingDb(row: Record<string, unknown> | null) {
  return {
    select() {
      return {
        from() {
          return {
            where() {
              return { limit: async () => (row ? [row] : []) };
            },
          };
        },
      };
    },
    update() {
      return { set: () => ({ where: async () => [] }) };
    },
  };
}

const revoked = await identity.resolveAthleteIdentity(mappingDb({
  status: "revoked",
  athleteId: "00000000-0000-4000-8000-000000000001",
  id: "map",
}), {
  sourceApp: "vanta",
  externalAthleteId: "houze-synthetic-athlete",
  claimedAthleteId: null,
});
const mismatch = await identity.resolveAthleteIdentity(mappingDb({
  status: "linked",
  athleteId: "00000000-0000-4000-8000-000000000001",
  id: "map",
}), {
  sourceApp: "vanta",
  externalAthleteId: "houze-synthetic-athlete",
  claimedAthleteId: "00000000-0000-4000-8000-000000000099",
});

console.log(JSON.stringify({
  valid: valid.ok === true && valid.mode === "hmac",
  forged: forged.ok === false && forged.errorCode === "AUTH_INVALID",
  expired: expired.ok === false && expired.errorCode === "AUTH_REPLAY",
  replayInsideWindow: replayInsideWindow.ok === true,
  wrongScope: wrongScope.ok === false,
  schema: schema.ok === true,
  schemaErrors: schema.ok ? [] : schema.errors?.slice(0, 6),
  revoked: revoked.status === "unresolved" && revoked.reason === "disconnected",
  mismatch: mismatch.status === "conflict",
}));
}

main();
