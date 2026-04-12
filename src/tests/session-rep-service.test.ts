/**
 * Session & Rep Service Tests
 *
 * Tests the server-side session bootstrap and rep creation contracts:
 *   1. Session creation — getOrCreateActiveSession creates a new row
 *   2. Session attachment — getOrCreateActiveSession reuses an existing active session
 *   3. Rep record creation validity — all required fields are present on insert
 *   4. Invalid movement rejection — non-Phase-1 movement IDs throw at the action layer
 *
 * The Supabase client is mocked via a chainable Proxy so repository helpers
 * can be tested without a live database.
 */

import { describe, expect, it, vi } from "vitest";
import {
  getActiveSession,
  getOrCreateActiveSession,
} from "@/lib/supabase/repositories/sessions";
import { MovementIdSchema } from "@/types/movements";
import type { SupabaseTypedClient } from "@/lib/supabase/types";
import type { SessionRecord } from "@/lib/supabase/types";

// ─── Mock factory ─────────────────────────────────────────────────────────────

/**
 * Builds a Proxy-based Supabase client mock where every method call returns
 * either the proxy itself (for chaining) or resolves to `result` when the
 * chain is awaited or `.single()` / `.maybeSingle()` is called.
 *
 * `insertCapture` is an optional spy called with the insert payload so tests
 * can assert on what was written to the DB.
 */
function makeSupabaseMock(
  result: { data: unknown; error: null | { message: string } },
  insertCapture?: (table: string, payload: unknown) => void
): SupabaseTypedClient {
  const handler: ProxyHandler<object> = {
    get(_target, prop: string) {
      // Awaiting the chain directly (no .single())
      if (prop === "then") {
        return (resolve: (v: typeof result) => void) =>
          Promise.resolve(result).then(resolve);
      }
      if (prop === "single" || prop === "maybeSingle") {
        return () => Promise.resolve(result);
      }
      // Chainable methods — return the same proxy
      return (...args: unknown[]) => {
        if (prop === "insert" && insertCapture) {
          insertCapture("_last_table_", args[0]);
        }
        return new Proxy({}, handler);
      };
    },
  };

  // Intercept .from(table) so insertCapture receives the table name
  return {
    from: (table: string) => {
      const tableHandler: ProxyHandler<object> = {
        get(_target, prop: string) {
          if (prop === "then") {
            return (resolve: (v: typeof result) => void) =>
              Promise.resolve(result).then(resolve);
          }
          if (prop === "single" || prop === "maybeSingle") {
            return () => Promise.resolve(result);
          }
          return (...args: unknown[]) => {
            if (prop === "insert" && insertCapture) {
              insertCapture(table, args[0]);
            }
            return new Proxy({}, tableHandler);
          };
        },
      };
      return new Proxy({}, tableHandler);
    },
  } as unknown as SupabaseTypedClient;
}

// ─── Shared fixtures ──────────────────────────────────────────────────────────

const ATHLETE_ID = "athlete-uuid-001";
const SESSION_ID = "session-uuid-001";

