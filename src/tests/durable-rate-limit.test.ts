import { beforeEach, describe, expect, it, vi } from "vitest";

const mockUpsert = vi.fn();
const mockSelectMaybeSingle = vi.fn();
const mockUpdateMaybeSingle = vi.fn();

vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdminClient: vi.fn(() => ({
    from: (table: string) => {
      if (table !== "auth_abuse_limits") {
        throw new Error(`unexpected ${table}`);
      }
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              maybeSingle: mockSelectMaybeSingle,
            }),
          }),
        }),
        upsert: mockUpsert,
        update: () => ({
          eq: () => ({
            eq: () => ({
              eq: () => ({
                select: () => ({
                  maybeSingle: mockUpdateMaybeSingle,
                }),
              }),
            }),
          }),
        }),
      };
    },
  })),
}));

describe("durable-rate-limit", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUpsert.mockResolvedValue({ error: null });
    mockUpdateMaybeSingle.mockResolvedValue({
      data: { hit_count: 2 },
      error: null,
    });
  });

  it("allows first request in a window and upserts durable counter", async () => {
    mockSelectMaybeSingle.mockResolvedValueOnce({ data: null, error: null });
    const { checkDurableRateLimit, DURABLE_AUTH_LIMITS } = await import(
      "@/lib/server/durable-rate-limit"
    );
    const result = await checkDurableRateLimit(
      "invite:coach-1",
      DURABLE_AUTH_LIMITS.inviteCreate
    );
    expect(result.allowed).toBe(true);
    expect(mockUpsert).toHaveBeenCalledOnce();
  });

  it("denies when durable hit_count is at max", async () => {
    mockSelectMaybeSingle.mockResolvedValueOnce({
      data: {
        bucket: "invite-create",
        rate_key: "abc",
        window_start: new Date().toISOString(),
        hit_count: 10,
      },
      error: null,
    });
    const { checkDurableRateLimit, DURABLE_AUTH_LIMITS } = await import(
      "@/lib/server/durable-rate-limit"
    );
    const result = await checkDurableRateLimit(
      "invite:coach-1",
      DURABLE_AUTH_LIMITS.inviteCreate
    );
    expect(result.allowed).toBe(false);
    if (!result.allowed) {
      expect(result.retryAfterSec).toBeGreaterThan(0);
    }
  });

  it("uses hashed keys so two emails normalize to one identity", async () => {
    mockSelectMaybeSingle.mockResolvedValue({ data: null, error: null });
    const { checkDurableRateLimit, DURABLE_AUTH_LIMITS } = await import(
      "@/lib/server/durable-rate-limit"
    );
    await checkDurableRateLimit(
      "reset:Coach@Example.com",
      DURABLE_AUTH_LIMITS.passwordReset
    );
    await checkDurableRateLimit(
      "reset:coach@example.com",
      DURABLE_AUTH_LIMITS.passwordReset
    );
    const firstKey = mockUpsert.mock.calls[0]?.[0]?.rate_key;
    const secondKey = mockUpsert.mock.calls[1]?.[0]?.rate_key;
    expect(firstKey).toBe(secondKey);
    expect(String(firstKey)).not.toContain("@");
  });
});
