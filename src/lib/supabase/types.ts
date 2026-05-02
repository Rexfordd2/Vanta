import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

export type SupabaseTypedClient = SupabaseClient<Database>;
export type PublicSchema = Database["public"];
export type TableName = keyof PublicSchema["Tables"];

export type Row<T extends TableName> = PublicSchema["Tables"][T]["Row"];
export type InsertDto<T extends TableName> = PublicSchema["Tables"][T]["Insert"];
export type UpdateDto<T extends TableName> = PublicSchema["Tables"][T]["Update"];

export type ProfileRecord = Row<"profiles">;
export type AthleteProfileRecord = Row<"athlete_profiles">;
export type CoachProfileRecord = Row<"coach_profiles">;
export type TeamRecord = Row<"teams">;
export type TeamCoachRecord = Row<"team_coaches">;
export type TeamAthleteRecord = Row<"team_athletes">;
export type MovementProfileRecord = Row<"movement_profiles">;
export type ScoringModelRecord = Row<"scoring_models">;
export type FaultDefinitionRecord = Row<"fault_definitions">;
export type CueDefinitionRecord = Row<"cue_definitions">;
export type MissionRecord = Row<"missions">;
export type SessionRecord = Row<"sessions">;
export type RepCaptureRecord = Row<"rep_captures">;
export type PoseFrameRecord = Row<"pose_frames">;
export type RepAnalysisRecord = Row<"rep_analyses">;
export type MetricScoreRecord = Row<"metric_scores">;
export type DetectedFaultRecord = Row<"detected_faults">;
export type RecommendedCueRecord = Row<"recommended_cues">;
export type SessionScoreRecord = Row<"session_scores">;
export type TrendScoreRecord = Row<"trend_scores">;
export type AchievementRecord = Row<"achievements">;
export type CoachReviewRecord = Row<"coach_reviews">;
export type CoachCommentRecord = Row<"coach_comments">;
export type ChallengeAttemptRecord = Row<"challenge_attempts">;
export type MusicBankTrackRecord = Row<"music_bank_tracks">;
export type BetaLeadRecord = Row<"beta_leads">;
export type BillingCustomerRecord = Row<"billing_customers">;
