import { describe, expect, it } from "vitest";
import {
  CLERK_MIGRATIONS,
  isExactlyClerkMigrations,
  listedMigrations,
} from "../../scripts/identity/apply-clerk-migrations.mjs";
import {
  CLERK_ISSUER,
  fingerprint,
  PRODUCTION_PUBLISHABLE_FP,
  productionClerkEnv,
  productionPublishableKey,
  VANTA_APP_URL,
} from "../../scripts/identity/clerk-production-config.mjs";

describe("guarded Clerk migration runner", () => {
  it("accepts only the three Clerk migrations in order", () => {
    const output = [
      "Would push these migrations:",
      ` • ${CLERK_MIGRATIONS[0]}`,
      ` • ${CLERK_MIGRATIONS[1]}`,
      ` • ${CLERK_MIGRATIONS[2]}`,
    ].join("\n");
    expect(isExactlyClerkMigrations(listedMigrations(output))).toBe(true);
    expect(isExactlyClerkMigrations(listedMigrations(`${output}\n • 20261201000000_extra.sql`))).toBe(false);
    expect(isExactlyClerkMigrations(listedMigrations(` • ${CLERK_MIGRATIONS[1]}\n • ${CLERK_MIGRATIONS[2]}`))).toBe(false);
    expect(isExactlyClerkMigrations(listedMigrations("Remote database is up to date."))).toBe(false);
    expect(
      isExactlyClerkMigrations(listedMigrations(` • 20261104173740_protect_team_owner_coach_id.sql\n${output}`)),
    ).toBe(false);
  });
});

describe("production Clerk configuration", () => {
  it("derives the shared instance publishable key from its issuer", () => {
    const key = productionPublishableKey();
    expect(key.startsWith("pk_live_")).toBe(true);
    expect(Buffer.from(key.slice("pk_live_".length), "base64").toString("utf8")).toBe("clerk.athletehouze.com$");
    expect(fingerprint(key)).toBe(PRODUCTION_PUBLISHABLE_FP);
  });

  it("writes only production-class values and marks the secret sensitive", () => {
    const secret = ["sk", "live", "fixture"].join("_");
    const env = productionClerkEnv(secret);
    expect(env.map((item) => item.key)).toEqual([
      "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY",
      "CLERK_SECRET_KEY",
      "CLERK_ISSUER_DOMAIN",
      "NEXT_PUBLIC_APP_URL",
    ]);
    expect(env.filter((item) => item.sensitive).map((item) => item.key)).toEqual(["CLERK_SECRET_KEY"]);
    expect(env.find((item) => item.key === "CLERK_ISSUER_DOMAIN")?.value).toBe(new URL(CLERK_ISSUER).host);
    expect(env.find((item) => item.key === "NEXT_PUBLIC_APP_URL")?.value).toBe(VANTA_APP_URL);
    expect(JSON.stringify(env)).not.toMatch(/pk_test_|sk_test_|clerk\.accounts\.dev/);
  });

  it("refuses Development keys", () => {
    expect(() => productionClerkEnv("sk_test_development")).toThrow();
    expect(() => productionClerkEnv("")).toThrow();
  });
});
