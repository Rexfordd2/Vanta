import { timingSafeEqual } from "node:crypto";
import {
  buildVantaAssessmentReport,
  type DeliveryResult,
  type VantaAssessmentReport,
} from "@/lib/athlete-houze-reporter";

export const VANTA_HOUZE_MAX_ATTEMPTS = 5;

export type VantaOutboxStatus =
  | "pending"
  | "sending"
  | "accepted"
  | "unattached"
  | "failed"
  | "held";

export type VantaOutboxWrite = {
  vanta_user_id: string;
  event_id: string;
  idempotency_key: string;
  schema_version: "1.0.0";
  occurred_at: string;
  report: Record<string, unknown>;
  status: VantaOutboxStatus;
  attempt_count: number;
  next_attempt_at: string;
  receiver_status: number | null;
  last_error: string | null;
};

type DeliveryLike =
  | DeliveryResult
  | { ok: false; skipped: true; reason: string };

function attached(delivery: DeliveryResult): boolean {
  if (!delivery.ok) return false;
  const body = delivery.body as { athleteId?: unknown; status?: unknown } | null;
  return Boolean(
    body &&
      typeof body.athleteId === "string" &&
      body.athleteId.length > 0 &&
      (body.status === "accepted" || body.status === "duplicated") &&
      (delivery.status === 200 || delivery.status === 201),
  );
}

function unresolved(delivery: DeliveryResult): boolean {
  if (!delivery.ok) return false;
  const body = delivery.body as { athleteId?: unknown } | null;
  return delivery.status === 202 || body?.athleteId == null;
}

export function nextAttemptAt(attemptCount: number, now: Date): string {
  const minutes = Math.min(64, 2 ** Math.max(0, attemptCount - 1));
  return new Date(now.getTime() + minutes * 60_000).toISOString();
}

/**
 * Plans a durable row for a linked athlete. An unlinked account is not queued.
 * The stored report is the scored summary, never the camera media.
 */
export function planVantaOutboxWrite(input: {
  enrollment: "linked" | "missing";
  assessment: Omit<VantaAssessmentReport, "externalAthleteId" | "syntheticTestData">;
  delivery: DeliveryLike;
  now?: Date;
}): VantaOutboxWrite | null {
  if (input.enrollment !== "linked") return null;
  if ("skipped" in input.delivery && input.delivery.reason === "not_linked") return null;
  const now = input.now ?? new Date();
  const report = buildVantaAssessmentReport({
    ...input.assessment,
    externalAthleteId: input.assessment.sourceAthleteId,
    syntheticTestData: false,
  }) as Record<string, unknown>;
  const eventId = String(report.eventId);
  const idempotencyKey = String(report.idempotencyKey);
  const base = {
    vanta_user_id: input.assessment.sourceAthleteId,
    event_id: eventId,
    idempotency_key: idempotencyKey,
    schema_version: "1.0.0" as const,
    occurred_at: input.assessment.occurredAt,
    report,
    attempt_count: 0,
    receiver_status: null as number | null,
    last_error: null as string | null,
  };

  if ("skipped" in input.delivery) {
    return {
      ...base,
      status: "pending",
      next_attempt_at: now.toISOString(),
      last_error: input.delivery.reason,
    };
  }
  if (attached(input.delivery)) {
    return {
      ...base,
      status: "accepted",
      next_attempt_at: now.toISOString(),
      receiver_status: input.delivery.status,
    };
  }
  if (unresolved(input.delivery)) {
    return {
      ...base,
      status: "unattached",
      next_attempt_at: now.toISOString(),
      receiver_status: input.delivery.status,
    };
  }
  if (!input.delivery.ok && input.delivery.permanent) {
    return {
      ...base,
      status: "held",
      attempt_count: VANTA_HOUZE_MAX_ATTEMPTS,
      next_attempt_at: now.toISOString(),
      receiver_status: input.delivery.status,
      last_error: input.delivery.error,
    };
  }
  return {
    ...base,
    status: "failed",
    next_attempt_at: nextAttemptAt(1, now),
    receiver_status: input.delivery.ok ? input.delivery.status : input.delivery.status,
    last_error: input.delivery.ok ? "not_attached" : input.delivery.error,
  };
}

export function finishVantaOutboxAttempt(input: {
  attemptCount: number;
  delivery: DeliveryResult;
  now?: Date;
}): Pick<VantaOutboxWrite, "status" | "attempt_count" | "next_attempt_at" | "receiver_status" | "last_error"> {
  const now = input.now ?? new Date();
  if (attached(input.delivery)) {
    return {
      status: "accepted",
      attempt_count: input.attemptCount,
      next_attempt_at: now.toISOString(),
      receiver_status: input.delivery.status,
      last_error: null,
    };
  }
  if (unresolved(input.delivery)) {
    return {
      status: "unattached",
      attempt_count: input.attemptCount,
      next_attempt_at: now.toISOString(),
      receiver_status: input.delivery.status,
      last_error: null,
    };
  }
  const permanent = !input.delivery.ok && input.delivery.permanent;
  const exhausted = permanent || input.attemptCount >= VANTA_HOUZE_MAX_ATTEMPTS;
  return {
    status: exhausted ? "held" : "failed",
    attempt_count: exhausted ? VANTA_HOUZE_MAX_ATTEMPTS : input.attemptCount,
    next_attempt_at: exhausted ? now.toISOString() : nextAttemptAt(input.attemptCount, now),
    receiver_status: input.delivery.ok ? input.delivery.status : input.delivery.status,
    last_error: input.delivery.ok ? "not_attached" : input.delivery.error,
  };
}

export function recoveryAuthorized(header: string | null | undefined, secret: string | null | undefined): boolean {
  if (!secret || !header) return false;
  const presented = header.replace(/^Bearer\s+/i, "").trim();
  const left = Buffer.from(presented);
  const right = Buffer.from(secret);
  if (left.length !== right.length) {
    timingSafeEqual(right, right);
    return false;
  }
  return timingSafeEqual(left, right);
}

export type VantaOutboxStore = {
  readStatus: (eventId: string) => Promise<VantaOutboxStatus | null>;
  save: (row: VantaOutboxWrite) => Promise<boolean>;
};

/** Accepted deliveries stay accepted. A later failure must not downgrade them. */
export async function storeVantaOutboxRow(
  store: VantaOutboxStore,
  row: VantaOutboxWrite,
): Promise<boolean> {
  const existing = await store.readStatus(row.event_id);
  if (existing === "accepted") return true;
  return store.save(row);
}
