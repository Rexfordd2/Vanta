# MVP5 Gamified Layer Audit

## Scope and Intent

- MVP5 is **optional** and must remain **feature-flag gated** behind `NEXT_PUBLIC_ENABLE_GAME_MODE`.
- MVP5 is **not** part of closed-beta go/no-go criteria.
- This audit reflects the current codebase state after the prior feature-flag pass, plus current data contracts in athlete analysis/history flows.

## Implemented In Previous Pass

- Added `NEXT_PUBLIC_ENABLE_GAME_MODE=false` to environment examples:
  - `.env.example`
  - `.env.local.example`
- Added typed flag wiring:
  - `src/config/feature-flags.ts` (`FLAGS.gameMode`)
- Gated athlete game-mode navigation:
  - `src/components/nav/athlete-nav.tsx` (Trials nav hidden unless flag is true)
- Gated game-mode route:
  - `src/app/app/trials/page.tsx` (redirects to `/app` when disabled)
- Added game-mode labeling and source visibility in athlete UI:
  - `src/components/athlete/demo-screens.tsx` (conditional Trials sections + tempo/velocity source label)
- Added foundation test coverage for default-off behavior:
  - `src/tests/foundation.test.ts`

## Current Route and Component Surface

- Routes currently tied to MVP5 surface:
  - `src/app/app/trials/page.tsx`
  - `src/app/app/page.tsx` (home contains optional game-mode cards/buttons)
  - `src/app/app/capture/page.tsx` (capture flow uses mission/trial context in UI copy)
  - `src/app/app/session/[sessionId]/page.tsx` (session reward summary)
  - `src/app/app/progress/page.tsx` (progress reward layer in demo-mode branch)
- Primary MVP5 UI implementation:
  - `src/components/athlete/demo-screens.tsx`
- Supporting domain modules already present:
  - `src/modules/trials/index.ts`
  - `src/modules/missions/service.ts`
  - `src/modules/achievements/index.ts`
  - `src/lib/demo-athlete-session.ts`

## Current Completion Snapshot

- Implemented:
  - Rhythm scoring utility + tests.
  - Challenge templates + tests.
  - Challenge attempt normalization + tests.
  - `challenge_attempts` migration file + RLS policy design.
  - Athlete game-mode challenge submission, personal leaderboard, and replay delta.
  - Coach-facing read-only athlete challenge insights (graceful empty fallback when table/data unavailable).
  - Replay breakdown utility/component/tests (no video replay required).
- Remaining non-blocking gaps:
  - richer coach challenge assignment workflows,
  - optional team-level private challenge aggregates,
  - UX polish from pilot feedback.

## Available Data For Rhythm Scoring (Current Codebase)

- **Real/DB-backed fields available now**
  - `rep_captures.captured_at` and `rep_analyses.analyzed_at` (single event timestamps per rep)
  - `rep_analyses.primary_score`
  - `rep_analyses.raw_output` (may include velocity payloads / motion artifacts)
  - Read path:
    - `src/app/app/actions.ts` (`listAthleteHistoryAction`, result mapping, source labeling)
- **Velocity-derived artifacts (when present)**
  - `src/lib/analysis/velocity-provider.ts`
  - `src/lib/analysis/velocity-metrics.ts`
  - Sources currently modeled: `pose`, `bar_path`, `heuristic`, `demo`, `unavailable`
- **Demo/session artifacts**
  - `src/lib/demo-athlete-session.ts` contains deterministic rep history and trial progression, but not production-grade per-rep timing arrays.

## Data Source Classification For MVP5 Rhythm Today

- **real**
  - `movementScore` from persisted analyses (`primary_score` / mapped movement score)
  - persisted capture/analyze timestamps
- **heuristic**
  - velocity and source fallback when raw outputs are rule-engine derived without robust sensor timing
  - any rhythm estimate inferred from coarse timestamp deltas
- **demo**
  - mock/seeded rep pipelines (`provider: "mock"` and seeded demo history)
- **unavailable**
  - no trustworthy rep-timing sequence (e.g., only one timestamp, missing duration/timing events)
  - low-confidence analyses where precision should be hidden

