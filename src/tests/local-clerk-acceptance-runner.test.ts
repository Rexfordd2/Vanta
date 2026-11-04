import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("local Clerk acceptance runner", () => {
  const source = readFileSync("scripts/identity/run-local-clerk-acceptance.mjs", "utf8");

  it("does not hardcode another application's credential file", () => {
    expect(source).not.toMatch(/Desktop[\\/]+Athlete Houze/);
    expect(source).not.toMatch(/[A-Za-z]:[\\/]+Users[\\/]/);
    expect(source).not.toMatch(/sk_(test|live)_[A-Za-z0-9]{8,}/);
  });

  it("requires a Development test key from the environment", () => {
    expect(source).toContain("VANTA_CLERK_DEVELOPMENT_ENV_FILE");
    expect(source).toContain('startsWith("sk_test_")');
  });
});
