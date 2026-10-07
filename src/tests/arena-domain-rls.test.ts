import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migrationPath = path.join(
  process.cwd(),
  "supabase/migrations/20260915041607_arena_competition_domain.sql"
);

describe("arena competition domain migration contract", () => {
  const sql = fs.readFileSync(migrationPath, "utf8");

  it("creates the minimum match tables beside challenge_attempts", () => {
    expect(sql).toContain("create table if not exists public.arena_matches");
    expect(sql).toContain("create table if not exists public.arena_match_players");
    expect(sql).toContain("create table if not exists public.arena_match_results");
    expect(sql).toContain("create table if not exists public.arena_invites");
    expect(sql).toContain("challenge_attempt_id uuid references public.challenge_attempts");
    expect(sql).toContain("rep_analysis_id uuid references public.rep_analyses");
    expect(sql).not.toMatch(/alter table public\.challenge_attempts/i);
  });

  it("covers every planned match type and lifecycle status", () => {
    for (const matchType of ["solo", "async_duel", "live_duel", "group", "event"]) {
      expect(sql).toContain(`'${matchType}'`);
    }
    for (const status of ["draft", "open", "active", "complete", "cancelled"]) {
      expect(sql).toContain(`'${status}'`);
    }
  });

  it("never stores private video URLs or pose JSON on Arena tables", () => {
    expect(sql).not.toMatch(/video_url/i);
    expect(sql).not.toMatch(/storage_path/i);
    expect(sql).not.toMatch(/pose_json/i);
    expect(sql).toMatch(/Never stores video URLs/);
  });

  it("enables RLS and isolates participants, invitees, hosts, and coaches", () => {
    expect(sql).toContain("enable row level security");
    expect(sql).toContain("is_arena_match_participant");
    expect(sql).toContain("is_arena_match_host");
    expect(sql).toContain("is_arena_match_assigned_coach");
    expect(sql).toContain("arena_matches_select");
    expect(sql).toContain("arena_invites_select");
    expect(sql).toContain("(select auth.uid())");
    expect(sql).not.toMatch(/user_metadata/);
  });

  it("prevents client score mutation and routes writes through RPCs", () => {
    expect(sql).toContain("grant select on table public.arena_match_results");
    expect(sql).not.toMatch(
      /grant insert on table public\.arena_match_results to authenticated/i
    );
    expect(sql).not.toMatch(
      /grant update on table public\.arena_match_results to authenticated/i
    );
    expect(sql).toContain("grant update (join_status) on table public.arena_match_players");
    expect(sql).toContain("arena results cannot be written by the client");
    expect(sql).toContain("arena_finalize_match_result");
    expect(sql).toContain("arena_redeem_invite");
    expect(sql).toContain("return 'replay'");
  });

  it("derives trusted scores from challenge_attempts and rejects demo provenance", () => {
    const migrationsDir = path.join(process.cwd(), "supabase/migrations");
    const trustedName = fs
      .readdirSync(migrationsDir)
      .find((name) => name.endsWith("_arena_trusted_score_acceptance.sql"));
    expect(trustedName).toBeTruthy();
    const trusted = fs.readFileSync(path.join(migrationsDir, trustedName!), "utf8");
    expect(trusted).toContain("demo_not_competitive");
    expect(trusted).toContain("v_attempt.movement_score");
    expect(trusted).toContain("camera_estimated");
    expect(trusted).not.toMatch(/v_score numeric := p_score/);
  });

  it("drops the legacy p_score finalize signature", () => {
    const migrationsDir = path.join(process.cwd(), "supabase/migrations");
    const closeName = fs
      .readdirSync(migrationsDir)
      .find((name) => name.endsWith("_arena_finalize_canonical_attempt_only.sql"));
    expect(closeName).toBeTruthy();
    const sqlClose = fs
      .readFileSync(path.join(migrationsDir, closeName!), "utf8")
      .replace(/\r\n/g, "\n");
    expect(sqlClose).toContain("drop function if exists public.arena_finalize_match_result(");
    expect(sqlClose).toContain("p_match_id uuid,\n  p_challenge_attempt_id uuid");
    expect(sqlClose).not.toMatch(/p_score numeric/);
    expect(sqlClose).toContain("arena accepted results are immutable");
    expect(sqlClose).toContain("revoke all on table public.arena_match_results from anon, authenticated, public");
    expect(sqlClose).toContain("grant select on table public.arena_match_results to authenticated");
    expect(sqlClose).toContain("revoke all on function public.arena_finalize_match_result(uuid, uuid) from public, anon");
    expect(sqlClose).toContain("grant execute on function public.arena_finalize_match_result(uuid, uuid) to authenticated");
  });

  it("does not let async duels be joined without an invite token", () => {
    expect(sql).toContain("and m.match_type in ('group', 'event')");
    expect(sql).not.toContain("m.match_type in ('group', 'event', 'live_duel', 'async_duel')");
  });

  it("projects leaderboard rows without athlete identity or video fields", () => {
    expect(sql).toContain("security_invoker = true");
    expect(sql).toContain("arena_leaderboard_projection");
    expect(sql).toContain("arena_display_label");
    expect(sql).toContain("v_age is distinct from '18_plus'");
    expect(sql).toContain("r.id as result_id");
    expect(sql).not.toContain("as athlete_id");
    expect(sql).not.toContain("as display_name");
    expect(sql).not.toContain("as full_name");
    expect(sql).not.toContain("as video_url");
  });

  it("stores invite token hashes, not raw secrets", () => {
    expect(sql).toContain("token_hash text not null");
    expect(sql).toContain("char_length(token_hash) = 64");
    expect(sql).toContain("Raw tokens/short codes never stored");
  });

  it("keeps event-host mutation on the match creator, not players", () => {
    expect(sql).toContain("arena_matches_update_host");
    expect(sql).toContain("using (created_by = (select auth.uid()))");
    expect(sql).toContain("grant update (status, starts_at, completed_at, visibility)");
    expect(sql).toContain("athletes may only add themselves to a match");
    expect(sql).not.toMatch(
      /create policy arena_match_results_\w+\s+on public\.arena_match_results\s+for insert/i
    );
    expect(sql).not.toMatch(
      /create policy arena_match_results_\w+\s+on public\.arena_match_results\s+for update/i
    );
  });

  it("wraps auth.uid() and never authorizes from user_metadata", () => {
    expect(sql).toContain("set search_path = public");
    expect(sql).toContain("security definer");
    expect(sql).not.toMatch(/raw_user_meta_data/);
    expect(sql).not.toMatch(/auth\.jwt\(\)/);
  });

  it("keeps Arena table access in repositories, not React", () => {
    const uiRoots = [
      path.join(process.cwd(), "src/components/arena"),
      path.join(process.cwd(), "src/app/app/arena"),
    ];
    const files = uiRoots.flatMap((root) =>
      fs.existsSync(root)
        ? fs
            .readdirSync(root, { recursive: true, encoding: "utf8" })
            .filter((name) => name.endsWith(".ts") || name.endsWith(".tsx"))
            .map((name) => path.join(root, name))
        : []
    );
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const source = fs.readFileSync(file, "utf8");
      expect(source).not.toMatch(/from\("arena_/);
      expect(source).not.toContain("repositories/arena-matches");
    }
  });
});
