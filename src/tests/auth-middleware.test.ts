/**
 * Auth middleware logic tests.
 *
 * These tests exercise the pure routing logic of the middleware — they do NOT
 * spin up a real Supabase connection. The Supabase client is mocked at the
 * module boundary so we can control what getUser() returns.
 *
 * Scenarios covered:
 *   1. Unauthenticated user accessing /app/* → redirect to /login?next=
 *   2. Unauthenticated user accessing /coach/* → redirect to /login?next=
 *   3. Athlete accessing /app/* → passes through
 *   4. Coach accessing /coach/* → passes through
 *   5. Role mismatch: coach accessing /app/* → redirect to /coach
 *   6. Role mismatch: athlete accessing /coach/* → redirect to /app
 *   7. Unauthenticated user accessing a public route → passes through
 *   8. Demo mode: all routes pass through without any auth check
 *   9. Demo mode: /demo route is accessible
 *  10. Production mode: /demo redirects to /
 *  11. Logged-in user visiting /login → redirect to role home
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";

// ─── Mock @supabase/ssr before importing middleware ───────────────────────────
//
// We intercept createServerClient so we can control getUser() responses without
// touching the network or requiring real env vars.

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

// Stub out the env helpers so we don't need real env vars in tests.
vi.mock("@/lib/supabase/env", () => ({
  getSupabaseUrl: () => "https://test.supabase.co",
  getSupabaseAnonKey: () => "test-anon-key",
}));

// Import middleware AFTER mocks are set up.
import { middleware } from "../middleware";

// ─── Helpers ─────────────────────────────────────────────────────────────────

function makeRequest(pathname: string): NextRequest {
  return new NextRequest(new URL(`http://localhost:3000${pathname}`));
}

function setDemoMode(enabled: boolean) {
  process.env.NEXT_PUBLIC_DEMO_MODE = enabled ? "true" : "false";
  if (enabled) process.env.VANTA_ALLOW_DEMO_MODE = "true";
  else delete process.env.VANTA_ALLOW_DEMO_MODE;
}

function mockUser(
  role: string | undefined,
  opts?: { enrolled?: boolean; enrollmentCompleteMeta?: boolean }
) {
  const enrolled = opts?.enrolled ?? true;
  mockProfileExists = enrolled;
  mockGetUser = async () => ({
    data: {
      user: {
        id: "user-1",
        user_metadata: role !== undefined ? { role } : {},
        app_metadata: {
          ...(role !== undefined ? { role } : {}),
          ...(opts?.enrollmentCompleteMeta
            ? { enrollment_complete: true }
            : {}),
        },
      },
    },
  });
}

function mockNoUser() {
  mockProfileExists = false;
  mockGetUser = async () => ({ data: { user: null } });
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe("middleware — production auth mode", () => {
  const originalDemo = process.env.NEXT_PUBLIC_DEMO_MODE;

  beforeEach(() => {
    setDemoMode(false);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalDemo === undefined) {
      delete process.env.NEXT_PUBLIC_DEMO_MODE;
    } else {
      process.env.NEXT_PUBLIC_DEMO_MODE = originalDemo;
    }
  });

  // 1. Unauthenticated → /app/* → redirect to login
  it("redirects unauthenticated user from /app to /login with next param", async () => {
    mockNoUser();
    const req = makeRequest("/app/capture");
    const res = await middleware(req);

    expect(res.status).toBe(307);
    const location = res.headers.get("location") ?? "";
    expect(location).toContain("/login");
    expect(location).toContain("next=%2Fapp%2Fcapture");
  });

  // 2. Unauthenticated → /coach/* → redirect to login
  it("redirects unauthenticated user from /coach to /login with next param", async () => {
    mockNoUser();
    const req = makeRequest("/coach/athletes");
    const res = await middleware(req);

    expect(res.status).toBe(307);
    const location = res.headers.get("location") ?? "";
    expect(location).toContain("/login");
    expect(location).toContain("next=%2Fcoach%2Fathletes");
  });

  // 3. Athlete → /app/* → passes through
  it("allows athlete to access /app routes", async () => {
    mockUser("athlete");
    const req = makeRequest("/app/progress");
    const res = await middleware(req);

    // 200 or no redirect
    expect(res.status).not.toBe(307);
    expect(res.status).not.toBe(302);
  });

  // 4. Coach → /coach/* → passes through
  it("allows coach to access /coach routes", async () => {
    mockUser("coach");
    const req = makeRequest("/coach/review");
    const res = await middleware(req);

    expect(res.status).not.toBe(307);
    expect(res.status).not.toBe(302);
  });

  // 5. Role mismatch: coach visiting /app → redirect to /coach
  it("redirects coach to /coach when visiting /app", async () => {
    mockUser("coach");
    const req = makeRequest("/app/capture");
    const res = await middleware(req);

    expect(res.status).toBe(307);
    const location = res.headers.get("location") ?? "";
    expect(location).toContain("/coach");
    expect(location).not.toContain("/login");
  });

  // 6. Role mismatch: athlete visiting /coach → redirect to /app
  it("redirects athlete to /app when visiting /coach", async () => {
    mockUser("athlete");
    const req = makeRequest("/coach/athletes");
    const res = await middleware(req);

    expect(res.status).toBe(307);
    const location = res.headers.get("location") ?? "";
    expect(location).toContain("/app");
    expect(location).not.toContain("/login");
  });

  // 7. Public routes pass through without auth
  it("allows unauthenticated access to public marketing routes", async () => {
    mockNoUser();
    const req = makeRequest("/beta");
    const res = await middleware(req);

    expect(res.status).not.toBe(307);
  });

  it("allows unauthenticated access to an Arena challenge invite link", async () => {
    mockNoUser();
    const res = await middleware(makeRequest("/challenge/abc123token"));
    expect(res.status).not.toBe(307);
    expect(res.status).not.toBe(302);
  });

  // 10. /demo redirects to / in production mode
  it("redirects /demo to / in production mode", async () => {
    mockNoUser();
    const req = makeRequest("/demo");
    const res = await middleware(req);

    expect(res.status).toBe(307);
    const location = res.headers.get("location") ?? "";
    expect(location).toMatch(/\/$/);
  });

  // 11. Logged-in user visiting /login → redirect to role home
  it("redirects logged-in athlete away from /login to /app", async () => {
    mockUser("athlete");
    const req = makeRequest("/login");
    const res = await middleware(req);

    expect(res.status).toBe(307);
    const location = res.headers.get("location") ?? "";
    expect(location).toContain("/app");
  });

  it("sends a logged-in athlete with a safe challenge next to that challenge", async () => {
    mockUser("athlete");
    const req = makeRequest("/login?next=/challenge/abc123");
    const res = await middleware(req);

    expect(res.status).toBe(307);
    const location = res.headers.get("location") ?? "";
    expect(location).toContain("/challenge/abc123");
    expect(location).not.toContain("evil");
  });

  it("falls back to role home when logged-in next is unsafe", async () => {
    mockUser("athlete");
    const req = makeRequest("/login?next=https://evil.example/challenge/x");
    const res = await middleware(req);

    expect(res.status).toBe(307);
    const location = res.headers.get("location") ?? "";
    expect(location.endsWith("/app") || location.includes("/app")).toBe(true);
    expect(location).not.toContain("evil.example");
  });

  it("carries a safe challenge next through invite for an incomplete athlete", async () => {
    mockUser("athlete", { enrolled: false });
    const req = makeRequest("/login?next=/challenge/abc123");
    const res = await middleware(req);

    expect(res.status).toBe(307);
    const location = res.headers.get("location") ?? "";
    expect(location).toContain("/invite");
    expect(location).toContain("next=%2Fchallenge%2Fabc123");
  });

  it("keeps logged-in athlete on /login/reset-password", async () => {
    mockUser("athlete");
    const req = makeRequest("/login/reset-password");
    const res = await middleware(req);

    expect(res.status).not.toBe(307);
    expect(res.status).not.toBe(302);
  });

  it("keeps logged-in athlete on /login/reset-password/complete", async () => {
    mockUser("athlete");
    const req = makeRequest("/login/reset-password/complete");
    const res = await middleware(req);

    expect(res.status).not.toBe(307);
    expect(res.status).not.toBe(302);
  });

  it("keeps logged-in coach on /login/reset-password", async () => {
    mockUser("coach");
    const req = makeRequest("/login/reset-password");
    const res = await middleware(req);

    expect(res.status).not.toBe(307);
    expect(res.status).not.toBe(302);
  });

  it("allows anonymous visitors to reach reset-password surfaces (completion denies without session)", async () => {
    mockNoUser();
    for (const pathname of [
      "/login/reset-password",
      "/login/reset-password/complete",
      "/forgot-password",
    ]) {
      const res = await middleware(makeRequest(pathname));
      expect(res.status).not.toBe(307);
      expect(res.status).not.toBe(302);
    }
  });

  it("still redirects logged-in users away from /login and /forgot-password", async () => {
    mockUser("athlete");
    const loginRes = await middleware(makeRequest("/login"));
    expect(loginRes.status).toBe(307);
    expect(loginRes.headers.get("location") ?? "").toContain("/app");

    const forgotRes = await middleware(makeRequest("/forgot-password"));
    expect(forgotRes.status).toBe(307);
    expect(forgotRes.headers.get("location") ?? "").toContain("/app");
  });

  it("does not weaken /app /coach /internal gates when reset exception is present", async () => {
    mockNoUser();
    for (const pathname of ["/app", "/coach", "/internal/dashboard"]) {
      const res = await middleware(makeRequest(pathname));
      expect(res.status).toBe(307);
      expect(res.headers.get("location") ?? "").toContain("/login");
    }

    mockUser("athlete");
    const coachRes = await middleware(makeRequest("/coach"));
    expect(coachRes.status).toBe(307);
    expect(coachRes.headers.get("location") ?? "").toContain("/app");

    const internalRes = await middleware(makeRequest("/internal/dashboard"));
    expect(internalRes.status).toBe(307);
    expect(internalRes.headers.get("location") ?? "").toContain("/app");
  });

  it("redirects logged-in coach away from /login to /coach", async () => {
    mockUser("coach");
    const req = makeRequest("/login");
    const res = await middleware(req);

    expect(res.status).toBe(307);
    const location = res.headers.get("location") ?? "";
    expect(location).toContain("/coach");
  });

  it("redirects logged-in admin away from /login to /internal/dashboard", async () => {
    mockUser("admin");
    const req = makeRequest("/login");
    const res = await middleware(req);

    expect(res.status).toBe(307);
    const location = res.headers.get("location") ?? "";
    expect(location).toContain("/internal/dashboard");
  });

  it("redirects unauthenticated user from /internal to /login with next param", async () => {
    mockNoUser();
    const req = makeRequest("/internal/dashboard");
    const res = await middleware(req);

    expect(res.status).toBe(307);
    const location = res.headers.get("location") ?? "";
    expect(location).toContain("/login");
    expect(location).toContain("next=%2Finternal%2Fdashboard");
  });

  it("redirects athlete to /app when visiting /internal", async () => {
    mockUser("athlete");
    const req = makeRequest("/internal/readiness");
    const res = await middleware(req);

    expect(res.status).toBe(307);
    const location = res.headers.get("location") ?? "";
    expect(location).toContain("/app");
  });

  it("redirects coach to /coach when visiting /internal", async () => {
    mockUser("coach");
    const req = makeRequest("/internal/dashboard");
    const res = await middleware(req);

    expect(res.status).toBe(307);
    const location = res.headers.get("location") ?? "";
    expect(location).toContain("/coach");
  });

  it("allows admin to access /internal routes", async () => {
    mockUser("admin");
    const req = makeRequest("/internal/dashboard");
    const res = await middleware(req);

    expect(res.status).not.toBe(307);
    expect(res.status).not.toBe(302);
  });

  it("redirects partially enrolled athlete from /app to /invite", async () => {
    mockUser("athlete", { enrolled: false });
    const req = makeRequest("/app/progress");
    const res = await middleware(req);

    expect(res.status).toBe(307);
    const location = res.headers.get("location") ?? "";
    expect(location).toContain("/invite");
  });

  it("redirects partially enrolled coach from /coach to /invite", async () => {
    mockUser("coach", { enrolled: false });
    const req = makeRequest("/coach/review");
    const res = await middleware(req);

    expect(res.status).toBe(307);
    const location = res.headers.get("location") ?? "";
    expect(location).toContain("/invite");
  });

  it("allows athlete with enrollment_complete metadata even if profile probe is empty", async () => {
    mockUser("athlete", { enrolled: false, enrollmentCompleteMeta: true });
    const req = makeRequest("/app/progress");
    const res = await middleware(req);
    expect(res.status).not.toBe(307);
    expect(res.status).not.toBe(302);
  });
});

describe("middleware — demo mode", () => {
  beforeEach(() => {
    setDemoMode(true);
    // In demo mode the mock is never called, but set a safe default.
    mockNoUser();
  });

  afterEach(() => {
    setDemoMode(false);
  });

  // 8. Demo mode bypasses auth for all routes
  it("passes through /app routes without auth in demo mode", async () => {
    const req = makeRequest("/app/capture");
    const res = await middleware(req);
    expect(res.status).not.toBe(307);
  });

  it("passes through /coach routes without auth in demo mode", async () => {
    const req = makeRequest("/coach/review");
    const res = await middleware(req);
    expect(res.status).not.toBe(307);
  });

  it("passes through /internal routes without auth in demo mode", async () => {
    const req = makeRequest("/internal/dashboard");
    const res = await middleware(req);
    expect(res.status).not.toBe(307);
  });

  // 9. /demo is accessible in demo mode
  it("allows /demo in demo mode", async () => {
    const req = makeRequest("/demo");
    const res = await middleware(req);
    expect(res.status).not.toBe(307);
  });

  it("does not bypass protected routes when demo mode is only a public flag", async () => {
    delete process.env.VANTA_ALLOW_DEMO_MODE;
    mockNoUser();
    const req = makeRequest("/app/capture");
    const res = await middleware(req);
    expect(res.status).toBe(307);
    expect(res.headers.get("location") ?? "").toContain("/login");
  });
});

describe("middleware — next param preservation", () => {
  beforeEach(() => setDemoMode(false));

  it("preserves the intended path in the next= query param on redirect", async () => {
    mockNoUser();
    const req = makeRequest("/app/session/abc-123");
    const res = await middleware(req);

    const location = res.headers.get("location") ?? "";
    expect(location).toContain("next=%2Fapp%2Fsession%2Fabc-123");
  });
});

describe("middleware — Preview auth origin isolation", () => {
  const envBackup = { ...process.env };

  beforeEach(() => {
    setDemoMode(false);
    process.env.VERCEL_ENV = "preview";
    process.env.NEXT_PUBLIC_APP_URL = "https://vanta-beta.vercel.app";
    process.env.VERCEL_URL = "vanta-preview-xyz-athleteledger.vercel.app";
  });

  afterEach(() => {
    process.env = { ...envBackup };
  });

  it("redirects Preview /app to login on the same Preview host", async () => {
    mockNoUser();
    const req = new NextRequest(
      "https://vanta-preview-xyz-athleteledger.vercel.app/app"
    );
    const res = await middleware(req);
    expect(res.status).toBe(307);
    const location = res.headers.get("location") ?? "";
    expect(location).toMatch(
      /^https:\/\/vanta-preview-xyz-athleteledger\.vercel\.app\/login/
    );
    expect(location).toContain("next=%2Fapp");
    expect(location).not.toContain("vanta-beta.vercel.app");
  });

  it("redirects Preview /coach to login on the same Preview host", async () => {
    mockNoUser();
    const req = new NextRequest(
      "https://vanta-preview-xyz-athleteledger.vercel.app/coach"
    );
    const res = await middleware(req);
    const location = res.headers.get("location") ?? "";
    expect(location).toMatch(
      /^https:\/\/vanta-preview-xyz-athleteledger\.vercel\.app\/login/
    );
    expect(location).not.toContain("vanta-beta.vercel.app");
  });
});
