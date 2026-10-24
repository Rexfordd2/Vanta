/**
 * Settings Actions Tests
 *
 * Verifies the server-action contract for both the athlete and coach settings
 * pages. Critical cases:
 *
 *   A. Athlete — getProfileAction
 *      - Returns null when not authenticated
 *      - Returns merged profile data (profiles + athlete_profiles)
 *
 *   B. Athlete — updateProfileAction
 *      - Validates required fields (fullName, displayName)
 *      - Validates max length
 *      - Upserts athlete_profiles even when no prior row exists (regression for
 *        the conditional-update bug where display_name was silently dropped)
 *      - Returns success on valid input
 *
 *   C. Athlete — changePasswordAction
 *      - Validates all fields required
 *      - Validates new password ≥ 8 chars
 *      - Validates new ≠ current
 *      - Validates new === confirm
 *      - Returns error on wrong current password
 *      - Returns success on valid input
 *
 *   D. Coach — getCoachProfileAction / updateCoachProfileAction
 *      - Returns null when not authenticated
 *      - Validates fullName required
 *      - Upserts coach_profiles even when no prior row exists
 *
 *   E. Coach — changeCoachPasswordAction
 *      - Field validation mirrors athlete variant
 */

import { describe, it, expect, vi, beforeEach } from "vitest";

// ─── Hoisted mock functions ───────────────────────────────────────────────────

const {
  mockGetUser,
  mockSignInWithPassword,
  mockUpdateUser,
  mockFrom,
  mockAthleteUpsert,
  mockCoachUpsert,
  mockGetProfileById,
  mockUpsertProfile,
} = vi.hoisted(() => {
  // Default select chain returned when no per-test override is provided.
  const mockMaybySingle = vi.fn().mockResolvedValue({ data: null, error: null });
  const mockEq = vi.fn().mockReturnValue({ maybeSingle: mockMaybySingle });
  const mockSelectDefault = vi.fn().mockReturnValue({ eq: mockEq });

  const mockAthleteUpsert = vi.fn().mockResolvedValue({ error: null });
  const mockCoachUpsert = vi.fn().mockResolvedValue({ error: null });

  const mockFrom = vi.fn().mockImplementation((table: string) => {
    if (table === "athlete_profiles") {
      return { select: mockSelectDefault, upsert: mockAthleteUpsert };
    }
    if (table === "coach_profiles") {
      return { select: mockSelectDefault, upsert: mockCoachUpsert };
    }
    return { select: mockSelectDefault };
  });

  return {
    mockGetUser: vi.fn(),
    mockSignInWithPassword: vi.fn(),
    mockUpdateUser: vi.fn(),
    mockFrom,
    mockAthleteUpsert,
    mockCoachUpsert,
    mockGetProfileById: vi.fn(),
    mockUpsertProfile: vi.fn(),
  };
});

// ─── Module mocks ─────────────────────────────────────────────────────────────

vi.mock("@/lib/supabase/ssr", () => ({
  createSupabaseServerComponentClient: vi.fn().mockResolvedValue({
    auth: {
      getUser: mockGetUser,
      signInWithPassword: mockSignInWithPassword,
      updateUser: mockUpdateUser,
    },
    from: mockFrom,
  }),
}));

vi.mock("@/lib/supabase/repositories/profiles", () => ({
  getProfileById: mockGetProfileById,
  upsertProfile: mockUpsertProfile,
}));

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const mockUser = {
  id: "user-uuid-001",
  email: "athlete@example.com",
  app_metadata: { role: "athlete" },
  user_metadata: { full_name: "Derrick Williams" },
};

const mockCoachUser = {
  id: "coach-uuid-001",
  email: "coach@example.com",
  app_metadata: { role: "coach" },
  user_metadata: { full_name: "Marcus Lane" },
};

const mockProfileRow = {
  id: "user-uuid-001",
  email: "athlete@example.com",
  full_name: "Derrick Williams",
  role: "athlete",
  onboarding_completed: true,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  avatar_url: null,
};

