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

  it("refuses to set a Supabase Auth password", async () => {
    const { updatePasswordAction } = await import("@/app/(auth)/actions");
    await expectRedirect(
      updatePasswordAction(makePasswordForm()),
      "/login?error=password-login-retired"
    );
    expect(mockUpdateUser).not.toHaveBeenCalled();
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
    expect(updateBlock).toContain("password-login-retired");
    expect(updateBlock).not.toContain("updateUser");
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

  it("password reset does not call Supabase or build an email redirect", () => {
    const actions = readFileSync(
      path.join(root, "src/app/(auth)/actions.ts"),
      "utf8"
    );
    expect(actions).toContain('redirect("/login?error=password-login-retired")');
    expect(actions).not.toContain("resetPasswordForEmail");
    expect(actions).not.toContain("redirectTo:");
  });
});
