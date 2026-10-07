import { describe, expect, it } from "vitest";
import {
  ARENA_GENERIC_DISPLAY_LABEL,
  arenaDisplayLabel,
  arenaProjectionHasPrivateFields,
} from "@/lib/arena/display-identity";
import {
  generateArenaShortCode,
  hashArenaSecret,
} from "@/lib/arena/invite-secrets";
import { invitationTokenMatches } from "@/lib/auth/invitation-token";
import { issueArenaInviteSecrets } from "@/lib/supabase/repositories/arena-matches";

describe("arena display identity", () => {
  it("never publishes legal names and defaults minors to Athlete", () => {
    expect(
      arenaDisplayLabel({
        displayName: "Jordan Lee",
        ageBand: "16_to_17",
        profileSharingEnabled: true,
      })
    ).toBe(ARENA_GENERIC_DISPLAY_LABEL);
    expect(
      arenaDisplayLabel({
        displayName: "Jordan Lee",
        ageBand: "18_plus",
        profileSharingEnabled: false,
      })
    ).toBe(ARENA_GENERIC_DISPLAY_LABEL);
    expect(
      arenaDisplayLabel({
        displayName: "Rex",
        ageBand: "18_plus",
        profileSharingEnabled: true,
      })
    ).toBe("Rex");
  });

  it("treats unknown age band as private", () => {
    expect(
      arenaDisplayLabel({
        displayName: "Rex",
        ageBand: null,
        profileSharingEnabled: true,
      })
    ).toBe(ARENA_GENERIC_DISPLAY_LABEL);
  });

  it("flags private video and identity fields on a projection payload", () => {
    expect(arenaProjectionHasPrivateFields({ score: 80, game: "just-lift" })).toBe(
      false
    );
    expect(arenaProjectionHasPrivateFields({ videoUrl: "https://secret" })).toBe(
      true
    );
    expect(arenaProjectionHasPrivateFields({ full_name: "Legal Name" })).toBe(true);
    expect(arenaProjectionHasPrivateFields({ biography: "Long bio" })).toBe(true);
    expect(arenaProjectionHasPrivateFields({ passport: "houze" })).toBe(true);
  });
});

describe("arena invite secrets", () => {
  it("stores hashes rather than raw tokens or codes", () => {
    const secrets = issueArenaInviteSecrets();
    expect(secrets.rawToken).not.toBe(secrets.tokenHash);
    expect(secrets.shortCode).not.toBe(secrets.shortCodeHash);
    expect(secrets.tokenHash).toHaveLength(64);
    expect(secrets.shortCodeHash).toHaveLength(64);
    expect(invitationTokenMatches(secrets.rawToken, secrets.tokenHash)).toBe(true);
    expect(hashArenaSecret(secrets.shortCode)).toBe(secrets.shortCodeHash);
  });

  it("issues gym-friendly short codes", () => {
    const code = generateArenaShortCode();
    expect(code).toHaveLength(8);
    expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]+$/);
  });
});
