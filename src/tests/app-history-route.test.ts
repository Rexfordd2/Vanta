/**
 * /app/history route tests.
 *
 * `/app/history` used to return an authenticated 404 because the athlete
 * rep-history surface actually lives at `/app/progress` (its bottom-tab label
 * is "History"). The route now resolves to a durable authenticated redirect.
 *
 * Covered here:
 *   1. The route module exists and redirects to /app/progress.
 *   2. Unauthenticated traffic is sent to /login?next=/app/history, never to
 *      the redirect itself.
 *   3. An enrolled athlete passes the middleware gate on /app/history.
 *   4. A coach JWT is bounced to /coach rather than reaching athlete history.
 *   5. Navigation still points at the canonical /app/progress path.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

type GetUserResult = {
  data: {
    user: {
      id?: string;
      user_metadata: { role?: string };
      app_metadata?: { role?: string; enrollment_complete?: boolean };
    } | null;
  };
};

let mockGetUser: () => Promise<GetUserResult>;
let mockProfileExists = true;

vi.mock("@supabase/ssr", () => ({
  createServerClient: () => ({
    auth: {
      getUser: () => mockGetUser(),
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({
            data: mockProfileExists ? { id: "profile-1" } : null,
            error: null,
          }),
        }),
      }),
    }),
  }),
}));

vi.mock("@/lib/supabase/env", () => ({
  getSupabaseUrl: () => "https://test.supabase.co",
  getSupabaseAnonKey: () => "test-anon-key",
}));

class RedirectSignal extends Error {
  constructor(readonly target: string) {
    super(`redirect:${target}`);
  }
}

vi.mock("next/navigation", () => ({
  redirect: (target: string) => {
    throw new RedirectSignal(target);
  },
}));

import { middleware } from "../middleware";
import HistoryPage from "@/app/app/history/page";
import { metadata as historyMetadata } from "@/app/app/history/page";
import { BRAND } from "@/config/brand";
import { getAthleteTabHub } from "@/components/nav/athlete-route-active";

function makeRequest(pathname: string): NextRequest {
  return new NextRequest(new URL(`http://localhost:3000${pathname}`));
}

function mockAthlete() {
  mockProfileExists = true;
  mockGetUser = async () => ({
    data: {
      user: {
        id: "athlete-1",
        user_metadata: { role: "athlete" },
        app_metadata: { role: "athlete", enrollment_complete: true },
      },
    },
  });
}

function mockCoach() {
  mockProfileExists = true;
  mockGetUser = async () => ({
    data: {
      user: {
        id: "coach-1",
        user_metadata: { role: "coach" },
        app_metadata: { role: "coach", enrollment_complete: true },
      },
    },
  });
}

function mockNoUser() {
  mockProfileExists = false;
  mockGetUser = async () => ({ data: { user: null } });
}

describe("/app/history route repair", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_DEMO_MODE = "false";
    delete process.env.VERCEL_ENV;
  });

  it("redirects to the canonical /app/progress history surface", () => {
    expect(() => HistoryPage()).toThrowError(RedirectSignal);
    try {
      HistoryPage();
    } catch (error) {
      expect((error as RedirectSignal).target).toBe("/app/progress");
    }
  });

  it("titles the route with the same label the nav uses for history", () => {
    expect(historyMetadata.title).toBe(BRAND.nav.athlete.progress);
    expect(BRAND.nav.athlete.progress).toBe("History");
  });

  it("sends unauthenticated /app/history traffic to login with a next param", async () => {
    mockNoUser();
    const res = await middleware(makeRequest("/app/history"));
    const location = res.headers.get("location");
    expect(location).toContain("/login");
    expect(location).toContain("next=%2Fapp%2Fhistory");
  });

  it("lets an enrolled athlete through to the history redirect", async () => {
    mockAthlete();
    const res = await middleware(makeRequest("/app/history"));
    expect(res.headers.get("location")).toBeNull();
    expect(res.status).toBe(200);
  });

  it("keeps a coach JWT out of the athlete history route", async () => {
    mockCoach();
    const res = await middleware(makeRequest("/app/history"));
    expect(res.headers.get("location")).toMatch(/\/coach/);
  });

  it("resolves the progress hub for the canonical history destination", () => {
    expect(getAthleteTabHub("/app/progress", false)).toBe("progress");
  });
});
