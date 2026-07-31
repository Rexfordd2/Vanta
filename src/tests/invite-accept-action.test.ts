import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetUser,
  mockUpdateUser,
  mockAdminGetUserById,
  mockAdminUpdateUserById,
  mockProfilesUpsert,
  mockAthleteProfilesUpsert,
  mockCoachProfilesUpsert,
  mockTeamAthletesUpsert,
  mockTeamCoachesMaybeSingle,
  mockFindPendingInvitationForEmail,
  mockConsumeEnrollmentInvitation,
  mockEnsureDefaultCoachTeam,
} = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
  mockUpdateUser: vi.fn(),
  mockAdminGetUserById: vi.fn(),
  mockAdminUpdateUserById: vi.fn(),
  mockProfilesUpsert: vi.fn(),
  mockAthleteProfilesUpsert: vi.fn(),
  mockCoachProfilesUpsert: vi.fn(),
  mockTeamAthletesUpsert: vi.fn(),
  mockTeamCoachesMaybeSingle: vi.fn(),
  mockFindPendingInvitationForEmail: vi.fn(),
  mockConsumeEnrollmentInvitation: vi.fn(),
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

vi.mock("@/lib/server/durable-rate-limit", () => ({
  checkDurableRateLimit: vi.fn(async () => ({ allowed: true })),
  DURABLE_AUTH_LIMITS: {
    inviteAccept: { name: "invite-accept", windowMs: 60_000, maxRequests: 20 },
  },
}));

vi.mock("@/lib/auth/enrollment-invitations", () => ({
  findPendingInvitationForEmail: mockFindPendingInvitationForEmail,
  consumeEnrollmentInvitation: mockConsumeEnrollmentInvitation,
}));

