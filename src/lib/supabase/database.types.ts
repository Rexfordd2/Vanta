export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type UserRole = "athlete" | "coach" | "admin";
export type AnalysisStatus =
  | "queued"
  | "uploaded"
  | "processing"
  | "processed"
  | "grading"
  | "graded"
  | "grading_failed"
  | "completed"
  | "failed"
  | "needs_review"
  | "published";
export type SessionStatus =
  | "draft"
  | "active"
  | "processing"
  | "completed"
  | "cancelled";
export type RepBand =
  | "elite"
  | "solid"
  | "developing"
  | "needs_work"
  | "critical";
export type FaultSeverity = "critical" | "major" | "minor";
export type GoalType = "score_target" | "consistency" | "volume" | "review";
export type GoalStatus =
  | "assigned"
  | "in_progress"
  | "completed"
  | "expired"
  | "cancelled";
export type CameraAngle =
  | "front"
  | "front_45"
  | "side"
  | "rear"
  | "rear_45"
  | "three_quarter";
export type MovementCategory = "speed" | "power" | "stability" | "agility";
export type PrivacyRequestKind =
  | "account_deletion"
  | "data_export"
  | "video_deletion";
export type PrivacyRequestStatus =
  | "queued"
  | "in_review"
  | "completed"
  | "rejected"
  | "cancelled";
export type EnrollmentInvitationRole = "athlete" | "coach";
export type EnrollmentInvitationStatus =
  | "pending"
  | "accepted"
  | "revoked"
  | "expired"
  | "superseded";
export type EnrollmentDeliveryStatus =
  | "pending"
  | "sent"
  | "provider_failure"
  | "suppressed";
export type ArenaMatchType =
  | "solo"
  | "async_duel"
  | "live_duel"
  | "group"
  | "event";
export type ArenaMatchStatus =
  | "draft"
  | "open"
  | "active"
  | "complete"
  | "cancelled";
export type ArenaMatchVisibility = "private" | "participants" | "event_display";
export type ArenaPlayerJoinStatus = "invited" | "joined" | "declined" | "forfeited";
export type ArenaMeasurementClass =
  | "camera_verified"
  | "camera_estimated"
  | "connected_hardware"
  | "local_device"
  | "manual"
  | "unavailable";
export type ArenaInviteStatus = "pending" | "redeemed" | "expired" | "revoked";
export type ArenaRoomFormat = "score_attack" | "head_to_head";
export type ArenaRoomStatus = "lobby" | "live" | "complete" | "cancelled";
export type ArenaRoomTurnOutcomeReason = "no_score_taken" | "host_skipped" | "turn_timeout";
export type ChallengeAttemptScoreAuthority =
  | "legacy"
  | "pending"
  | "server_analysis"
  | "server_local_device"
  | "server_copy"
  | "practice";
export type ChallengeAttemptScoreStatus = "legacy" | "pending" | "finalized" | "failed";
export type RepAnalysisScoreProvenance =
  | "legacy"
  | "server_pose"
  | "server_no_evidence"
  | "client_metrics";
export type ArenaEventFormat = "open_leaderboard" | "qualifier_final";
export type ArenaEventStatus = "lobby" | "live" | "final" | "complete" | "cancelled";
export type ArenaEventMemberStatus = "joined" | "flagged" | "disqualified" | "withdrawn";
export type ArenaCrewStatus = "active" | "disbanded";
export type ArenaCrewMemberStatus = "joined" | "left";
export type ArenaSeasonStatus = "upcoming" | "active" | "complete";

type WithTimestamps = {
  created_at: string;
  updated_at: string;
};

