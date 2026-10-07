"use client";

import { aggregateAnalyticsEvents } from "@/lib/analytics-aggregates";

/**
 * Vanta Analytics — lightweight event tracking layer.
 *
 * Design:
 * - Zero external dependencies (works offline and in demo mode)
 * - Full TypeScript types for every tracked event
 * - localStorage queue; flushed to NEXT_PUBLIC_ANALYTICS_ENDPOINT on idle tick
 * - Set NEXT_PUBLIC_ANALYTICS_ENDPOINT=/api/events to persist to Supabase
 * - Each event carries eventId (dedupe) + env (demo|staging|production)
 *
 * Usage:
 *   import { track } from "@/lib/analytics";
 *   track("rep_uploaded", { movementId: "sprint-mechanics", sessionId: "..." });
 */

// ─── Event Catalogue ─────────────────────────────────────────────────────────

export type AnalyticsEnv = "demo" | "staging" | "production";

export type AnalyticsEvent =
  | { name: "landing_viewed"; props: { path?: string } }
  | { name: "beta_cta_clicked"; props: { source: string; href: string } }
  | { name: "coach_signup"; props: { role: "coach" } }
  | { name: "signup"; props: { role: "athlete" | "coach" } }
  | { name: "athlete_invited"; props: { source: string } }
  | {
      name: "athlete_invite_accepted";
      props: { hasCoachParam: boolean };
    }
  | { name: "session_started"; props: { movementId: string } }
  | {
      name: "rep_upload_started";
      props: {
        movementId: string;
        sessionId: string;
        source: "record" | "upload" | "model_only";
      };
    }
  | {
      name: "rep_uploaded";
      props: {
        movementId: string;
        sessionId: string;
        /** `model_only` = no clip bytes (movement model / beta shortcut), not in-browser capture. */
        source: "record" | "upload" | "model_only";
        cameraAngle: string;
      };
    }
  | {
      name: "clip_upload";
      props: {
        movementId: string;
        /** `model_only` = score-without-clip path; `record` retained for demo simulated rep only. */
        source: "record" | "upload" | "model_only";
        cameraAngle: string;
        sessionId: string;
      };
    }
  | {
      name: "analysis_completed";
      props: {
        repId: string;
        movementId: string;
        score: number;
        confidenceLevel: "high" | "medium" | "low";
        requiresReview: boolean;
        provider: string;
        /** Pose frames sampled client-side when available (no PII). */
        frameCount?: number;
        analysisDurationMs?: number;
      };
    }
  | {
      name: "analysis_started";
      props: {
        movementId: string;
        source: "record" | "upload" | "api" | "pipeline";
        hasPoseFrames: boolean;
      };
    }
  | {
      name: "pose_extraction_completed";
      props: {
        frameCount: number;
        durationMs: number;
      };
    }
  | {
      name: "pose_extraction_failed";
      props: {
        reason: string;
        frameCount: number;
      };
    }
  | {
      name: "manual_review_required";
      props: {
        movementId: string;
        reason: string;
      };
    }
  | {
      name: "routed_to_manual_review";
      props: {
        movementId: string;
        reason: string;
      };
    }
  | {
      name: "retry_started";
      props: {
        originalRepId: string;
        movementId: string;
        previousScore: number;
      };
    }
  | {
      name: "retry_completed";
      props: {
        newRepId: string;
        originalRepId: string;
        movementId: string;
        scoreDelta: number;
        improved: boolean;
      };
    }
  | {
      name: "trial_assigned";
      props: {
        movementId: string;
        source: string;
      };
    }
  | {
      name: "trial_completed";
      props: {
        movementId: string;
        finalScore: number;
        passed: boolean;
        targetScore: number;
        sessionCount: number;
      };
    }
  | {
      name: "mission_completed";
      props: {
        missionId: string;
        movementId: string;
        finalScore: number;
        targetScore: number;
        sessionCount: number;
      };
    }
  | {
      name: "coach_review_completed";
      props: {
        repId: string;
        athleteId: string;
        decision: "approved" | "overridden";
        hadScoreCorrection: boolean;
      };
    }
  | {
      name: "checkout_started";
      props: {
        planKey: string;
        planName: string;
        source: string;
      };
    }
  | {
      name: "checkout_completed";
      props: {
        planKey: string;
        stripeSessionId?: string;
      };
    }
  | { name: "coach_beta_request"; props: { source: string } }
  | { name: "demo_reset"; props: { source: "athlete" | "coach" | "demo_page" } }
  | { name: "demo_page_viewed"; props: { section?: string } }
  | { name: "internal_dashboard_viewed"; props: Record<string, never> }
  /** Private-video playback diagnostics — never include signed URLs or emails. */
  | {
      name: "playback_request_succeeded";
      props: { reason?: string; refreshed?: boolean };
    }
  | {
      name: "playback_request_denied";
      props: { reason?: string; refreshed?: boolean };
    }
  | {
      name: "playback_asset_missing";
      props: { reason?: string; refreshed?: boolean };
    }
  | {
      name: "playback_url_refreshed";
      props: { reason?: string; refreshed?: boolean };
    }
  | {
      name: "playback_failed";
      props: { reason?: string; refreshed?: boolean };
    }
  | { name: "arena_challenge_created"; props: { gameSlug?: string } }
  | { name: "arena_challenge_shared"; props: { method?: "share" | "copy" | "qr" } }
  | { name: "arena_challenge_opened"; props: { loggedIn?: boolean } }
  | { name: "arena_challenge_accepted"; props: { gameSlug?: string } }
  | { name: "arena_challenge_attempt_started"; props: { gameSlug?: string } }
  | { name: "arena_challenge_completed"; props: { outcome?: "win" | "loss" | "tie" } }
  | { name: "arena_challenge_rematch_created"; props: { gameSlug?: string } }
  | { name: "arena_party_created"; props: { gameSlug?: string } }
  | { name: "arena_party_joined"; props: { gameSlug?: string } }
  | { name: "arena_party_started"; props: { gameSlug?: string } }
  | { name: "arena_party_attempt_completed"; props: { gameSlug?: string } }
  | { name: "arena_party_completed"; props: { gameSlug?: string } }
  | { name: "arena_party_play_again"; props: { gameSlug?: string } };

