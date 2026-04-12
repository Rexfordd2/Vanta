import type {
  CoachReviewRecord,
  InsertDto,
  SupabaseTypedClient,
} from "../types";
import { assertSupabaseResult, assertSupabaseSingleResult } from "./shared";

export async function createCoachReview(
  client: SupabaseTypedClient,
  input: InsertDto<"coach_reviews">
): Promise<CoachReviewRecord> {
  const { data, error } = await client
    .from("coach_reviews")
    .insert(input)
    .select("*")
    .single();

  return assertSupabaseSingleResult(
    data,
    error,
    "Unable to create coach review"
  );
}

export async function listRepCoachReviews(
  client: SupabaseTypedClient,
  repAnalysisId: string
): Promise<CoachReviewRecord[]> {
  const { data, error } = await client
    .from("coach_reviews")
    .select("*")
    .eq("rep_analysis_id", repAnalysisId)
    .order("reviewed_at", { ascending: false });

  return assertSupabaseResult(
    data ?? [],
    error,
    "Unable to list coach reviews"
  );
}