const mockCoachProfileRow = {
  id: "coach-uuid-001",
  email: "coach@example.com",
  full_name: "Marcus Lane",
  role: "coach",
  onboarding_completed: true,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  avatar_url: null,
};

function makeFormData(fields: Record<string, string>): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  return fd;
}

// ─── A. Athlete — getProfileAction ───────────────────────────────────────────

describe("getProfileAction", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns null when getUser returns an error", async () => {
    mockGetUser.mockResolvedValueOnce({
      data: { user: null },
      error: new Error("Not authenticated"),
    });

    const { getProfileAction } = await import("@/app/app/settings/actions");
    const result = await getProfileAction();

    expect(result).toBeNull();
  });

  it("returns null when getUser returns no user", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null }, error: null });

    const { getProfileAction } = await import("@/app/app/settings/actions");
    expect(await getProfileAction()).toBeNull();
  });

  it("returns null when no profiles row found", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: mockUser }, error: null });
    mockGetProfileById.mockResolvedValueOnce(null);

    const { getProfileAction } = await import("@/app/app/settings/actions");
    expect(await getProfileAction()).toBeNull();
  });

  it("returns merged ProfileData when all rows exist", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: mockUser }, error: null });
    mockGetProfileById.mockResolvedValueOnce(mockProfileRow);

    // athlete_profiles row with a custom display name
    const mockSelectWithData = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        maybeSingle: vi.fn().mockResolvedValue({
          data: { display_name: "D. Williams", first_name: "Derrick", last_name: "Williams" },
          error: null,
        }),
      }),
    });
    mockFrom.mockImplementationOnce(() => ({ select: mockSelectWithData }));

    const { getProfileAction } = await import("@/app/app/settings/actions");
    const result = await getProfileAction();

    expect(result).toMatchObject({
      email: "athlete@example.com",
      fullName: "Derrick Williams",
      displayName: "D. Williams",
      firstName: "Derrick",
      lastName: "Williams",
    });
  });

  it("falls back to full_name for displayName when athlete_profiles row is missing", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: mockUser }, error: null });
    mockGetProfileById.mockResolvedValueOnce(mockProfileRow);
    // athlete_profiles returns no row
    const mockSelectNoRow = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
      }),
    });
    mockFrom.mockImplementationOnce(() => ({ select: mockSelectNoRow }));

    const { getProfileAction } = await import("@/app/app/settings/actions");
    const result = await getProfileAction();

    expect(result?.displayName).toBe("Derrick Williams");
  });
});

// ─── B. Athlete — updateProfileAction ────────────────────────────────────────

describe("updateProfileAction", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns error when fullName is empty", async () => {
    const { updateProfileAction } = await import("@/app/app/settings/actions");
    const fd = makeFormData({ fullName: "", displayName: "D. Williams" });
    const result = await updateProfileAction(fd);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/full name/i);
  });

  it("returns error when displayName is empty", async () => {
    const { updateProfileAction } = await import("@/app/app/settings/actions");
    const fd = makeFormData({ fullName: "Derrick Williams", displayName: "" });
    const result = await updateProfileAction(fd);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/display name/i);
  });

  it("returns error when fullName exceeds 100 chars", async () => {
    const { updateProfileAction } = await import("@/app/app/settings/actions");
    const fd = makeFormData({
      fullName: "A".repeat(101),
      displayName: "D. Williams",
    });
    const result = await updateProfileAction(fd);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/100/);
  });

  it("returns error when session is expired (getUser returns no user)", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null }, error: null });

    const { updateProfileAction } = await import("@/app/app/settings/actions");
    const fd = makeFormData({
      fullName: "Derrick Williams",
      displayName: "D. Williams",
    });
    const result = await updateProfileAction(fd);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/session/i);
  });

  it("calls upsert on athlete_profiles even when no prior row exists", async () => {
    // This is the regression test for the conditional-update bug.
    // The old code only called .update() if the row existed; new code always upserts.
    mockGetUser.mockResolvedValueOnce({ data: { user: mockUser }, error: null });
    mockGetProfileById.mockResolvedValueOnce(mockProfileRow);
    mockUpsertProfile.mockResolvedValueOnce(mockProfileRow);
    mockAthleteUpsert.mockResolvedValueOnce({ error: null });

    const { updateProfileAction } = await import("@/app/app/settings/actions");
    const fd = makeFormData({
      fullName: "Derrick Williams",
      displayName: "D. Williams",
      firstName: "Derrick",
      lastName: "Williams",
    });
    const result = await updateProfileAction(fd);

    expect(result.ok).toBe(true);
    expect(mockAthleteUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        id: mockUser.id,
        display_name: "D. Williams",
        first_name: "Derrick",
        last_name: "Williams",
      }),
      expect.objectContaining({ onConflict: "id" })
    );
  });

  it("returns error when athlete_profiles upsert fails", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: mockUser }, error: null });
    mockGetProfileById.mockResolvedValueOnce(mockProfileRow);
    mockUpsertProfile.mockResolvedValueOnce(mockProfileRow);
    mockAthleteUpsert.mockResolvedValueOnce({
      error: { message: "RLS violation" },
    });

    const { updateProfileAction } = await import("@/app/app/settings/actions");
    const fd = makeFormData({
      fullName: "Derrick Williams",
      displayName: "D. Williams",
    });
    const result = await updateProfileAction(fd);
    expect(result.ok).toBe(false);
  });
});

