# Clerk authorization matrix

This matrix is the local database after `supabase db reset` applied `20261102220958_clerk_application_identity.sql` and `supabase/seed.sql`.
Before means the historical predicate used `auth.uid()`. After means the explicit migration uses `vanta_identity.profile_id()`.
Policies that do not call `profile_id()` directly were not rewritten.

## Controls verified on the disposable local database

- Every public table has row level security enabled.
- No public or storage policy and no public function still contains `auth.uid()`.
- `vanta_identity` tables are forced behind row level security and have no grants to `anon` or `authenticated`.
- `provision_clerk_profile` is executable only by `service_role`.
- `current_user_role()` is executable by `authenticated` and not by `anon`.
- The shared Development issuer is inserted by local seed data, not by the migration.
- Replaying the migration inside a transaction and rolling it back left the policy checksum unchanged.
- Profiles no longer reference `auth.users`. Fourteen foreign keys still reference `profiles`.
- No `SECURITY DEFINER` function granted to `anon` contains an insert, update, or delete.

## Rewritten policies (78)

| Schema | Table | Policy | Command | Roles | Before | After |
| --- | --- | --- | --- | --- | --- | --- |
| public | achievements | achievements_insert | insert | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | achievements | achievements_select | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | arena_achievements | arena_achievements_select | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | arena_crew_members | arena_crew_members_select | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | arena_crews | arena_crews_select | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | arena_event_members | arena_event_members_select | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | arena_events | arena_events_select | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | arena_invites | arena_invites_insert_host | insert | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | arena_invites | arena_invites_select | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | arena_match_players | arena_match_players_insert_self | insert | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | arena_match_players | arena_match_players_select | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | arena_match_players | arena_match_players_update_self | update | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | arena_match_results | arena_match_results_select | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | arena_matches | arena_matches_insert | insert | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | arena_matches | arena_matches_select | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | arena_matches | arena_matches_update_host | update | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | arena_room_members | arena_room_members_select | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | arena_rooms | arena_rooms_select | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | athlete_profiles | athlete_profiles_insert_self | insert | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | athlete_profiles | athlete_profiles_select | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | athlete_profiles | athlete_profiles_update_self | update | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | billing_customers | billing_customers_select_self | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | challenge_attempts | challenge_attempts_select | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | coach_comments | coach_comments_insert | insert | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | coach_comments | coach_comments_select | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | coach_comments | coach_comments_update | update | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | coach_profiles | coach_profiles_insert_self | insert | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | coach_profiles | coach_profiles_select | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | coach_profiles | coach_profiles_update_self | update | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | coach_reviews | coach_reviews_insert | insert | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | coach_reviews | coach_reviews_select | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | coach_reviews | coach_reviews_update | update | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | detected_faults | detected_faults_select | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | metric_scores | metric_scores_select | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | missions | missions_insert_coach | insert | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | missions | missions_insert_self_assign | insert | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | missions | missions_select | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | missions | missions_update_owner | update | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | music_tracks | music_tracks_delete_own | delete | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | music_tracks | music_tracks_insert_own | insert | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | music_tracks | music_tracks_select_authenticated | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | music_tracks | music_tracks_update_own | update | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | pose_frames | pose_frames_delete | delete | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | pose_frames | pose_frames_insert | insert | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | pose_frames | pose_frames_select | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | privacy_requests | privacy_requests_insert_own | insert | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | privacy_requests | privacy_requests_select_own | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | profiles | profiles_insert_self | insert | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | profiles | profiles_select | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | profiles | profiles_update_self | update | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | recommended_cues | recommended_cues_select | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | rep_analyses | rep_analyses_select | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | rep_captures | rep_captures_insert | insert | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | rep_captures | rep_captures_select | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | rep_captures | rep_captures_update | update | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | session_scores | session_scores_insert | insert | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | session_scores | session_scores_select | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | session_scores | session_scores_update | update | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | sessions | sessions_insert | insert | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | sessions | sessions_select | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | sessions | sessions_update | update | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | team_athletes | team_athletes_select | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | team_coaches | team_coaches_select | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | teams | teams_insert_coach | insert | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | trend_scores | trend_scores_insert | insert | authenticated | auth.uid() | vanta_identity.profile_id() |
| public | trend_scores | trend_scores_select | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| storage | objects | music_tracks_storage_delete | delete | authenticated | auth.uid() | vanta_identity.profile_id() |
| storage | objects | music_tracks_storage_insert | insert | authenticated | auth.uid() | vanta_identity.profile_id() |
| storage | objects | music_tracks_storage_read | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| storage | objects | music_tracks_storage_update | update | authenticated | auth.uid() | vanta_identity.profile_id() |
| storage | objects | rep_thumbnails_delete | delete | authenticated | auth.uid() | vanta_identity.profile_id() |
| storage | objects | rep_thumbnails_insert | insert | authenticated | auth.uid() | vanta_identity.profile_id() |
| storage | objects | rep_thumbnails_read | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| storage | objects | rep_thumbnails_update | update | authenticated | auth.uid() | vanta_identity.profile_id() |
| storage | objects | rep_videos_delete | delete | authenticated | auth.uid() | vanta_identity.profile_id() |
| storage | objects | rep_videos_insert | insert | authenticated | auth.uid() | vanta_identity.profile_id() |
| storage | objects | rep_videos_read | select | authenticated | auth.uid() | vanta_identity.profile_id() |
| storage | objects | rep_videos_update | update | authenticated | auth.uid() | vanta_identity.profile_id() |

