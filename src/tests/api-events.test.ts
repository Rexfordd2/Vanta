/**
 * POST /api/events — analytics ingest route smoke tests.
 *
 * Covers:
 *   A. Happy path — batch inserted, ingested count returned
 *   B. Input validation — malformed JSON, empty events array, oversized batch,
 *      missing required fields, invalid ts string
 *   C. Infrastructure failures — SUPABASE_SERVICE_ROLE_KEY absent → 503,
 *      Supabase insert error → 500
 *   D. Abuse protection — rate limit exceeded → 429
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// ─── Hoisted mock functions ───────────────────────────────────────────────────

const { mockInsert, mockFrom } = vi.hoisted(() => {
  const mockInsert = vi.fn().mockResolvedValue({ error: null });
  const mockFrom = vi.fn().mockReturnValue({ insert: mockInsert });
  return { mockInsert, mockFrom };
});

// ─── Module mocks ─────────────────────────────────────────────────────────────

vi.mock("@/lib/supabase/admin", () => ({
  getSupabaseAdminClient: vi.fn().mockReturnValue({ from: mockFrom }),
}));

vi.mock("@/lib/supabase/env-server", () => ({
  hasSupabaseServiceRoleEnv: vi.fn(() => Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY)),
}));

vi.mock("@/lib/server/analytics-ingest-rate-limit", async () => {
  const actual = await vi.importActual<
    typeof import("@/lib/server/analytics-ingest-rate-limit")
  >("@/lib/server/analytics-ingest-rate-limit");
  return {
    ...actual,
    checkAnalyticsIngestRateLimit: vi.fn().mockReturnValue({ allowed: true }),
  };
});

// ─── Route import (after mocks) ───────────────────────────────────────────────

import { POST } from "../app/api/events/route";
import { checkAnalyticsIngestRateLimit } from "@/lib/server/analytics-ingest-rate-limit";

// ─── Helpers ──────────────────────────────────────────────────────────────────

const ENDPOINT = "http://localhost:3000/api/events";

function makeRequest(body: unknown, headers: Record<string, string> = {}) {
  return new Request(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

function makeEvent(overrides: Record<string, unknown> = {}) {
  return {
    name: "clip_upload",
    props: { movementId: "sprint-mechanics", source: "upload" },
    ts: new Date().toISOString(),
    sessionId: "s-abc123",
    ...overrides,
  };
}

// ─── A. Happy path ────────────────────────────────────────────────────────────

describe("POST /api/events — happy path", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInsert.mockResolvedValue({ error: null });
    mockFrom.mockReturnValue({ insert: mockInsert });
    vi.mocked(checkAnalyticsIngestRateLimit).mockReturnValue({ allowed: true });
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-key-test";
  });

  afterEach(() => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  });

  it("returns 200 with ingested count for a single-event batch", async () => {
    const res = await POST(makeRequest({ events: [makeEvent()] }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.ingested).toBe(1);
    expect(mockInsert).toHaveBeenCalledOnce();
  });

  it("returns 200 with correct count for a multi-event batch", async () => {
    const events = Array.from({ length: 5 }, () => makeEvent());
    const res = await POST(makeRequest({ events }));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.ingested).toBe(5);
  });

  it("inserts rows with correct field mapping (name, props, session_id, ts)", async () => {
    const ts = "2026-01-15T12:00:00.000Z";
    const event = makeEvent({ ts, sessionId: "s-mysession", name: "checkout_started" });

    await POST(makeRequest({ events: [event] }));

    const insertedRows = mockInsert.mock.calls[0][0] as Array<{
      name: string;
      session_id: string | null;
      ts: string;
    }>;
    expect(insertedRows).toHaveLength(1);
    expect(insertedRows[0]!.name).toBe("checkout_started");
    expect(insertedRows[0]!.session_id).toBe("s-mysession");
    expect(insertedRows[0]!.ts).toBe(ts);
  });

  it("maps missing sessionId to null in the inserted row", async () => {
    const event = { name: "demo_page_viewed", props: {}, ts: new Date().toISOString() };
    await POST(makeRequest({ events: [event] }));

    const rows = mockInsert.mock.calls[0][0] as Array<{ session_id: string | null }>;
    expect(rows[0]!.session_id).toBeNull();
  });
});

// ─── B. Input validation ──────────────────────────────────────────────────────

describe("POST /api/events — input validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(checkAnalyticsIngestRateLimit).mockReturnValue({ allowed: true });
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-key-test";
  });

  afterEach(() => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  });

  it("returns 400 for a non-JSON body", async () => {
    const req = new Request(ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "not-valid-json{{",
    });
    const res = await POST(req);
    expect(res.status).toBe(400);
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("returns 422 when events array is empty", async () => {
    const res = await POST(makeRequest({ events: [] }));
    expect(res.status).toBe(422);
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("returns 422 when events array exceeds 50 items", async () => {
    const events = Array.from({ length: 51 }, () => makeEvent());
    const res = await POST(makeRequest({ events }));
    expect(res.status).toBe(422);
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("returns 422 when event name is missing", async () => {
    const res = await POST(makeRequest({ events: [{ ts: new Date().toISOString(), props: {} }] }));
    expect(res.status).toBe(422);
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("returns 422 when event name is an empty string", async () => {
    const res = await POST(makeRequest({ events: [makeEvent({ name: "" })] }));
    expect(res.status).toBe(422);
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("returns 422 when event name exceeds 100 characters", async () => {
    const res = await POST(makeRequest({ events: [makeEvent({ name: "x".repeat(101) })] }));
    expect(res.status).toBe(422);
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("returns 422 when ts is not a valid date string", async () => {
    const res = await POST(makeRequest({ events: [makeEvent({ ts: "not-a-date" })] }));
    const body = await res.json();
    expect(res.status).toBe(422);
    expect(body.error).toBe("Invalid event payload.");
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("returns 422 when ts is missing", async () => {
    const { ts: _ts, ...eventWithoutTs } = makeEvent();
    const res = await POST(makeRequest({ events: [eventWithoutTs] }));
    expect(res.status).toBe(422);
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("returns 422 when sessionId exceeds 128 characters", async () => {
    const res = await POST(
      makeRequest({ events: [makeEvent({ sessionId: "s".repeat(129) })] })
    );
    expect(res.status).toBe(422);
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("returns 422 when the top-level events key is absent", async () => {
    const res = await POST(makeRequest({ data: [makeEvent()] }));
    expect(res.status).toBe(422);
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("includes structured validation details in the 422 body", async () => {
    const res = await POST(makeRequest({ events: [makeEvent({ name: "" })] }));
    const body = await res.json() as { error: string; details: unknown };
    expect(body.details).toBeDefined();
  });
});

// ─── C. Infrastructure failures ───────────────────────────────────────────────

describe("POST /api/events — infrastructure failures", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(checkAnalyticsIngestRateLimit).mockReturnValue({ allowed: true });
  });

  it("returns 503 with descriptive message when privileged server credentials are absent", async () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    const res = await POST(makeRequest({ events: [makeEvent()] }));
    const body = await res.json() as { error: string };

    expect(res.status).toBe(503);
    expect(body.error).toMatch(/privileged Supabase server credentials/i);
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("returns 500 and logs when Supabase insert returns an error", async () => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-key-test";
    mockInsert.mockResolvedValueOnce({ error: { message: "connection refused" } });
    mockFrom.mockReturnValue({ insert: mockInsert });

    const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const res = await POST(makeRequest({ events: [makeEvent()] }));
    const body = await res.json() as { error: string };

    expect(res.status).toBe(500);
    expect(body.error).toBe("Failed to persist events.");
    expect(errSpy).toHaveBeenCalledWith(
      expect.stringContaining("[api/events]"),
      expect.anything()
    );

    errSpy.mockRestore();
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  });

  it("returns 500 and logs when Supabase client throws unexpectedly", async () => {
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-key-test";
    mockFrom.mockImplementationOnce(() => {
      throw new Error("unexpected db failure");
    });

    const errSpy = vi.spyOn(console, "error").mockImplementation(() => undefined);

    const res = await POST(makeRequest({ events: [makeEvent()] }));

    expect(res.status).toBe(500);
    expect(errSpy).toHaveBeenCalledWith(
      expect.stringContaining("[api/events]"),
      expect.any(Error)
    );

    errSpy.mockRestore();
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  });
});

// ─── D. Rate limiting ─────────────────────────────────────────────────────────

describe("POST /api/events — rate limiting", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-key-test";
  });

  afterEach(() => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  });

  it("returns 429 with Retry-After header when rate limit is exceeded", async () => {
    vi.mocked(checkAnalyticsIngestRateLimit).mockReturnValue({
      allowed: false,
      retryAfterSec: 42,
    });

    const res = await POST(makeRequest({ events: [makeEvent()] }));
    const body = await res.json() as { error: string };

    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("42");
    expect(body.error).toMatch(/Too many/i);
    expect(mockInsert).not.toHaveBeenCalled();
  });

  it("does not call Supabase when rate limited", async () => {
    vi.mocked(checkAnalyticsIngestRateLimit).mockReturnValue({
      allowed: false,
      retryAfterSec: 10,
    });

    await POST(makeRequest({ events: [makeEvent()] }));

    expect(mockInsert).not.toHaveBeenCalled();
  });
});
