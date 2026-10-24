import { NextResponse } from "next/server";
import { getSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  finishVantaOutboxAttempt,
  recoveryAuthorized,
  VANTA_HOUZE_MAX_ATTEMPTS,
  type VantaOutboxStatus,
} from "@/lib/athlete-houze-outbox";
import {
  loadAthleteHouzeLinkConfig,
  sendAthleteHouzeReport,
} from "@/lib/athlete-houze-reporter";

export const dynamic = "force-dynamic";

type QueryResult<T> = { data: T | null; error: { message: string } | null };

type OutboxQuery = {
  select: (columns: string) => OutboxFilter;
  update: (row: Record<string, unknown>) => OutboxFilter;
};

type OutboxFilter = {
  in: (column: string, values: string[]) => OutboxFilter;
  lte: (column: string, value: string) => OutboxFilter;
  order: (column: string, options: { ascending: boolean }) => OutboxFilter;
  limit: (count: number) => Promise<QueryResult<DueRow[]>>;
  eq: (column: string, value: string | number) => OutboxFilter;
  select: (columns: string) => Promise<QueryResult<Array<{ event_id: string }>>>;
};

function outboxTable(): OutboxQuery {
  return getSupabaseAdminClient().from(
    "athlete_houze_delivery_outbox" as never,
  ) as unknown as OutboxQuery;
}

type DueRow = {
  vanta_user_id: string;
  event_id: string;
  attempt_count: number;
  status: VantaOutboxStatus;
  report: Record<string, unknown>;
};

/**
 * Unattended retry for assessments already saved in Vanta.
 * Vercel Cron uses GET. The saved analysis is not deleted here.
 */
export async function GET(request: Request) {
  return recover(request);
}

export async function POST(request: Request) {
  return recover(request);
}

async function recover(request: Request) {
  const secret = process.env.HOUZE_RECOVERY_SECRET || process.env.CRON_SECRET;
  if (!recoveryAuthorized(request.headers.get("authorization"), secret)) {
    return NextResponse.json({ error: "recovery_unauthorized" }, { status: 401 });
  }
  const config = loadAthleteHouzeLinkConfig();
  if (!config) {
    return NextResponse.json({ error: "sharing_not_configured", attempted: 0 }, { status: 503 });
  }

  const admin = outboxTable();
  const now = new Date().toISOString();
  const { data, error } = await admin
    .select("vanta_user_id, event_id, attempt_count, status, report, next_attempt_at")
    .in("status", ["pending", "failed", "sending"])
    .lte("next_attempt_at", now)
    .order("next_attempt_at", { ascending: true })
    .limit(10);
  if (error) {
    return NextResponse.json({ error: "outbox_unavailable" }, { status: 503 });
  }

  let attempted = 0;
  let attached = 0;
  for (const raw of (data ?? []) as unknown as DueRow[]) {
    if (raw.attempt_count >= VANTA_HOUZE_MAX_ATTEMPTS) continue;
    const claim = await admin
      .update({
        status: "sending",
        attempt_count: raw.attempt_count + 1,
        next_attempt_at: new Date(Date.now() + 2 * 60_000).toISOString(),
        updated_at: now,
      })
      .eq("vanta_user_id", raw.vanta_user_id)
      .eq("event_id", raw.event_id)
      .eq("attempt_count", raw.attempt_count)
      .select("event_id");
    if (claim.error || !claim.data?.length) continue;

    const delivery = await sendAthleteHouzeReport(raw.report, {
      ...config,
      maxAttempts: 1,
      sourceHeader: "vanta",
    });
    const finished = finishVantaOutboxAttempt({
      attemptCount: raw.attempt_count + 1,
      delivery,
    });
    await admin
      .update({
        status: finished.status,
        attempt_count: finished.attempt_count,
        next_attempt_at: finished.next_attempt_at,
        receiver_status: finished.receiver_status,
        last_error: finished.last_error,
        updated_at: new Date().toISOString(),
      })
      .eq("vanta_user_id", raw.vanta_user_id)
      .eq("event_id", raw.event_id);
    attempted += 1;
    if (finished.status === "accepted") attached += 1;
  }

  return NextResponse.json({ attempted, attached });
}
