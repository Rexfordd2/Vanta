import { describe, expect, it } from "vitest";
import {
  arenaChallengePath,
  arenaRedeemAllowsPlay,
  arenaRedeemIsReplayAttack,
  arenaShareCardText,
  asyncDuelOutcome,
  buildArenaShareCard,
  canViewPrivateArenaMatch,
  cloneArenaRulesForRematch,
  formatArenaScore,
  hashArenaJoinSecret,
  isPrivateArenaSharePayload,
  sanitizeArenaRulesSnapshot,
} from "@/lib/arena/async-duel";
import { ARENA_GENERIC_DISPLAY_LABEL } from "@/lib/arena/display-identity";
import { generateArenaShortCode, hashArenaSecret } from "@/lib/arena/invite-secrets";
import { hashInvitationToken } from "@/lib/auth/invitation-token";
import { buildArenaQrMatrix } from "@/lib/arena/qr";

describe("arena invite access", () => {
  it("hashes short codes and tokens without storing the raw secret", () => {
    const code = generateArenaShortCode();
    expect(hashArenaJoinSecret(code)).toBe(hashArenaSecret(code));
    expect(hashArenaJoinSecret(code.toLowerCase())).toBe(hashArenaSecret(code));
    const token = "ab".repeat(32);
    expect(hashArenaJoinSecret(token)).toBe(hashInvitationToken(token));
    expect(hashArenaJoinSecret(token)).not.toBe(token);
  });

  it("builds a share card without legal names, emails, or video URLs", () => {
    const card = buildArenaShareCard({
      challengerLabel: ARENA_GENERIC_DISPLAY_LABEL,
      gameSlug: "just-lift",
      scoreToBeat: 82,
      measurementClass: "camera_estimated",
      rules: sanitizeArenaRulesSnapshot({
        gameSlug: "just-lift",
        path: "quick",
        objective: "rhythm",
        loadClass: "bodyweight",
        exerciseType: "squat",
        targetBpm: 60,
        challengeId: "just-lift-squat-tempo-control",
        comparableKey: "just-lift|arena-rules-v1|arena-scoring-v1|camera_estimated|load=bodyweight|movement=squat|objective=rhythm|bpm=60",
      }),
      expiresAt: "2026-09-22T00:00:00.000Z",
    });
    expect(card.headline).toBe("You've been challenged");
    expect(card.body).toContain("A Vanta athlete challenged you.");
    expect(card.body).toContain("Score to beat: 82");
    expect(card.body).toContain("Think you can beat it?");
    const payload = {
      challengerLabel: card.challengerLabel,
      game: card.gameLabel,
      scoreToBeat: card.scoreToBeat,
      text: arenaShareCardText(card),
    };
    expect(isPrivateArenaSharePayload(payload)).toBe(false);
    expect(isPrivateArenaSharePayload({ ...payload, full_name: "Legal Name" })).toBe(
      true
    );
    expect(isPrivateArenaSharePayload({ ...payload, videoUrl: "https://secret" })).toBe(
      true
    );
  });
});

describe("arena invite redemption and isolation", () => {
  it("treats a second user redeeming a used invite as a replay attack", () => {
    expect(arenaRedeemIsReplayAttack("replay")).toBe(true);
    expect(arenaRedeemIsReplayAttack("already_redeemed")).toBe(false);
    expect(arenaRedeemAllowsPlay("already_redeemed")).toBe(true);
    expect(arenaRedeemAllowsPlay("replay")).toBe(false);
    expect(arenaRedeemAllowsPlay("ok")).toBe(true);
  });

  it("hides private matches from anyone who is not a participant", () => {
    expect(canViewPrivateArenaMatch("a", ["a", "b"])).toBe(true);
    expect(canViewPrivateArenaMatch("c", ["a", "b"])).toBe(false);
  });
});

describe("arena match completion and rematch", () => {
  it("scores a completed duel as win, loss, or tie without inventing zeros", () => {
    expect(asyncDuelOutcome(90, 80)).toBe("win");
    expect(asyncDuelOutcome(70, 80)).toBe("loss");
    expect(asyncDuelOutcome(80, 80)).toBe("tie");
    expect(asyncDuelOutcome(null, 80)).toBe("loss");
    expect(asyncDuelOutcome(80, null)).toBe("win");
    expect(asyncDuelOutcome(null, null)).toBe("tie");
  });

  it("clones comparable rules for a rematch and reverses who issues the invite", () => {
    const rules = sanitizeArenaRulesSnapshot({
      gameSlug: "just-lift",
      path: "quick",
      objective: "technique",
      loadClass: "working",
      exerciseType: "push_up",
      targetBpm: null,
      challengeId: "just-lift-push-up-rhythm-test",
      comparableKey: "key",
    });
    expect(rules).not.toBeNull();
    const rematch = cloneArenaRulesForRematch(rules!);
    expect(rematch).toEqual(rules);
    expect(rematch).not.toBe(rules);
    expect(arenaChallengePath("TOKEN")).toBe("/challenge/TOKEN");
    expect(formatArenaScore(8240)).toBe("8,240");
  });

  it("encodes the share URL as a QR matrix without a third-party request", () => {
    const qr = buildArenaQrMatrix("https://vanta.example/challenge/abc");
    expect(qr.size).toBeGreaterThan(10);
    expect(qr.modules).toHaveLength(qr.size);
    expect(qr.modules.some((row) => row.some(Boolean))).toBe(true);
  });
});