## Schema Status

- `challenge_attempts` migration file exists:
  - `supabase/migrations/20260429181000_challenge_attempts.sql`
- Includes RLS model:
  - athlete self read/write,
  - assigned coach read-only via `public.is_assigned_athlete(...)`.
- Includes repository and typed model wiring:
  - `src/lib/supabase/repositories/challenge-attempts.ts`
  - `src/lib/supabase/database.types.ts`
  - `src/lib/supabase/types.ts`
- Operational posture:
  - migration is present in repo and confirmed applied on staging (`20260429181000` local/remote aligned),
  - `challenge_attempts` RLS matrix is now validated in staging smoke (athlete self-only write, assigned coach read-only).

## Privacy and RLS Requirements

- Keep challenge attempts private by default:
  - athlete can read/write only own attempts.
  - coach can read attempts only for athletes on their team.
  - admin/internal roles retain existing controlled access.
- Never expose raw private video URLs in MVP5 responses, cards, or leaderboards.
- Use `rep_capture_id` linkage for internal traceability, not direct public media references.
- Preserve current auth middleware and role checks; MVP5 must be additive.

## Deferred Items (Out of Scope)

- Public global leaderboard.
- Friend challenges.
- Social feed or social network mechanics.
- Public video sharing.
- Stripe/billing changes.
- Paid challenges.

## Core Files Changed

- `src/lib/game/rhythm-scoring.ts`
- `src/lib/game/challenge-templates.ts`
- `src/lib/game/challenge-attempts.ts`
- `src/lib/game/personal-leaderboard.ts`
- `src/lib/game/replay-breakdown.ts`
- `src/components/athlete/demo-screens.tsx`
- `src/components/athlete/replay-breakdown.tsx`
- `src/app/app/actions.ts`
- `src/lib/coach-workspace.ts`
- `src/lib/supabase/repositories/coach-state-reader.ts`
- `src/components/coach/coach-screens.tsx`
- `src/lib/supabase/repositories/challenge-attempts.ts`
- `src/lib/supabase/database.types.ts`
- `src/lib/supabase/types.ts`
- `supabase/migrations/20260429181000_challenge_attempts.sql`

## Closed-Beta Position

- MVP5 remains optional and flag-gated.
- Closed-beta readiness for MVP1-4 should remain independent of MVP5 completion.
- Existing closed-beta NO-GO blockers (coach browser login/print-export proof + mailbox evidence) remain separate and are not solved by MVP5 changes.

## 2026-05-02 Validation Addendum

- Staging beta env flag for Just Lift was set to `NEXT_PUBLIC_ENABLE_GAME_MODE=true` and deployed from clean committed source.
- API transport checks are healthy (`/api/health`, `/api/launch/status`, readiness bearer path).
- Dedicated `challenge_attempts` RLS smoke matrix passes all required checks, including denial paths for cross-athlete and unrelated-coach access.
- Browser-authenticated athlete/coach Just Lift walkthrough evidence is incomplete for this run due login-submit automation blocker; this is now the remaining blocker for declaring "Just Lift staging-ready" in this pass.

## 2026-05-02 Phase 4G–4K Completion Addendum

- Browser auth automation blocker resolved: smoke accounts lacked `user_metadata.role`; `staging-auth-rls-smoke.mjs` updated to include it going forward; existing accounts fixed via admin API.
- Authenticated athlete browser smoke confirms:
  - `/app` loads as athlete home with Just Lift nav and "Open Just Lift" button.
  - `/app/trials` loads as "Just Lift | Vanta" with 5 challenge cards and honest empty states.
  - No private video URL exposed.
- Authenticated coach browser smoke confirms:
  - `/coach` and `/coach/athletes` load with assigned-athlete data only.
  - Athlete detail page shows "Just Lift insights (read-only)" with live Tempo Squat attempt data.
  - No unrelated athlete data visible; no write controls in Just Lift section.
- `npm test` → 473/473 PASS; `npm run type-check` → PASS; `npm run smoke:staging` → PASS WITH STAGED ITEMS.
- Just Lift staging-ready declaration: **COMPLETE**. All required browser evidence is now on record.
