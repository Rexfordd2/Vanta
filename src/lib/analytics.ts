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
 *
 * Usage:
 *   import { track } from "@/lib/analytics";
 *   track("rep_uploaded", { movementId: "sprint-mechanics", sessionId: "..." });
 */

// ─── Event Catalogue ─────────────────────────────────────────────────────────

export type AnalyticsEvent =
  | { name: "coach_signup"; props: { email: string } }
  | { name: "signup"; props: { role: "athlete" | "coach" } }
  | { name: "athlete_invite_accepted"; props: { athleteId: string; coachId: string } }
  | { name: "coach_beta_request"; props: { email: string; source: string } }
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
        stripeSessionId: string;
      };
    }
  | { name: "demo_reset"; props: { source: "athlete" | "coach" | "demo_page" } }
  | { name: "demo_page_viewed"; props: { section?: string } }
  | { name: "internal_dashboard_viewed"; props: Record<string, never> };

export type EventName = AnalyticsEvent["name"];
export type EventProps<N extends EventName> = Extract<
  AnalyticsEvent,
  { name: N }
>["props"];

// ─── Storage ──────────────────────────────────────────────────────────────────

const QUEUE_KEY = "vanta.analytics.queue.v1";
const MAX_QUEUE_SIZE = 200;
const FLUSH_DELAY_MS = 3_000;

export interface QueuedEvent {
  name: string;
  props: Record<string, unknown>;
  ts: string;
  sessionId: string;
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
    return JSON.parse(localStorage.getItem(QUEUE_KEY) ?? "[]") as QueuedEvent[];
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

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ events: queue }),
      keepalive: true,
    });
    if (res.ok) {
      writeQueue([]);
    }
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

  const event: QueuedEvent = {
    name,
    props: props as Record<string, unknown>,
    ts: new Date().toISOString(),
    sessionId: getOrCreateSessionId(),
  };

  const queue = readQueue();
  queue.push(event);
  writeQueue(queue);

  if (process.env.NODE_ENV === "development") {
    console.debug(`[analytics] ${name}`, props);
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
