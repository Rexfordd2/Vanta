import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { VANTA_AUTH_SIGNUP_POLICY } from "@/lib/auth/signup-policy";

const redirectMock = vi.hoisted(() =>
  vi.fn((pathName: string) => {
    throw new Error(`NEXT_REDIRECT:${pathName}`);
  })
);

const mockSignInWithPassword = vi.hoisted(() => vi.fn());
const mockSignOut = vi.hoisted(() => vi.fn());
const mockResetPasswordForEmail = vi.hoisted(() => vi.fn());
const mockCheckDurableRateLimit = vi.hoisted(() =>
  vi.fn(async (): Promise<{ allowed: true } | { allowed: false; retryAfterSec: number }> => ({
    allowed: true,
  }))
);

vi.mock("next/navigation", () => ({
  redirect: redirectMock,
}));

vi.mock("@/lib/server/durable-rate-limit", () => ({
  checkDurableRateLimit: mockCheckDurableRateLimit,
  DURABLE_AUTH_LIMITS: {
    signupAttempt: { name: "signup-attempt", windowMs: 60_000, maxRequests: 10 },
    passwordReset: { name: "password-reset", windowMs: 60_000, maxRequests: 5 },
  },
}));

vi.mock("@/lib/server/rate-limit", () => ({
  checkRateLimit: vi.fn(() => ({ allowed: true })),
  RATE_LIMITS: { auth: { name: "auth", windowMs: 60_000, maxRequests: 20 } },
}));

vi.mock("@/lib/supabase/ssr", () => ({
  createSupabaseServerComponentClient: vi.fn(async () => ({
    auth: {
      signInWithPassword: mockSignInWithPassword,
      signOut: mockSignOut,
      resetPasswordForEmail: mockResetPasswordForEmail,
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: { id: "user-1" }, error: null }),
        }),
      }),
    }),
  })),
}));

vi.mock("@/lib/server/canonical-app-origin", () => ({
  resolveAuthEmailOrigin: () => "https://vanta-beta.vercel.app",
  buildCanonicalAbsoluteUrl: (destination: string) => destination,
  shouldUseCanonicalAbsoluteRedirects: () => false,
}));

function expectRedirect(promise: Promise<void>, expected: string): Promise<void> {
  return expect(promise).rejects.toThrow(`NEXT_REDIRECT:${expected}`);
}

describe("VANTA_AUTH_SIGNUP_POLICY (provider lock contract)", () => {
  it("requires provider-level disable_signup and invite-only enrollment", () => {
    expect(VANTA_AUTH_SIGNUP_POLICY.disableSignup).toBe(true);
    expect(VANTA_AUTH_SIGNUP_POLICY.publicSelfServiceSignup).toBe("invite-required");
    expect(VANTA_AUTH_SIGNUP_POLICY.externalEmailEnabled).toBe(true);
    expect(VANTA_AUTH_SIGNUP_POLICY.confirmationRequired).toBe(true);
    expect(VANTA_AUTH_SIGNUP_POLICY.secureEmailChange).toBe(true);
    expect(VANTA_AUTH_SIGNUP_POLICY.smtpEnabled).toBe(true);
    expect(VANTA_AUTH_SIGNUP_POLICY.smtpHost).toBe("smtp.resend.com");
    expect(VANTA_AUTH_SIGNUP_POLICY.smtpPort).toBe("465");
    expect(VANTA_AUTH_SIGNUP_POLICY.smtpAdminEmail).toBe(
      "no-reply@mail.vanta.athletehouze.com"
    );
    expect(VANTA_AUTH_SIGNUP_POLICY.emailSentRateLimitPerHour).toBe(30);
    expect(VANTA_AUTH_SIGNUP_POLICY.externalProvidersMustBeDisabled).toBe(true);
  });

  it("does not embed secrets in the policy module", () => {
    const source = readFileSync(
      path.join(process.cwd(), "src/lib/auth/signup-policy.ts"),
      "utf8"
    );
    expect(source).not.toMatch(/eyJ[A-Za-z0-9_-]{10,}\./);
    expect(source).not.toMatch(/smtp_pass|service_role|resend_[a-z0-9]+/i);
  });
});

