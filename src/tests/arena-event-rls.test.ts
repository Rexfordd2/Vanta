import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migrationPath = path.join(
  process.cwd(),
  "supabase/migrations/20260915182006_arena_event_mode.sql"
);

describe("arena event mode migration contract", () => {
  const sql = fs.readFileSync(migrationPath, "utf8");

  it("creates event tables beside existing match tables without prize or Houze venue rows", () => {
    expect(sql).toContain("create table if not exists public.arena_events");
    expect(sql).toContain("create table if not exists public.arena_event_members");
    expect(sql).toContain("create table if not exists public.arena_event_flags");
    expect(sql).toContain("create table if not exists public.arena_event_actions");
    expect(sql).toContain("'open_leaderboard'");
    expect(sql).toContain("'qualifier_final'");
    expect(sql).toContain("capacity between 2 and 48");
    expect(sql).toContain("finalist_count between 2 and 8");
    expect(sql).toContain("venue_audio_cues boolean not null default false");
    expect(sql).toContain("char_length(code_hash) = 64");
    expect(sql).toContain("arena_matches_event_id_fkey");
    expect(sql).not.toMatch(/houze/i);
    expect(sql).toContain("No cash prizes");
    expect(sql).not.toMatch(/\bstripe\b|\bcheckout\b/i);
    expect(sql).toContain("not (rules_snapshot ? 'prize')");
    expect(sql).toContain("not (rules_snapshot ? 'wager')");
  });

  it("isolates join by hashed code and capacity, not a friend graph", () => {
    expect(sql).toContain("arena_join_event");
    expect(sql).toContain("return query select 'full'");
    expect(sql).toContain("return query select 'closed'");
    expect(sql).toContain("return query select 'already_joined'");
    expect(sql).toContain("status = 'live'");
    expect(sql).toContain("insert into public.arena_match_players");
    expect(sql).not.toMatch(/friend/i);
    expect(sql).not.toMatch(/follower/i);
    expect(sql).not.toMatch(/user_metadata/);
    expect(sql).toContain("(select auth.uid())");
  });

  it("starts event matches as event_display and never rewrites scores", () => {
    expect(sql).toContain("'event',");
    expect(sql).toContain("'event_display'");
    expect(sql).toContain("arena_sync_event_after_score");
    expect(sql).toContain("perform public.arena_sync_event_after_score(v_match.event_id)");
    expect(sql).toContain("arena_flag_event_result");
    expect(sql).toContain("arena_advance_finalists");
    expect(sql).toContain("action not in ('rewrite', 'set_score', 'correct_score', 'override_score', 'edit_score')");
    expect(sql).toContain("not (payload ? 'new_score')");
    expect(sql).toContain("Never stores a replacement score");
  });

  it("keeps the projector payload free of private athlete fields", () => {
    expect(sql).toContain("arena_event_display");
    expect(sql).toContain("'currentAthlete'");
    expect(sql).toContain("'leaderboard'");
    expect(sql).toContain("'nextAthlete'");
    expect(sql).toContain("'recordNotification'");
    expect(sql).toContain("'sponsorLabel'");
    expect(sql).toContain("'venueAudioCues'");
    expect(sql).toContain("public.arena_event_member_label");
    expect(sql).toContain("not (rules_snapshot ? 'video_url')");
    expect(sql).toContain("not (rules_snapshot ? 'full_name')");
    expect(sql).not.toMatch(/video_url text/);
    expect(sql).not.toMatch(/full_name text/);
    expect(sql).not.toMatch(/storage_path text/);
  });

  it("does not let clients write event rows or scores", () => {
    expect(sql).toContain("grant select on table public.arena_events to authenticated");
    expect(sql).not.toMatch(/grant insert on table public\.arena_events to authenticated/i);
    expect(sql).not.toMatch(/grant update on table public\.arena_events to authenticated/i);
    expect(sql).toContain("revoke all on function public.arena_sync_event_after_score");
    expect(sql).toContain("revoke all on function public.arena_log_event_action");
    expect(sql).toContain("security definer");
    expect(sql).toContain("grant execute on function public.arena_preview_event(text) to anon, authenticated");
  });

  it("treats Realtime as optional", () => {
    expect(sql).toContain("supabase_realtime");
    expect(sql).toContain("Gameplay still works if publication is missing");
  });
});

describe("arena event UI contract", () => {
  const root = process.cwd();

  function readSrc(relativePath: string): string {
    return fs.readFileSync(path.join(root, relativePath), "utf8");
  }

  it("places Event on Arena and ships a chrome-free display with venue-safe audio", () => {
    const home = readSrc("src/components/arena/arena-home-screen.tsx");
    expect(home).toContain('href={"/app/arena/event" as Route}');
    expect(home).toContain("COPY.arena.event.title");
    expect(readSrc("src/app/app/arena/event/page.tsx")).toContain("ArenaEventHubScreen");
    expect(readSrc("src/app/app/arena/event/page.tsx")).not.toContain("ArenaComingSoonScreen");
    expect(readSrc("src/app/(marketing)/event/[code]/page.tsx")).toContain("ArenaEventJoinScreen");
    const display = readSrc("src/components/arena/arena-event-display-screen.tsx");
    expect(display).toContain("Current competitor");
    expect(display).toContain("Live score");
    expect(display).toContain("Up next");
    expect(display).toContain("Leaderboard");
    expect(display).toContain("Event record");
    expect(display).toContain("Presented by");
    expect(display).not.toContain("Sponsor slot");
    expect(display).toContain("ArenaRecordBurst");
    expect(display).not.toContain("AthleteNav");
    expect(display).not.toContain("AthleteHeader");
    expect(display).not.toMatch(/email/i);
    expect(display).not.toMatch(/videoUrl|video_url|full_name/);
    const host = readSrc("src/components/arena/arena-event-screen.tsx");
    expect(host).toContain("Flag / disqualify");
    expect(host).toContain("Advance finalists");
    expect(host).toContain("End event");
    expect(host).toContain("Hosts cannot rewrite");
    expect(host).toContain("Share result card");
    expect(host).not.toContain("set_score");
    const nav = readSrc("src/components/nav/athlete-nav.tsx");
    expect(nav).toContain("isArenaDisplayPath");
  });
});
