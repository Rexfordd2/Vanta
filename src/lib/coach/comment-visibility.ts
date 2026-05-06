export interface RawCoachFeedbackComment {
  id: string;
  body: string | null;
  created_at: string | null;
  coach_id: string;
  coach_name?: string | null;
}

export interface VisibleCoachFeedbackComment {
  id: string;
  body: string;
  createdAt: string;
  coachId: string;
  coachName: string | null;
}

export function normalizeVisibleCoachFeedbackComments(
  comments: RawCoachFeedbackComment[],
  options: { publishedToAthlete: boolean }
): VisibleCoachFeedbackComment[] {
  if (!options.publishedToAthlete) {
    return [];
  }

  return comments
    .filter((comment) => typeof comment.body === "string" && comment.body.trim().length > 0)
    .map((comment) => ({
      id: comment.id,
      body: comment.body!.trim(),
      createdAt: comment.created_at ?? new Date(0).toISOString(),
      coachId: comment.coach_id,
      coachName: comment.coach_name?.trim() || null,
    }))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}