// ─── C. Athlete — changePasswordAction ───────────────────────────────────────

describe("changePasswordAction", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns error when any field is missing", async () => {
    const { changePasswordAction } = await import("@/app/app/settings/actions");
    const fd = makeFormData({ currentPassword: "", newPassword: "newpass123", confirmPassword: "newpass123" });
    const result = await changePasswordAction(fd);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/required/i);
  });

  it("returns error when new password is < 8 chars", async () => {
    const { changePasswordAction } = await import("@/app/app/settings/actions");
    const fd = makeFormData({ currentPassword: "old12345", newPassword: "short", confirmPassword: "short" });
    const result = await changePasswordAction(fd);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/8/);
  });

  it("returns error when new passwords do not match", async () => {
    const { changePasswordAction } = await import("@/app/app/settings/actions");
    const fd = makeFormData({ currentPassword: "old12345", newPassword: "newpass123", confirmPassword: "different1" });
    const result = await changePasswordAction(fd);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/match/i);
  });

  it("returns error when new password equals current", async () => {
    const { changePasswordAction } = await import("@/app/app/settings/actions");
    const fd = makeFormData({ currentPassword: "same12345", newPassword: "same12345", confirmPassword: "same12345" });
    const result = await changePasswordAction(fd);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/different/i);
  });

  it("returns error when current password is incorrect", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: mockUser }, error: null });
    mockSignInWithPassword.mockResolvedValueOnce({ error: new Error("Invalid credentials") });

    const { changePasswordAction } = await import("@/app/app/settings/actions");
    const fd = makeFormData({
      currentPassword: "wrongpass1",
      newPassword: "newpass123",
      confirmPassword: "newpass123",
    });
    const result = await changePasswordAction(fd);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/incorrect/i);
  });

  it("returns success when all fields valid and re-auth passes", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: mockUser }, error: null });
    mockSignInWithPassword.mockResolvedValueOnce({ error: null });
    mockUpdateUser.mockResolvedValueOnce({ error: null });

    const { changePasswordAction } = await import("@/app/app/settings/actions");
    const fd = makeFormData({
      currentPassword: "oldpass12",
      newPassword: "newpass99",
      confirmPassword: "newpass99",
    });
    const result = await changePasswordAction(fd);
    expect(result.ok).toBe(true);
  });

  it("returns error when updateUser fails", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: mockUser }, error: null });
    mockSignInWithPassword.mockResolvedValueOnce({ error: null });
    mockUpdateUser.mockResolvedValueOnce({ error: new Error("DB error") });

    const { changePasswordAction } = await import("@/app/app/settings/actions");
    const fd = makeFormData({
      currentPassword: "oldpass12",
      newPassword: "newpass99",
      confirmPassword: "newpass99",
    });
    const result = await changePasswordAction(fd);
    expect(result.ok).toBe(false);
  });
});

