/**
 * Coach roster / add-athlete regression coverage
 *
 * `readCoachStateFromDb` must return a real workspace when the coach has a team
 * but zero athletes (invite flow before accept). Returning `null` used to wipe
 * team context and block the roster UI — see tests below.
 *
 * Manual smoke (real Supabase + auth — run after deploy):
 * 1. Sign up or sign in as coach; confirm `/coach` and `/coach/athletes` load (not generic empty fallback).
 * 2. Use Add athlete → send invite to a test inbox; expect 200 from POST `/api/invite` and roster shows pending row / metric.
 * 3. Complete invite as athlete; confirm email appears under joined athletes and pending row clears after refresh.
 * 4. Negative: temporarily remove `team_coaches` for the coach in SQL — POST `/api/invite` returns 403 with a clear message.
 */

import { describe, expect, it } from "vitest";
import {
  normalizeCoachMovementId,
  readCoachStateFromDb,
} from "@/lib/supabase/repositories/coach-state-reader";
import type { SupabaseTypedClient } from "@/lib/supabase/types";

const COACH_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const TEAM_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function mockSupabaseForCoachReader(scenario: "no_team" | "empty_roster"): SupabaseTypedClient {
  const coachTeamsRow =
    scenario === "no_team"
      ? []
      : [{ team_id: TEAM_ID, coach_id: COACH_ID, is_active: true }];

  return {
    from(table: string) {
      if (table === "profiles") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: {
                  id: COACH_ID,
                  full_name: "Coach Test",
                  email: "coach@test.local",
                  role: "coach",
                },
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "coach_profiles") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: { id: COACH_ID, organization_name: "Test HS" },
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
              eq: async () => ({
                data: coachTeamsRow,
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "team_athletes") {
        return {
          select: () => ({
            in: () => ({
              eq: async () => ({
                data: [],
                error: null,
              }),
            }),
          }),
        };
      }
      if (table === "teams") {
        return {
          select: () => ({
            in: async () => ({
              data: [{ id: TEAM_ID, name: "Varsity Test" }],
              error: null,
            }),
          }),
        };
      }
      throw new Error(`readCoachStateFromDb test: unexpected table ${table}`);
    },
  } as unknown as SupabaseTypedClient;
}

describe("readCoachStateFromDb (coach roster / add-athlete)", () => {
  it("returns null when the coach has no active team (cannot invite / no roster scope)", async () => {
    const client = mockSupabaseForCoachReader("no_team");
    const result = await readCoachStateFromDb(client, COACH_ID);
    expect(result).toBeNull();
  });

  it("returns a non-null workspace with empty athletes when team exists but no team_athletes yet", async () => {
    const client = mockSupabaseForCoachReader("empty_roster");
    const result = await readCoachStateFromDb(client, COACH_ID);
    expect(result).not.toBeNull();
    expect(result!.athletes).toEqual([]);
    expect(result!.reps).toEqual([]);
    expect(result!.missions).toEqual([]);
    expect(result!.teamName).toBe("Varsity Test");
    expect(result!.coachName).toBe("Coach Test — Test HS");
  });
});

describe("normalizeCoachMovementId", () => {
  it("keeps canonical movement ids unchanged", () => {
    expect(normalizeCoachMovementId("first-step-acceleration")).toBe(
      "first-step-acceleration"
    );
  });

  it("maps legacy smoke movement ids to canonical values", () => {
    expect(normalizeCoachMovementId("smoke-first-step")).toBe(
      "first-step-acceleration"
    );
  });

  it("uses keyword heuristics for legacy labels", () => {
    expect(normalizeCoachMovementId("Sprint Drill Legacy")).toBe(
      "sprint-mechanics"
    );
    expect(normalizeCoachMovementId("old jump movement")).toBe(
      "basic-jump-takeoff"
    );
    expect(normalizeCoachMovementId("Landing Pattern")).toBe(
      "landing-mechanics"
    );
  });

  it("falls back safely for unknown values", () => {
    expect(normalizeCoachMovementId("something-unknown")).toBe(
      "first-step-acceleration"
    );
    expect(normalizeCoachMovementId(null)).toBe("first-step-acceleration");
  });
});