vi.mock("@/lib/auth/coach-team-bootstrap", () => ({
  ensureDefaultCoachTeam: mockEnsureDefaultCoachTeam,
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
        return { upsert: mockProfilesUpsert };
      }
      if (table === "athlete_profiles") {
        return { upsert: mockAthleteProfilesUpsert };
      }
      if (table === "coach_profiles") {
        return { upsert: mockCoachProfilesUpsert };
      }
      if (table === "team_athletes") {
        return { upsert: mockTeamAthletesUpsert };
      }
      if (table === "team_coaches") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: () => ({
                  limit: () => ({
                    maybeSingle: mockTeamCoachesMaybeSingle,
                  }),
                }),
              }),
            }),
          }),
        };
      }
      if (table === "enrollment_invitations") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { status: "accepted" },
                error: null,
              }),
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
    mockFindPendingInvitationForEmail.mockResolvedValue(null);
    mockConsumeEnrollmentInvitation.mockResolvedValue({ status: "accepted" });
    mockEnsureDefaultCoachTeam.mockResolvedValue(undefined);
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
    mockProfilesUpsert.mockResolvedValue({ error: null });
    mockAthleteProfilesUpsert.mockResolvedValue({ error: null });
    mockCoachProfilesUpsert.mockResolvedValue({ error: null });
    mockTeamAthletesUpsert.mockResolvedValue({ error: null });
    mockTeamCoachesMaybeSingle.mockResolvedValue({
      data: { team_id: "7c4253b1-d2ec-4348-b6a8-422fe74cd741" },
      error: null,
    });
  });

  it("creates profile rows, links coach team, and redirects to /app", async () => {
    const { acceptInviteAction } = await import("@/app/(auth)/actions");

    await expectRedirect(acceptInviteAction(makeInviteForm()), "/app");

    expect(mockProfilesUpsert).toHaveBeenCalledOnce();
    expect(mockAthleteProfilesUpsert).toHaveBeenCalledOnce();
    expect(mockAdminUpdateUserById).toHaveBeenCalledWith(
      "60af2ac3-e54f-40cf-9cf7-1ee8bb2f0f6f",
      expect.objectContaining({
        app_metadata: expect.objectContaining({
          role: "athlete",
          invited_by_coach_id: "c7e0f1fb-2362-4898-8e77-53e6b5ef33f3",
          preserved_key: "keep-me",
        }),
      })
    );
    expect(mockTeamAthletesUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        team_id: "7c4253b1-d2ec-4348-b6a8-422fe74cd741",
        athlete_id: "60af2ac3-e54f-40cf-9cf7-1ee8bb2f0f6f",
        is_active: true,
      }),
      expect.objectContaining({ onConflict: "team_id,athlete_id" })
    );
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
    expect(mockCoachProfilesUpsert).toHaveBeenCalledOnce();
    expect(mockEnsureDefaultCoachTeam).toHaveBeenCalledOnce();
    expect(mockAthleteProfilesUpsert).not.toHaveBeenCalled();
  });

  it("uses invitation team_id when enrollment record is present", async () => {
    mockFindPendingInvitationForEmail.mockResolvedValueOnce({
      id: "enrollment-1",
      email: "invitee@example.com",
      role: "athlete",
      team_id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
      status: "pending",
    });
    mockConsumeEnrollmentInvitation.mockResolvedValueOnce({
      id: "enrollment-1",
      status: "accepted",
    });

    const { acceptInviteAction } = await import("@/app/(auth)/actions");
    await expectRedirect(acceptInviteAction(makeInviteForm()), "/app");
    expect(mockTeamAthletesUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        team_id: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
      }),
      expect.anything()
    );
    expect(mockConsumeEnrollmentInvitation).toHaveBeenCalledOnce();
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
    expect(mockProfilesUpsert).not.toHaveBeenCalled();
    expect(mockTeamAthletesUpsert).not.toHaveBeenCalled();
  });

  it("redirects to session-expired when role is admin (not inviteable)", async () => {
    mockGetUser.mockResolvedValueOnce({
      data: {
        user: {
          id: "60af2ac3-e54f-40cf-9cf7-1ee8bb2f0f6f",
          email: "invitee@example.com",
          app_metadata: {
            role: "admin",
          },
        },
      },
      error: null,
    });

    const { acceptInviteAction } = await import("@/app/(auth)/actions");

    await expectRedirect(
      acceptInviteAction(makeInviteForm({ fullName: "Wrong Role" })),
      "/invite?error=session-expired"
    );
    expect(mockUpdateUser).not.toHaveBeenCalled();
    expect(mockProfilesUpsert).not.toHaveBeenCalled();
  });

  it("redirects to session-expired when invited_by_coach_id is missing for athlete", async () => {
    mockGetUser.mockResolvedValueOnce({
      data: {
        user: {
          id: "60af2ac3-e54f-40cf-9cf7-1ee8bb2f0f6f",
          email: "invitee@example.com",
          app_metadata: {
            role: "athlete",
          },
        },
      },
      error: null,
    });

    const { acceptInviteAction } = await import("@/app/(auth)/actions");

    await expectRedirect(
      acceptInviteAction(makeInviteForm({ fullName: "Missing Coach Id" })),
      "/invite?error=session-expired"
    );
    expect(mockUpdateUser).not.toHaveBeenCalled();
    expect(mockProfilesUpsert).not.toHaveBeenCalled();
  });

  it("redirects to no-team-for-coach when the inviting coach has no active team", async () => {
    mockTeamCoachesMaybeSingle.mockResolvedValueOnce({
      data: null,
      error: null,
    });
    const { acceptInviteAction } = await import("@/app/(auth)/actions");

    await expectRedirect(
      acceptInviteAction(makeInviteForm({ fullName: "No Coach Team" })),
      "/invite?error=no-team-for-coach"
    );
    expect(mockTeamAthletesUpsert).not.toHaveBeenCalled();
  });

  it("redirects to update-failed when getUserById fails", async () => {
    mockAdminGetUserById.mockResolvedValueOnce({
      data: { user: null },
      error: { message: "auth fetch failed" },
    });
    const { acceptInviteAction } = await import("@/app/(auth)/actions");

    await expectRedirect(
      acceptInviteAction(makeInviteForm({ fullName: "Get User Fail" })),
      "/invite?error=update-failed"
    );
    expect(mockProfilesUpsert).not.toHaveBeenCalled();
  });

  it("redirects to update-failed when app_metadata write fails", async () => {
    mockAdminUpdateUserById.mockResolvedValueOnce({
      error: { message: "boom app metadata" },
    });
    const { acceptInviteAction } = await import("@/app/(auth)/actions");

    await expectRedirect(
      acceptInviteAction(makeInviteForm({ fullName: "Metadata Fail" })),
      "/invite?error=update-failed"
    );
    expect(mockProfilesUpsert).not.toHaveBeenCalled();
    expect(mockAthleteProfilesUpsert).not.toHaveBeenCalled();
    expect(mockTeamAthletesUpsert).not.toHaveBeenCalled();
  });

  it("redirects to update-failed when profiles upsert fails", async () => {
    mockProfilesUpsert.mockResolvedValueOnce({
      error: { message: "boom profiles" },
    });
    const { acceptInviteAction } = await import("@/app/(auth)/actions");

    await expectRedirect(
      acceptInviteAction(makeInviteForm({ fullName: "Profile Fail" })),
      "/invite?error=update-failed"
    );
    expect(mockAthleteProfilesUpsert).not.toHaveBeenCalled();
    expect(mockTeamAthletesUpsert).not.toHaveBeenCalled();
  });
});