// ─── D. Coach — getCoachProfileAction / updateCoachProfileAction ─────────────

describe("getCoachProfileAction", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns null when not authenticated", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null }, error: null });

    const { getCoachProfileAction } = await import("@/app/coach/settings/actions");
    expect(await getCoachProfileAction()).toBeNull();
  });

  it("returns null when no profiles row found", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: mockCoachUser }, error: null });
    mockGetProfileById.mockResolvedValueOnce(null);

    const { getCoachProfileAction } = await import("@/app/coach/settings/actions");
    expect(await getCoachProfileAction()).toBeNull();
  });

  it("returns merged CoachProfileData when both rows exist", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: mockCoachUser }, error: null });
    mockGetProfileById.mockResolvedValueOnce(mockCoachProfileRow);

    const mockSelectWithCoach = vi.fn().mockReturnValue({
      eq: vi.fn().mockReturnValue({
        maybeSingle: vi.fn().mockResolvedValue({
          data: { organization_name: "State U", title: "Speed Coach" },
          error: null,
        }),
      }),
    });
    mockFrom.mockImplementationOnce(() => ({ select: mockSelectWithCoach }));

    const { getCoachProfileAction } = await import("@/app/coach/settings/actions");
    const result = await getCoachProfileAction();

    expect(result).toMatchObject({
      email: "coach@example.com",
      fullName: "Marcus Lane",
      organizationName: "State U",
      title: "Speed Coach",
    });
  });
});

describe("updateCoachProfileAction", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns error when fullName is empty", async () => {
    const { updateCoachProfileAction } = await import("@/app/coach/settings/actions");
    const fd = makeFormData({ fullName: "", organizationName: "State U", title: "Coach" });
    const result = await updateCoachProfileAction(fd);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/full name/i);
  });

  it("calls upsert on coach_profiles even when no prior row exists", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: mockCoachUser }, error: null });
    mockGetProfileById.mockResolvedValueOnce(mockCoachProfileRow);
    mockUpsertProfile.mockResolvedValueOnce(mockCoachProfileRow);
    mockCoachUpsert.mockResolvedValueOnce({ error: null });

    const { updateCoachProfileAction } = await import("@/app/coach/settings/actions");
    const fd = makeFormData({
      fullName: "Marcus Lane",
      organizationName: "State University",
      title: "Speed Coach",
    });
    const result = await updateCoachProfileAction(fd);

    expect(result.ok).toBe(true);
    expect(mockCoachUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        id: mockCoachUser.id,
        organization_name: "State University",
        title: "Speed Coach",
      }),
      expect.objectContaining({ onConflict: "id" })
    );
  });
});

// ─── E. Coach — changeCoachPasswordAction ────────────────────────────────────

describe("changeCoachPasswordAction", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns error when passwords do not match", async () => {
    const { changeCoachPasswordAction } = await import("@/app/coach/settings/actions");
    const fd = makeFormData({
      currentPassword: "old12345",
      newPassword: "newpass11",
      confirmPassword: "different",
    });
    const result = await changeCoachPasswordAction(fd);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/match/i);
  });

  it("returns error when new password differs from confirm", async () => {
    const { changeCoachPasswordAction } = await import("@/app/coach/settings/actions");
    const fd = makeFormData({
      currentPassword: "old12345",
      newPassword: "newpass99",
      confirmPassword: "newpass00",
    });
    const result = await changeCoachPasswordAction(fd);
    expect(result.ok).toBe(false);
  });

  it("returns success when all valid", async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: mockCoachUser }, error: null });
    mockSignInWithPassword.mockResolvedValueOnce({ error: null });
    mockUpdateUser.mockResolvedValueOnce({ error: null });

    const { changeCoachPasswordAction } = await import("@/app/coach/settings/actions");
    const fd = makeFormData({
      currentPassword: "oldpass12",
      newPassword: "newpass99",
      confirmPassword: "newpass99",
    });
    const result = await changeCoachPasswordAction(fd);
    expect(result.ok).toBe(true);
  });
});
