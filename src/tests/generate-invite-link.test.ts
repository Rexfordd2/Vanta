import { describe, expect, it } from "vitest";
import path from "node:path";
import { spawnSync } from "node:child_process";

describe("scripts/generate-invite-link.mjs", () => {
  it("refuses malformed NEXT_PUBLIC_APP_URL", () => {
    const scriptPath = path.join(process.cwd(), "scripts", "generate-invite-link.mjs");
    const result = spawnSync(
      process.execPath,
      [
        scriptPath,
        "--email",
        "athlete+malformed@example.com",
        "--coach-id",
        "00000000-0000-4000-8000-000000000000",
        "--safe",
      ],
      {
        env: {
          ...process.env,
          NEXT_PUBLIC_SUPABASE_URL: "https://example.supabase.co",
          SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
          NEXT_PUBLIC_APP_URL: "Site URL: https://vanta-beta.vercel.app",
        },
        encoding: "utf8",
      }
    );

    expect(result.status).toBe(1);
    expect(result.stderr).toContain("NEXT_PUBLIC_APP_URL");
    expect(result.stderr).toContain("must be a bare URL");
  });
});
