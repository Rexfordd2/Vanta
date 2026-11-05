import { describe, expect, it } from "vitest";
import { GET } from "@/app/auth/callback/route";

describe("GET /auth/callback", () => {
  it("fails closed for retired Supabase auth links", async () => {
    const response = await GET(
      new Request(
        "http://localhost:3000/auth/callback?token_hash=abc&type=recovery&next=/login/reset-password"
      ) as never
    );
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/login?error=password-login-retired"
    );
  });
});
