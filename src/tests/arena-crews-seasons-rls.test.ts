import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migrationPath = path.join(
  process.cwd(),
  "supabase/migrations/20260915190012_arena_crews_seasons.sql"
);

describe("arena crews and seasons migration contract", () => {
  const sql = fs.readFileSync(migrationPath, "utf8");

  it("creates lightweight crew and season tables without orgs, fantasy, or payouts", () => {
    expect(sql).toContain("create table if not exists public.arena_crews");
    expect(sql).toContain("create table if not exists public.arena_crew_members");
    expect(sql).toContain("create table if not exists public.arena_seasons");
    expect(sql).toContain("create table if not exists public.arena_achievements");
    expect(sql).toContain("v_count >= 8");
    expect(sql).toContain("arena_crew_members_one_active_uidx");
    expect(sql).toContain("interval '84 days'");
    expect(sql).toContain("'first_win'");
    expect(sql).toContain("'five_wins'");
    expect(sql).toContain("'new_pr'");
    expect(sql).toContain("'three_week_streak'");
    expect(sql).toContain("'event_champion'");
    expect(sql).toContain("'crew_champion'");
    expect(sql).toContain("'most_improved'");
    expect(sql).toContain("arena_seasons_no_fantasy");
    expect(sql).toContain("not (name ilike '%fantasy%')");
    expect(sql).toContain("not (name ilike '%battle pass%')");
    expect(sql).toContain("achievement_type not in ('xp', 'battle_pass', 'loot', 'wager')");
    expect(sql).not.toMatch(/houze/i);
    expect(sql).not.toMatch(/\bstripe\b|\bcheckout\b/i);
  });

  it("joins by hashed invite and keeps one active crew per athlete", () => {
    expect(sql).toContain("arena_preview_crew");
    expect(sql).toContain("arena_join_crew");
    expect(sql).toContain("return query select 'full'");
    expect(sql).toContain("return query select 'closed'");
    expect(sql).toContain("return query select 'already_joined'");
    expect(sql).toContain("return query select 'in_other_crew'");
    expect(sql).toContain("char_length(code_hash) = 64");
    expect(sql).not.toMatch(/friend/i);
    expect(sql).not.toMatch(/follower/i);
    expect(sql).not.toMatch(/user_metadata/);
    expect(sql).toContain("(select auth.uid())");
  });

  it("scores seasons from completed competition matches, not solo grinding", () => {
    expect(sql).toContain("arena_season_competition_rows");
    expect(sql).toContain("arena_ensure_active_season");
    expect(sql).toContain("m.match_type in ('async_duel', 'live_duel', 'group', 'event')");
    expect(sql).not.toContain("'solo'");
    expect(sql).toContain("r.leaderboard_eligible");
    expect(sql).toContain("public.arena_display_label(r.athlete_id)");
    expect(sql).not.toMatch(/video_url text/);
    expect(sql).not.toMatch(/full_name text/);
    expect(sql).not.toMatch(/email text/);
  });

  it("does not let clients write crew, season, or achievement rows", () => {
    expect(sql).toContain("grant select on table public.arena_crews to authenticated");
    expect(sql).not.toMatch(/grant insert on table public\.arena_crews to authenticated/i);
    expect(sql).not.toMatch(/grant update on table public\.arena_crews to authenticated/i);
    expect(sql).toContain("grant execute on function public.arena_preview_crew(text) to anon, authenticated");
    expect(sql).toContain("security definer");
    expect(sql).toContain("revoke all on function public.arena_create_crew(text, text) from public, anon");
  });
});

describe("arena crews and seasons UI contract", () => {
  const root = process.cwd();

  function readSrc(relativePath: string): string {
    return fs.readFileSync(path.join(root, relativePath), "utf8");
  }

  it("places Crews and Season on Arena without a public global board or battle pass", () => {
    const home = readSrc("src/components/arena/arena-home-screen.tsx");
    expect(home).toContain('href={"/app/arena/crew" as Route}');
    expect(home).toContain('href={"/app/arena/season" as Route}');
    expect(home).toContain("COPY.arena.crew.title");
    expect(home).toContain("COPY.arena.season.title");
    expect(readSrc("src/app/app/arena/crew/page.tsx")).toContain("ArenaCrewHubScreen");
    expect(readSrc("src/app/app/arena/season/page.tsx")).toContain("ArenaSeasonScreen");
    expect(readSrc("src/app/(marketing)/crew/[code]/page.tsx")).toContain("ArenaCrewJoinScreen");
    const crew = readSrc("src/components/arena/arena-crew-screen.tsx");
    expect(crew).toContain("Leave");
    expect(crew).toContain("Disband crew");
    expect(crew).toContain("Season standings");
    expect(crew).not.toMatch(/fantasy|battle pass|wager/i);
    const season = readSrc("src/components/arena/arena-season-screen.tsx");
    expect(season).toContain("Individuals");
    expect(season).toContain("Crews");
    expect(season).toContain("Achievements");
    expect(season).not.toMatch(/fantasy|battle pass|xp grind|wager/i);
    expect(readSrc("src/config/brand.ts")).toContain("Eight athletes. Fair contribution. Real Arena scores.");
  });
});