export interface Database {
  public: {
    Tables: {
      profiles: {
        Row: WithTimestamps & {
          id: string;
          role: UserRole;
          email: string;
          full_name: string;
          avatar_url: string | null;
          phone: string | null;
          onboarding_completed: boolean;
          metadata: Json;
        };
        Insert: {
          id: string;
          role: UserRole;
          email: string;
          full_name: string;
          avatar_url?: string | null;
          phone?: string | null;
          onboarding_completed?: boolean;
          metadata?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["profiles"]["Insert"]>;
        Relationships: [];
      };
      athlete_profiles: {
        Row: WithTimestamps & {
          id: string;
          display_name: string;
          first_name: string | null;
          last_name: string | null;
          graduation_year: number | null;
          primary_sport: string | null;
          dominant_side: string | null;
          date_of_birth: string | null;
          height_cm: number | null;
          weight_kg: number | null;
          settings: Json;
        };
        Insert: {
          id: string;
          display_name: string;
          first_name?: string | null;
          last_name?: string | null;
          graduation_year?: number | null;
          primary_sport?: string | null;
          dominant_side?: string | null;
          date_of_birth?: string | null;
          height_cm?: number | null;
          weight_kg?: number | null;
          settings?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["athlete_profiles"]["Insert"]>;
        Relationships: [];
      };
      coach_profiles: {
        Row: WithTimestamps & {
          id: string;
          organization_name: string | null;
          title: string | null;
          bio: string | null;
          settings: Json;
        };
        Insert: {
          id: string;
          organization_name?: string | null;
          title?: string | null;
          bio?: string | null;
          settings?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["coach_profiles"]["Insert"]>;
        Relationships: [];
      };
      teams: {
        Row: WithTimestamps & {
          id: string;
          name: string;
          slug: string;
          sport: string;
          season: string | null;
          age_group: string | null;
          owner_coach_id: string | null;
          settings: Json;
        };
        Insert: {
          id?: string;
          name: string;
          slug: string;
          sport: string;
          season?: string | null;
          age_group?: string | null;
          owner_coach_id?: string | null;
          settings?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["teams"]["Insert"]>;
        Relationships: [];
      };
      team_coaches: {
        Row: WithTimestamps & {
          id: string;
          team_id: string;
          coach_id: string;
          role: string;
          is_active: boolean;
          assigned_at: string;
          metadata: Json;
        };
        Insert: {
          id?: string;
          team_id: string;
          coach_id: string;
          role?: string;
          is_active?: boolean;
          assigned_at?: string;
          metadata?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["team_coaches"]["Insert"]>;
        Relationships: [];
      };
      team_athletes: {
        Row: WithTimestamps & {
          id: string;
          team_id: string;
          athlete_id: string;
          jersey_number: string | null;
          is_active: boolean;
          joined_at: string;
          metadata: Json;
        };
        Insert: {
          id?: string;
          team_id: string;
          athlete_id: string;
          jersey_number?: string | null;
          is_active?: boolean;
          joined_at?: string;
          metadata?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["team_athletes"]["Insert"]>;
        Relationships: [];
      };
      movement_profiles: {
        Row: WithTimestamps & {
          id: string;
          name: string;
          categories: MovementCategory[];
          description: string;
          athlete_prompt: string;
          phase: number;
          is_active: boolean;
          metadata: Json;
        };
        Insert: {
          id: string;
          name: string;
          categories: MovementCategory[];
          description: string;
          athlete_prompt: string;
          phase: number;
          is_active?: boolean;
          metadata?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["movement_profiles"]["Insert"]>;
        Relationships: [];
      };
      scoring_models: {
        Row: WithTimestamps & {
          id: string;
          movement_id: string;
          version: string;
          name: string;
          is_active: boolean;
          trial_pass_threshold: number;
          metric_definitions: Json;
          band_thresholds: Json;
          metadata: Json;
        };
        Insert: {
          id?: string;
          movement_id: string;
          version: string;
          name: string;
          is_active?: boolean;
          trial_pass_threshold: number;
          metric_definitions?: Json;
          band_thresholds?: Json;
          metadata?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["scoring_models"]["Insert"]>;
        Relationships: [];
      };
      fault_definitions: {
        Row: WithTimestamps & {
          id: string;
          movement_id: string;
          scoring_model_id: string | null;
          name: string;
          description: string;
          severity: FaultSeverity;
          component: string;
          typical_score_range: Json;
          detection_hints: Json;
          metadata: Json;
        };
        Insert: {
          id: string;
          movement_id: string;
          scoring_model_id?: string | null;
          name: string;
          description: string;
          severity: FaultSeverity;
          component: string;
          typical_score_range?: Json;
          detection_hints?: Json;
          metadata?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["fault_definitions"]["Insert"]>;
        Relationships: [];
      };
      cue_definitions: {
        Row: WithTimestamps & {
          id: string;
          movement_id: string;
          fault_id: string;
          athlete_cue: string;
          coach_note: string;
          priority: number;
          phase: string;
          metadata: Json;
        };
        Insert: {
          id: string;
          movement_id: string;
          fault_id: string;
          athlete_cue: string;
          coach_note: string;
          priority?: number;
          phase: string;
          metadata?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["cue_definitions"]["Insert"]>;
        Relationships: [];
      };
      missions: {
        Row: WithTimestamps & {
          id: string;
          athlete_id: string;
          coach_id: string;
          team_id: string | null;
          movement_id: string;
          goal_type: GoalType;
          status: GoalStatus;
          title: string;
          description: string | null;
          target_score: number | null;
          baseline_score: number | null;
          due_at: string | null;
          completed_at: string | null;
          config: Json;
          result_summary: Json;
        };
        Insert: {
          id?: string;
          athlete_id: string;
          coach_id: string;
          team_id?: string | null;
          movement_id: string;
          goal_type: GoalType;
          status?: GoalStatus;
          title: string;
          description?: string | null;
          target_score?: number | null;
          baseline_score?: number | null;
          due_at?: string | null;
          completed_at?: string | null;
          config?: Json;
          result_summary?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["missions"]["Insert"]>;
        Relationships: [];
      };
      sessions: {
        Row: WithTimestamps & {
          id: string;
          athlete_id: string;
          coach_id: string | null;
          team_id: string | null;
          mission_id: string | null;
          movement_id: string;
          status: SessionStatus;
          camera_angle: CameraAngle | null;
          source: string;
          started_at: string | null;
          ended_at: string | null;
          device_metadata: Json;
          session_summary: Json;
        };
        Insert: {
          id?: string;
          athlete_id: string;
          coach_id?: string | null;
          team_id?: string | null;
          mission_id?: string | null;
          movement_id: string;
          status?: SessionStatus;
          camera_angle?: CameraAngle | null;
          source?: string;
          started_at?: string | null;
          ended_at?: string | null;
          device_metadata?: Json;
          session_summary?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["sessions"]["Insert"]>;
        Relationships: [];
      };
      rep_captures: {
        Row: WithTimestamps & {
          id: string;
          session_id: string;
          athlete_id: string;
          /** Generated column: always equal to athlete_id (owning auth user). */
          user_id: string;
          movement_id: string;
          camera_angle: CameraAngle | null;
          analysis_status: AnalysisStatus;
          rep_band: RepBand | null;
          primary_score: number | null;
          storage_bucket: string | null;
          video_path: string | null;
          thumbnail_bucket: string | null;
          thumbnail_path: string | null;
          duration_ms: number | null;
          captured_at: string;
          upload_metadata: Json;
          upload_error: string | null;
          capture_manifest: Json;
          capture_tag: string | null;
          capture_quality_score: number | null;
          challenge_attempt_id: string | null;
        };
        Insert: {
          id?: string;
          session_id: string;
          athlete_id: string;
          movement_id: string;
          camera_angle?: CameraAngle | null;
          analysis_status?: AnalysisStatus;
          rep_band?: RepBand | null;
          primary_score?: number | null;
          storage_bucket?: string | null;
          video_path?: string | null;
          thumbnail_bucket?: string | null;
          thumbnail_path?: string | null;
          duration_ms?: number | null;
          captured_at?: string;
          upload_metadata?: Json;
          upload_error?: string | null;
          capture_manifest?: Json;
          capture_tag?: string | null;
          capture_quality_score?: number | null;
          challenge_attempt_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["rep_captures"]["Insert"]>;
        Relationships: [];
      };
      pose_frames: {
        Row: {
          id: number;
          rep_capture_id: string;
          frame_index: number;
          timestamp_ms: number;
          landmarks: Json;
          confidence: Json;
          created_at: string;
        };
        Insert: {
          id?: number;
          rep_capture_id: string;
          frame_index: number;
          timestamp_ms: number;
          landmarks?: Json;
          confidence?: Json;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["pose_frames"]["Insert"]>;
        Relationships: [];
      };
      rep_analyses: {
        Row: WithTimestamps & {
          id: string;
          rep_capture_id: string;
          session_id: string;
          athlete_id: string;
          /** Generated column: always equal to athlete_id (owning auth user). */
          user_id: string;
          movement_id: string;
          scoring_model_id: string | null;
          status: AnalysisStatus;
          processor: string | null;
          processor_version: string | null;
          primary_score: number | null;
          rep_band: RepBand | null;
          next_action: string | null;
          manual_review_required: boolean;
          published_to_athlete: boolean;
          confidence_summary: Json;
          score_breakdown: Json;
          raw_output: Json;
          analyzed_at: string | null;
          score_provenance: RepAnalysisScoreProvenance;
        };
        Insert: {
          id?: string;
          rep_capture_id: string;
          session_id: string;
          athlete_id: string;
          movement_id: string;
          scoring_model_id?: string | null;
          status?: AnalysisStatus;
          processor?: string | null;
          processor_version?: string | null;
          primary_score?: number | null;
          rep_band?: RepBand | null;
          next_action?: string | null;
          manual_review_required?: boolean;
          published_to_athlete?: boolean;
          confidence_summary?: Json;
          score_breakdown?: Json;
          raw_output?: Json;
          analyzed_at?: string | null;
          score_provenance?: RepAnalysisScoreProvenance;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["rep_analyses"]["Insert"]>;
        Relationships: [];
      };
      metric_scores: {
        Row: {
          id: string;
          rep_analysis_id: string;
          metric_key: string;
          metric_label: string;
          score: number;
          weight: number;
          score_band: RepBand | null;
          details: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          rep_analysis_id: string;
          metric_key: string;
          metric_label: string;
          score: number;
          weight: number;
          score_band?: RepBand | null;
          details?: Json;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["metric_scores"]["Insert"]>;
        Relationships: [];
      };
      detected_faults: {
        Row: {
          id: string;
          rep_analysis_id: string;
          fault_id: string;
          severity: FaultSeverity;
          confidence: Json;
          observation: string | null;
          is_primary: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          rep_analysis_id: string;
          fault_id: string;
          severity: FaultSeverity;
          confidence?: Json;
          observation?: string | null;
          is_primary?: boolean;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["detected_faults"]["Insert"]>;
        Relationships: [];
      };
      recommended_cues: {
        Row: {
          id: string;
          rep_analysis_id: string;
          cue_id: string;
          rank: number;
          confidence: Json;
          rationale: string | null;
          is_primary: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          rep_analysis_id: string;
          cue_id: string;
          rank?: number;
          confidence?: Json;
          rationale?: string | null;
          is_primary?: boolean;
          created_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["recommended_cues"]["Insert"]
        >;
        Relationships: [];
      };
      session_scores: {
        Row: WithTimestamps & {
          id: string;
          session_id: string;
          athlete_id: string;
          movement_id: string;
          best_rep_id: string | null;
          rep_count: number;
          overall_score: number | null;
          average_score: number | null;
          score_breakdown: Json;
          published_at: string | null;
        };
        Insert: {
          id?: string;
          session_id: string;
          athlete_id: string;
          movement_id: string;
          best_rep_id?: string | null;
          rep_count?: number;
          overall_score?: number | null;
          average_score?: number | null;
          score_breakdown?: Json;
          published_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["session_scores"]["Insert"]>;
        Relationships: [];
      };
      trend_scores: {
        Row: {
          id: string;
          athlete_id: string;
          movement_id: string;
          session_id: string | null;
          source: string;
          trend_date: string;
          score: number;
          baseline_score: number | null;
          delta_score: number | null;
          rolling_average: number | null;
          score_breakdown: Json;
          metadata: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          athlete_id: string;
          movement_id: string;
          session_id?: string | null;
          source?: string;
          trend_date: string;
          score: number;
          baseline_score?: number | null;
          delta_score?: number | null;
          rolling_average?: number | null;
          score_breakdown?: Json;
          metadata?: Json;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["trend_scores"]["Insert"]>;
        Relationships: [];
      };
      achievements: {
        Row: {
          id: string;
          athlete_id: string;
          mission_id: string | null;
          movement_id: string | null;
          achievement_type: string;
          title: string;
          description: string | null;
          artifact: Json;
          earned_at: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          athlete_id: string;
          mission_id?: string | null;
          movement_id?: string | null;
          achievement_type: string;
          title: string;
          description?: string | null;
          artifact?: Json;
          earned_at?: string;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["achievements"]["Insert"]>;
        Relationships: [];
      };
      coach_reviews: {
        Row: WithTimestamps & {
          id: string;
          rep_analysis_id: string;
          rep_capture_id: string;
          athlete_id: string;
          coach_id: string;
          corrected_score: number | null;
          corrected_fault_id: string | null;
          corrected_cue_id: string | null;
          notes: string | null;
          review_payload: Json;
          reviewed_at: string;
        };
        Insert: {
          id?: string;
          rep_analysis_id: string;
          rep_capture_id: string;
          athlete_id: string;
          coach_id: string;
          corrected_score?: number | null;
          corrected_fault_id?: string | null;
          corrected_cue_id?: string | null;
          notes?: string | null;
          review_payload?: Json;
          reviewed_at?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["coach_reviews"]["Insert"]>;
        Relationships: [];
      };
      coach_comments: {
        Row: WithTimestamps & {
          id: string;
          rep_capture_id: string | null;
          athlete_id: string;
          coach_id: string;
          body: string;
          metadata: Json;
        };
        Insert: {
          id?: string;
          rep_capture_id?: string | null;
          athlete_id: string;
          coach_id: string;
          body: string;
          metadata?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["coach_comments"]["Insert"]>;
        Relationships: [];
      };
      challenge_attempts: {
        Row: WithTimestamps & {
          id: string;
          athlete_id: string;
          rep_analysis_id: string | null;
          challenge_slug: string;
          challenge_name: string;
          exercise_type: string;
          target_bpm: number;
          rhythm_score: number | null;
          tempo_accuracy: number | null;
          movement_score: number | null;
          velocity_avg_mps: number | null;
          fatigue_drop_percent: number | null;
          source: "pose" | "velocity" | "heuristic" | "demo" | "unavailable";
          confidence: number;
          raw_output: Json;
          rep_capture_id: string | null;
          score_authority: ChallengeAttemptScoreAuthority;
          score_status: ChallengeAttemptScoreStatus;
          arena_match_id: string | null;
          source_attempt_id: string | null;
          scored_at: string | null;
        };
        Insert: {
          id?: string;
          athlete_id: string;
          rep_analysis_id?: string | null;
          challenge_slug: string;
          challenge_name: string;
          exercise_type: string;
          target_bpm: number;
          rhythm_score?: number | null;
          tempo_accuracy?: number | null;
          movement_score?: number | null;
          velocity_avg_mps?: number | null;
          fatigue_drop_percent?: number | null;
          source: "pose" | "velocity" | "heuristic" | "demo" | "unavailable";
          confidence?: number;
          raw_output?: Json;
          rep_capture_id?: string | null;
          score_authority?: ChallengeAttemptScoreAuthority;
          score_status?: ChallengeAttemptScoreStatus;
          arena_match_id?: string | null;
          source_attempt_id?: string | null;
          scored_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["challenge_attempts"]["Insert"]>;
        Relationships: [];
      };
      music_tracks: {
        Row: WithTimestamps & {
          id: string;
          created_by: string | null;
          provider:
            | "manual"
            | "soundcloud"
            | "spotify"
            | "uploaded_mp3"
            | "royalty_free"
            | "ai_generated"
            | "app_preset";
          provider_track_id: string | null;
          title: string;
          artist: string | null;
          bpm: number | null;
          duration_ms: number | null;
          artwork_url: string | null;
          preview_url: string | null;
          embed_url: string | null;
          external_url: string | null;
          storage_path: string | null;
          playback_type:
            | "none"
            | "external"
            | "embed"
            | "sdk"
            | "stream"
            | "upload";
          rights_status:
            | "unknown"
            | "user_provided"
            | "licensed"
            | "royalty_free"
            | "app_owned"
            | "restricted";
          license_label: string | null;
          license_url: string | null;
          movement_tags: string[];
          mood_tags: string[];
          visibility: "private" | "team" | "app";
          is_app_preset: boolean;
          raw_metadata: Json;
        };
        Insert: {
          id?: string;
          created_by?: string | null;
          provider?: Database["public"]["Tables"]["music_tracks"]["Row"]["provider"];
          provider_track_id?: string | null;
          title: string;
          artist?: string | null;
          bpm?: number | null;
          duration_ms?: number | null;
          artwork_url?: string | null;
          preview_url?: string | null;
          embed_url?: string | null;
          external_url?: string | null;
          storage_path?: string | null;
          playback_type?: Database["public"]["Tables"]["music_tracks"]["Row"]["playback_type"];
          rights_status?: Database["public"]["Tables"]["music_tracks"]["Row"]["rights_status"];
          license_label?: string | null;
          license_url?: string | null;
          movement_tags?: string[];
          mood_tags?: string[];
          visibility?: Database["public"]["Tables"]["music_tracks"]["Row"]["visibility"];
          is_app_preset?: boolean;
          raw_metadata?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["music_tracks"]["Insert"]>;
        Relationships: [];
      };
      spotify_track_bpm_cache: {
        Row: {
          track_id: string;
          bpm: number;
          source: "spotify_audio_features" | "fallback";
          updated_at: string;
        };
        Insert: {
          track_id: string;
          bpm: number;
          source: "spotify_audio_features" | "fallback";
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["spotify_track_bpm_cache"]["Insert"]>;
        Relationships: [];
      };
      beta_leads: {
        Row: {
          id: string;
          full_name: string;
          email: string;
          program_name: string | null;
          athlete_count_range: string | null;
          notes: string | null;
          metadata: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          full_name: string;
          email: string;
          program_name?: string | null;
          athlete_count_range?: string | null;
          notes?: string | null;
          metadata?: Json;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["beta_leads"]["Insert"]>;
        Relationships: [];
      };
      billing_customers: {
        Row: WithTimestamps & {
          id: string;
          profile_id: string;
          provider: string;
          external_customer_id: string | null;
          subscription_status: string;
          plan_key: string | null;
          billing_email: string | null;
          metadata: Json;
        };
        Insert: {
          id?: string;
          profile_id: string;
          provider?: string;
          external_customer_id?: string | null;
          subscription_status?: string;
          plan_key?: string | null;
          billing_email?: string | null;
          metadata?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["billing_customers"]["Insert"]
        >;
        Relationships: [];
      };
      analytics_events: {
        Row: {
          id: number;
          name: string;
          props: Json;
          session_id: string | null;
          ts: string;
          created_at: string;
        };
        Insert: {
          name: string;
          props?: Json;
          session_id?: string | null;
          ts: string;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["analytics_events"]["Insert"]>;
        Relationships: [];
      };
      athlete_houze_links: {
        Row: WithTimestamps & {
          athlete_id: string;
          status: "linked" | "disconnected";
          houze_identity_id: string | null;
          linked_at: string | null;
          disconnected_at: string | null;
          consent_text_version: string;
        };
        Insert: {
          athlete_id: string;
          status: "linked" | "disconnected";
          houze_identity_id?: string | null;
          linked_at?: string | null;
          disconnected_at?: string | null;
          consent_text_version?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["athlete_houze_links"]["Insert"]>;
        Relationships: [];
      };
      privacy_requests: {
        Row: WithTimestamps & {
          id: string;
          requester_id: string;
          kind: PrivacyRequestKind;
          status: PrivacyRequestStatus;
          reason: string | null;
          details: Json;
          target_rep_capture_id: string | null;
          target_session_id: string | null;
          operator_notes: string | null;
          completed_at: string | null;
        };
        Insert: {
          id?: string;
          requester_id: string;
          kind: PrivacyRequestKind;
          status?: PrivacyRequestStatus;
          reason?: string | null;
          details?: Json;
          target_rep_capture_id?: string | null;
          target_session_id?: string | null;
          operator_notes?: string | null;
          completed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["privacy_requests"]["Insert"]>;
        Relationships: [];
      };
      enrollment_invitations: {
        Row: WithTimestamps & {
          id: string;
          email: string;
          role: EnrollmentInvitationRole;
          invited_by: string | null;
          team_id: string | null;
          token_hash: string;
          status: EnrollmentInvitationStatus;
          expires_at: string;
          accepted_at: string | null;
          revoked_at: string | null;
          auth_user_id: string | null;
          delivery_status: EnrollmentDeliveryStatus;
          delivery_error_code: string | null;
          metadata: Json;
        };
        Insert: {
          id?: string;
          email: string;
          role: EnrollmentInvitationRole;
          invited_by?: string | null;
          team_id?: string | null;
          token_hash: string;
          status?: EnrollmentInvitationStatus;
          expires_at: string;
          accepted_at?: string | null;
          revoked_at?: string | null;
          auth_user_id?: string | null;
          delivery_status?: EnrollmentDeliveryStatus;
          delivery_error_code?: string | null;
          metadata?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["enrollment_invitations"]["Insert"]
        >;
        Relationships: [];
      };
      auth_abuse_limits: {
        Row: {
          bucket: string;
          rate_key: string;
          window_start: string;
          hit_count: number;
          updated_at: string;
        };
        Insert: {
          bucket: string;
          rate_key: string;
          window_start: string;
          hit_count?: number;
          updated_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["auth_abuse_limits"]["Insert"]
        >;
        Relationships: [];
      };
      arena_matches: {
        Row: WithTimestamps & {
          id: string;
          game_slug: string;
          match_type: ArenaMatchType;
          status: ArenaMatchStatus;
          created_by: string;
          starts_at: string | null;
          completed_at: string | null;
          visibility: ArenaMatchVisibility;
          event_id: string | null;
          room_id: string | null;
          rules_version: string;
          scoring_version: string;
          rules_snapshot: Json;
        };
        Insert: {
          id?: string;
          game_slug: string;
          match_type: ArenaMatchType;
          status?: ArenaMatchStatus;
          created_by: string;
          starts_at?: string | null;
          completed_at?: string | null;
          visibility?: ArenaMatchVisibility;
          event_id?: string | null;
          room_id?: string | null;
          rules_version?: string;
          scoring_version?: string;
          rules_snapshot?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["arena_matches"]["Insert"]>;
        Relationships: [];
      };
      arena_match_players: {
        Row: WithTimestamps & {
          id: string;
          match_id: string;
          athlete_id: string;
          join_status: ArenaPlayerJoinStatus;
          seed_order: number | null;
          final_score: number | null;
          final_rank: number | null;
          measurement_class: ArenaMeasurementClass | null;
          completed_at: string | null;
        };
        Insert: {
          id?: string;
          match_id: string;
          athlete_id: string;
          join_status?: ArenaPlayerJoinStatus;
          seed_order?: number | null;
          final_score?: number | null;
          final_rank?: number | null;
          measurement_class?: ArenaMeasurementClass | null;
          completed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["arena_match_players"]["Insert"]
        >;
        Relationships: [];
      };
      arena_match_results: {
        Row: WithTimestamps & {
          id: string;
          match_id: string;
          athlete_id: string;
          challenge_attempt_id: string | null;
          rep_analysis_id: string | null;
          score: number | null;
          measurement_class: ArenaMeasurementClass;
          scoring_version: string;
          rules_version: string;
          comparable_key: string;
          attempt_source: string | null;
          confidence: number | null;
          leaderboard_eligible: boolean;
          completed_at: string;
          score_authority: ChallengeAttemptScoreAuthority | null;
        };
        Insert: {
          id?: string;
          match_id: string;
          athlete_id: string;
          challenge_attempt_id?: string | null;
          rep_analysis_id?: string | null;
          score?: number | null;
          measurement_class: ArenaMeasurementClass;
          scoring_version: string;
          rules_version: string;
          comparable_key: string;
          attempt_source?: string | null;
          confidence?: number | null;
          score_authority?: ChallengeAttemptScoreAuthority | null;
          completed_at?: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<
          Omit<
            Database["public"]["Tables"]["arena_match_results"]["Insert"],
            "leaderboard_eligible"
          >
        >;
        Relationships: [];
      };
      arena_invites: {
        Row: WithTimestamps & {
          id: string;
          match_id: string;
          created_by: string;
          token_hash: string;
          short_code_hash: string | null;
          status: ArenaInviteStatus;
          expires_at: string;
          redeemed_at: string | null;
          redeemed_by: string | null;
        };
        Insert: {
          id?: string;
          match_id: string;
          created_by: string;
          token_hash: string;
          short_code_hash?: string | null;
          status?: ArenaInviteStatus;
          expires_at: string;
          redeemed_at?: string | null;
          redeemed_by?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["arena_invites"]["Insert"]>;
        Relationships: [];
      };
      arena_rooms: {
        Row: WithTimestamps & {
          id: string;
          created_by: string;
          code_hash: string;
          format: ArenaRoomFormat;
          status: ArenaRoomStatus;
          game_slug: string;
          capacity: number;
          attempts_per_player: number;
          match_id: string | null;
          current_turn_athlete_id: string | null;
          rules_snapshot: Json;
          started_at: string | null;
          completed_at: string | null;
          expires_at: string;
          turn_started_at: string | null;
        };
        Insert: {
          id?: string;
          created_by: string;
          code_hash: string;
          format: ArenaRoomFormat;
          status?: ArenaRoomStatus;
          game_slug: string;
          capacity: number;
          attempts_per_player?: number;
          match_id?: string | null;
          current_turn_athlete_id?: string | null;
          rules_snapshot?: Json;
          started_at?: string | null;
          completed_at?: string | null;
          expires_at: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["arena_rooms"]["Insert"]>;
        Relationships: [];
      };
      arena_room_members: {
        Row: WithTimestamps & {
          id: string;
          room_id: string;
          athlete_id: string;
          seed_order: number;
          turn_outcome: "no_score" | null;
          turn_outcome_reason: ArenaRoomTurnOutcomeReason | null;
          turn_outcome_at: string | null;
        };
        Insert: {
          id?: string;
          room_id: string;
          athlete_id: string;
          seed_order: number;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["arena_room_members"]["Insert"]
        >;
        Relationships: [];
      };
      arena_events: {
        Row: WithTimestamps & {
          id: string;
          created_by: string;
          code_hash: string;
          name: string;
          location_label: string;
          starts_at: string;
          ends_at: string;
          format: ArenaEventFormat;
          status: ArenaEventStatus;
          games_offered: string[];
          current_game_slug: string | null;
          capacity: number;
          finalist_count: number;
          generic_display: boolean;
          venue_audio_cues: boolean;
          sponsor_label: string | null;
          current_match_id: string | null;
          qualifier_match_id: string | null;
          final_match_id: string | null;
          current_turn_athlete_id: string | null;
          rules_snapshot: Json;
          started_at: string | null;
          completed_at: string | null;
          expires_at: string;
        };
        Insert: {
          id?: string;
          created_by: string;
          code_hash: string;
          name: string;
          location_label: string;
          starts_at: string;
          ends_at: string;
          format: ArenaEventFormat;
          status?: ArenaEventStatus;
          games_offered: string[];
          current_game_slug?: string | null;
          capacity: number;
          finalist_count?: number;
          generic_display?: boolean;
          venue_audio_cues?: boolean;
          sponsor_label?: string | null;
          current_match_id?: string | null;
          qualifier_match_id?: string | null;
          final_match_id?: string | null;
          current_turn_athlete_id?: string | null;
          rules_snapshot?: Json;
          started_at?: string | null;
          completed_at?: string | null;
          expires_at: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["arena_events"]["Insert"]>;
        Relationships: [];
      };
      arena_event_members: {
        Row: WithTimestamps & {
          id: string;
          event_id: string;
          athlete_id: string;
          seed_order: number;
          member_status: ArenaEventMemberStatus;
          is_finalist: boolean;
        };
        Insert: {
          id?: string;
          event_id: string;
          athlete_id: string;
          seed_order: number;
          member_status?: ArenaEventMemberStatus;
          is_finalist?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["arena_event_members"]["Insert"]
        >;
        Relationships: [];
      };
      arena_event_flags: {
        Row: {
          id: string;
          event_id: string;
          result_id: string | null;
          athlete_id: string;
          kind: string;
          reason: string;
          created_by: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          event_id: string;
          result_id?: string | null;
          athlete_id: string;
          kind: string;
          reason: string;
          created_by: string;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["arena_event_flags"]["Insert"]>;
        Relationships: [];
      };
      arena_event_actions: {
        Row: {
          id: string;
          event_id: string;
          actor_id: string;
          action: string;
          target_athlete_id: string | null;
          target_result_id: string | null;
          reason: string | null;
          payload: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          event_id: string;
          actor_id: string;
          action: string;
          target_athlete_id?: string | null;
          target_result_id?: string | null;
          reason?: string | null;
          payload?: Json;
          created_at?: string;
        };
        Update: Partial<
          Database["public"]["Tables"]["arena_event_actions"]["Insert"]
        >;
        Relationships: [];
      };
      arena_crews: {
        Row: {
          id: string;
          created_by: string;
          code_hash: string;
          name: string;
          status: ArenaCrewStatus;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          created_by: string;
          code_hash: string;
          name: string;
          status?: ArenaCrewStatus;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["arena_crews"]["Insert"]>;
        Relationships: [];
      };
      arena_crew_members: {
        Row: {
          id: string;
          crew_id: string;
          athlete_id: string;
          seed_order: number;
          member_status: ArenaCrewMemberStatus;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          crew_id: string;
          athlete_id: string;
          seed_order: number;
          member_status?: ArenaCrewMemberStatus;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["arena_crew_members"]["Insert"]>;
        Relationships: [];
      };
      arena_seasons: {
        Row: {
          id: string;
          name: string;
          starts_at: string;
          ends_at: string;
          eligible_games: string[];
          status: ArenaSeasonStatus;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          starts_at: string;
          ends_at: string;
          eligible_games: string[];
          status?: ArenaSeasonStatus;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["arena_seasons"]["Insert"]>;
        Relationships: [];
      };
      arena_achievements: {
        Row: {
          id: string;
          athlete_id: string;
          season_id: string | null;
          achievement_type: string;
          title: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          athlete_id: string;
          season_id?: string | null;
          achievement_type: string;
          title: string;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["arena_achievements"]["Insert"]>;
        Relationships: [];
      };
    };
    Views: {
      arena_leaderboard_projection: {
        Row: {
          result_id: string;
          match_id: string;
          game_slug: string;
          match_type: ArenaMatchType;
          score: number | null;
          measurement_class: ArenaMeasurementClass;
          scoring_version: string;
          rules_version: string;
          comparable_key: string;
          leaderboard_eligible: boolean;
          completed_at: string;
          final_rank: number | null;
        };
        Relationships: [];
      };
    };
    Functions: {
      consume_enrollment_invitation: {
        Args: {
          p_invitation_id: string;
          p_auth_user_id: string;
          p_email: string;
        };
        Returns: Database["public"]["Tables"]["enrollment_invitations"]["Row"] | null;
      };
      finalize_enrollment_invitation_acceptance: {
        Args: {
          p_full_name: string;
        };
        Returns: string;
      };
      is_arena_match_host: {
        Args: { p_match_id: string };
        Returns: boolean;
      };
      is_arena_match_participant: {
        Args: { p_match_id: string };
        Returns: boolean;
      };
      is_arena_match_assigned_coach: {
        Args: { p_match_id: string };
        Returns: boolean;
      };
      arena_display_label: {
        Args: { p_athlete_id: string };
        Returns: string;
      };
      arena_preview_invite: {
        Args: { p_secret_hash: string };
        Returns: {
          invite_id: string;
          match_id: string;
          game_slug: string;
          match_type: ArenaMatchType;
          match_status: ArenaMatchStatus;
          rules_version: string;
          scoring_version: string;
          challenger_label: string;
          score_to_beat: number | null;
          measurement_class: ArenaMeasurementClass | null;
          expires_at: string;
          invite_status: ArenaInviteStatus;
          rules_snapshot: Json;
        }[];
      };
      arena_redeem_invite: {
        Args: { p_secret_hash: string };
        Returns: string;
      };
      arena_finalize_match_result: {
        Args: {
          p_match_id: string;
          p_challenge_attempt_id: string;
        };
        Returns: Database["public"]["Tables"]["arena_match_results"]["Row"];
      };
      arena_recompute_match_ranks: {
        Args: { p_match_id: string };
        Returns: undefined;
      };
      arena_match_status_is_allowed: {
        Args: {
          p_from: ArenaMatchStatus;
          p_to: ArenaMatchStatus;
        };
        Returns: boolean;
      };
      is_arena_room_host: {
        Args: { p_room_id: string };
        Returns: boolean;
      };
      is_arena_room_member: {
        Args: { p_room_id: string };
        Returns: boolean;
      };
      arena_preview_room: {
        Args: { p_code_hash: string };
        Returns: {
          room_id: string;
          game_slug: string;
          format: ArenaRoomFormat;
          status: ArenaRoomStatus;
          capacity: number;
          member_count: number;
          host_label: string;
          rules_snapshot: Json;
        }[];
      };
      arena_create_room: {
        Args: {
          p_code_hash: string;
          p_format: ArenaRoomFormat;
          p_game_slug: string;
          p_capacity: number;
          p_rules_snapshot: Json;
        };
        Returns: string;
      };
      arena_join_room: {
        Args: { p_code_hash: string };
        Returns: {
          result: string;
          room_id: string | null;
        }[];
      };
      arena_start_room: {
        Args: { p_room_id: string };
        Returns: string;
      };
      arena_rotate_room_code: {
        Args: { p_room_id: string; p_code_hash: string };
        Returns: undefined;
      };
      arena_leave_room: {
        Args: { p_room_id: string };
        Returns: string;
      };
      arena_cancel_room: {
        Args: { p_room_id: string };
        Returns: string;
      };
      arena_play_again: {
        Args: { p_room_id: string; p_code_hash: string };
        Returns: string;
      };
      arena_host_complete_room: {
        Args: { p_room_id: string };
        Returns: string;
      };
      arena_room_display: {
        Args: { p_room_id: string };
        Returns: Json;
      };
      is_arena_event_host: {
        Args: { p_event_id: string };
        Returns: boolean;
      };
      is_arena_event_member: {
        Args: { p_event_id: string };
        Returns: boolean;
      };
      arena_preview_event: {
        Args: { p_code_hash: string };
        Returns: {
          event_id: string;
          name: string;
          location_label: string;
          format: ArenaEventFormat;
          status: ArenaEventStatus;
          capacity: number;
          member_count: number;
          starts_at: string;
          ends_at: string;
          host_label: string;
          games_offered: string[];
        }[];
      };
      arena_create_event: {
        Args: {
          p_code_hash: string;
          p_name: string;
          p_location_label: string;
          p_starts_at: string;
          p_ends_at: string;
          p_format: ArenaEventFormat;
          p_games: string[];
          p_capacity: number;
          p_finalist_count: number;
          p_generic_display: boolean;
          p_sponsor_label: string | null;
          p_venue_audio_cues: boolean;
          p_rules_snapshot: Json;
        };
        Returns: string;
      };
      arena_join_event: {
        Args: { p_code_hash: string };
        Returns: {
          result: string;
          event_id: string | null;
        }[];
      };
      arena_start_event_game: {
        Args: { p_event_id: string; p_game_slug: string };
        Returns: string;
      };
      arena_close_event_game: {
        Args: { p_event_id: string };
        Returns: string;
      };
      arena_flag_event_result: {
        Args: {
          p_event_id: string;
          p_result_id: string;
          p_kind: string;
          p_reason: string;
        };
        Returns: string;
      };
      arena_advance_finalists: {
        Args: { p_event_id: string };
        Returns: number;
      };
      arena_end_event: {
        Args: { p_event_id: string };
        Returns: string;
      };
      arena_set_event_audio: {
        Args: { p_event_id: string; p_enabled: boolean };
        Returns: string;
      };
      arena_rotate_event_code: {
        Args: { p_event_id: string; p_code_hash: string };
        Returns: undefined;
      };
      arena_leave_event: {
        Args: { p_event_id: string };
        Returns: string;
      };
      arena_cancel_event: {
        Args: { p_event_id: string };
        Returns: string;
      };
      arena_event_display: {
        Args: { p_event_id: string };
        Returns: Json;
      };
      arena_event_member_label: {
        Args: { p_event_id: string; p_athlete_id: string };
        Returns: string;
      };
      arena_preview_crew: {
        Args: { p_code_hash: string };
        Returns: {
          crew_id: string;
          name: string;
          status: ArenaCrewStatus;
          capacity: number;
          member_count: number;
          host_label: string;
        }[];
      };
      arena_create_crew: {
        Args: { p_code_hash: string; p_name: string };
        Returns: string;
      };
      arena_join_crew: {
        Args: { p_code_hash: string };
        Returns: {
          result: string;
          crew_id: string | null;
        }[];
      };
      arena_leave_crew: {
        Args: { p_crew_id: string };
        Returns: string;
      };
      arena_disband_crew: {
        Args: { p_crew_id: string };
        Returns: string;
      };
      arena_rotate_crew_code: {
        Args: { p_crew_id: string; p_code_hash: string };
        Returns: undefined;
      };
      arena_ensure_active_season: {
        Args: Record<string, never>;
        Returns: string;
      };
      arena_season_competition_rows: {
        Args: { p_season_id: string };
        Returns: {
          competitor_key: string;
          is_you: boolean;
          label: string;
          crew_id: string | null;
          crew_name: string | null;
          match_key: string;
          match_type: ArenaMatchType;
          game_slug: string;
          event_key: string | null;
          score: number | null;
          comparable_key: string;
          measurement_class: ArenaMeasurementClass;
          completed_at: string;
          leaderboard_eligible: boolean;
          disqualified: boolean;
        }[];
      };
      arena_grant_achievement_for: {
        Args: {
          p_athlete_id: string;
          p_achievement_type: string;
          p_title: string;
          p_season_id: string | null;
        };
        Returns: string;
      };
      arena_room_resolve_turn: {
        Args: { p_room_id: string; p_reason: ArenaRoomTurnOutcomeReason };
        Returns: string;
      };
      is_arena_crew_host: {
        Args: { p_crew_id: string };
        Returns: boolean;
      };
      is_arena_crew_member: {
        Args: { p_crew_id: string };
        Returns: boolean;
      };
    };
    Enums: {
      user_role: UserRole;
      analysis_status: AnalysisStatus;
      session_status: SessionStatus;
      rep_band: RepBand;
      fault_severity: FaultSeverity;
      goal_type: GoalType;
      goal_status: GoalStatus;
      camera_angle: CameraAngle;
      movement_category: MovementCategory;
      privacy_request_kind: PrivacyRequestKind;
      privacy_request_status: PrivacyRequestStatus;
      enrollment_invitation_role: EnrollmentInvitationRole;
      enrollment_invitation_status: EnrollmentInvitationStatus;
      enrollment_delivery_status: EnrollmentDeliveryStatus;
      arena_match_type: ArenaMatchType;
      arena_match_status: ArenaMatchStatus;
      arena_match_visibility: ArenaMatchVisibility;
      arena_player_join_status: ArenaPlayerJoinStatus;
      arena_measurement_class: ArenaMeasurementClass;
      arena_invite_status: ArenaInviteStatus;
      arena_room_format: ArenaRoomFormat;
      arena_room_status: ArenaRoomStatus;
      arena_event_format: ArenaEventFormat;
      arena_event_status: ArenaEventStatus;
      arena_event_member_status: ArenaEventMemberStatus;
      arena_crew_status: ArenaCrewStatus;
      arena_crew_member_status: ArenaCrewMemberStatus;
      arena_season_status: ArenaSeasonStatus;
    };
    CompositeTypes: Record<string, never>;
  };
}