export type EventName = AnalyticsEvent["name"];
export type EventProps<N extends EventName> = Extract<
  AnalyticsEvent,
  { name: N }
>["props"];

/** Canonical commercial funnel — see docs/VANTA_ANALYTICS_CONTRACT.md */
export const REQUIRED_FUNNEL_EVENTS = [
  "landing_viewed",
  "beta_cta_clicked",
  "coach_signup",
  "athlete_invited",
  "athlete_invite_accepted",
  "session_started",
  "rep_upload_started",
  "rep_uploaded",
  "analysis_completed",
  "manual_review_required",
  "coach_review_completed",
  "trial_assigned",
  "trial_completed",
  "checkout_started",
  "checkout_completed",
] as const satisfies readonly EventName[];

// ─── Storage ──────────────────────────────────────────────────────────────────

const QUEUE_KEY = "vanta.analytics.queue.v1";
const FLUSHED_IDS_KEY = "vanta.analytics.flushed.v1";
const MAX_QUEUE_SIZE = 200;
const MAX_FLUSHED_IDS = 500;
const FLUSH_DELAY_MS = 3_000;

export interface QueuedEvent {
  name: string;
  props: Record<string, unknown>;
  ts: string;
  sessionId: string;
  eventId: string;
}

function resolveAnalyticsEnv(): AnalyticsEnv {
  if (process.env.NEXT_PUBLIC_DEMO_MODE === "true" || process.env.NEXT_PUBLIC_DEMO_MODE === "1") {
    return "demo";
  }
  const explicit = process.env.NEXT_PUBLIC_ANALYTICS_ENV?.trim().toLowerCase();
  if (explicit === "demo" || explicit === "staging" || explicit === "production") {
    return explicit;
  }
  const vercel = process.env.NEXT_PUBLIC_VERCEL_ENV ?? process.env.VERCEL_ENV;
  if (vercel === "production") return "production";
  if (vercel === "preview" || vercel === "development") return "staging";
  return "staging";
}

