import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { ArenaCanonicalAttempt, ArenaMatchContext } from "@/lib/arena/game-adapter";
import { resolveCompetitiveResult } from "@/lib/arena/game-adapter";
import { acceptCanonicalArenaAttempt } from "@/lib/arena/score-acceptance";
import { ARENA_RULES_VERSION, ARENA_SCORING_VERSION } from "@/lib/arena/types";

function latestMigration(suffix: string): string {
  const dir = path.join(process.cwd(), "supabase/migrations");
  const name = fs
    .readdirSync(dir)
    .filter((file) => file.endsWith(suffix))
    .sort()
    .at(-1);
  if (!name) throw new Error(`missing migration ${suffix}`);
  return fs.readFileSync(path.join(dir, name), "utf8").replace(/\r\n/g, "\n");
}

function allArenaSql(): string {
  const dir = path.join(process.cwd(), "supabase/migrations");
  return fs
    .readdirSync(dir)
    .filter((file) => file.includes("arena"))
    .sort()
    .map((file) => fs.readFileSync(path.join(dir, file), "utf8"))
    .join("\n");
}

function attempt(
  overrides: Partial<ArenaCanonicalAttempt> & Pick<ArenaCanonicalAttempt, "id" | "athleteId">
): ArenaCanonicalAttempt {
  return {
    challengeSlug: "just-lift-squat",
    exerciseType: "squat",
    targetBpm: 60,
    rhythmScore: 80,
    tempoAccuracy: 79,
    movementScore: 82,
    velocityAvgMps: null,
    source: "pose",
    confidence: 0.91,
    repAnalysisId: "rep-1",
    rawOutput: {
      arena: {
        gameSlug: "just-lift",
        path: "quick",
        objective: "technique",
        loadClass: "bodyweight",
        exerciseType: "squat",
        comparableKey: "x",
        scoringVersion: ARENA_SCORING_VERSION,
      },
    },
    ...overrides,
  };
}

const match: ArenaMatchContext = {
  gameSlug: "just-lift",
  matchType: "solo",
  status: "active",
  scoringVersion: ARENA_SCORING_VERSION,
  rulesVersion: ARENA_RULES_VERSION,
  rulesSnapshot: { exerciseType: "squat", objective: "technique", loadClass: "bodyweight" },
};

describe("arena score trust", () => {
  const closeSql = latestMigration("_arena_finalize_canonical_attempt_only.sql");
  const arenaSql = allArenaSql();

  it("A. fake client score has no parameter and cannot change the derived score", () => {
    expect(closeSql).not.toMatch(/p_score/);
    const derived = resolveCompetitiveResult(
      attempt({ id: "att-1", athleteId: "athlete-a" }),
      match
    );
    expect(derived.ok).toBe(true);
    if (!derived.ok) return;
    const accepted = acceptCanonicalArenaAttempt({
      athleteId: "athlete-a",
      match,
      attempt: attempt({ id: "att-1", athleteId: "athlete-a" }),
      clientScore: 9999,
    });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    expect(accepted.result.score).toBe(derived.score);
    expect(accepted.result.score).toBe(82);
    expect(accepted.result.score).not.toBe(9999);
  });

  it("B. authenticated clients have no INSERT grant on arena_match_results", () => {
    expect(arenaSql).not.toMatch(
      /grant insert on table public\.arena_match_results to authenticated/i
    );
    expect(closeSql).toContain(
      "revoke all on table public.arena_match_results from anon, authenticated, public"
    );
    expect(closeSql).toContain("grant select on table public.arena_match_results to authenticated");
  });

  it("C. authenticated clients cannot UPDATE accepted scores", () => {
    expect(arenaSql).not.toMatch(
      /grant update on table public\.arena_match_results to authenticated/i
    );
    expect(closeSql).toContain("arena accepted results are immutable");
    expect(closeSql).toContain("new.score is distinct from old.score");
  });

  it("D. legacy 8-argument finalize RPC is dropped", () => {
    expect(closeSql).toContain(
      "drop function if exists public.arena_finalize_match_result(\n  uuid, uuid, uuid, numeric, public.arena_measurement_class, text, text, text\n)"
    );
    expect(closeSql).toMatch(
      /create or replace function public\.arena_finalize_match_result\(\s*p_match_id uuid,\s*p_challenge_attempt_id uuid\s*\)/
    );
    expect(closeSql).toContain(
      "revoke all on function public.arena_finalize_match_result(uuid, uuid) from public, anon"
    );
  });

  it("E. a foreign athlete's valid attempt is rejected", () => {
    expect(
      acceptCanonicalArenaAttempt({
        athleteId: "athlete-a",
        match,
        attempt: attempt({ id: "att-b", athleteId: "athlete-b", movementScore: 99 }),
      })
    ).toEqual({ ok: false, reason: "attempt_not_owned" });
  });

  it("F. an owned canonical attempt persists the adapter-derived score", () => {
    const accepted = acceptCanonicalArenaAttempt({
      athleteId: "athlete-a",
      match,
      attempt: attempt({ id: "att-1", athleteId: "athlete-a", movementScore: 82 }),
    });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    expect(accepted.result.score).toBe(82);
    expect(accepted.result.challengeAttemptId).toBe("att-1");
    expect(accepted.result.measurementClass).toBe("camera_estimated");
    expect(accepted.result.attemptSource).toBe("pose");
  });

  it("Party/Event finalize copies cannot restore p_score after the trailing migration", () => {
    const dir = path.join(process.cwd(), "supabase/migrations");
    const migrations = fs
      .readdirSync(dir)
      .filter((name) => name.endsWith(".sql"))
      .sort();
    const closeName = migrations.find((name) =>
      name.endsWith("_arena_finalize_canonical_attempt_only.sql")
    );
    expect(closeName).toBeTruthy();
    expect(closeSql).not.toMatch(/v_score numeric := p_score/);
    const later = migrations.filter((name) => closeName && name > closeName);
    for (const name of later) {
      const sql = fs.readFileSync(path.join(dir, name), "utf8");
      expect(sql).not.toMatch(/p_score/);
      expect(sql).not.toMatch(/v_score numeric := p_score/);
    }
  });
});
