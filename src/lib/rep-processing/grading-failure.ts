import type { Json } from "@/lib/supabase/database.types";
import type { SupabaseTypedClient } from "@/lib/supabase/types";

function mergeMetadataPatch(prev: Json | null, patch: Record<string, unknown>): Json {
  const base =
    prev && typeof prev === "object" && !Array.isArray(prev)
      ? (prev as Record<string, unknown>)
      : {};
  return { ...base, ...patch } as Json;
}

/**
 * Marks a rep whose pipeline reached the grading stage but analysis persistence failed.
 * Distinct from generic `failed` (upload/processing) for clearer athlete UX and retries.
 */
export async function markRepCaptureGradingFailed(
  client: SupabaseTypedClient,
  repCaptureId: string,
  message: string
): Promise<void> {
  const short = message.slice(0, 2000);
  const { data: row } = await client
    .from("rep_captures")
    .select("upload_metadata")
    .eq("id", repCaptureId)
    .maybeSingle();

  const meta = mergeMetadataPatch(row?.upload_metadata ?? null, {
    processingLeaseUntil: null,
    gradingFailedAt: new Date().toISOString(),
  });

  await client
    .from("rep_captures")
    .update({
      analysis_status: "grading_failed",
      upload_error: short,
      upload_metadata: meta,
    })
    .eq("id", repCaptureId);
}