function createEventId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `e-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`;
}

function getOrCreateSessionId(): string {
  if (typeof window === "undefined") return "ssr";

  const key = "vanta.analytics.sid";
  const existing = sessionStorage.getItem(key);
  if (existing) return existing;
  const id = `s-${Math.random().toString(36).slice(2, 10)}-${Date.now().toString(36)}`;
  sessionStorage.setItem(key, id);
  return id;
}

function readQueue(): QueuedEvent[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = JSON.parse(localStorage.getItem(QUEUE_KEY) ?? "[]") as QueuedEvent[];
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function writeQueue(queue: QueuedEvent[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(queue.slice(-MAX_QUEUE_SIZE)));
  } catch {
    // localStorage quota — silently drop
  }
}

function readFlushedIds(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = JSON.parse(sessionStorage.getItem(FLUSHED_IDS_KEY) ?? "[]") as string[];
    return new Set(Array.isArray(raw) ? raw : []);
  } catch {
    return new Set();
  }
}

function writeFlushedIds(ids: Set<string>) {
  if (typeof window === "undefined") return;
  try {
    const trimmed = [...ids].slice(-MAX_FLUSHED_IDS);
    sessionStorage.setItem(FLUSHED_IDS_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore
  }
}

// ─── Flush ────────────────────────────────────────────────────────────────────

let flushTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleFlush() {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flush();
  }, FLUSH_DELAY_MS);
}

/**
 * Flush the event queue to the configured analytics endpoint.
 * NEXT_PUBLIC_ANALYTICS_ENDPOINT is inlined at build time by Next.js.
 * No-ops gracefully if the endpoint is not configured.
 * On success, eventIds are remembered so retries do not re-queue duplicates.
 */
export async function flush() {
  const endpoint = process.env.NEXT_PUBLIC_ANALYTICS_ENDPOINT;

  const queue = readQueue();
  if (queue.length === 0) return;

  if (!endpoint) {
    if (process.env.NODE_ENV === "development") {
      console.debug("[analytics] Queue (no endpoint configured):", queue);
    }
    return;
  }

  const flushed = readFlushedIds();
  const pending = queue.filter((e) => !flushed.has(e.eventId));
  if (pending.length === 0) {
    writeQueue([]);
    return;
  }

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ events: pending }),
      keepalive: true,
    });
    if (res.ok) {
      for (const e of pending) flushed.add(e.eventId);
      writeFlushedIds(flushed);
      writeQueue([]);
    }
    // Non-OK: keep queue for retry on next track/flush
  } catch {
    // Network error — keep queue for next attempt
  }
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Track an analytics event.
 * Safe to call on SSR (no-ops) and in demo mode (queues locally).
 */
export function track<N extends EventName>(name: N, props: EventProps<N>) {
  if (typeof window === "undefined") return;

  const eventId = createEventId();
  const flushed = readFlushedIds();
  if (flushed.has(eventId)) return;

  const event: QueuedEvent = {
    name,
    props: {
      ...(props as Record<string, unknown>),
      env: resolveAnalyticsEnv(),
      eventId,
    },
    ts: new Date().toISOString(),
    sessionId: getOrCreateSessionId(),
    eventId,
  };

  const queue = readQueue();
  queue.push(event);
  writeQueue(queue);

  if (process.env.NODE_ENV === "development") {
    console.debug(`[analytics] ${name}`, event.props);
  }

  scheduleFlush();
}

/**
 * Read the current event queue. Useful for the internal KPI dashboard.
 */
export function getEventQueue(): QueuedEvent[] {
  return readQueue();
}

/**
 * Compute simple KPI aggregates from the local event queue only.
 * For cross-session / production metrics use the internal dashboard database section.
 */
export function getLocalKpis() {
  const queue = readQueue();
  return aggregateAnalyticsEvents(
    queue.map((e) => ({ name: e.name, props: e.props }))
  );
}
