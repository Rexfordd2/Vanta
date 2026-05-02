# MVP 4 Coach Dashboard Audit

## Scope Reviewed

- `src/components/coach/coach-screens.tsx`
- `src/app/coach/actions.ts`
- `src/app/api/invite/route.ts`
- `src/lib/coach-workspace.ts`
- `src/lib/supabase/repositories/coach-state-reader.ts`
- `src/app/(auth)/actions.ts`
- `src/app/(auth)/invite/page.tsx`
- `src/components/coach/coach-workspace-provider.tsx`
- `src/lib/supabase/database.types.ts`
- `supabase/migrations/20260406120000_vanta_initial_schema.sql`
- `supabase/migrations/20260414000000_write_policies_and_camera_angles.sql`

## Current Invite Flow

- Coach enters email in `CoachAthletesScreen` and POSTs to `/api/invite`.
- Client-side currently only checks non-empty string; no shared email validator, no format/length guard.
- `/api/invite` checks auth and `app_metadata.role === "coach"`, parses email, lowercases/trims, and calls `admin.auth.admin.inviteUserByEmail(...)`.
- Invite redirect is `/auth/callback?next=/invite?coach=<coachId>`.
- Accept path is in `acceptInviteAction` (`src/app/(auth)/actions.ts`):
  - athlete sets name/password
  - profile rows are upserted (`profiles`, `athlete_profiles`)
  - role is set in app metadata
- **Important**: no invite record is persisted in app tables. Invite state currently lives in Supabase Auth flow + eventual profile/team linkage.

## Current Roster Source

- Coach roster is loaded by `readCoachStateFromDb()` from:
  - `team_coaches` (active coach team membership)
  - `team_athletes` (active athlete membership)
  - `profiles` + `athlete_profiles` (athlete identity/details)
  - `rep_captures`, `rep_analyses`, `coach_reviews`, `missions` for activity/performance context
- Athlete list UI (`CoachAthletesScreen`) currently renders `athleteSummaries` from `getAthleteSummaries(state)` in `coach-workspace`.
- Existing summary already has key ingredients needed for status:
  - pending review count (`reviewCount`)
  - latest rep and score (`latestRep`, `averageScore`, `bestScore`)
  - mission state (`activeMission`)
  - score delta and consistency.

## Current Review Queue Source

- Review queue is currently derived in `getReviewQueue(state)`:
  - all reps mapped to effective view
  - filtered to `status === "pending"`
  - sorted by newest `createdAt` only
- UI summary (`CoachReviewQueueScreen`) currently exposes:
  - queue length
  - athletes blocked count
  - average confidence
  - override count
- Queue rows currently show athlete/date/movement/score/confidence/fault/cue, but no urgency prioritization model.

## Existing Comments / Notes

- Existing note surfaces:
  - `coach_reviews.notes`: note tied to a review decision.
  - `athlete_profiles.settings.coachNote`: freeform athlete-level coach note.
- No separate comment/thread model currently exists for time-ordered coach comments independent of final review decision.
- No `coach_comments` table currently exists in schema or typed DB model.

## Schema Gaps

- **Invite tracking gap**: no first-class invite table (status/history must be inferred from auth/profiles/team linkage).
- **Roster state gap**: no normalized roster-status utility; status semantics currently implicit in separate computed fields.
- **Queue prioritization gap**: queue sorted only by recency; no urgency score.
- **Coach comments gap**: no dedicated comments table; current `coach_reviews.notes` is single decision note, not comment feed.
- **Conclusion on migration**: coach comments foundation **does require a migration** if we want durable multi-comment history.

## Data Fields Available For Roster Status

- Membership/connection:
  - `team_athletes.is_active`
  - `team_athletes.joined_at`
- Activity:
  - `rep_captures.captured_at` (mapped to `rep.createdAt`)
- Review pressure:
  - pending review count from effective rep status (`getEffectiveRepView`)
- Performance:
  - latest/effective score
  - top issue from `rep_analyses.raw_output.feedbackItems[0].issueTitle` (mapped to `topIssue`)
- Optional context:
  - no first-class "last_active_at" field in roster model today.

## Data Fields Available For Review Queue Summaries/Prioritization

- Confidence:
  - `rep.result.confidenceScore`
  - `rep.result.confidenceRating.level`
- Freshness:
  - `rep.createdAt`
- Athlete blocking:
  - pending items per athlete can be counted from queue
- Risk signal:
  - low score, top issue, fault severity text
- Review output:
  - `coach_reviews.reviewed_at`, `review_payload.status`, corrected values.

## Implementation Plan For This Pass

1. Harden invite flow:
   - Add shared validation utility (`src/lib/coach/invite-validation.ts`) with normalize + format + max length checks.
   - Apply it in client (`CoachAthletesScreen`) and server (`/api/invite`).
   - Expand route response to explicit state codes (`success`, `invalid_email`, `already_invited`, `already_connected`, `auth_failure`, `provider_failure`, `unknown_failure`).
   - Improve invite UX loading/error copy and prevent duplicate submit.
2. Add normalized roster status:
   - Add `src/lib/coach/roster-status.ts` with `CoachRosterStatus` + `CoachRosterRow`.
   - Derive status using existing fields (pending review, last upload recency, inferred invite-only rows where available).
   - Integrate into coach athletes list rendering.
3. Improve review queue prioritization:
   - Add deterministic priority utility for queue item urgency (age + confidence + athlete blocked count).
   - Use it in queue sort and summary labels.
4. Add coach comments foundation:
   - Add migration for `coach_comments` + indexes + RLS.
   - Add typed repository + server action(s) to list/create comments.
   - Add initial UI foundation in review screen (read-only list + add comment box).
