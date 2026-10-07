import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGetUser = vi.hoisted(() => vi.fn());

vi.mock("@/lib/supabase/ssr", () => ({
  createSupabaseServerComponentClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
    from: vi.fn(),
  })),
}));

vi.mock("@/lib/supabase/repositories/coach-state-reader", () => ({
  readCoachStateFromDb: vi.fn(),
}));

vi.mock("@/lib/supabase/repositories/reviews", () => ({
  createCoachReview: vi.fn(),
  listRepCoachReviews: vi.fn(),
}));

vi.mock("@/lib/supabase/repositories/missions", () => ({
  createMission: vi.fn(),
  updateMission: vi.fn(),
  listAthleteMissions: vi.fn(),
}));

vi.mock("@/lib/supabase/repositories/coach-comments", () => ({
  createCoachComment: vi.fn(),
  listRepCoachComments: vi.fn(),
}));

vi.mock("@/lib/supabase/storage", () => ({
  createRepVideoSignedUrl: vi.fn(),
}));

describe("coach actions — independent role validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("rejects authenticated non-coach callers", async () => {
    mockGetUser.mockResolvedValue({
      data: {
        user: {
          id: "athlete-1",
          app_metadata: { role: "athlete" },
          user_metadata: { role: "athlete" },
        },
      },
      error: null,
    });

    const { loadCoachStateAction } = await import("@/app/coach/actions");
    await expect(loadCoachStateAction()).rejects.toThrow(/coach role required/i);
  }, 15_000);

  it("allows authenticated coach callers past the role gate", async () => {
    mockGetUser.mockResolvedValue({
      data: {
        user: {
          id: "coach-1",
          app_metadata: { role: "coach" },
          user_metadata: { role: "coach" },
        },
      },
      error: null,
    });

    const { readCoachStateFromDb } = await import(
      "@/lib/supabase/repositories/coach-state-reader"
    );
    vi.mocked(readCoachStateFromDb).mockResolvedValue(null);

    const { loadCoachStateAction } = await import("@/app/coach/actions");
    await expect(loadCoachStateAction()).resolves.toBeNull();
    expect(readCoachStateFromDb).toHaveBeenCalled();
  });
});
