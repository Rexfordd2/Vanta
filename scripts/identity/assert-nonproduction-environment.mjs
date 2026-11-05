/**
 * Fail before a Clerk nonproduction integration command starts.
 *
 * Usage:
 *   node scripts/identity/assert-nonproduction-environment.mjs
 *   node scripts/identity/assert-nonproduction-environment.mjs --env-file .env.preview.secure
 *   node scripts/identity/assert-nonproduction-environment.mjs --athlete-fixture fixtures.json
 *
 * Prints variable names and violation codes only. Never prints values.
 */
import fs from "node:fs";
import path from "node:path";
import { collectNonproductionEnvironmentViolations } from "../../src/lib/identity/nonproduction-environment-guard.mjs";

const args = process.argv.slice(2);
const env = { ...process.env };
const athleteRecords = [];
let containsProductionAthleteRecords = false;

for (let index = 0; index < args.length; index += 1) {
  const arg = args[index];
  if (arg === "--env-file") {
    const file = args[++index];
    if (!file) {
      console.error("Missing path after --env-file.");
      process.exit(2);
    }
    Object.assign(env, readEnvFile(file));
    continue;
  }
  if (arg === "--athlete-fixture") {
    const file = args[++index];
    if (!file) {
      console.error("Missing path after --athlete-fixture.");
      process.exit(2);
    }
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    if (Array.isArray(parsed)) athleteRecords.push(...parsed);
    else if (Array.isArray(parsed.records)) athleteRecords.push(...parsed.records);
    else if (parsed.containsProductionAthleteRecords === true) {
      containsProductionAthleteRecords = true;
    } else {
      console.error("Athlete fixture must be an array, { records }, or an explicit production flag.");
      process.exit(2);
    }
    continue;
  }
  console.error(`Unknown argument: ${arg}`);
  process.exit(2);
}

const violations = collectNonproductionEnvironmentViolations(env, {
  athleteRecords,
  containsProductionAthleteRecords,
});

if (violations.length === 0) {
  console.log("nonproduction environment guard: accepted");
  process.exit(0);
}

console.error("nonproduction environment guard: rejected");
for (const violation of violations) {
  console.error(`${violation.code} ${violation.key}`);
}
process.exit(1);

function readEnvFile(file) {
  const envFromFile = {};
  const text = fs.readFileSync(path.resolve(file), "utf8");
  for (const line of text.split(/\r?\n/)) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const index = line.indexOf("=");
    const key = line.slice(0, index).trim();
    let value = line.slice(index + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    envFromFile[key] = value;
  }
  return envFromFile;
}
