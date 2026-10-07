import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migrationPath = path.join(
  process.cwd(),
  "supabase/migrations/20260915163729_arena_party_rooms.sql"
);
const playAgainPath = path.join(
  process.cwd(),
  "supabase/migrations/20260917042644_arena_party_play_again_and_live_games.sql"
);

describe("arena party rooms migration contract", () => {
  const sql = fs.readFileSync(migrationPath, "utf8");
  const playAgainSql = fs.readFileSync(playAgainPath, "utf8");

  it("creates rooms and members beside existing match tables", () => {
    expect(sql).toContain("create table if not exists public.arena_rooms");
    expect(sql).toContain("create table if not exists public.arena_room_members");
    expect(sql).toContain("'score_attack'");
    expect(sql).toContain("'head_to_head'");
    expect(sql).toContain("capacity between 2 and 12");
    expect(sql).toContain("format = 'head_to_head' and capacity = 2");
    expect(sql).toContain("attempts_per_player = 1");
    expect(sql).toContain("char_length(code_hash) = 64");
    expect(sql).toContain("foreign key (room_id) references public.arena_rooms");
  });

  it("isolates join by hashed code and capacity, not a friend graph", () => {
    expect(sql).toContain("arena_join_room");
    expect(sql).toContain("return query select 'full'");
    expect(sql).toContain("return query select 'started'");
    expect(sql).toContain("return query select 'already_joined'");
    expect(sql).not.toMatch(/friend/i);
    expect(sql).not.toMatch(/follower/i);
    expect(sql).not.toMatch(/user_metadata/);
    expect(sql).toContain("(select auth.uid())");
  });

  it("starts Score Attack as a group match and persists scores through finalize", () => {
    expect(sql).toContain("score attack needs 2 to 12 athletes");
    expect(sql).toContain("head to head needs two athletes");
    expect(sql).toContain("'group'::public.arena_match_type");
    expect(sql).toContain("'live_duel'::public.arena_match_type");
    expect(sql).toContain("arena_sync_room_after_score");
    expect(sql).toContain("perform public.arena_sync_room_after_score(v_match.room_id)");
    expect(sql).toContain("insert into public.arena_match_results");
  });

  it("keeps the projector payload free of private athlete fields", () => {
    expect(sql).toContain("arena_room_display");
    expect(sql).toContain("'currentAthlete'");
    expect(sql).toContain("'leaderboard'");
    expect(sql).toContain("'nextAthlete'");
    expect(sql).toContain("'recordNotification'");
    expect(sql).toContain("public.arena_display_label");
    expect(sql).toContain("not (rules_snapshot ? 'video_url')");
    expect(sql).toContain("not (rules_snapshot ? 'full_name')");
    expect(sql).not.toMatch(/video_url text/);
    expect(sql).not.toMatch(/full_name text/);
    expect(sql).not.toMatch(/storage_path text/);
    expect(sql).toContain("Never video URLs or legal names");
  });

  it("does not let clients write room rows or scores", () => {
    expect(sql).toContain("grant select on table public.arena_rooms to authenticated");
    expect(sql).not.toMatch(/grant insert on table public\.arena_rooms to authenticated/i);
    expect(sql).not.toMatch(/grant update on table public\.arena_rooms to authenticated/i);
    expect(sql).not.toMatch(
      /grant insert on table public\.arena_room_members to authenticated/i
    );
    expect(sql).toContain("revoke all on function public.arena_sync_room_after_score");
    expect(sql).toContain("security definer");
  });

  it("treats Realtime as optional", () => {
    expect(sql).toContain("supabase_realtime");
    expect(sql).toContain("Gameplay still works if publication is missing");
  });

  it("locks Party games to React and Just Lift and creates a new room on Play Again", () => {
    expect(playAgainSql).toContain("p_game_slug not in ('just-lift', 'react')");
    expect(playAgainSql).toContain("arena_play_again");
    expect(playAgainSql).toContain("if v_room.status <> 'complete'");
    expect(playAgainSql).toContain("insert into public.arena_rooms");
    expect(playAgainSql).toContain("Original room and scores stay immutable");
    expect(playAgainSql).toContain("arena_host_complete_room");
    expect(playAgainSql).toContain("Unscored athletes remain DNF");
    expect(playAgainSql).toContain("revoke all on function public.arena_play_again");
    expect(playAgainSql).toContain(
      "grant execute on function public.arena_play_again(uuid, text) to authenticated"
    );
    expect(playAgainSql).not.toMatch(
      /grant execute on function public\.arena_play_again\(uuid, text\) to anon/i
    );
    expect(playAgainSql).not.toMatch(
      /grant execute on function public\.arena_host_complete_room\(uuid\) to anon/i
    );
  });
});

