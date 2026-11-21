import { NextResponse } from "next/server";
import { z } from "zod";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import { hasSupabaseServiceRoleEnv } from "@/lib/supabase/env-server";
import type { Json } from "@/lib/supabase/database.types";
import {
  checkAnalyticsIngestRateLimit,
  getIngestClientIp,
} from "@/lib/server/analytics-ingest-rate-limit";
import { sanitizeAnalyticsEvents } from "@/lib/server/analytics-sanitize";
import { reclassifyUntrustedClientEvent } from "@/lib/analytics-trust";

const QueuedEventSchema = z.object({
  name: z.string().min(1).max(100),
  props: z.record(z.unknown()).default({}),
  ts: z
    .string()
    .refine((v) => !isNaN(Date.parse(v)), {
      message: "ts must be a valid ISO 8601 date string",
    }),
  sessionId: z.string().max(128).optional(),
  /** Client-generated id for retry/dedupe (also mirrored into props.eventId). */
  eventId: z.string().min(8).max(128).optional(),
});

const BatchSchema = z.object({
  events: z.array(QueuedEventSchema).min(1).max(50),
});

/**
 * POST /api/events
 * Ingests batched analytics events from the client-side queue.
 * Used as NEXT_PUBLIC_ANALYTICS_ENDPOINT.
 *
 * No auth required — events are anonymous by design, so they are never proof of
 * payment. Revenue event names are stored as client-reported (see
 * `src/lib/analytics-trust.ts`).
 * Returns 503 with a clear message when SUPABASE_SERVICE_ROLE_KEY is unset (avoids
 * a generic 500 from getSupabaseAdminClient).
 * Best-effort per-IP rate limit (in-memory, per serverless instance) — see
 * `src/lib/server/analytics-ingest-rate-limit.ts`.
 */
export async function POST(request: Request) {
  const ip = getIngestClientIp(request);
  const limit = checkAnalyticsIngestRateLimit(ip);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many analytics ingest requests from this client. Try again later." },
      {
        status: 429,
        headers: { "Retry-After": String(limit.retryAfterSec) },
      }
    );
  }

  if (!hasSupabaseServiceRoleEnv()) {
    return NextResponse.json(
      {
        error:
          "Analytics ingest is not configured: privileged Supabase server credentials are missing.",
      },
      { status: 503 }
    );
  }

  let body: unknown;

  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = BatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid event payload.", details: parsed.error.flatten() },
      { status: 422 }
    );
  }

  const events = sanitizeAnalyticsEvents(parsed.data.events).map(reclassifyUntrustedClientEvent);

  try {
    const admin = getSupabaseAdminClient();

    const rows = events.map((e) => {
      const props: Record<string, unknown> = { ...(e.props ?? {}) };
      if (e.eventId && props.eventId == null) {
        props.eventId = e.eventId;
      }
      return {
        name: e.name,
        props: props as Json,
        session_id: e.sessionId ?? null,
        ts: e.ts ? new Date(e.ts).toISOString() : new Date().toISOString(),
      };
    });

    const { error } = await admin.from("analytics_events").insert(rows);

    if (error) {
      console.error("[api/events] Supabase insert error:", error);
      return NextResponse.json({ error: "Failed to persist events." }, { status: 500 });
    }

    return NextResponse.json({ ok: true, ingested: events.length });
  } catch (err) {
    console.error("[api/events] Unexpected error:", err);
    return NextResponse.json({ error: "Internal server error." }, { status: 500 });
  }
}
