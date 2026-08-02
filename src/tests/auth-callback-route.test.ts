import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockExchangeCodeForSession,
  mockVerifyOtp,
  mockCreateSupabaseMiddlewareClient,
} = vi.hoisted(() => ({
  mockExchangeCodeForSession: vi.fn(),
  mockVerifyOtp: vi.fn(),
  mockCreateSupabaseMiddlewareClient: vi.fn(),
}));

vi.mock("@/lib/supabase/ssr", () => ({
  createSupabaseMiddlewareClient: mockCreateSupabaseMiddlewareClient,
}));

import { GET } from "@/app/auth/callback/route";

describe("GET /auth/callback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockExchangeCodeForSession.mockResolvedValue({ error: null });
    mockVerifyOtp.mockResolvedValue({ error: null });
    mockCreateSupabaseMiddlewareClient.mockImplementation(() => ({
      auth: {
        exchangeCodeForSession: mockExchangeCodeForSession,
        verifyOtp: mockVerifyOtp,
      },
    }));
  });

  it("redirects invite callback failures to invite page with session-expired", async () => {
    mockVerifyOtp.mockResolvedValueOnce({ error: { message: "OTP expired" } });

    const req = new Request(
      "http://localhost:3000/auth/callback?token_hash=abc&type=invite&next=/invite?coach=1"
    );
    const response = await GET(req as never);

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toContain("/invite?error=session-expired");
  });

  it("redirects successful invite callbacks to invite completion", async () => {
    const req = new Request(
      "http://localhost:3000/auth/callback?token_hash=abc&type=invite&next=/invite?coach=1"
    );
    const response = await GET(req as never);

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/invite/complete?coach=1"
    );
    expect(mockVerifyOtp).toHaveBeenCalledWith({
      token_hash: "abc",
      type: "invite",
    });
  });

  it("exchanges code callbacks before redirecting", async () => {
    const req = new Request(
      "http://localhost:3000/auth/callback?code=pkce-code&next=/app"
    );
    const response = await GET(req as never);

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost:3000/app");
    expect(mockExchangeCodeForSession).toHaveBeenCalledWith("pkce-code");
  });

  it("redirects recovery callback failures to reset page with session-expired", async () => {
    mockVerifyOtp.mockResolvedValueOnce({ error: { message: "OTP expired" } });

    const req = new Request(
      "http://localhost:3000/auth/callback?token_hash=abc&type=recovery&next=/login/reset-password"
    );
    const response = await GET(req as never);

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toContain(
      "/login/reset-password?error=session-expired"
    );
    expect(response.headers.get("location")).not.toContain(
      "/login/reset-password/complete"
    );
  });

  it("redirects successful recovery callbacks to reset-password completion", async () => {
    const req = new Request(
      "http://localhost:3000/auth/callback?token_hash=abc&type=recovery&next=/login/reset-password"
    );
    const response = await GET(req as never);

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/login/reset-password/complete"
    );
    expect(mockVerifyOtp).toHaveBeenCalledWith({
      token_hash: "abc",
      type: "recovery",
    });
    // Cookie binding: session cookies must be written onto the redirect response.
    expect(mockCreateSupabaseMiddlewareClient).toHaveBeenCalledTimes(1);
    const [, boundResponse] = mockCreateSupabaseMiddlewareClient.mock.calls[0];
    expect(boundResponse).toBe(response);
    expect(response.headers.get("location")).not.toContain("access_token");
    expect(response.headers.get("location")).not.toContain("refresh_token");
  });

  it("denies invalid recovery PKCE codes without completing reset", async () => {
    mockExchangeCodeForSession.mockResolvedValueOnce({
      error: { message: "invalid request: both auth code and code verifier should be non-empty" },
    });

    const req = new Request(
      "http://localhost:3000/auth/callback?code=bad-code&next=/login/reset-password"
    );
    const response = await GET(req as never);

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toContain(
      "/login/reset-password?error=session-expired"
    );
    expect(response.headers.get("location")).not.toContain(
      "/login/reset-password/complete"
    );
  });

  it("blocks open redirects on recovery next values", async () => {
    const req = new Request(
      "http://localhost:3000/auth/callback?token_hash=abc&type=recovery&next=https://evil.example/phish"
    );
    const response = await GET(req as never);

    expect(response.status).toBe(307);
    const location = response.headers.get("location") ?? "";
    expect(location).toBe("http://localhost:3000/");
    expect(location).not.toContain("evil.example");
  });

  it("denies non-invite/non-recovery callbacks missing code and token state", async () => {
    const req = new Request("http://localhost:3000/auth/callback?next=/app");
    const response = await GET(req as never);

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toContain(
      "/login?error=auth-callback-failed"
    );
  });

  it("lets invite-flow requests missing query tokens continue to /invite/complete", async () => {
    const req = new Request(
      "http://localhost:3000/auth/callback?next=/invite?coach=1"
    );
    const response = await GET(req as never);

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/invite/complete?coach=1"
    );
  });

  it("lets recovery-flow requests missing query tokens continue to reset completion", async () => {
    const req = new Request(
      "http://localhost:3000/auth/callback?next=/login/reset-password"
    );
    const response = await GET(req as never);

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/login/reset-password/complete"
    );
  });

  it("blocks open redirects from untrusted next values", async () => {
    const req = new Request(
      "http://localhost:3000/auth/callback?token_hash=abc&type=invite&next=https://evil.example/phish"
    );
    const response = await GET(req as never);

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("http://localhost:3000/");
  });

  it("keeps Preview callbacks on the Preview host when APP_URL is beta", async () => {
    const prevEnv = process.env.VERCEL_ENV;
    const prevApp = process.env.NEXT_PUBLIC_APP_URL;
    const prevUrl = process.env.VERCEL_URL;
    process.env.VERCEL_ENV = "preview";
    process.env.NEXT_PUBLIC_APP_URL = "https://vanta-beta.vercel.app";
    process.env.VERCEL_URL = "vanta-cb-athleteledger.vercel.app";

    const { NextRequest } = await import("next/server");
    const req = new NextRequest(
      "https://vanta-cb-athleteledger.vercel.app/auth/callback?code=pkce-code&next=/app"
    );
    const response = await GET(req);

    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "https://vanta-cb-athleteledger.vercel.app/app"
    );
    expect(response.headers.get("location")).not.toContain("vanta-beta");

    if (prevEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = prevEnv;
    if (prevApp === undefined) delete process.env.NEXT_PUBLIC_APP_URL;
    else process.env.NEXT_PUBLIC_APP_URL = prevApp;
    if (prevUrl === undefined) delete process.env.VERCEL_URL;
    else process.env.VERCEL_URL = prevUrl;
  });
});
