import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockExchangeCodeForSession, mockVerifyOtp } = vi.hoisted(() => ({
  mockExchangeCodeForSession: vi.fn(),
  mockVerifyOtp: vi.fn(),
}));

vi.mock("@/lib/supabase/ssr", () => ({
  createSupabaseServerComponentClient: vi.fn(async () => ({
    auth: {
      exchangeCodeForSession: mockExchangeCodeForSession,
      verifyOtp: mockVerifyOtp,
    },
  })),
}));

import { GET } from "@/app/auth/callback/route";

describe("GET /auth/callback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockExchangeCodeForSession.mockResolvedValue({ error: null });
    mockVerifyOtp.mockResolvedValue({ error: null });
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
