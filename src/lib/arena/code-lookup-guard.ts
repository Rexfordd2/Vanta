import "server-only";

import { headers } from "next/headers";
import { checkDurableRateLimit } from "@/lib/server/durable-rate-limit";
import type { RateLimitBucketConfig } from "@/lib/server/rate-limit";

export type ArenaCodeKind = "party" | "challenge" | "event" | "crew";

/**
 * Per client address, per code kind. Generous enough for a gym on one shared
 * network scanning a QR together, far below what code enumeration needs.
 */
export const ARENA_CODE_PREVIEW_LIMIT: RateLimitBucketConfig = {
  name: "arena-code-preview",
  windowMs: 60_000,
  maxRequests: 40,
};

export const ARENA_CODE_LOOKUP_ERROR = "That code did not work. Check it and try again.";
export const ARENA_CODE_RATE_LIMITED_ERROR = "Too many code tries. Wait a minute and try again.";

export function arenaCodeLookupKey(kind: ArenaCodeKind, clientAddress: string): string {
  return `${kind}:${clientAddress.trim().toLowerCase() || "unknown"}`;
}

export async function arenaClientAddress(): Promise<string> {
  const store = await headers();
  const forwarded = store.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || store.get("x-real-ip")?.trim() || "unknown";
}

/** Returns true when this lookup may proceed. The key is hashed before storage. */
export async function allowArenaCodePreview(kind: ArenaCodeKind): Promise<boolean> {
  const address = await arenaClientAddress();
  const result = await checkDurableRateLimit(
    arenaCodeLookupKey(kind, address),
    ARENA_CODE_PREVIEW_LIMIT
  );
  return result.allowed;
}
