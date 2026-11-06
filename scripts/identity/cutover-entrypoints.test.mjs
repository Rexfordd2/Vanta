import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const cases = [
  ["clean-slate-reset.mjs", ["--target", "invalid"], "STOP unknown target"],
  ["apply-clerk-migrations.mjs", ["--target", "invalid", "--mode", "dry-run"], "STOP target must be local or production"],
  ["clerk-production-config.mjs", ["--mode", "invalid"], "STOP mode must be check-key, claims, store-vercel, or register-issuer"],
  ["data-api-freeze.mjs", ["--target", "production", "--action", "freeze"], "STOP PostgREST-only freeze is retired"],
  ["legacy-write-freeze.mjs", ["--target", "preview", "--action", "freeze"], "STOP acceptance preview is not a freeze target"],
];

for (const [script, args, expected] of cases) {
  test(`${script} runs its validation when invoked directly`, () => {
    const path = fileURLToPath(new URL(script, import.meta.url));
    const result = spawnSync(process.execPath, [path, ...args], {
      encoding: "utf8",
      timeout: 10000,
      env: { ...process.env, SUPABASE_ACCESS_TOKEN: "", VANTA_CLERK_SECRET_KEY: "", VANTA_CUTOVER_APPROVAL: "" },
    });
    assert.equal(result.error, undefined);
    assert.equal(result.status, 2);
    assert.ok(result.stdout.includes(expected), result.stdout);
  });

  test(`${script} is safe to import without executing its CLI`, () => {
    const url = new URL(script, import.meta.url).href;
    const result = spawnSync(process.execPath, ["--input-type=module", "-e", `await import(${JSON.stringify(url)}); console.log('IMPORT_OK')`], {
      encoding: "utf8", timeout: 10000,
      env: { ...process.env, SUPABASE_ACCESS_TOKEN: "", VANTA_CLERK_SECRET_KEY: "", VANTA_CUTOVER_APPROVAL: "" },
    });
    assert.equal(result.error, undefined);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), "IMPORT_OK");
  });
}