## Unchanged policies (16)

| Schema | Table | Policy | Command | Roles | Change |
| --- | --- | --- | --- | --- | --- |
| public | arena_event_actions | arena_event_actions_select | select | authenticated | none |
| public | arena_event_flags | arena_event_flags_select | select | authenticated | none |
| public | arena_seasons | arena_seasons_select | select | authenticated | none |
| public | beta_leads | beta_leads_insert_public | insert | anon, authenticated | none |
| public | cue_definitions | cue_definitions_read | select | authenticated | none |
| public | fault_definitions | fault_definitions_read | select | authenticated | none |
| public | movement_profiles | movement_profiles_read | select | authenticated | none |
| public | music_bank_tracks | music_bank_tracks_select_active | select | authenticated | none |
| public | rep_analyses | rep_analyses_update_coach_publish | update | authenticated | none |
| public | scoring_models | scoring_models_read | select | authenticated | none |
| public | spotify_track_bpm_cache | spotify_track_bpm_cache_deny_anon | all | anon | none |
| public | spotify_track_bpm_cache | spotify_track_bpm_cache_deny_authenticated | all | authenticated | none |
| public | team_athletes | team_athletes_update_team_coach | update | authenticated | none |
| public | team_coaches | team_coaches_update_team_coach | update | authenticated | none |
| public | teams | teams_select | select | authenticated | none |
| public | teams | teams_update_team_coach | update | authenticated | none |

## Functions now resolved through the Clerk profile (50)

- `arena_advance_finalists`
- `arena_cancel_event`
- `arena_cancel_room`
- `arena_close_event_game`
- `arena_consume_code_attempt`
- `arena_create_crew`
- `arena_create_event`
- `arena_create_room`
- `arena_disband_crew`
- `arena_end_event`
- `arena_ensure_active_season`
- `arena_event_display`
- `arena_finalize_match_result`
- `arena_flag_event_result`
- `arena_grant_achievement`
- `arena_host_complete_room`
- `arena_join_crew_core`
- `arena_join_event_core`
- `arena_join_room_core`
- `arena_leave_crew`
- `arena_leave_event`
- `arena_leave_room`
- `arena_log_event_action`
- `arena_play_again`
- `arena_redeem_invite_core`
- `arena_room_display`
- `arena_room_resolve_turn`
- `arena_rotate_crew_code`
- `arena_rotate_event_code`
- `arena_rotate_room_code`
- `arena_season_competition_rows`
- `arena_set_event_audio`
- `arena_start_event_game`
- `arena_start_room`
- `current_vanta_session`
- `finalize_enrollment_invitation_acceptance`
- `is_arena_crew_host`
- `is_arena_crew_member`
- `is_arena_event_host`
- `is_arena_event_member`
- `is_arena_match_host`
- `is_arena_match_participant`
- `is_arena_room_host`
- `is_arena_room_member`
- `is_assigned_athlete`
- `is_shared_team_coach`
- `is_team_athlete`
- `is_team_coach`
- `tg_arena_player_client_guard`
- `tg_arena_player_join_status`

