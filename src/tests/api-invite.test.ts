import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockAuthGetUser,
  mockDeliver,
  mockUpdateUserById,
  mockTeamCoachesResult,
  mockExistingProfile,
  mockExistingMembership,
  mockCreateEnrollmentInvitation,
  mockMarkInvitationDelivery,
} = vi.hoisted(() => ({
  mockAuthGetUser: vi.fn(),
  mockDeliver: vi.fn(),
  mockUpdateUserById: vi.fn(),
  mockTeamCoachesResult: vi.fn(),
  mockExistingProfile: vi.fn(),
  mockExistingMembership: vi.fn(),
  mockCreateEnrollmentInvitation: vi.fn(),
  mockMarkInvitationDelivery: vi.fn(),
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
}));

vi.mock("@/lib/auth/clerk-invite-delivery", () => ({
  deliverClerkEnrollmentInvite: mockDeliver,
}));

vi.mock("@/lib/supabase/ssr", () => ({
  createSupabaseServerComponentClient: vi.fn(async () => ({
    auth: {
      getUser: mockAuthGetUser,
    },
    from: (table: string) => {
      if (table !== "team_coaches") {
        throw new Error(`Unexpected table ${table}`);
      }
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              order: async () => mockTeamCoachesResult(),
            }),
          }),
        }),
      };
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
            ilike: () => ({
              maybeSingle: async () => ({
                data: mockExistingProfile(),
                error: null,
              }),
            }),
          }),
        };
      }

      if (table === "team_athletes") {
        return {
          select: () => ({
            eq: () => ({
              eq: () => ({
                in: () => ({
                  limit: () => ({
                    maybeSingle: async () => ({
                      data: mockExistingMembership(),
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

import { POST } from "@/app/api/invite/route";

describe("POST /api/invite", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_APP_URL = "http://localhost:3000";
    mockAuthGetUser.mockResolvedValue({
      data: { user: { id: "coach-1", app_metadata: { role: "coach" } } },
      error: null,
    });
    mockTeamCoachesResult.mockReturnValue({
      data: [{ team_id: "team-1" }],
      error: null,
    });
    mockExistingProfile.mockReturnValue(null);
    mockExistingMembership.mockReturnValue(null);
    mockDeliver.mockResolvedValue({
      ok: true,
      alreadyHadClerkAccount: false,
    });
    mockUpdateUserById.mockResolvedValue({ data: null, error: null });
    mockCreateEnrollmentInvitation.mockResolvedValue({
      ok: true,
      invitation: {
        id: "enrollment-1",
        email: "athlete@example.com",
        role: "athlete",
        expires_at: new Date(Date.now() + 86_400_000).toISOString(),
      },
      rawToken: "a".repeat(64),
    });
    mockMarkInvitationDelivery.mockResolvedValue(undefined);
  });

  afterEach(() => {
    delete process.env.NEXT_PUBLIC_APP_URL;
  });

  it("returns invalid_email for malformed payload", async () => {
    const request = new Request("http://localhost:3000/api/invite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "not-an-email" }),
    });
    const response = await POST(request as never);
    const body = await response.json();

    expect(response.status).toBe(400);
    expect(body.state).toBe("invalid_email");
    expect(mockDeliver).not.toHaveBeenCalled();
  });

  it("ignores client-supplied role escalation attempts", async () => {
    const request = new Request("http://localhost:3000/api/invite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "athlete@example.com", role: "admin" }),
    });
    const response = await POST(request as never);
    expect(response.status).toBe(200);
    expect(mockCreateEnrollmentInvitation).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ role: "athlete", email: "athlete@example.com" })
    );
    expect(mockDeliver).toHaveBeenCalledWith(
      expect.objectContaining({ email: "athlete@example.com" })
    );
    expect(JSON.stringify(mockDeliver.mock.calls[0]?.[0])).not.toMatch(/admin/);
  });

  it("denies athlete callers from creating invitations", async () => {
    mockAuthGetUser.mockResolvedValueOnce({
      data: {
        user: {
          id: "athlete-1",
          app_metadata: { role: "athlete" },
          user_metadata: { role: "athlete" },
        },
      },
      error: null,
    });

    const request = new Request("http://localhost:3000/api/invite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "athlete@example.com" }),
    });
    const response = await POST(request as never);
    const body = await response.json();

    expect(response.status).toBe(403);
    expect(body.invited).toBe(false);
    expect(String(body.message)).toMatch(/only coaches/i);
    expect(mockDeliver).not.toHaveBeenCalled();
  });

  it("denies coach-to-coach invitation attempts (server binds athlete role)", async () => {
    const request = new Request("http://localhost:3000/api/invite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "coach.peer@example.com", role: "coach" }),
    });
    const response = await POST(request as never);
    expect(response.status).toBe(200);
    expect(mockCreateEnrollmentInvitation).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ role: "athlete", email: "coach.peer@example.com" })
    );
    expect(mockDeliver).toHaveBeenCalledWith(
      expect.objectContaining({ email: "coach.peer@example.com" })
    );
  });

  it("returns already_connected when athlete is already on the coach roster", async () => {
    mockExistingProfile.mockReturnValue({ id: "athlete-1" });
    mockExistingMembership.mockReturnValue({ id: "membership-1" });

    const request = new Request("http://localhost:3000/api/invite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "athlete@example.com" }),
    });
    const response = await POST(request as never);
    const body = await response.json();

    expect(response.status).toBe(409);
    expect(body.state).toBe("already_connected");
    expect(mockDeliver).not.toHaveBeenCalled();
  });

  it("returns 403 when coach has no active team (roster gate)", async () => {
    mockTeamCoachesResult.mockReturnValueOnce({
      data: [],
      error: null,
    });

    const request = new Request("http://localhost:3000/api/invite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "athlete@example.com" }),
    });
    const response = await POST(request as never);
    const body = await response.json();

    expect(response.status).toBe(403);
    expect(body.invited).toBe(false);
    expect(String(body.message)).toMatch(/active team/i);
    expect(mockDeliver).not.toHaveBeenCalled();
  });

  it("denies forged coach user_metadata when trusted role is absent", async () => {
    mockAuthGetUser.mockResolvedValueOnce({
      data: {
        user: {
          id: "coach-a",
          app_metadata: {},
          user_metadata: { role: "coach" },
        },
      },
      error: null,
    });

    const request = new Request("http://localhost:3000/api/invite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "athlete@example.com" }),
    });
    const response = await POST(request as never);
    const body = await response.json();

    expect(response.status).toBe(403);
    expect(body.invited).toBe(false);
    expect(mockDeliver).not.toHaveBeenCalled();
  });

  it("returns success when invite is sent", async () => {
    const request = new Request("http://localhost:3000/api/invite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "athlete@example.com" }),
    });
    const response = await POST(request as never);
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.state).toBe("success");
    expect(body.invited).toBe(true);
    expect(mockCreateEnrollmentInvitation).toHaveBeenCalledOnce();
    expect(mockDeliver).toHaveBeenCalledOnce();
    expect(mockDeliver).toHaveBeenCalledWith({
      email: "athlete@example.com",
      redirectUrl: "http://localhost:3000/auth/clerk/continue?next=%2Finvite",
    });
    expect(mockUpdateUserById).not.toHaveBeenCalled();
  });

  it("fails closed when Clerk delivery fails", async () => {
    mockDeliver.mockResolvedValueOnce({
      ok: false,
      code: "provider_failure",
      message: "down",
    });
    const request = new Request("http://localhost:3000/api/invite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "athlete@example.com" }),
    });
    const response = await POST(request as never);
    const body = await response.json();
    expect(response.status).toBe(502);
    expect(body.state).toBe("provider_failure");
    expect(body.invited).toBe(false);
    expect(mockMarkInvitationDelivery).toHaveBeenCalledWith(
      expect.anything(),
      "enrollment-1",
      expect.objectContaining({
        status: "provider_failure",
        errorCode: "provider_failure",
      })
    );
  });

  it("keeps an existing Clerk account and does not require a GoTrue user", async () => {
    mockDeliver.mockResolvedValueOnce({
      ok: true,
      alreadyHadClerkAccount: true,
    });
    const request = new Request("http://localhost:3000/api/invite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "athlete@example.com" }),
    });
    const response = await POST(request as never);
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.state).toBe("success");
    expect(mockUpdateUserById).not.toHaveBeenCalled();
    expect(mockMarkInvitationDelivery).toHaveBeenCalledWith(
      expect.anything(),
      "enrollment-1",
      expect.objectContaining({ status: "sent" })
    );
  });

  it("returns provider_failure when NEXT_PUBLIC_APP_URL is missing", async () => {
    delete process.env.NEXT_PUBLIC_APP_URL;
    delete process.env.VERCEL_ENV;
    delete process.env.VERCEL_URL;
    const request = new Request("http://localhost:3000/api/invite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "athlete@example.com" }),
    });

    const response = await POST(request as never);
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body.state).toBe("provider_failure");
    expect(mockDeliver).not.toHaveBeenCalled();
  });

  it("refuses malformed NEXT_PUBLIC_APP_URL with label prefix", async () => {
    process.env.NEXT_PUBLIC_APP_URL = "Site URL: https://vanta-beta.vercel.app";
    delete process.env.VERCEL_ENV;
    delete process.env.VERCEL_URL;
    const request = new Request("http://localhost:3000/api/invite", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "athlete@example.com" }),
    });

    const response = await POST(request as never);
    const body = await response.json();

    expect(response.status).toBe(503);
    expect(body.state).toBe("provider_failure");
    expect(String(body.message)).toMatch(
      /trusted application origin|NEXT_PUBLIC_APP_URL/i
    );
    expect(mockDeliver).not.toHaveBeenCalled();
  });
});