describe("arena party UI contract", () => {
  const root = process.cwd();

  function readSrc(relativePath: string): string {
    return fs.readFileSync(path.join(root, relativePath), "utf8");
  }

  it("places Play together on the party create route and ships a chrome-free display", () => {
    const create = readSrc("src/components/arena/arena-party-create-screen.tsx");
    expect(create).toContain("COPY.arena.playTogether.title");
    expect(readSrc("src/app/app/arena/room/new/page.tsx")).toContain("ArenaPartyCreateScreen");
    expect(readSrc("src/components/arena/arena-party-join-screen.tsx")).toContain(
      "joinArenaPartyAction"
    );
    expect(readSrc("src/app/app/arena/room/[roomId]/display/page.tsx")).toContain(
      "ArenaRoomDisplayScreen"
    );
    const display = readSrc("src/components/arena/arena-room-display-screen.tsx");
    expect(display).toContain("Current athlete");
    expect(display).toContain("Leaderboard");
    expect(display).toContain("Next athlete");
    expect(display).toContain("New room record");
    expect(display).toContain("Winner");
    expect(display).toContain("ArenaScoreChip");
    expect(display).not.toContain("from \"@/components/ui/score-chip\"");
    expect(display).toContain("ArenaRecordBurst");
    expect(display).not.toContain("AthleteNav");
    expect(display).not.toContain("AthleteHeader");
    expect(display).not.toMatch(/email/i);
    expect(display).not.toMatch(/videoUrl|video_url|full_name/);
    const nav = readSrc("src/components/nav/athlete-nav.tsx");
    expect(nav).toContain("isArenaDisplayPath");
    expect(nav).toContain('from "@/lib/arena/party-ui"');
    expect(nav).not.toContain('from "@/lib/arena/party"');
    expect(nav).toContain("return null");
  });

  it("places PLAY TOGETHER on Challenge and uses Party copy in the room", () => {
    const hub = readSrc("src/components/arena/arena-challenge-hub-screen.tsx");
    expect(hub).toContain("COPY.arena.playTogether.title");
    expect(hub).toContain("/app/arena/room/new");
    const create = readSrc("src/components/arena/arena-party-create-screen.tsx");
    expect(create).toContain("listArenaPartyGames");
    expect(create).not.toContain("listLiveArenaGamePack()");
    const room = readSrc("src/components/arena/arena-room-screen.tsx");
    expect(room).toContain("Vanta Party");
    expect(room).toContain("You're in");
    expect(room).toContain("Play now");
    expect(room).toContain("Open display");
    expect(room).toContain("Play again");
    expect(room).toContain("Back to Arena");
    expect(room).toContain("Waiting for host");
    expect(room).toContain("ArenaScoreChip");
    expect(room).not.toContain("from \"@/components/ui/score-chip\"");
    const join = readSrc("src/components/arena/arena-party-join-screen.tsx");
    expect(join).toContain("Join");
    expect(join).toContain("`/login?next=${encodeURIComponent(`/party/${code}`)}`");
    expect(join).not.toContain("signup");
    const publicJoin = readSrc("src/app/(marketing)/party/[code]/page.tsx");
    expect(publicJoin).toContain("joinArenaPartyAction");
    expect(publicJoin).toContain("redirect(`/app/arena/room/${joined.roomId}`)");
  });
});
