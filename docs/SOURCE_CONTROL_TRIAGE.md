# Source Control Triage (Safety Branch)

## 1) Current refs

- Current branch: `safety/local-dirty-triage-cb0fc160`
- Local HEAD: `cb0fc160cd59de94988421f52181d8fdaf920714`
- `origin/main`: `d98170652880829f809052dee1233d1c8a087973`

## 2) Staging health summary

- Last smoke result: **4 PASS / 1 WARN / 0 FAIL**
- WARN detail: readiness WARN only because `INTERNAL_READINESS_SECRET` was not loaded
- Interpretation: **PASS WITH STAGED ITEMS**

## 3) Categorized dirty files

### A. Commit on safety branch (intentional/useful/non-secret)

- `src/app/(marketing)/beta/page.tsx`
- `src/app/(marketing)/checkout/cancel/page.tsx`
- `src/app/(marketing)/checkout/success/page.tsx`
- `src/app/(marketing)/page.tsx`
- `src/app/(marketing)/sample-breakdown/page.tsx`
- `src/app/api/analyze/route.ts`
- `src/app/api/billing/checkout/route.ts`
- `src/app/api/health/route.ts`
- `src/app/api/internal/readiness/route.ts`
- `src/app/api/invite/route.ts`
- `src/app/coach/actions.ts`
- `src/app/internal/dashboard/actions.ts`
- `src/app/internal/dashboard/page.tsx`
- `src/app/internal/readiness/page.tsx`
- `src/components/athlete/processing-screen.tsx`
- `src/components/athlete/result-screen.tsx`
- `src/components/athlete/share-result-card.tsx`
- `src/components/coach/coach-workspace-provider.tsx`
- `src/components/coach/report-preview.tsx`
- `src/components/ui/demo-mode-banner.tsx`
- `src/lib/analysis/analysis-provider.ts`
- `src/lib/analysis/bar-path-provider.ts`
- `src/lib/analysis/exercises.ts`
- `src/lib/analysis/feedback-engine.ts`
- `src/lib/analysis/form-rules.ts`
- `src/lib/analysis/keypoint-velocity-provider.ts`
- `src/lib/analysis/mock-provider.ts`
- `src/lib/analysis/movement-score.ts`
- `src/lib/analysis/pose-provider.ts`
- `src/lib/analysis/velocity-copy.ts`
- `src/lib/analysis/velocity-metrics.ts`
- `src/lib/analysis/velocity-provider.ts`
- `src/lib/coach-workspace.ts`
- `src/lib/coach/coaching-note-generator.ts`
- `src/lib/coach/coaching-note-normalizer.ts`
- `src/lib/coach/coaching-note-types.ts`
- `src/lib/coach/comment-visibility.ts`
- `src/lib/coach/invite-validation.ts`
- `src/lib/coach/report-data.ts`
- `src/lib/coach/review-priority.ts`
- `src/lib/coach/roster-status.ts`
- `src/lib/coach/team-progress.ts`
- `src/lib/config/app-origin.ts`
- `src/lib/game/challenge-attempts.ts`
- `src/lib/game/personal-leaderboard.ts`
- `src/lib/game/replay-breakdown.ts`
- `src/lib/server/launch-status.ts`
- `src/lib/server/readiness.ts`
- `src/lib/supabase/repositories/challenge-attempts.ts`
- `src/lib/supabase/repositories/coach-comments.ts`
- `src/lib/uploads/upload-errors.ts`
- `src/lib/uploads/upload-validation.ts`
- `src/modules/marketing/content.ts`
- `src/tests/api-invite.test.ts`
- `src/tests/billing-checkout.test.ts`
- `src/tests/billing-readiness.test.ts`
- `src/tests/challenge-attempts-repository.test.ts`
- `src/tests/challenge-attempts.test.ts`
- `src/tests/coaching-note-generator.test.ts`
- `src/tests/comment-visibility.test.ts`
- `src/tests/feedback-engine.test.ts`
- `src/tests/invite-validation.test.ts`
- `src/tests/launch-status.test.ts`
- `src/tests/movement-score.test.ts`
- `src/tests/personal-leaderboard.test.ts`
- `src/tests/replay-breakdown.test.ts`
- `src/tests/report-data.test.ts`
- `src/tests/report-preview.test.tsx`
- `src/tests/review-priority.test.ts`
- `src/tests/roster-status.test.ts`
- `src/tests/share-result-card.test.ts`
- `src/tests/team-progress.test.ts`
- `src/tests/upload-client-boundary.test.ts`
- `src/tests/upload-flow.test.ts`
- `src/tests/velocity-metrics.test.ts`
- `src/tests/velocity-provider.test.ts`
- `src/types/load-input.ts`
- `supabase/migrations/20260427223000_coach_comments.sql`
- `supabase/migrations/20260429181000_challenge_attempts.sql`

### B. Ignore / protect (never commit)

- `.env.preview.secure`
- `.env.production.secure`
- `.env.staging`
- Any `*.secure` file
- Any local-only credential material

### C. Revert / remove candidates (safe cleanup)

- `supabase/.temp/cli-latest` (CLI temp artifact)
- `triage-diff-stat.txt` (temporary triage artifact after handoff)
- `triage-name-status.txt` (temporary triage artifact after handoff)
- `triage-untracked-files.txt` (temporary triage artifact after handoff)

### D. Owner decision (do not touch yet)

- `src/app/(auth)/actions.ts`
- `src/app/(auth)/forgot-password/page.tsx`
- `src/app/(auth)/login/page.tsx`
- `src/app/(auth)/login/reset-password/page.tsx`
- `src/app/app/actions.ts`
- `src/app/globals.css`
- `src/app/layout.tsx`
- `src/app/supabase-todos/page.tsx` (**deleted tracked file**)
- `src/lib/auth/session-role.ts`
- `src/lib/supabase/client.ts`
- `src/lib/supabase/database.types.ts`
- `src/lib/supabase/env.ts`
- `src/lib/supabase/normalize-query-result.ts`
- `src/lib/supabase/repositories/analysis-mapper.ts`
- `src/lib/supabase/types.ts`
- `src/lib/supabase/upload-client.ts`
- `src/middleware.ts`
- `src/tests/auth-callback-route.test.ts`
- `src/tests/auth-middleware.test.ts`
- `src/tests/coach-review-flow.test.ts`
- `src/tests/result-compare-session.test.ts`
- `src/tests/session-role.test.ts`
- `src/utils/supabase/client.ts` (**deleted tracked file**)
- `src/utils/supabase/middleware.ts` (**deleted tracked file**)
- `src/utils/supabase/server.ts` (**deleted tracked file**)

## 4) Deleted tracked files (explicit recommendation)

- Keep all 4 deleted tracked files in **Owner decision** for now:
  - `src/app/supabase-todos/page.tsx`
  - `src/utils/supabase/client.ts`
  - `src/utils/supabase/middleware.ts`
  - `src/utils/supabase/server.ts`
- Rationale: they can represent deliberate migration cleanup or accidental loss; do not stage/revert until owner confirms intent.

## 5) Recommended plan (no commit/reset/delete/deploy yet)

1. Review and approve/revise **Owner decision** list first.
2. Stage only category **A** (plus category **C** only if you explicitly want cleanup in same commit).
3. Run smoke/tests for staged set.
4. Create one or more scoped safety-branch commits.
5. Decide downstream strategy: cherry-pick, cleanup commit, or archive/reset workflow.
