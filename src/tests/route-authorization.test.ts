/**
 * Route authorization smoke: middleware role gates and mutating API auth expectations.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { mockGetUser } = vi.hoisted(() => ({
  mockGetUser: vi.fn(),
}));

vi.mock("@/lib/supabase/ssr", () => ({
  createSupabaseMiddlewareClient: () => ({
    auth: { getUser: mockGetUser },
  }),
  createSupabaseServerComponentClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
  })),
}));

describe("middleware route authorization", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_DEMO_MODE = "false";
    delete process.env.VERCEL_ENV;
  });

  it("sends unauthenticated /app traffic to login", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null });
    const { middleware } = await import("@/middleware");
    const req = new NextRequest("http://localhost:3000/app");
    const res = await middleware(req);
    expect(res.headers.get("location")).toContain("/login");
  }, 45_000);

  it("rejects an unauthenticated server action instead of redirecting it", async () => {
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null });
    const { middleware } = await import("@/middleware");
    const req = new NextRequest("http://localhost:3000/app/grade", {
      method: "POST",
      headers: { "next-action": "capture" },
    });
    const res = await middleware(req);
    expect(res.status).toBe(401);
    expect(res.headers.get("location")).toBeNull();
  });

  it("blocks athlete JWT from /coach", async () => {
    mockGetUser.mockResolvedValue({
      data: {
        user: {
          id: "a1",
          app_metadata: { role: "athlete" },
          user_metadata: {},
        },
      },
      error: null,
    });
    const { middleware } = await import("@/middleware");
    const req = new NextRequest("http://localhost:3000/coach");
    const res = await middleware(req);
    expect(res.headers.get("location")).toMatch(/\/app/);
  });

  it("blocks coach JWT from /app", async () => {
    mockGetUser.mockResolvedValue({
      data: {
        user: {
          id: "c1",
          app_metadata: { role: "coach" },
          user_metadata: {},
        },
      },
      error: null,
    });
    const { middleware } = await import("@/middleware");
    const req = new NextRequest("http://localhost:3000/app/settings");
    const res = await middleware(req);
    expect(res.headers.get("location")).toMatch(/\/coach/);
  });
});
