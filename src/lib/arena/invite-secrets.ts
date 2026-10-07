import { randomBytes } from "node:crypto";
import { hashInvitationToken } from "@/lib/auth/invitation-token";

/** Crockford base32 without I/L/O/U — gym-friendly short join codes. */
const SHORT_CODE_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const ARENA_SHORT_CODE_LENGTH = 8;

export function generateArenaShortCode(
  length = ARENA_SHORT_CODE_LENGTH
): string {
  const bytes = randomBytes(length);
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += SHORT_CODE_ALPHABET[bytes[i]! % SHORT_CODE_ALPHABET.length];
  }
  return out;
}

export function hashArenaSecret(raw: string): string {
  return hashInvitationToken(raw.trim().toLowerCase());
}
