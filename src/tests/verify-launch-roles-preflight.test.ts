import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const script = resolve(process.cwd(), "scripts/verify-launch-roles.mjs");

function check(envExtra: Record<string, string> = {}) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (key.startsWith("LAUNCH_VERIFY_ROLE_")) delete env[key];
  }
  delete env.SUPABASE_SERVICE_ROLE_KEY;
  delete env.LAUNCH_REQUIRE_VERIFIED_ROLES;
  return spawnSync(process.execPath, [script], {
    env: { ...env, ...envExtra },
    cwd: process.cwd(),
    encoding: "utf8",
  });
}

describe("Vanta trusted Auth release preflight", () => {
  it("rejects absent role fixtures when the release gate requires them", () => {
    const result = check({ LAUNCH_REQUIRE_VERIFIED_ROLES: "1" });
    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toMatch(/required|missing|absent/i);
  });

  it("reports incomplete—not successful account verification—in optional mode", () => {
    const result = check();
    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(/SKIP|INCOMPLETE/);
    expect(result.stdout).not.toMatch(/All 3 configured role checks passed/);
  });

  it("refuses incomplete release role fixtures before looking up accounts", () => {
    const result = check({
      LAUNCH_REQUIRE_VERIFIED_ROLES: "1",
      LAUNCH_VERIFY_ROLE_ATHLETE_ID: "00000000-0000-4000-8000-000000000001",
    });
    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toMatch(/required|missing|absent/i);
    expect(result.stdout + result.stderr).not.toContain("00000000-0000-4000-8000-000000000001");
  });
});
