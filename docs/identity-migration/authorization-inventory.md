# Authorization inventory

Read-only review of the security baseline at `b7606390087d4034f059f0178c5ba204b55a12e1` (`security/trusted-role-metadata-proof-sprint-20261008`, PR #17). No production row, Auth metadata, or membership was changed. PR #17 was not merged.

The migration `supabase/migrations/20261102194500_lock_profile_role_and_team_membership.sql` is present on that branch and on the integration branch. It has not been applied to a live database by this work.

## Confirmed access-control weakness

`GET /api/internal/readiness` and `GET /api/internal/spotify-probe` are not covered by middleware. Their only gate was `isReadinessAuthorised()`. When `INTERNAL_READINESS_SECRET` was missing, empty, or whitespace, that function returned true.

An unauthenticated caller then received the readiness payload. That payload reported which billing and database settings existed, included the configured analytics endpoint, and could include raw exception text. The Spotify route also called `probeSpotifyWebApi()`, which uses server Spotify credentials, before any secret check could fail.

The admin page `/internal/readiness` is a separate path. Middleware requires `app_metadata.role = admin` for `/internal/*`.

Fix, on `security/internal-diagnostic-fail-closed-20261102` only:

- A missing or blank secret denies the caller.
- The denial body is the same for a missing secret and a wrong token.
- The Spotify probe does not run unless the bearer token matches.
- Authorized readiness text no longer echoes the analytics endpoint or URL userinfo, and unexpected storage or database exceptions are not copied into the JSON.

`POST /api/internal/rep-video-pipeline` already denied callers when its own secret was absent. That comparison is a plain string equality, not `timingSafeEqual`. It was left unchanged.

## Privilege paths

| Path | What decides access | Result on this baseline |
| --- | --- | --- |
| `profiles.role` | Initial schema let the signed-in user insert and update their own profile, including `role`. `current_user_role()` read that column. | The lock migration blocks end-user role inserts and role changes. Service role and the enrollment security-definer function can still write it. `profiles.role` is not a session authorization source. |
| `current_user_role()` | Security definer in `public`. | Replaced so it returns only JWT `app_metadata.role` of `athlete`, `coach`, or `admin`. Anything else, including `user_metadata`, returns null. |
| `team_coaches` insert | Initial policy allowed `coach_id = auth.uid()` when `current_user_role()` was `coach`, with no existing membership. | Insert policy is dropped. A before-insert trigger rejects end-user inserts. |
| `team_coaches` update and reassignment | Initial update policy allowed any active coach of the team to update the row. | The trigger rejects end-user changes to `team_id`, `coach_id`, `role`, and `is_active`. Other column updates by an existing coach still pass the trigger. |
| Membership activation | `is_active` on `team_coaches` and `team_athletes`. | End users cannot flip `team_coaches.is_active` after the lock. Athlete activation still happens inside `finalize_enrollment_invitation_acceptance` and through the service role. Coach roster insert of `team_athletes` was already removed by the invitation-bound roster migration. |
| Security-definer functions | Many remain in `public`. | Identity helpers keep `search_path = public`. Trigger functions `protect_profile_role()` and `prevent_team_coaches_membership_mutation()` have `EXECUTE` revoked from `public`, `anon`, and `authenticated`. `finalize_enrollment_invitation_acceptance(text)` is revoked from `public` and `anon`, then granted to `authenticated` and `service_role`. Arena preview helpers were later revoked from browser roles and granted to `service_role` in `20261007200000_arena_prize_integrity.sql`. |
| Athlete and coach helpers | `is_team_coach`, `is_team_athlete`, `is_assigned_athlete`, `is_shared_team_coach`. | Boolean checks on active membership and `auth.uid()`. They do not read `profiles.role` or `user_metadata`. A historical `team_coaches` row still makes `is_assigned_athlete` true. |
| Private `rep-videos` storage | Bucket is private. Read and delete: owning athlete or `is_assigned_athlete`. Insert and update: owning athlete, and the object name must be `{athlete}/{session}/{rep}/{file}`. | Coaches do not gain upload rights. Older shallow paths can still be read. The service role bypasses storage RLS. |
| Enrollment acceptance | `finalize_enrollment_invitation_acceptance` locks the pending invitation for `auth.uid()`'s Auth email, writes the profile role from the invitation, and for a coach inserts `team_coaches` with metadata `source = default_team_bootstrap`. | The invitation role is server-owned. This function does not write `app_metadata`. Application code must stamp that separately and must not report success when the stamp fails. Email match here is the Supabase Auth invitation key. It is not an acceptable Clerk link key. |
| Stripe coach bootstrap | Webhook verifies the Stripe signature before writes. `ensureDefaultCoachTeam` runs only when `app_metadata.role` is `coach`. | `profiles.role` and `user_metadata.role` do not bootstrap a team. Checkout without `client_reference_id` is not auto-linked. |
| Server actions and `/api` routes | `getSessionRole()` and `sessionHasAdminRole()` read only `app_metadata.role`. | `/app` athlete actions, `/coach` actions, `/api/invite`, `/api/internal/enrollment-invite`, and internal dashboard actions use that helper. Middleware applies the same rule to pages, not to `/api/*`. `/api/health` and `/api/launch/status` are public status. `/api/events` accepts anonymous analytics with a rate limit. `/api/billing/checkout` can start without a session and then cannot auto-link the webhook. |

## team_coaches evidence

Trusted evidence for an existing membership would be an accepted coach enrollment invitation for that Auth user, or a billing-customer row together with trusted `app_metadata.role` of `coach` or `admin`. A metadata label such as `default_team_bootstrap` is only a write-path marker. Editable `user_metadata.role` is not evidence.

The live read was not completed. DNS-over-HTTPS returned NXDOMAIN (`Status` 3) for `puwjpnmlfwaxtrjtxxsj.supabase.co` and `db.puwjpnmlfwaxtrjtxxsj.supabase.co`. No query was sent, and no membership was revoked or updated. Local gitignored environment files still name that project. Until a reachable read-only audit says otherwise, every production `team_coaches` row should be treated as lacking freshly verified authorization evidence.

## Issue 18

The eleven unresolved accounts stay with the operator. This work did not list them, did not copy `user_metadata.role` into `app_metadata`, and did not infer a coach, athlete, or admin privilege from editable metadata. The published aggregate remains the one in the issue: 126 Auth accounts, 115 with a server-controlled role, and 11 with a recognized role only in editable metadata. The later note in that issue said those 11 were athlete claims, 7 without profiles and 4 with a profile but no active team or accepted invitation. That count was not refreshed, because the project host does not resolve.
