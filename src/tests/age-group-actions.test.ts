/**
 * saveAgeGroupAction: saves the age group once, keeps the other settings,
 * and refuses without a session, a profile, or when one is already on file.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  user: { id: "u1" } as { id: string } | null,
  profile: { settings: { theme: "dark" } } as { settings: unknown } | null,
  update: vi.fn(),
}));

vi.mock("@/lib/server/rate-limit", () => ({
  RATE_LIMITS: { athleteHouzeLink: {} },
  checkRateLimit: () => ({ allowed: true }),
}));
vi.mock("@/lib/supabase/ssr", () => ({
  createSupabaseServerComponentClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user }, error: null }) },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: state.profile }) }) }),
      update: (values: unknown) => {
        state.update(values);
        return { eq: () => ({ select: async () => ({ data: [{ id: "u1" }], error: null }) }) };
      },
    }),
  }),
}));

import { saveAgeGroupAction } from "@/app/app/age-group-actions";

function form(values: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(values)) fd.set(k, v);
  return fd;
}

afterEach(() => {
  state.user = { id: "u1" };
  state.profile = { settings: { theme: "dark" } };
  state.update.mockReset();
});

describe("saveAgeGroupAction", () => {
  it("saves 18 or older and keeps the other settings", async () => {
    expect(await saveAgeGroupAction(form({ ageBand: "18_plus" }))).toEqual({ ok: true, ageBand: "18_plus" });
    expect(state.update).toHaveBeenCalledWith({
      settings: { theme: "dark", age_band: "18_plus", guardian_email: null, guardian_attestation_at: null },
    });
  });

  it("never changes an age group already on file", async () => {
    state.profile = { settings: { age_band: "18_plus" } };
    const res = await saveAgeGroupAction(form({ ageBand: "18_plus" }));
    expect(res.ok).toBe(false);
    expect(state.update).not.toHaveBeenCalled();
  });

  it("needs a guardian for 13 to 17", async () => {
    const res = await saveAgeGroupAction(form({ ageBand: "16_to_17" }));
    expect(res.ok).toBe(false);
    expect(state.update).not.toHaveBeenCalled();
  });

  it("refuses without a session or a profile", async () => {
    state.user = null;
    expect((await saveAgeGroupAction(form({ ageBand: "18_plus" }))).ok).toBe(false);
    state.user = { id: "u1" };
    state.profile = null;
    const res = await saveAgeGroupAction(form({ ageBand: "18_plus" }));
    expect(res).toEqual({ ok: false, error: "Save your profile in Settings first, then add your age group." });
    expect(state.update).not.toHaveBeenCalled();
  });
});
