import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type LimitRow = { bucket: string; rate_key: string; window_start: string; hit_count: number };

const store = new Map<string, LimitRow>();
let forwardedFor = "203.0.113.7";

function fakeAdmin() {
  return {
    from(table: string) {
      expect(table).toBe("auth_abuse_limits");
      const filters: Record<string, unknown> = {};
      let patch: Partial<LimitRow> | null = null;
      const find = () =>
        [...store.values()].find((row) =>
          Object.entries(filters).every(([col, val]) => row[col as keyof LimitRow] === val)
        ) ?? null;
      const builder = {
        select() {
          return builder;
        },
        eq(col: string, val: unknown) {
          filters[col] = val;
          return builder;
        },
        update(next: Partial<LimitRow>) {
          patch = next;
          return builder;
        },
        async maybeSingle() {
          const row = find();
          if (patch) {
            if (!row) return { data: null, error: null };
            Object.assign(row, patch);
            return { data: { hit_count: row.hit_count }, error: null };
          }
          return { data: row ? { ...row } : null, error: null };
        },
        async upsert(row: LimitRow) {
          store.set(`${row.bucket}|${row.rate_key}`, { ...row });
          return { error: null };
        },
      };
      return builder;
    },
  };
}

vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdminClient: () => fakeAdmin(),
}));

vi.mock("next/headers", () => ({
  headers: async () => ({
    get: (name: string) => (name === "x-forwarded-for" ? forwardedFor : null),
  }),
}));

import {
  ARENA_CODE_PREVIEW_LIMIT,
  allowArenaCodePreview,
  arenaCodeLookupKey,
} from "@/lib/arena/code-lookup-guard";

describe("arena code lookup rate limit", () => {
  beforeEach(() => {
    store.clear();
    forwardedFor = "203.0.113.7";
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-07T12:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("allows lookups under the threshold", async () => {
    for (let i = 0; i < 5; i += 1) {
      expect(await allowArenaCodePreview("party")).toBe(true);
    }
  });

  it("allows exactly the threshold, then blocks", async () => {
    for (let i = 0; i < ARENA_CODE_PREVIEW_LIMIT.maxRequests; i += 1) {
      expect(await allowArenaCodePreview("party")).toBe(true);
    }
    expect(await allowArenaCodePreview("party")).toBe(false);
    expect(await allowArenaCodePreview("party")).toBe(false);
  });

  it("resets after the window", async () => {
    for (let i = 0; i < ARENA_CODE_PREVIEW_LIMIT.maxRequests; i += 1) {
      await allowArenaCodePreview("crew");
    }
    expect(await allowArenaCodePreview("crew")).toBe(false);
    vi.setSystemTime(Date.now() + ARENA_CODE_PREVIEW_LIMIT.windowMs + 1);
    expect(await allowArenaCodePreview("crew")).toBe(true);
  });

  it("separates keys by code kind and by client address", async () => {
    for (let i = 0; i < ARENA_CODE_PREVIEW_LIMIT.maxRequests; i += 1) {
      await allowArenaCodePreview("event");
    }
    expect(await allowArenaCodePreview("event")).toBe(false);
    expect(await allowArenaCodePreview("challenge")).toBe(true);
    forwardedFor = "198.51.100.20";
    expect(await allowArenaCodePreview("event")).toBe(true);
    expect(arenaCodeLookupKey("event", "1.2.3.4")).not.toBe(arenaCodeLookupKey("crew", "1.2.3.4"));
  });

  it("stores only hashed identifiers", async () => {
    await allowArenaCodePreview("party");
    const keys = [...store.values()].map((row) => row.rate_key);
    expect(keys).toHaveLength(1);
    expect(keys[0]).not.toContain("203.0.113.7");
    expect(keys[0]).not.toContain("party");
  });
});
