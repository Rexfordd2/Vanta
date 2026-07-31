import { describe, expect, it } from "vitest";
import {
  generateInvitationToken,
  hashInvitationToken,
  invitationTokenMatches,
  safeEqualHex,
  INVITATION_TOKEN_BYTES,
  hashRateLimitIdentity,
} from "@/lib/auth/invitation-token";

describe("invitation-token", () => {
  it("generates high-entropy opaque tokens", () => {
    const a = generateInvitationToken();
    const b = generateInvitationToken();
    expect(a).toHaveLength(INVITATION_TOKEN_BYTES * 2);
    expect(b).toHaveLength(INVITATION_TOKEN_BYTES * 2);
    expect(a).not.toBe(b);
  });

  it("stores only hash — raw token is not equal to digest", () => {
    const raw = generateInvitationToken();
    const digest = hashInvitationToken(raw);
    expect(digest).toHaveLength(64);
    expect(digest).not.toBe(raw);
    expect(invitationTokenMatches(raw, digest)).toBe(true);
    expect(invitationTokenMatches("deadbeef", digest)).toBe(false);
  });

  it("compares digests in constant-time equal length path", () => {
    const h = hashInvitationToken("abc");
    expect(safeEqualHex(h, h)).toBe(true);
    expect(safeEqualHex(h, hashInvitationToken("abd"))).toBe(false);
    expect(safeEqualHex("aa", "aaa")).toBe(false);
  });

  it("hashes rate-limit identities so raw emails are not stored as keys", () => {
    const a = hashRateLimitIdentity(" Coach@Example.COM ");
    const b = hashRateLimitIdentity("coach@example.com");
    expect(a).toBe(b);
    expect(a).not.toContain("@");
    expect(a).toHaveLength(64);
  });
});
