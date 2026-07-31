import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/** Opaque invitation token entropy: 32 bytes → 64 hex chars. */
export const INVITATION_TOKEN_BYTES = 32;

export function generateInvitationToken(): string {
  return randomBytes(INVITATION_TOKEN_BYTES).toString("hex");
}

export function hashInvitationToken(rawToken: string): string {
  return createHash("sha256").update(rawToken, "utf8").digest("hex");
}

/** Constant-time compare of two hex digests (or equal-length strings). */
export function safeEqualHex(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string") return false;
  if (a.length !== b.length) return false;
  try {
    return timingSafeEqual(Buffer.from(a, "utf8"), Buffer.from(b, "utf8"));
  } catch {
    return false;
  }
}

export function invitationTokenMatches(
  rawToken: string,
  storedHash: string
): boolean {
  if (!rawToken || !storedHash || storedHash.length !== 64) return false;
  return safeEqualHex(hashInvitationToken(rawToken), storedHash);
}

/** Hash rate-limit identity keys so raw emails are not stored in abuse tables. */
export function hashRateLimitIdentity(value: string): string {
  return createHash("sha256").update(value.trim().toLowerCase(), "utf8").digest("hex");
}
