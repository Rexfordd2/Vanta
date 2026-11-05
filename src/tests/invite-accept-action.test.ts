import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetUser,
  mockUpdateUser,
  mockAdminGetUserById,
  mockAdminUpdateUserById,
  mockProfilesSelectMaybeSingle,
  mockFindPendingInvitationForEmail,
  mockFinalizeEnrollmentInvitationAcceptance,
} = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockUpdateUser: vi.fn(),
  mockAdminGetUserById: vi.fn(),
  mockAdminUpdateUserById: vi.fn(),
  mockProfilesSelectMaybeSingle: vi.fn(),
  mockFindPendingInvitationForEmail: vi.fn(),
  mockFinalizeEnrollmentInvitationAcceptance: vi.fn(),
}));

const redirectMock = vi.hoisted(() =>
  vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT:${path}`);
  })
);

vi.mock("next/navigation", () => ({
  redirect: redirectMock,
}));

vi.mock("@/lib/server/durable-rate-limit", () => ({
  checkDurableRateLimit: vi.fn(async () => ({ allowed: true })),
  DURABLE_AUTH_LIMITS: {
    inviteAccept: { name: "invite-accept", windowMs: 60_000, maxRequests: 20 },
  },
}));

vi.mock("@/lib/auth/enrollment-invitations", () => ({
  findPendingInvitationForEmail: mockFindPendingInvitationForEmail,
  findPendingInvitationForVerifiedEmail: mockFindPendingInvitationForEmail,
  finalizeEnrollmentInvitationAcceptance:
    mockFinalizeEnrollmentInvitationAcceptance,
}));

vi.mock("@/lib/supabase/ssr", () => ({
  createSupabaseServerComponentClient: vi.fn(async () => ({
    auth: {
      getUser: mockGetUser,
      updateUser: mockUpdateUser,
    },
  })),
}));

vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdminClient: vi.fn(() => ({
    auth: {
      admin: {
        getUserById: mockAdminGetUserById,
        updateUserById: mockAdminUpdateUserById,
      },
    },
    from: (table: string) => {
      if (table === "profiles") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: mockProfilesSelectMaybeSingle,
            }),
          }),
        };
      }
      throw new Error(`Unexpected table ${table}`);
    },
  })),
}));

function makeInviteForm(overrides?: Record<string, string>): FormData {
  const formData = new FormData();
  formData.set("fullName", "Invite Athlete");
  formData.set("password", "password123");
  Object.entries(overrides ?? {}).forEach(([key, value]) =>
    formData.set(key, value)
  );
  return formData;
}

async function expectRedirect(
  actionPromise: Promise<void>,
  expectedPath: string
): Promise<void> {
  await expect(actionPromise).rejects.toThrow(`NEXT_REDIRECT:${expectedPath}`);
}

describe("acceptInviteAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFindPendingInvitationForEmail.mockResolvedValue({
      id: "enrollment-1",
      email: "invitee@example.com",
      role: "athlete",
      team_id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
      status: "pending",
    });
    mockFinalizeEnrollmentInvitationAcceptance.mockResolvedValue({
      ok: true,
      status: "completed",
    });
    mockProfilesSelectMaybeSingle.mockResolvedValue({
      data: null,
      error: null,
    });
    mockGetUser.mockResolvedValue({
      data: {
        user: {
          id: "60af2ac3-e54f-40cf-9cf7-1ee8bb2f0f6f",
          email: "invitee@example.com",
          app_metadata: {
            role: "athlete",
            invited_by_coach_id: "c7e0f1fb-2362-4898-8e77-53e6b5ef33f3",
          },
        },
      },
      error: null,
    });
    mockUpdateUser.mockResolvedValue({ error: null });
    mockAdminGetUserById.mockResolvedValue({
      data: {
        user: {
          id: "60af2ac3-e54f-40cf-9cf7-1ee8bb2f0f6f",
          app_metadata: {
            role: "athlete",
            invited_by_coach_id: "c7e0f1fb-2362-4898-8e77-53e6b5ef33f3",
            preserved_key: "keep-me",
          },
        },
      },
      error: null,
    });
    mockAdminUpdateUserById.mockResolvedValue({ error: null });
  });

  it("finalizes the verified invitation and redirects to /app", async () => {
    const { acceptInviteAction } = await import("@/app/(auth)/actions");

    await expectRedirect(acceptInviteAction(makeInviteForm()), "/app");

    expect(mockUpdateUser).not.toHaveBeenCalled();
    expect(mockAdminUpdateUserById).not.toHaveBeenCalled();
    expect(mockFinalizeEnrollmentInvitationAcceptance).toHaveBeenCalledOnce();
  });

  it("accepts coach invitation and redirects to /coach", async () => {
    mockGetUser.mockResolvedValueOnce({
      data: {
        user: {
          id: "60af2ac3-e54f-40cf-9cf7-1ee8bb2f0f6f",
          email: "coach.invite@example.com",
          app_metadata: { role: "coach" },
        },
      },
      error: null,
    });
    mockFindPendingInvitationForEmail.mockResolvedValueOnce({
      id: "enrollment-coach",
      email: "coach.invite@example.com",
      role: "coach",
      team_id: null,
      status: "pending",
    });
    mockAdminGetUserById.mockResolvedValueOnce({
      data: {
        user: {
          id: "60af2ac3-e54f-40cf-9cf7-1ee8bb2f0f6f",
          app_metadata: { role: "coach" },
        },
      },
      error: null,
    });

    const { acceptInviteAction } = await import("@/app/(auth)/actions");
    await expectRedirect(acceptInviteAction(makeInviteForm()), "/coach");
    expect(mockFinalizeEnrollmentInvitationAcceptance).toHaveBeenCalledOnce();
  });

  it("does not treat a password field as enrollment authority", async () => {
    const { acceptInviteAction } = await import("@/app/(auth)/actions");
    await expectRedirect(
      acceptInviteAction(makeInviteForm({ password: "not-used" })),
      "/app"
    );
    expect(mockUpdateUser).not.toHaveBeenCalled();
    expect(mockFinalizeEnrollmentInvitationAcceptance).toHaveBeenCalledOnce();
  });

  it("maps finalize expired to invitation-expired without false update-failed", async () => {
    mockFinalizeEnrollmentInvitationAcceptance.mockResolvedValueOnce({
      ok: false,
      status: "expired",
    });
    const { acceptInviteAction } = await import("@/app/(auth)/actions");
    await expectRedirect(
      acceptInviteAction(makeInviteForm()),
      "/invite?error=invitation-expired"
    );
  });

  it("maps finalize failure to enrollment-retry for recoverable retry", async () => {
    mockFinalizeEnrollmentInvitationAcceptance.mockResolvedValueOnce({
      ok: false,
      status: "finalize_failed",
    });
    const { acceptInviteAction } = await import("@/app/(auth)/actions");
    await expectRedirect(
      acceptInviteAction(makeInviteForm()),
      "/invite?error=enrollment-retry"
    );
  });

  it("returns already-completed users to role home without re-finalizing when no pending invite", async () => {
    mockFindPendingInvitationForEmail.mockResolvedValueOnce(null);
    mockProfilesSelectMaybeSingle.mockResolvedValueOnce({
      data: { role: "athlete" },
      error: null,
    });
    const { acceptInviteAction } = await import("@/app/(auth)/actions");
    await expectRedirect(acceptInviteAction(makeInviteForm()), "/app");
    expect(mockUpdateUser).not.toHaveBeenCalled();
    expect(mockFinalizeEnrollmentInvitationAcceptance).not.toHaveBeenCalled();
  });

  it("treats already_completed finalize as success", async () => {
    mockFinalizeEnrollmentInvitationAcceptance.mockResolvedValueOnce({
      ok: true,
      status: "already_completed",
    });
    const { acceptInviteAction } = await import("@/app/(auth)/actions");
    await expectRedirect(acceptInviteAction(makeInviteForm()), "/app");
  });

  it("returns to a safe challenge path after enrollment", async () => {
    const { acceptInviteAction } = await import("@/app/(auth)/actions");
    await expectRedirect(
      acceptInviteAction(makeInviteForm({ next: "/challenge/abc123" })),
      "/challenge/abc123"
    );
  });

  it("keeps a safe challenge next on enrollment failure", async () => {
    mockGetUser.mockResolvedValueOnce({
      data: { user: null },
      error: null,
    });
    const { acceptInviteAction } = await import("@/app/(auth)/actions");
    await expectRedirect(
      acceptInviteAction(makeInviteForm({ next: "/challenge/abc123" })),
      "/invite?error=session-expired&next=%2Fchallenge%2Fabc123"
    );
  });

  it("redirects to session-expired when invite user session is missing", async () => {
    mockGetUser.mockResolvedValueOnce({
      data: { user: null },
      error: null,
    });
    const { acceptInviteAction } = await import("@/app/(auth)/actions");

    await expectRedirect(
      acceptInviteAction(makeInviteForm({ fullName: "No Session" })),
      "/invite?error=session-expired"
    );
    expect(mockFinalizeEnrollmentInvitationAcceptance).not.toHaveBeenCalled();
  });

  it("uses the invitation role instead of a browser or session role claim", async () => {
    mockGetUser.mockResolvedValueOnce({
      data: {
        user: {
          id: "60af2ac3-e54f-40cf-9cf7-1ee8bb2f0f6f",
          email: "invitee@example.com",
          app_metadata: { role: "admin" },
        },
      },
      error: null,
    });

    const { acceptInviteAction } = await import("@/app/(auth)/actions");

    await expectRedirect(
      acceptInviteAction(makeInviteForm({ fullName: "Verified Athlete" })),
      "/app"
    );
    expect(mockAdminUpdateUserById).not.toHaveBeenCalled();
    expect(mockFinalizeEnrollmentInvitationAcceptance).toHaveBeenCalledOnce();
  });

  it("rejects a session with no pending invitation and no matching profile", async () => {
    mockFindPendingInvitationForEmail.mockResolvedValueOnce(null);
    mockProfilesSelectMaybeSingle.mockResolvedValueOnce({
      data: { role: "coach" },
      error: null,
    });

    const { acceptInviteAction } = await import("@/app/(auth)/actions");

    await expectRedirect(
      acceptInviteAction(makeInviteForm({ fullName: "Missing Invitation" })),
      "/invite?error=invitation-invalid"
    );
    expect(mockUpdateUser).not.toHaveBeenCalled();
    expect(mockFinalizeEnrollmentInvitationAcceptance).not.toHaveBeenCalled();
  });

  it("does not call sequential service-role profile or roster upserts", async () => {
    const { acceptInviteAction } = await import("@/app/(auth)/actions");
    await expectRedirect(acceptInviteAction(makeInviteForm()), "/app");
    expect(mockFinalizeEnrollmentInvitationAcceptance).toHaveBeenCalledOnce();
    expect(mockAdminUpdateUserById).not.toHaveBeenCalled();
    expect(mockUpdateUser).not.toHaveBeenCalled();
  });
});