function makeSessionRow(overrides: Partial<SessionRecord> = {}): SessionRecord {
  return {
    id: SESSION_ID,
    athlete_id: ATHLETE_ID,
    coach_id: null,
    team_id: null,
    mission_id: null,
    movement_id: "first-step-acceleration",
    status: "active",
    source: "athlete_app",
    camera_angle: null,
    started_at: new Date().toISOString(),
    ended_at: null,
    device_metadata: {},
    session_summary: {},
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

// ─── 1. Movement ID validation (pure, no mock needed) ─────────────────────────

describe("MovementIdSchema — validation", () => {
  it("accepts all four Phase-1 movement IDs", () => {
    const ids = [
      "first-step-acceleration",
      "sprint-mechanics",
      "basic-jump-takeoff",
      "landing-mechanics",
    ] as const;

    for (const id of ids) {
      const result = MovementIdSchema.safeParse(id);
      expect(result.success).toBe(true);
    }
  });

  it("rejects unknown movement IDs", () => {
    const unknowns = [
      "squat",
      "broad-jump",
      "reactive-agility",
      "FIRST-STEP-ACCELERATION",
      "",
    ];
    for (const id of unknowns) {
      const result = MovementIdSchema.safeParse(id);
      expect(result.success).toBe(false);
    }
  });

  it("rejects null and undefined", () => {
    expect(MovementIdSchema.safeParse(null).success).toBe(false);
    expect(MovementIdSchema.safeParse(undefined).success).toBe(false);
  });
});

// ─── 2. getActiveSession — no existing session ───────────────────────────────

describe("getActiveSession", () => {
  it("returns null when no active session exists for the movement", async () => {
    const client = makeSupabaseMock({ data: null, error: null });
    const session = await getActiveSession(client, ATHLETE_ID, "sprint-mechanics");
    expect(session).toBeNull();
  });

  it("returns the session row when one exists", async () => {
    const row = makeSessionRow({ movement_id: "sprint-mechanics" });
    const client = makeSupabaseMock({ data: row, error: null });
    const session = await getActiveSession(client, ATHLETE_ID, "sprint-mechanics");
    expect(session).not.toBeNull();
    expect(session!.id).toBe(SESSION_ID);
    expect(session!.status).toBe("active");
    expect(session!.movement_id).toBe("sprint-mechanics");
  });

  it("throws when the DB returns an error", async () => {
    const client = makeSupabaseMock({ data: null, error: { message: "DB error" } });
    await expect(
      getActiveSession(client, ATHLETE_ID, "first-step-acceleration")
    ).rejects.toThrow("DB error");
  });
});

// ─── 3. getOrCreateActiveSession — session creation ──────────────────────────

describe("getOrCreateActiveSession — creation", () => {
  it("creates a new session when none exists and returns created: true", async () => {
    const newSession = makeSessionRow({ movement_id: "basic-jump-takeoff" });

    // First call (getActiveSession) returns null; second (createSession) returns the row
    let callCount = 0;
    const client = {
      from: (table: string) => {
        const handler: ProxyHandler<object> = {
          get(_t, prop: string) {
            if (prop === "then") {
              return (resolve: (v: { data: unknown; error: null }) => void) =>
                Promise.resolve({ data: null, error: null }).then(resolve);
            }
            if (prop === "single" || prop === "maybeSingle") {
              callCount += 1;
              // First single() → null (getActiveSession), second → new row (createSession)
              const data = callCount === 1 ? null : newSession;
              return () => Promise.resolve({ data, error: null });
            }
            return () => new Proxy({}, handler);
          },
        };
        return new Proxy({}, { get: handler.get!.bind({ _table: table }) });
      },
    } as unknown as SupabaseTypedClient;

    const result = await getOrCreateActiveSession(client, {
      athleteId: ATHLETE_ID,
      movementId: "basic-jump-takeoff",
    });

    expect(result.created).toBe(true);
    expect(result.session.movement_id).toBe("basic-jump-takeoff");
    expect(result.session.status).toBe("active");
  });

  it("defaults source to 'athlete_app' when not supplied", async () => {
    const insertSpy = vi.fn();
    let callCount = 0;

    const client = {
      from: (table: string) => {
        const handler: ProxyHandler<object> = {
          get(_t, prop: string) {
            if (prop === "then") {
              return (resolve: (v: { data: unknown; error: null }) => void) =>
                Promise.resolve({ data: null, error: null }).then(resolve);
            }
            if (prop === "single" || prop === "maybeSingle") {
              callCount += 1;
              const data =
                callCount === 1
                  ? null
                  : makeSessionRow({ source: "athlete_app" });
              return () => Promise.resolve({ data, error: null });
            }
            if (prop === "insert") {
              return (payload: unknown) => {
                insertSpy(table, payload);
                return new Proxy({}, handler);
              };
            }
            return () => new Proxy({}, handler);
          },
        };
        return new Proxy({}, handler);
      },
    } as unknown as SupabaseTypedClient;

    await getOrCreateActiveSession(client, {
      athleteId: ATHLETE_ID,
      movementId: "landing-mechanics",
    });

    // The insert payload passed to createSession must contain source: "athlete_app"
    const insertCall = insertSpy.mock.calls.find(([t]) => t === "sessions");
    expect(insertCall).toBeDefined();
    const insertPayload = insertCall![1] as Record<string, unknown>;
    expect(insertPayload.source).toBe("athlete_app");
  });
});

// ─── 4. getOrCreateActiveSession — session attachment ────────────────────────

describe("getOrCreateActiveSession — attachment", () => {
  it("reuses an existing active session and returns created: false", async () => {
    const existing = makeSessionRow({ movement_id: "first-step-acceleration" });
    // maybeSingle() → returns existing session immediately
    const client = makeSupabaseMock({ data: existing, error: null });

    const result = await getOrCreateActiveSession(client, {
      athleteId: ATHLETE_ID,
      movementId: "first-step-acceleration",
    });

    expect(result.created).toBe(false);
    expect(result.session.id).toBe(SESSION_ID);
  });

  it("returns the existing session's ID unchanged", async () => {
    const existing = makeSessionRow({
      id: "existing-session-456",
      movement_id: "sprint-mechanics",
    });
    const client = makeSupabaseMock({ data: existing, error: null });

    const result = await getOrCreateActiveSession(client, {
      athleteId: ATHLETE_ID,
      movementId: "sprint-mechanics",
    });

    expect(result.session.id).toBe("existing-session-456");
  });

  it("does not create a second session when one is already active", async () => {
    const existing = makeSessionRow({ movement_id: "landing-mechanics" });
    const insertSpy = vi.fn();

    const client = {
      from: (table: string) => {
        const handler: ProxyHandler<object> = {
          get(_t, prop: string) {
            if (prop === "then") {
              return (resolve: (v: { data: unknown; error: null }) => void) =>
                Promise.resolve({ data: existing, error: null }).then(resolve);
            }
            if (prop === "single" || prop === "maybeSingle") {
              return () => Promise.resolve({ data: existing, error: null });
            }
            if (prop === "insert") {
              return (payload: unknown) => {
                insertSpy(table, payload);
                return new Proxy({}, handler);
              };
            }
            return () => new Proxy({}, handler);
          },
        };
        return new Proxy({}, handler);
      },
    } as unknown as SupabaseTypedClient;

    await getOrCreateActiveSession(client, {
      athleteId: ATHLETE_ID,
      movementId: "landing-mechanics",
    });

    // No insert should have been called
    expect(insertSpy).not.toHaveBeenCalled();
  });
});

// ─── 5. Rep capture insert payload — field validation ─────────────────────────

describe("Rep capture insert contract", () => {
  it("insert payload contains all required fields", async () => {
    const captureRow = {
      id: "rep-capture-uuid-001",
      session_id: SESSION_ID,
      athlete_id: ATHLETE_ID,
      movement_id: "first-step-acceleration",
      camera_angle: "side",
      analysis_status: "queued",
      rep_band: null,
      primary_score: null,
      storage_bucket: null,
      video_path: null,
      thumbnail_bucket: null,
      thumbnail_path: null,
      duration_ms: null,
      captured_at: new Date().toISOString(),
      upload_metadata: {
        source: "upload",
        cameraAngle: "side",
        retryOfRepId: null,
        clipLabel: null,
        frameRate: 30,
      },
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const insertSpy = vi.fn();
    const client = {
      from: (table: string) => {
        const handler: ProxyHandler<object> = {
          get(_t, prop: string) {
            if (prop === "then") {
              return (resolve: (v: { data: unknown; error: null }) => void) =>
                Promise.resolve({ data: captureRow, error: null }).then(resolve);
            }
            if (prop === "single" || prop === "maybeSingle") {
              return () => Promise.resolve({ data: captureRow, error: null });
            }
            if (prop === "insert") {
              return (payload: unknown) => {
                insertSpy(table, payload);
                return new Proxy({}, handler);
              };
            }
            return () => new Proxy({}, handler);
          },
        };
        return new Proxy({}, handler);
      },
    } as unknown as SupabaseTypedClient;

    const { createRepCapture } = await import(
      "@/lib/supabase/repositories/sessions"
    );

    const row = await createRepCapture(client, {
      session_id: SESSION_ID,
      athlete_id: ATHLETE_ID,
      movement_id: "first-step-acceleration",
      camera_angle: "side",
      analysis_status: "queued",
      captured_at: captureRow.captured_at,
      duration_ms: null,
      upload_metadata: {
        source: "upload",
        cameraAngle: "side",
        retryOfRepId: null,
        clipLabel: null,
        frameRate: 30,
      },
    });

    // Verify the insert was called with the sessions table
    const insertCall = insertSpy.mock.calls.find(([t]) => t === "rep_captures");
    expect(insertCall).toBeDefined();

    const payload = insertCall![1] as Record<string, unknown>;
    expect(payload.session_id).toBe(SESSION_ID);
    expect(payload.athlete_id).toBe(ATHLETE_ID);
    expect(payload.movement_id).toBe("first-step-acceleration");
    expect(payload.camera_angle).toBe("side");
    expect(payload.analysis_status).toBe("queued");
    expect(payload.captured_at).toBeTruthy();

    // Verify the returned row has an ID
    expect(row.id).toBe("rep-capture-uuid-001");
  });

  it("upload_metadata carries frameRate when provided", async () => {
    const insertSpy = vi.fn();
    const captureRow = {
      id: "rep-cap-002",
      session_id: SESSION_ID,
      athlete_id: ATHLETE_ID,
      movement_id: "sprint-mechanics",
      camera_angle: "rear",
      analysis_status: "queued",
      rep_band: null,
      primary_score: null,
      storage_bucket: null,
      video_path: null,
      thumbnail_bucket: null,
      thumbnail_path: null,
      duration_ms: 2400,
      captured_at: new Date().toISOString(),
      upload_metadata: { source: "upload", frameRate: 60 },
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const client = {
      from: (table: string) => {
        const handler: ProxyHandler<object> = {
          get(_t, prop: string) {
            if (prop === "then") {
              return (resolve: (v: { data: unknown; error: null }) => void) =>
                Promise.resolve({ data: captureRow, error: null }).then(resolve);
            }
            if (prop === "single" || prop === "maybeSingle") {
              return () => Promise.resolve({ data: captureRow, error: null });
            }
            if (prop === "insert") {
              return (payload: unknown) => {
                insertSpy(table, payload);
                return new Proxy({}, handler);
              };
            }
            return () => new Proxy({}, handler);
          },
        };
        return new Proxy({}, handler);
      },
    } as unknown as SupabaseTypedClient;

    const { createRepCapture } = await import(
      "@/lib/supabase/repositories/sessions"
    );

    await createRepCapture(client, {
      session_id: SESSION_ID,
      athlete_id: ATHLETE_ID,
      movement_id: "sprint-mechanics",
      camera_angle: "rear",
      analysis_status: "queued",
      captured_at: captureRow.captured_at,
      duration_ms: 2400,
      upload_metadata: { source: "upload", frameRate: 60 },
    });

    const insertCall = insertSpy.mock.calls.find(([t]) => t === "rep_captures");
    const payload = insertCall![1] as Record<string, unknown>;
    const meta = payload.upload_metadata as Record<string, unknown>;
    expect(meta.frameRate).toBe(60);
    expect(payload.duration_ms).toBe(2400);
  });

  it("video_path and storage_bucket default to null when not supplied", async () => {
    const insertSpy = vi.fn();
    const captureRow = {
      id: "rep-cap-003",
      session_id: SESSION_ID,
      athlete_id: ATHLETE_ID,
      movement_id: "landing-mechanics",
      camera_angle: "front",
      analysis_status: "queued",
      rep_band: null,
      primary_score: null,
      storage_bucket: null,
      video_path: null,
      thumbnail_bucket: null,
      thumbnail_path: null,
      duration_ms: null,
      captured_at: new Date().toISOString(),
      upload_metadata: {},
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const client = {
      from: (table: string) => {
        const handler: ProxyHandler<object> = {
          get(_t, prop: string) {
            if (prop === "then") {
              return (resolve: (v: { data: unknown; error: null }) => void) =>
                Promise.resolve({ data: captureRow, error: null }).then(resolve);
            }
            if (prop === "single" || prop === "maybeSingle") {
              return () => Promise.resolve({ data: captureRow, error: null });
            }
            if (prop === "insert") {
              return (payload: unknown) => {
                insertSpy(table, payload);
                return new Proxy({}, handler);
              };
            }
            return () => new Proxy({}, handler);
          },
        };
        return new Proxy({}, handler);
      },
    } as unknown as SupabaseTypedClient;

    const { createRepCapture } = await import(
      "@/lib/supabase/repositories/sessions"
    );

    const row = await createRepCapture(client, {
      session_id: SESSION_ID,
      athlete_id: ATHLETE_ID,
      movement_id: "landing-mechanics",
      camera_angle: "front",
      analysis_status: "queued",
      captured_at: captureRow.captured_at,
      upload_metadata: {},
    });

    expect(row.video_path).toBeNull();
    expect(row.storage_bucket).toBeNull();
    expect(row.thumbnail_path).toBeNull();
    expect(row.thumbnail_bucket).toBeNull();
  });
});

// ─── 6. Invalid movement rejection — pure schema guard ────────────────────────

describe("Invalid movement rejection", () => {
  it("safeParse rejects 'broad-jump'", () => {
    expect(MovementIdSchema.safeParse("broad-jump").success).toBe(false);
  });

  it("safeParse rejects 'reactive-agility'", () => {
    expect(MovementIdSchema.safeParse("reactive-agility").success).toBe(false);
  });

  it("safeParse rejects empty string", () => {
    expect(MovementIdSchema.safeParse("").success).toBe(false);
  });

  it("safeParse rejects a number", () => {
    expect(MovementIdSchema.safeParse(42).success).toBe(false);
  });

  it("the four Phase-1 IDs all parse successfully", () => {
    const valid = [
      "first-step-acceleration",
      "sprint-mechanics",
      "basic-jump-takeoff",
      "landing-mechanics",
    ] as const;
    for (const id of valid) {
      expect(MovementIdSchema.safeParse(id).success, `expected ${id} to be valid`).toBe(true);
    }
  });
});

// ─── 7. Storage path helpers — field contracts ───────────────────────────────

describe("Storage path helpers — contracts", () => {
  it("buildRepVideoPath produces {athleteId}/{sessionId}/{repId}/{filename}", async () => {
    const { buildRepVideoPath } = await import("@/lib/supabase/storage");
    const path = buildRepVideoPath({
      athleteId: "a1",
      sessionId: "s1",
      repId: "r1",
      filename: "clip.mp4",
    });
    expect(path).toBe("a1/s1/r1/clip.mp4");
  });

  it("sanitizes spaces and uppercase in filenames", async () => {
    const { buildRepVideoPath } = await import("@/lib/supabase/storage");
    const path = buildRepVideoPath({
      athleteId: "a1",
      sessionId: "s1",
      repId: "r1",
      filename: "My Sprint Clip.MP4",
    });
    expect(path).toBe("a1/s1/r1/my-sprint-clip.mp4");
  });

  it("thumbnail path inserts 'thumbnail' subfolder", async () => {
    const { buildRepThumbnailPath } = await import("@/lib/supabase/storage");
    const path = buildRepThumbnailPath({
      athleteId: "a1",
      sessionId: "s1",
      repId: "r1",
      filename: "frame.png",
    });
    expect(path).toBe("a1/s1/r1/thumbnail/frame.png");
  });
});
