import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isReadinessAuthorised } from "@/lib/server/readiness";

describe("isReadinessAuthorised", () => {
  const originalSecret = process.env.INTERNAL_READINESS_SECRET;

  beforeEach(() => {
    delete process.env.INTERNAL_READINESS_SECRET;
  });

  afterEach(() => {
    if (originalSecret === undefined) {
      delete process.env.INTERNAL_READINESS_SECRET;
    } else {
      process.env.INTERNAL_READINESS_SECRET = originalSecret;
    }
  });

  it("allows requests when INTERNAL_READINESS_SECRET is unset", () => {
    expect(isReadinessAuthorised(null)).toBe(true);
    expect(isReadinessAuthorised(undefined)).toBe(true);
    expect(isReadinessAuthorised("anything")).toBe(true);
  });

  it("requires an exact token match when INTERNAL_READINESS_SECRET is set", () => {
    process.env.INTERNAL_READINESS_SECRET = "readiness-secret";

    expect(isReadinessAuthorised(null)).toBe(false);
    expect(isReadinessAuthorised("wrong-secret")).toBe(false);
    expect(isReadinessAuthorised("readiness-secret")).toBe(true);
  });

  it("trims both env secret and bearer token", () => {
    process.env.INTERNAL_READINESS_SECRET = "  readiness-secret  ";

    expect(isReadinessAuthorised("readiness-secret")).toBe(true);
    expect(isReadinessAuthorised("  readiness-secret   ")).toBe(true);
    expect(isReadinessAuthorised("readiness-secret-nope")).toBe(false);
  });
});
