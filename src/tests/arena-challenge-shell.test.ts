import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();

function readSrc(relativePath: string): string {
  return readFileSync(resolve(root, relativePath), "utf8");
}

describe("arena async challenge shell", () => {
  it("adds a public join route and an authenticated match route", () => {
    expect(readSrc("src/app/(marketing)/challenge/[secret]/page.tsx")).toContain(
      "ArenaChallengeJoinScreen"
    );
    expect(readSrc("src/app/app/arena/match/[matchId]/page.tsx")).toContain(
      "ArenaMatchScreen"
    );
    expect(readSrc("src/app/app/arena/challenge/page.tsx")).toContain(
      "ArenaChallengeHubScreen"
    );
    expect(readSrc("src/components/arena/arena-challenge-hub-screen.tsx")).not.toContain(
      "joinArenaPartyAction"
    );
    expect(readSrc("src/components/arena/arena-challenge-hub-screen.tsx")).not.toContain(
      "Create room"
    );
  });

  it("keeps challenge history compact with rematch on the match screen", () => {
    const home = readSrc("src/components/arena/arena-home-screen.tsx");
    expect(home).toContain("Recent Matches");
    const match = readSrc("src/components/arena/arena-match-screen.tsx");
    expect(match).toContain("Run it back");
    expect(match).toContain("Back to Arena");
    expect(match).toContain("Share result");
    expect(match).toContain("Play now");
    expect(match).toContain("arenaChallengeOutcomeCopy");
    expect(readSrc("src/lib/arena/challenge-copy.ts")).toContain('"You won"');
    expect(match).not.toContain("New challenge");
    expect(match).not.toMatch(/follower|direct message|friend graph/i);
  });
});

describe("arena async challenge migration contract", () => {
  const sql = readSrc(
    "supabase/migrations/20260915161152_arena_async_friend_challenge.sql"
  );

  it("lets anon preview a hashed invite and keeps redeem authenticated", () => {
    expect(sql).toContain("grant execute on function public.arena_preview_invite(text) to anon, authenticated");
    expect(sql).toContain("grant execute on function public.arena_redeem_invite(text) to authenticated");
    expect(sql).toContain("return 'replay'");
    expect(sql).toContain("return 'already_redeemed'");
  });

  it("completes a duel when both joined players have results", () => {
    expect(sql).toContain("v_joined >= 2 and v_joined = v_scored");
    expect(sql).toContain("set status = 'complete'");
    expect(sql).toContain("set status = 'active'");
    expect(sql).toContain("rules_snapshot jsonb");
    expect(sql).toContain("and not (rules_snapshot ? 'video_url')");
    expect(sql).not.toMatch(/video_url text/i);
    expect(sql).toContain("and not (rules_snapshot ? 'full_name')");
  });
});
