import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockSignUp,
  mockAdminUpdateUserById,
  mockAdminDeleteUser,
  mockProfilesUpsert,
  mockAthleteProfilesUpsert,
  mockCoachProfilesUpsert,
  mockEnsureDefaultCoachTeam,
} = vi.hoisted(() => ({
  mockSignUp: vi.fn(),
  mockAdminUpdateUserById: vi.fn(),
  mockAdminDeleteUser: vi.fn(),
  mockProfilesUpsert: vi.fn(),
  mockAthleteProfilesUpsert: vi.fn(),
  mockCoachProfilesUpsert: vi.fn(),
  mockEnsureDefaultCoachTeam: vi.fn(),
}));

const redirectMock = vi.hoisted(() =>
  vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT:${path}`);
  })
);

vi.mock("next/navigation", () => ({
  redirect: redirectMock,
}));

vi.mock("@/lib/supabase/ssr", () => ({
  createSupabaseServerComponentClient: vi.fn(async () => ({
    auth: {
      signUp: mockSignUp,
    },
  })),
}));

vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdminClient: vi.fn(() => ({
    auth: {
      admin: {
        updateUserById: mockAdminUpdateUserById,
        deleteUser: mockAdminDeleteUser,
      },
    },
    from: (table: string) => {
      if (table === "profiles") return { upsert: mockProfilesUpsert };
      if (table === "athlete_profiles") return { upsert: mockAthleteProfilesUpsert };
      if (table === "coach_profiles") return { upsert: mockCoachProfilesUpsert };
      throw new Error(`Unexpected table ${table}`);
    },
  })),
}));

vi.mock("@/lib/auth/coach-team-bootstrap", () => ({
  ensureDefaultCoachTeam: mockEnsureDefaultCoachTeam,
}));

function makeSignupForm(overrides?: Record<string, string>): FormData {
  const formData = new FormData();
  formData.set("firstName", "Preview");
  formData.set("lastName", "Smoke");
  formData.set("email", "preview.smoke@example.com");
  formData.set("password", "VantaPreview!123");
  formData.set("role", "athlete");
  formData.set("ageBand", "18_plus");
  formData.set("termsAccepted", "true");
  formData.set("videoDataConsent", "true");
  Object.entries(overrides ?? {}).forEach(([key, value]) => formData.set(key, value));
  return formData;
}

async function expectRedirect(
  actionPromise: Promise<void>,
  expectedPath: string
): Promise<void> {
  await expect(actionPromise).rejects.toThrow(`NEXT_REDIRECT:${expectedPath}`);
}

describe("signupAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSignUp.mockResolvedValue({
      data: {
        user: {
          id: "60af2ac3-e54f-40cf-9cf7-1ee8bb2f0f6f",
        },
        session: { access_token: "session" },
      },
      error: null,
    });
    mockAdminUpdateUserById.mockResolvedValue({ error: null });
    mockAdminDeleteUser.mockResolvedValue({ error: null });
    mockProfilesUpsert.mockResolvedValue({ error: null });
    mockAthleteProfilesUpsert.mockResolvedValue({ error: null });
    mockCoachProfilesUpsert.mockResolvedValue({ error: null });
    mockEnsureDefaultCoachTeam.mockResolvedValue(undefined);
  });

  it("redirects fields-required when required fields are missing", async () => {
    const { signupAction } = await import("@/app/(auth)/actions");
    await expectRedirect(
      signupAction(makeSignupForm({ firstName: "", email: "" })),
      "/signup?error=fields-required"
    );
  });

  it("redirects password-too-short when password fails validation", async () => {
    const { signupAction } = await import("@/app/(auth)/actions");
    await expectRedirect(
      signupAction(makeSignupForm({ password: "short" })),
      "/signup?error=password-too-short"
    );
  });

  it("redirects invalid-role for unexpected role value", async () => {
    const { signupAction } = await import("@/app/(auth)/actions");
    await expectRedirect(
      signupAction(makeSignupForm({ role: "owner" })),
      "/signup?error=invalid-role"
    );
  });

  it("maps duplicate email errors to already-registered", async () => {
    mockSignUp.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: { message: "User already registered", code: "user_already_exists", status: 422 },
    });
    const { signupAction } = await import("@/app/(auth)/actions");

    await expectRedirect(signupAction(makeSignupForm()), "/signup?error=already-registered");
  });

  it("maps auth email send throttling to email-rate-limit", async () => {
    mockSignUp.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: {
        message: "email rate limit exceeded",
        code: "over_email_send_rate_limit",
        status: 429,
      },
    });
    const { signupAction } = await import("@/app/(auth)/actions");

    await expectRedirect(signupAction(makeSignupForm()), "/signup?error=email-rate-limit");
  });

  it("maps throttling message to email-rate-limit when code is missing", async () => {
    mockSignUp.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: {
        message: "For security purposes, you can only request this after 60 seconds.",
        code: null,
        status: 429,
      },
    });
    const { signupAction } = await import("@/app/(auth)/actions");

    await expectRedirect(signupAction(makeSignupForm()), "/signup?error=email-rate-limit");
  });

  it("maps invalid email from Supabase to invalid-email", async () => {
    mockSignUp.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: {
        message: "email_address is invalid",
        code: "email_address_invalid",
        status: 422,
      },
    });
    const { signupAction } = await import("@/app/(auth)/actions");

    await expectRedirect(signupAction(makeSignupForm()), "/signup?error=invalid-email");
  });

  it("redirects to /app when signup returns an active session", async () => {
    const { signupAction } = await import("@/app/(auth)/actions");

    await expectRedirect(signupAction(makeSignupForm()), "/app");
    expect(mockAdminUpdateUserById).toHaveBeenCalledOnce();
    expect(mockProfilesUpsert).toHaveBeenCalledOnce();
    expect(mockAthleteProfilesUpsert).toHaveBeenCalledOnce();
    expect(mockAdminDeleteUser).not.toHaveBeenCalled();
  });

  it("redirects to check-email when signup succeeds without session", async () => {
    mockSignUp.mockResolvedValueOnce({
      data: {
        user: {
          id: "60af2ac3-e54f-40cf-9cf7-1ee8bb2f0f6f",
        },
        session: null,
      },
      error: null,
    });
    const { signupAction } = await import("@/app/(auth)/actions");

    await expectRedirect(signupAction(makeSignupForm()), "/login?message=check-email");
  });

  it("blocks under-13 athlete self-service signup", async () => {
    const { signupAction } = await import("@/app/(auth)/actions");
    await expectRedirect(
      signupAction(makeSignupForm({ ageBand: "under_13" })),
      "/signup?error=under-13-blocked"
    );
    expect(mockSignUp).not.toHaveBeenCalled();
  });

  it("requires guardian fields for 13–17 athletes", async () => {
    const { signupAction } = await import("@/app/(auth)/actions");
    await expectRedirect(
      signupAction(makeSignupForm({ ageBand: "13_to_15" })),
      "/signup?error=guardian-required"
    );
    expect(mockSignUp).not.toHaveBeenCalled();
  });
});