5. Add tests:
   - Invite validation utility tests.
   - `/api/invite` route behavior tests for response-state mapping.
   - Roster-status and review-priority utility tests.
   - Comments repo/action unit tests where feasible with existing mocking style.
6. Verify:
   - Run `npm test`.
   - Run `npm run build`.

## Expected Files To Change In This Pass

- `docs/MVP4_COACH_DASHBOARD_AUDIT.md`
- `src/lib/coach/invite-validation.ts`
- `src/lib/coach/roster-status.ts`
- `src/lib/coach/review-priority.ts`
- `src/components/coach/coach-screens.tsx`
- `src/app/api/invite/route.ts`
- `src/app/coach/actions.ts`
- `src/lib/supabase/repositories/coach-state-reader.ts`
- `src/lib/supabase/database.types.ts`
- `src/lib/supabase/types.ts` (if needed for new table aliases)
- `src/lib/supabase/repositories/coach-comments.ts` (new)
- `supabase/migrations/20260427223000_coach_comments.sql` (new)
- `src/tests/invite-validation.test.ts` (new)
- `src/tests/api-invite.test.ts` (new)
- `src/tests/roster-status.test.ts` (new)
- `src/tests/review-priority.test.ts` (new)

## Completion Pass Audit

### Implemented MVP4 Pieces (Before This Pass)

- Invite hardening, roster status utility, and review priority utility are in place.
- Coach review + override flow persists `coach_reviews` and publishes reviewed reps.
- `coach_comments` table/repository/actions exist and coach can add/list comments on review screen.
- Coach athlete list, athlete detail route, dashboard route, and review route already exist.
- Athlete result screen already reads coach review notes once a rep is published.

### Missing Pieces (Addressed In This Pass)

- Athlete detail surface needed explicit status/score/issue/pending-review summary and richer comment history.
- Team dashboard needed deterministic team-progress stats with fallback labeling for sparse data.
- Athlete visibility needed published-only coach comment rendering (not just single review note).
- Coach workflow needed clear publish-state UX and a practical PDF export path.
- Closed-beta manual smoke checklist needed an explicit coach-led end-to-end sequence.

### Data Sources and Metric Truth Labels

- **Athlete roster**
  - Source: `team_coaches`, `team_athletes`, `profiles`, `athlete_profiles` via `readCoachStateFromDb`.
  - Status labels:
    - `real`: athlete identity rows and membership linkage.
    - `derived`: `active` / `pending_review` / `inactive` from recent activity + pending count.
    - `unavailable`: invite-only records not present in app tables (shown as explicit fallback text when needed).
- **Athlete detail**
  - Source: `CoachWorkspaceState` built from `rep_captures`, `rep_analyses`, `coach_reviews`, `missions`, plus athlete profile rows.
  - Status labels:
    - `real`: rep timestamps, captured movement scores, review decisions, mission rows, saved notes/comments.
    - `derived`: trend, recurring issue, consistency, load/velocity summaries.
    - `unavailable`: no uploads/no scored reps -> `Not enough data yet`.
- **Review queue**
  - Source: effective rep views where status is pending (`getReviewQueue`).
  - Status labels:
    - `real`: pending rows and confidence from stored analyses.
    - `derived`: priority score (confidence + age + queue pressure).
- **Comments**
  - Source: `coach_comments` table + `coach_reviews.notes`.
  - Visibility model:
    - `real`: comments persisted immediately for coach.
    - `derived access rule`: athlete sees comments only when result is published/reviewed.
- **Team dashboard stats**
  - Source: `CoachWorkspaceState` transformed by `src/lib/coach/team-progress.ts`.
  - Status labels per metric:
    - `real`: total athletes, total submitted analyses.
    - `derived`: active/invited/pending-review counts, average movement score, common issue, top improver, low-score list, recent review activity.
    - `unavailable`: sparse data states shown as `Not enough data yet` (never fabricated).
- **PDF report export**
  - Source: coach review page effective rep data + persisted comments; report payload built in `src/lib/coach/report-data.ts`.
  - Delivery:
    - Browser-native print/save PDF from on-page report preview (`window.print()`), no external service.
    - Privacy-safe by design: no raw private video URL included.

### Files Expected To Change In This Completion Pass

- `docs/MVP4_COACH_DASHBOARD_AUDIT.md`
- `docs/AUTH_AND_BETA_QA_CHECKLIST.md`
- `src/lib/coach/team-progress.ts` (new)
- `src/lib/coach/comment-visibility.ts` (new)
- `src/lib/coach/report-data.ts` (new)
- `src/components/coach/report-preview.tsx` (new)
- `src/components/coach/coach-screens.tsx`
- `src/app/coach/actions.ts`
- `src/app/app/actions.ts`
- `src/components/athlete/result-screen.tsx`
- `src/lib/coach-workspace.ts`
- `src/lib/supabase/repositories/coach-state-reader.ts`
- `src/app/globals.css`
- `src/tests/team-progress.test.ts` (new)
- `src/tests/comment-visibility.test.ts` (new)
- `src/tests/report-data.test.ts` (new)
- `src/tests/report-preview.test.tsx` (new)

### Remaining Scope After This Pass

- MVP4 loop is feature-complete in app code for coach dashboard/detail/review/comments/report + athlete feedback visibility.
- Remaining work is operational validation:
  - run closed-beta manual smoke in production-like auth/upload/review environment,
  - confirm real team data quality under live usage,
  - capture UX polish issues from pilot coaches.
- MVP5 remains intentionally untouched.
