import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Report actions are read-only and scoped to the signed-in athlete: another athlete's
 * attempt reads as not found, nothing is written, and no email is ever returned as a name.
 */

const h = vi.hoisted(() => ({
  flags: { v2MotionCapture: true },
  user: { id: "athlete-1" } as { id: string } | null,
  rows: new Map<string, Record<string, unknown>>(),
  profiles: new Map<string, { display_name?: string | null; full_name?: string | null }>(),
  writes: [] as string[],
  filters: [] as Array<[string, string, unknown]>,
}));

vi.mock("@/config/feature-flags", () => ({ FLAGS: h.flags }));

vi.mock("@/lib/supabase/ssr", () => ({
  createSupabaseServerComponentClient: vi.fn(async () => ({
    auth: { getUser: async () => (h.user ? { data: { user: h.user }, error: null } : { data: { user: null }, error: new Error("no session") }) },
    from: (table: string) => {
      const conds: Record<string, unknown> = {};
      const q = {
        select: () => q,
        eq: (col: string, val: unknown) => {
          conds[col] = val;
          h.filters.push([table, col, val]);
          return q;
        },
        maybeSingle: async () => {
          if (table === "challenge_attempts") {
            const row = h.rows.get(String(conds.id));
            // Same rule as row-level security: only the owner's row comes back.
            return { data: row && row.athlete_id === conds.athlete_id ? row : null };
          }
          const p = h.profiles.get(String(conds.id));
          if (table === "athlete_profiles") return { data: p ? { display_name: p.display_name ?? null } : null };
          if (table === "profiles") return { data: p ? { full_name: p.full_name ?? null } : null };
          return { data: null };
        },
        update: () => {
          h.writes.push(table);
          return q;
        },
        insert: () => {
          h.writes.push(table);
          return q;
        },
        upsert: () => {
          h.writes.push(table);
          return q;
        },
        delete: () => {
          h.writes.push(table);
          return q;
        },
      };
      return q;
    },
  })),
}));

import { getArenaReportDataAction, getAthleteReportNameAction } from "@/app/app/report-actions";

const ROUNDS = [
  { status: "valid", delayMs: 1800, reactionMs: 241 },
  { status: "false_start", delayMs: 1500 },
];

beforeEach(() => {
  h.flags.v2MotionCapture = true;
  h.user = { id: "athlete-1" };
  h.rows.clear();
  h.profiles.clear();
  h.writes.length = 0;
  h.filters.length = 0;
  h.rows.set("att-1", { id: "att-1", athlete_id: "athlete-1", created_at: "2026-12-14T12:00:00Z", raw_output: { arena: { scoringVersion: "arena-scoring-v1", rulesVersion: "react-rules-v1", react: { rounds: ROUNDS } } } });
  h.rows.set("att-2", { id: "att-2", athlete_id: "athlete-2", created_at: "2026-12-14T12:00:00Z", raw_output: { arena: { react: { rounds: ROUNDS } } } });
});

describe("getArenaReportDataAction", () => {
  it("returns the owner's saved date, versions and React rounds", async () => {
    const r = await getArenaReportDataAction("att-1");
    expect(r).toEqual({ ok: true, data: { createdAt: "2026-12-14T12:00:00Z", scoringVersion: "arena-scoring-v1", rulesVersion: "react-rules-v1", reactRounds: ROUNDS } });
    expect(h.filters).toContainEqual(["challenge_attempts", "athlete_id", "athlete-1"]);
    expect(h.writes).toEqual([]);
  });

  it("reads another athlete's attempt as not found", async () => {
    expect(await getArenaReportDataAction("att-2")).toEqual({ ok: false, reason: "not_found" });
  });

  it("refuses when signed out or when V2 is off", async () => {
    h.user = null;
    expect(await getArenaReportDataAction("att-1")).toEqual({ ok: false, reason: "unauthenticated" });
    h.user = { id: "athlete-1" };
    h.flags.v2MotionCapture = false;
    expect(await getArenaReportDataAction("att-1")).toEqual({ ok: false, reason: "unsupported" });
  });

  it("drops malformed rounds instead of guessing", async () => {
    h.rows.set("att-3", { id: "att-3", athlete_id: "athlete-1", created_at: "2026-12-14T12:00:00Z", raw_output: { arena: { react: { rounds: [{ status: "valid", delayMs: 1800 }] } } } });
    const r = await getArenaReportDataAction("att-3");
    expect(r.ok && r.data.reactRounds).toBeNull();
    expect(r.ok && r.data.scoringVersion).toBeNull();
  });
});

describe("getAthleteReportNameAction", () => {
  it("uses the display name first, then the account name", async () => {
    h.profiles.set("athlete-1", { display_name: "Sam R.", full_name: "Samuel Rivers" });
    expect(await getAthleteReportNameAction()).toEqual({ ok: true, name: "Sam R." });
    h.profiles.set("athlete-1", { display_name: null, full_name: "Samuel Rivers" });
    expect(await getAthleteReportNameAction()).toEqual({ ok: true, name: "Samuel Rivers" });
  });

  it("never returns an email address as the name", async () => {
    h.profiles.set("athlete-1", { display_name: "", full_name: "sam@example.com" });
    expect(await getAthleteReportNameAction()).toEqual({ ok: true, name: "Athlete" });
  });

  it("reads only the signed-in athlete's own profile", async () => {
    h.user = { id: "athlete-2" };
    h.profiles.set("athlete-1", { display_name: "Sam" });
    expect(await getAthleteReportNameAction()).toEqual({ ok: true, name: "Athlete" });
    expect(h.filters.every(([, col, val]) => col !== "id" || val === "athlete-2")).toBe(true);
    expect(h.writes).toEqual([]);
  });
});
