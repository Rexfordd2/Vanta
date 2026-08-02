/**
 * Password-reset completion gate: callback cookie binding, hydrator contracts,
 * updatePasswordAction behavior, and cookie/security source checks.
 * Uses mocks only — never sends recovery email or touches live Auth.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const redirectMock = vi.hoisted(() =>
  vi.fn((pathName: string) => {
    throw new Error(`NEXT_REDIRECT:${pathName}`);
  })
);

const mockGetUser = vi.hoisted(() => vi.fn());
const mockUpdateUser = vi.hoisted(() => vi.fn());
const mockResetPasswordForEmail = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
  redirect: redirectMock,
}));

vi.mock("@/lib/server/durable-rate-limit", () => ({
  checkDurableRateLimit: vi.fn(async () => ({ allowed: true })),
  DURABLE_AUTH_LIMITS: {
    passwordReset: { name: "password-reset", windowMs: 60_000, maxRequests: 5 },
    inviteAccept: { name: "invite-accept", windowMs: 60_000, maxRequests: 20 },
  },
}));

vi.mock("@/lib/server/rate-limit", () => ({
  checkRateLimit: vi.fn(() => ({ allowed: true })),
  RATE_LIMITS: { auth: { name: "auth", windowMs: 60_000, maxRequests: 20 } },
}));

vi.mock("@/lib/supabase/ssr", () => ({
  createSupabaseServerComponentClient: vi.fn(async () => ({
    auth: {
      getUser: mockGetUser,
      updateUser: mockUpdateUser,
      resetPasswordForEmail: mockResetPasswordForEmail,
    },
  })),
}));

vi.mock("@/lib/server/canonical-app-origin", () => ({
  resolveAuthEmailOrigin: () => "https://preview.example.test",
  buildCanonicalAbsoluteUrl: (destination: string) => destination,
  shouldUseCanonicalAbsoluteRedirects: () => false,
}));

function expectRedirect(promise: Promise<void>, expected: string): Promise<void> {
  return expect(promise).rejects.toThrow(`NEXT_REDIRECT:${expected}`);
}

function makePasswordForm(overrides?: Record<string, string>): FormData {
  const formData = new FormData();
  formData.set("password", "new-password-123");
  formData.set("confirmPassword", "new-password-123");
  Object.entries(overrides ?? {}).forEach(([key, value]) =>
    formData.set(key, value)
  );
  return formData;
}

describe("updatePasswordAction (reset completion)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({
      data: {
        user: {
          id: "user-recovery-1",
          app_metadata: { role: "athlete" },
          user_metadata: {},
        },
      },
      error: null,
    });
    mockUpdateUser.mockResolvedValue({ error: null });
  });

  it("permits one password update when a recovery session user exists", async () => {
    const { updatePasswordAction } = await import("@/app/(auth)/actions");
    await expectRedirect(updatePasswordAction(makePasswordForm()), "/app");
    expect(mockUpdateUser).toHaveBeenCalledTimes(1);
    expect(mockUpdateUser).toHaveBeenCalledWith({
      password: "new-password-123",
    });
    expect(mockUpdateUser.mock.calls[0][0]).not.toHaveProperty("email");
    expect(mockUpdateUser.mock.calls[0][0]).not.toHaveProperty("app_metadata");
    expect(mockUpdateUser.mock.calls[0][0]).not.toHaveProperty("user_metadata");
  });

  it("maps password policy failure safely", async () => {
    const { updatePasswordAction } = await import("@/app/(auth)/actions");
    await expectRedirect(
      updatePasswordAction(makePasswordForm({ password: "short", confirmPassword: "short" })),
      "/login/reset-password?error=password-too-short"
    );
    expect(mockUpdateUser).not.toHaveBeenCalled();
  });

  it("maps provider update failure safely", async () => {
    mockUpdateUser.mockResolvedValueOnce({
      error: { message: "Weak password" },
    });
    const { updatePasswordAction } = await import("@/app/(auth)/actions");
    await expectRedirect(
      updatePasswordAction(makePasswordForm()),
      "/login/reset-password?error=update-failed"
    );
  });

  it("denies password update without a valid session (anonymous / forged state)", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null }, error: null });
    const { updatePasswordAction } = await import("@/app/(auth)/actions");
    await expectRedirect(
      updatePasswordAction(makePasswordForm()),
      "/login/reset-password?error=session-expired"
    );
    expect(mockUpdateUser).not.toHaveBeenCalled();
  });

  it("redirects coach home after successful password update", async () => {
    mockGetUser.mockResolvedValueOnce({
      data: {
        user: {
          id: "coach-1",
          app_metadata: { role: "coach" },
          user_metadata: {},
        },
      },
      error: null,
    });
    const { updatePasswordAction } = await import("@/app/(auth)/actions");
    await expectRedirect(updatePasswordAction(makePasswordForm()), "/coach");
  });

  it("does not send email during password completion", async () => {
    const { updatePasswordAction } = await import("@/app/(auth)/actions");
    await expectRedirect(updatePasswordAction(makePasswordForm()), "/app");
    expect(mockResetPasswordForEmail).not.toHaveBeenCalled();
  });
});

describe("password-reset completion source contracts", () => {
  const root = process.cwd();

  it("binds auth callback cookies to the redirect response via middleware client", () => {
    const source = readFileSync(
      path.join(root, "src/app/auth/callback/route.ts"),
      "utf8"
    );
    expect(source).toContain("createSupabaseMiddlewareClient");
    expect(source).not.toContain("createSupabaseServerComponentClient");
    expect(source).toContain("successResponse");
    expect(source).toMatch(
      /createSupabaseMiddlewareClient\(\s*request,\s*successResponse\s*\)/
    );
    expect(source).toContain("/login/reset-password/complete");
  });

  it("scopes middleware auth-route exception to /login/reset-password only", () => {
    const source = readFileSync(path.join(root, "src/middleware.ts"), "utf8");
    expect(source).toContain(
      'const isPasswordResetRoute = pathname.startsWith("/login/reset-password")'
    );
    expect(source).toContain(
      "(pathname.startsWith(\"/login\") && !isPasswordResetRoute)"
    );
    expect(source).not.toMatch(
      /isAuthRoute[\s\S]{0,200}pathname\.startsWith\("\/app"\)/
    );
  });

  it("completion hydrator clears hash tokens from the final browser URL", () => {
    const source = readFileSync(
      path.join(root, "src/app/(auth)/login/reset-password/complete/page.tsx"),
      "utf8"
    );
    expect(source).toContain("window.location.replace");
    expect(source).toContain('buildResetPasswordPath');
    expect(source).toContain("access_token");
    expect(source).toContain("refresh_token");
    expect(source).toContain("setSession");
    expect(source).toContain("getSession");
    // Final navigation must be path+search only (no hash re-attachment).
    expect(source).toContain("`${url.pathname}${url.search}`");
    expect(source).not.toMatch(/location\.replace\([^)]*hash/);
    expect(source).not.toMatch(/resetPasswordForEmail/);
    expect(source).not.toMatch(/profiles|team_athletes|invitations/);
  });

  it("denies completion without session and does not mutate roster/profile/team", () => {
    const complete = readFileSync(
      path.join(root, "src/app/(auth)/login/reset-password/complete/page.tsx"),
      "utf8"
    );
    const actions = readFileSync(
      path.join(root, "src/app/(auth)/actions.ts"),
      "utf8"
    );
    expect(complete).toContain('redirectToReset("session-expired")');
    const updateBlock = actions.slice(
      actions.indexOf("export async function updatePasswordAction"),
      actions.indexOf("function roleHome")
    );
    expect(updateBlock).toContain("updateUser({ password })");
    expect(updateBlock).not.toMatch(/from\(["']profiles["']\)/);
    expect(updateBlock).not.toMatch(/team_athletes|invitations/);
    expect(updateBlock).not.toMatch(/resetPasswordForEmail/);
  });

  it("SSR cookie adapter passes through Secure/HttpOnly options without embedding secrets", () => {
    const source = readFileSync(
      path.join(root, "src/lib/supabase/ssr.ts"),
      "utf8"
    );
    expect(source).toContain("response.cookies.set(name, value, options)");
    expect(source).toContain("cookieStore.set(name, value, options)");
    expect(source).not.toMatch(/password|service_role|smtp_pass|eyJ[A-Za-z0-9_-]{10,}\./i);
    // Narrow lifetime is owned by @supabase/ssr defaults; app must not widen path to //.
    expect(source).not.toMatch(/path:\s*["']\/\/["']/);
  });

  it("forgot-password redirect targets callback next=/login/reset-password (no external host)", () => {
    const actions = readFileSync(
      path.join(root, "src/app/(auth)/actions.ts"),
      "utf8"
    );
    expect(actions).toContain(
      "redirectTo: `${appOrigin}/auth/callback?next=/login/reset-password`"
    );
    expect(actions).not.toMatch(
      /resetPasswordForEmail\([\s\S]*redirectTo:\s*["']https?:\/\/(?!\$\{)/
    );
  });
});