describe("public signup surface remains closed", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCheckDurableRateLimit.mockResolvedValue({ allowed: true });
  });

  it("signup page source is invite-required (no public role chooser)", () => {
    const source = readFileSync(
      path.join(process.cwd(), "src/app/(auth)/signup/page.tsx"),
      "utf8"
    );
    expect(source).toMatch(/Invitation required/i);
    expect(source).toMatch(/invite-only/i);
    expect(source).not.toMatch(/type="password"/);
    expect(source).not.toMatch(/<select[^>]*name="role"/);
    expect(source).toMatch(/signupAction/);
  });

  it("denies unknown athlete and coach self-service creation", async () => {
    const { signupAction } = await import("@/app/(auth)/actions");
    const athlete = new FormData();
    athlete.set("email", "unknown.athlete@example.invalid");
    athlete.set("password", "Password!12345");
    athlete.set("role", "athlete");
    await expectRedirect(signupAction(athlete), "/signup?error=invite-required");

    const coach = new FormData();
    coach.set("email", "unknown.coach@example.invalid");
    coach.set("password", "Password!12345");
    coach.set("role", "coach");
    await expectRedirect(signupAction(coach), "/signup?error=invite-required");
  }, 15_000);

  it("application source does not call browser Supabase signUp", () => {
    const actions = readFileSync(
      path.join(process.cwd(), "src/app/(auth)/actions.ts"),
      "utf8"
    );
    expect(actions).not.toMatch(/\.signUp\s*\(/);
    expect(actions).toMatch(/public signup denied \(invite-only enrollment\)/);
  });
});

describe("existing-user auth paths (mocked, no email sent)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockCheckDurableRateLimit.mockResolvedValue({ allowed: true });
    mockResetPasswordForEmail.mockResolvedValue({ data: {}, error: null });
    mockSignOut.mockResolvedValue({ error: null });
  });

  it("login succeeds for valid credentials and denies invalid ones", async () => {
    const { loginAction } = await import("@/app/(auth)/actions");

    mockSignInWithPassword.mockResolvedValueOnce({
      data: {
        user: {
          id: "user-1",
          app_metadata: { role: "athlete", enrollment_complete: true },
          user_metadata: {},
        },
      },
      error: null,
    });
    const ok = new FormData();
    ok.set("email", "existing.athlete@example.invalid");
    ok.set("password", "CorrectHorseBattery");
    await expectRedirect(loginAction(ok), "/app");

    mockSignInWithPassword.mockResolvedValueOnce({
      data: { user: null },
      error: { message: "Invalid login credentials" },
    });
    const bad = new FormData();
    bad.set("email", "existing.athlete@example.invalid");
    bad.set("password", "wrong-password");
    await expectRedirect(loginAction(bad), "/login?error=invalid-credentials");
  });

  it("returns to a safe challenge path after login and keeps it on failure", async () => {
    const { loginAction } = await import("@/app/(auth)/actions");

    mockSignInWithPassword.mockResolvedValueOnce({
      data: {
        user: {
          id: "user-1",
          app_metadata: { role: "athlete", enrollment_complete: true },
          user_metadata: {},
        },
      },
      error: null,
    });
    const ok = new FormData();
    ok.set("email", "existing.athlete@example.invalid");
    ok.set("password", "CorrectHorseBattery");
    ok.set("next", "/challenge/opaque-token");
    await expectRedirect(loginAction(ok), "/challenge/opaque-token");

    mockSignInWithPassword.mockResolvedValueOnce({
      data: { user: null },
      error: { message: "Invalid login credentials" },
    });
    const bad = new FormData();
    bad.set("email", "existing.athlete@example.invalid");
    bad.set("password", "wrong-password");
    bad.set("next", "/challenge/opaque-token");
    await expectRedirect(
      loginAction(bad),
      "/login?error=invalid-credentials&next=%2Fchallenge%2Fopaque-token"
    );
  });

  it("logout clears the session", async () => {
    const { logoutAction } = await import("@/app/(auth)/actions");
    await expectRedirect(logoutAction(), "/");
    expect(mockSignOut).toHaveBeenCalledOnce();
  });

  it("forgot-password remains available and anti-enumerating", async () => {
    const { requestPasswordResetAction } = await import("@/app/(auth)/actions");
    const form = new FormData();
    form.set("email", "maybe.exists@example.invalid");
    await expectRedirect(requestPasswordResetAction(form), "/login?message=check-email");
    expect(mockResetPasswordForEmail).toHaveBeenCalledOnce();
    expect(mockResetPasswordForEmail.mock.calls[0]?.[0]).toBe(
      "maybe.exists@example.invalid"
    );

    // Provider error must not change the generic landing (anti-enumeration).
    mockResetPasswordForEmail.mockResolvedValueOnce({
      data: {},
      error: { message: "User not found" },
    });
    const missing = new FormData();
    missing.set("email", "definitely.missing@example.invalid");
    await expectRedirect(
      requestPasswordResetAction(missing),
      "/login?message=check-email"
    );
  });

  it("does not send email from these unit tests (reset mocked only)", () => {
    expect(mockResetPasswordForEmail).not.toHaveBeenCalled();
  });
});
