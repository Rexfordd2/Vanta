import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockAuthGetUser,
  mockDeliver,
  mockUpdateUserById,
  mockCreateEnrollmentInvitation,
  mockMarkInvitationDelivery,
  mockProfilesMaybeSingle,
  mockTeamCoachesMaybeSingle,
} = vi.hoisted(() => ({
  mockAuthGetUser: vi.fn(),
  mockDeliver: vi.fn(),
  mockUpdateUserById: vi.fn(),
  mockCreateEnrollmentInvitation: vi.fn(),
  mockMarkInvitationDelivery: vi.fn(),
  mockProfilesMaybeSingle: vi.fn(),
  mockTeamCoachesMaybeSingle: vi.fn(),
}));

vi.mock("@/lib/server/durable-rate-limit", () => ({
  checkDurableRateLimit: vi.fn(async () => ({ allowed: true })),
  DURABLE_AUTH_LIMITS: {
    inviteCreate: { name: "invite-create", windowMs: 60_000, maxRequests: 10 },
  },
}));

vi.mock("@/lib/auth/enrollment-invitations", () => ({
  createEnrollmentInvitation: mockCreateEnrollmentInvitation,
  markInvitationDelivery: mockMarkInvitationDelivery,
  revokeEnrollmentInvitation: vi.fn(),
}));

vi.mock("@/lib/auth/clerk-invite-delivery", () => ({
  deliverClerkEnrollmentInvite: mockDeliver,
}));

vi.mock("@/lib/supabase/ssr", () => ({
  createSupabaseServerComponentClient: vi.fn(async () => ({
    auth: {
      getUser: mockAuthGetUser,
    },
  })),
}));

vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdminClient: vi.fn(() => ({
    auth: {
      admin: {
        inviteUserByEmail: mockDeliver,
        updateUserById: mockUpdateUserById,
      },
    },
    from: (table: string) => {
      if (table === "profiles") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: mockProfilesMaybeSingle(),
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "team_coaches") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                order: () => ({
                  limit: () => ({
                    maybeSingle: async () => ({
                      data: mockTeamCoachesMaybeSingle(),
                      error: null,
                    }),
                  }),
                }),
              }),
            }),
          }),
        };
      }
      throw new Error(`Unexpected admin table ${table}`);
    },
  })),
}));

import { POST } from "@/app/api/internal/enrollment-invite/route";

describe("POST /api/internal/enrollment-invite", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
    mockAuthGetUser.mockResolvedValue({
      data: {
        user: {
          id: "admin-1",
          app_metadata: { role: "admin" },
          user_metadata: {},
        },
      },
      error: null,
    });
    mockProfilesMaybeSingle.mockReturnValue({ id: "admin-1" });
    mockTeamCoachesMaybeSingle.mockReturnValue({ team_id: "team-1" });
    mockCreateEnrollmentInvitation.mockResolvedValue({
      ok: true,
      invitation: {
        id: "enrollment-admin-1",
        email: "coach@example.com",
        role: "coach",
        expires_at: new Date(Date.now() + 86_400_000).toISOString(),
      },
      rawToken: "b".repeat(64),
    });
    mockDeliver.mockResolvedValue({
      ok: true,
      alreadyHadClerkAccount: false,
    });
    mockUpdateUserById.mockResolvedValue({ data: null, error: null });
    mockMarkInvitationDelivery.mockResolvedValue(undefined);
  });

  afterEach(() => {
    delete process.env.NEXT_PUBLIC_APP_URL;
  });

  it("denies non-admin callers", async () => {
    mockAuthGetUser.mockResolvedValueOnce({
      data: {
        user: {
          id: "coach-1",
          app_metadata: { role: "coach" },
        },
      },
      error: null,
    });
    const request = new Request(
      "http://localhost:3000/api/internal/enrollment-invite",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "coach@example.com", role: "coach" }),
      }
    );
    const response = await POST(request as never);
    expect(response.status).toBe(403);
    expect(mockDeliver).not.toHaveBeenCalled();
  });

  it("allows admin coach invitation through Clerk with the server role", async () => {
    const request = new Request(
      "http://localhost:3000/api/internal/enrollment-invite",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "coach@example.com",
          role: "coach",
          // Client cannot escalate to admin.
          requestedRole: "admin",
        }),
      }
    );
    const response = await POST(request as never);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.role).toBe("coach");
    expect(mockCreateEnrollmentInvitation).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ role: "coach", email: "coach@example.com" })
    );
    expect(mockDeliver).toHaveBeenCalledWith(
      expect.objectContaining({ email: "coach@example.com" })
    );
    expect(JSON.stringify(mockDeliver.mock.calls[0]?.[0])).not.toMatch(/"role"/);
  });

  it("binds athlete invitation email and roster coach server-side", async () => {
    mockCreateEnrollmentInvitation.mockResolvedValueOnce({
      ok: true,
      invitation: {
        id: "enrollment-athlete-1",
        email: "athlete@example.com",
        role: "athlete",
        expires_at: new Date(Date.now() + 86_400_000).toISOString(),
      },
      rawToken: "c".repeat(64),
    });

    const request = new Request(
      "http://localhost:3000/api/internal/enrollment-invite",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: "athlete@example.com",
          role: "athlete",
          coachId: "11111111-1111-4111-8111-111111111111",
        }),
      }
    );
    const response = await POST(request as never);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.role).toBe("athlete");
    expect(mockCreateEnrollmentInvitation).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        email: "athlete@example.com",
        role: "athlete",
        teamId: "team-1",
      })
    );
    expect(mockDeliver).toHaveBeenCalledWith(
      expect.objectContaining({ email: "athlete@example.com" })
    );
  });

  it("reports operator invite incomplete when Clerk delivery fails", async () => {
    mockDeliver.mockResolvedValueOnce({
      ok: false,
      code: "provider_failure",
      message: "synthetic failure",
    });
    const request = new Request("http://localhost:3000/api/internal/enrollment-invite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "coach@example.com", role: "coach" }),
    });
    const response = await POST(request as never);
    expect(response.status).toBe(502);
    expect((await response.json()).ok).toBe(false);
  });

  it("rejects invalid roles (no public role selection path)", async () => {
    const request = new Request(
      "http://localhost:3000/api/internal/enrollment-invite",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "x@example.com", role: "admin" }),
      }
    );
    const response = await POST(request as never);
    expect(response.status).toBe(400);
    expect(mockDeliver).not.toHaveBeenCalled();
  });
});
