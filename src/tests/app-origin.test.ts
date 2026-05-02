import { describe, expect, it } from "vitest";
import { validateAppOrigin } from "@/lib/config/app-origin";

describe("validateAppOrigin", () => {
  it("accepts a valid app origin", () => {
    const result = validateAppOrigin("https://vanta-beta.vercel.app");
    expect(result).toEqual({
      ok: true,
      origin: "https://vanta-beta.vercel.app",
    });
  });

  it("normalizes a trailing slash", () => {
    const result = validateAppOrigin("https://vanta-beta.vercel.app/");
    expect(result).toEqual({
      ok: true,
      origin: "https://vanta-beta.vercel.app",
    });
  });

  it("rejects Site URL label-prefixed values", () => {
    const result = validateAppOrigin("Site URL: https://vanta-beta.vercel.app");
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain("must be a bare URL");
    }
  });
});
