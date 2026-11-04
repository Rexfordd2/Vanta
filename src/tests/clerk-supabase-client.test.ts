import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { assertPublishableSupabaseKey } from "@/lib/identity/clerk-supabase-client";

describe("Clerk Supabase client", () => {
  it("refuses a service-role key and accepts a publishable key", () => {
    expect(() => assertPublishableSupabaseKey(jwt({ role: "service_role" }))).toThrow(
      /Service-role key refused/
    );
    expect(() => assertPublishableSupabaseKey("sb_secret_example")).toThrow(
      /Service-role key refused/
    );
    expect(() => assertPublishableSupabaseKey(jwt({ role: "anon" }))).not.toThrow();
    expect(() => assertPublishableSupabaseKey("sb_publishable_example")).not.toThrow();
  });

  it("uses the native accessToken callback and does not read the service-role variable", () => {
    const source = fs.readFileSync(
      path.join(process.cwd(), "src/lib/identity/clerk-supabase-client.ts"),
      "utf8"
    );
    expect(source).toContain("accessToken:");
    expect(source).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
    expect(source).not.toContain("SUPABASE_JWT_SECRET");
    expect(source).not.toContain("@clerk/");
  });
});

describe("hosted provider proof", () => {
  it("records BLOCKED without calling a mock server or signing a token", () => {
    const source = fs.readFileSync(
      path.join(process.cwd(), "scripts/identity/run-live-provider-proof.mjs"),
      "utf8"
    );
    expect(source).not.toContain("createSign");
    expect(source).not.toContain("proof.clerk.accounts.dev");
    expect(source).toContain("api.clerk.com");

    const evidence = path.join(process.cwd(), "tmp-live-provider-evidence.json");
    const result = spawnSync(
      process.execPath,
      ["scripts/identity/run-live-provider-proof.mjs", "--evidence", evidence],
      {
        cwd: process.cwd(),
        encoding: "utf8",
        env: {
          PATH: process.env.PATH,
          SystemRoot: process.env.SystemRoot,
          NODE_ENV: "test",
        },
      }
    );

    expect(result.status).toBe(2);
    const body = JSON.parse(fs.readFileSync(evidence, "utf8"));
    expect(body.status).toBe("BLOCKED");
    expect(body.simulatedTokensUsed).toBe(false);
    expect(body.localPrototypeAccepted).toBe(false);
    expect(body.checks.every((check: { result: string }) => check.result === "BLOCKED")).toBe(true);
    expect(JSON.stringify(body)).not.toContain("eyJ");
    fs.rmSync(evidence, { force: true });
  }, 20_000);
});

function jwt(payload: Record<string, string>): string {
  return `header.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.signature`;
}
