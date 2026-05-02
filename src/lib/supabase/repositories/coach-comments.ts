import type {
  CoachCommentRecord,
  InsertDto,
  SupabaseTypedClient,
} from "../types";
import { assertSupabaseResult, assertSupabaseSingleResult } from "./shared";

export async function createCoachComment(
  client: SupabaseTypedClient,
  input: InsertDto<"coach_comments">
): Promise<CoachCommentRecord> {
  const { data, error } = await client
    .from("coach_comments")
    .insert(input)
    .select("*")
    .single();

  return assertSupabaseSingleResult(
    data,
    error,
    "Unable to create coach comment"
  );
}

export async function listRepCoachComments(
  client: SupabaseTypedClient,
  repCaptureId: string
): Promise<CoachCommentRecord[]> {
  const { data, error } = await client
    .from("coach_comments")
    .select("*")
    .eq("rep_capture_id", repCaptureId)
    .order("created_at", { ascending: true });

  return assertSupabaseResult(
    data ?? [],
    error,
    "Unable to list coach comments"
  );
}
