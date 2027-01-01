/**
 * Solo mode: who counts as solo (no active team, read only), the switch, the
 * sport list and the setup choices kept in this browser.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

const supa = vi.hoisted(() => ({ client: null as unknown, create: vi.fn() }));
vi.mock("@/lib/supabase/ssr", () => ({ createSupabaseServerComponentClient: () => supa.create() }));

afterEach(() => {
  vi.unstubAllEnvs();
  supa.create.mockReset();
});

function fakeClient(opts: { role?: string | null; rows?: unknown[]; teamError?: boolean; noUser?: boolean }) {
  const calls: string[] = [];
  const chain = {
    select: (c: string) => (calls.push(`select:${c}`), chain),
    eq: (k: string, v: unknown) => (calls.push(`eq:${k}=${String(v)}`), chain),
    limit: async () => ({ data: opts.rows ?? [], error: opts.teamError ? { message: "x" } : null }),
    insert: () => {
      throw new Error("no writes");
    },
    update: () => {
      throw new Error("no writes");
    },
  };
  return {
    calls,
    client: {
      auth: {
        getUser: async () => ({
          data: { user: opts.noUser ? null : { id: "u1", app_metadata: { role: opts.role ?? "athlete" }, user_metadata: {} } },
          error: null,
        }),
      },
      from: (t: string) => (calls.push(`from:${t}`), chain),
    },
  };
}

async function soloStatus(env: Record<string, string>) {
  vi.resetModules();
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  const mod = await import("@/app/app/solo-actions");
  return mod.getSoloStatusAction();
}

const ON = { NEXT_PUBLIC_ENABLE_SOLO_MODE: "true", NEXT_PUBLIC_DEMO_MODE: "false" };

describe("getSoloStatusAction", () => {
  it("is off by default and never touches the database", async () => {
    expect(await soloStatus({ NEXT_PUBLIC_ENABLE_SOLO_MODE: "" })).toEqual({ solo: false });
    expect(supa.create).not.toHaveBeenCalled();
  });

  it("is off in demo mode", async () => {
    expect(await soloStatus({ NEXT_PUBLIC_ENABLE_SOLO_MODE: "true", NEXT_PUBLIC_DEMO_MODE: "true" })).toEqual({ solo: false });
  });

  it("is solo for an athlete with no active team, reading only team_athletes", async () => {
    const f = fakeClient({ rows: [] });
    supa.create.mockResolvedValue(f.client);
    expect(await soloStatus(ON)).toEqual({ solo: true, teamAthlete: false });
    expect(f.calls).toEqual(["from:team_athletes", "select:id", "eq:athlete_id=u1", "eq:is_active=true"]);
  });

  it("is not solo for an athlete on a team, but marks them for Train on my own", async () => {
    supa.create.mockResolvedValue(fakeClient({ rows: [{ id: "t" }] }).client);
    expect(await soloStatus(ON)).toEqual({ solo: false, teamAthlete: true });
  });

  it("falls back to the coach flow for coaches, no user, a read error or a throw", async () => {
    supa.create.mockResolvedValue(fakeClient({ role: "coach" }).client);
    expect(await soloStatus(ON)).toEqual({ solo: false });
    supa.create.mockResolvedValue(fakeClient({ noUser: true }).client);
    expect(await soloStatus(ON)).toEqual({ solo: false });
    supa.create.mockResolvedValue(fakeClient({ teamError: true }).client);
    expect(await soloStatus(ON)).toEqual({ solo: false });
    supa.create.mockRejectedValue(new Error("offline"));
    expect(await soloStatus(ON)).toEqual({ solo: false });
  });
});

describe("training sports", () => {
  it("lists Any, then football, basketball, volleyball, baseball, softball, track and soccer in order", async () => {
    const { ideaSports, ideasForSport } = await import("@/lib/movement-lab/challenges");
    const sports = ideaSports();
    expect(sports.slice(0, 8)).toEqual(["Any", "Football", "Basketball", "Volleyball", "Baseball", "Softball", "Track", "Soccer"]);
    for (const sport of ["Basketball", "Volleyball", "Baseball", "Softball", "Track", "Soccer"]) {
      expect(ideasForSport(sport).length, sport).toBeGreaterThanOrEqual(3);
    }
  });

  it("gives every solo sport a first session that exists", async () => {
    const { getIdea } = await import("@/lib/movement-lab/challenges");
    const { FIRST_SESSION_IDEA, movementLabHref } = await import("@/lib/solo/profile");
    const { SOLO_SPORT_CHOICES } = await import("@/lib/solo/sports");
    for (const sport of SOLO_SPORT_CHOICES) {
      expect(getIdea(FIRST_SESSION_IDEA[sport]), sport).toBeTruthy();
    }
    expect(movementLabHref("Just fitness")).toBe("/app/grade/movement-lab?sport=Any&idea=bodyweight-squat");
    expect(movementLabHref("Basketball", null)).toBe("/app/grade/movement-lab?sport=Basketball");
  });
});

describe("solo profile", () => {
  it("saves and loads the three choices, and rejects anything else", async () => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
        removeItem: (k: string) => void store.delete(k),
      },
    });
    const { saveSoloProfile, loadSoloProfile, clearSoloProfile, parseSoloProfile } = await import("@/lib/solo/profile");
    saveSoloProfile({ sport: "Volleyball", goal: "compete", music: "hype" }, new Date("2026-12-30T00:00:00Z"));
    expect(loadSoloProfile()).toMatchObject({ sport: "Volleyball", goal: "compete", music: "hype" });
    expect(parseSoloProfile('{"sport":"Curling","goal":"compete","music":"hype"}')).toBeNull();
    expect(parseSoloProfile("not json")).toBeNull();
    clearSoloProfile();
    expect(loadSoloProfile()).toBeNull();
    vi.unstubAllGlobals();
  });
});

describe("rep history status in solo mode", () => {
  it("reads a review rep as provisional, not as waiting on a coach", async () => {
    const { repHistoryStatus } = await import("@/lib/analysis/rep-history-status");
    const base = { analysisStatus: "completed", hasScore: true, requiresCoachReview: true } as const;
    expect(repHistoryStatus(base as never).label).toBe("Needs coach review");
    expect(repHistoryStatus({ ...base, solo: true } as never).label).toBe("Provisional grade");
    expect(repHistoryStatus({ ...base, hasScore: false, solo: true } as never).label).toBe("Couldn't grade");
  });
});
