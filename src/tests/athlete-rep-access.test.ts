import { beforeEach, describe, expect, it, vi } from "vitest";

const mockCreateSupabaseServerComponentClient = vi.fn();
const mockRedirect = vi.fn();
const mockNotFound = vi.fn();

vi.mock("@/lib/supabase/ssr", () => ({
  createSupabaseServerComponentClient: () => mockCreateSupabaseServerComponentClient(),
}));

vi.mock("next/navigation", () => ({
  redirect: (...args: unknown[]) => mockRedirect(...args),
  notFound: () => mockNotFound(),
}));

import { requireAthleteRepAccessOr404 } from "@/lib/server/athlete-rep-access";

function makeSupabaseMock({
  userId,
  rep,
}: {
  userId: string | null;
  rep: { id: string; athlete_id: string } | null;
}) {
  return {
    auth: {
      getUser: vi.fn().mockResolvedValue({
        data: {
          user: userId ? { id: userId } : null,
        },
        error: null,
      }),
    },
    from: vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            maybeSingle: vi.fn().mockResolvedValue({ data: rep, error: null }),
          }),
        }),
      }),
    }),
  };
}

describe("requireAthleteRepAccessOr404", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRedirect.mockImplementation(() => {
      throw new Error("REDIRECT");
    });
    mockNotFound.mockImplementation(() => {
      throw new Error("NOT_FOUND");
    });
  });

  it("allows access when authenticated athlete owns the rep", async () => {
    mockCreateSupabaseServerComponentClient.mockResolvedValue(
      makeSupabaseMock({
        userId: "athlete-1",
        rep: { id: "rep-1", athlete_id: "athlete-1" },
      })
    );

    const out = await requireAthleteRepAccessOr404("rep-1", "/app/result/rep-1");

    expect(out).toEqual({ userId: "athlete-1" });
    expect(mockRedirect).not.toHaveBeenCalled();
    expect(mockNotFound).not.toHaveBeenCalled();
  });

  it("redirects anonymous users to login with next path", async () => {
    mockCreateSupabaseServerComponentClient.mockResolvedValue(
      makeSupabaseMock({
        userId: null,
        rep: null,
      })
    );

    await expect(
      requireAthleteRepAccessOr404("rep-1", "/app/result/rep-1")
    ).rejects.toThrow("REDIRECT");
    expect(mockRedirect).toHaveBeenCalledWith("/login?next=%2Fapp%2Fresult%2Frep-1");
  });

  it("returns 404 when authenticated user does not own rep", async () => {
    mockCreateSupabaseServerComponentClient.mockResolvedValue(
      makeSupabaseMock({
        userId: "athlete-2",
        rep: null,
      })
    );

    await expect(
      requireAthleteRepAccessOr404("rep-1", "/app/result/rep-1")
    ).rejects.toThrow("NOT_FOUND");
    expect(mockNotFound).toHaveBeenCalled();
  });
});
