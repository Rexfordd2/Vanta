# MVP5 Implementation Notes

## Status

- MVP5 remains optional and feature-flag gated via `NEXT_PUBLIC_ENABLE_GAME_MODE`.
- Product-facing mode naming is now **Just Lift** (replacing “Vanta Trials” / “Lift to the Beat” in UI copy).
- Closed-beta readiness for MVP1-4 remains independent of MVP5.
- Stripe/billing is intentionally untouched.

## Implemented Scope

- Game-mode flag and route/nav gating:
  - `src/config/feature-flags.ts`
  - `src/components/nav/athlete-nav.tsx`
  - `src/app/app/trials/page.tsx`
- Challenge templates:
  - `src/lib/game/challenge-templates.ts`
  - `src/tests/challenge-templates.test.ts`
- Rhythm scoring utility:
  - `src/lib/game/rhythm-scoring.ts`
  - `src/tests/rhythm-scoring.test.ts`
- Challenge-attempt normalization:
  - `src/lib/game/challenge-attempts.ts`
  - `src/tests/challenge-attempts.test.ts`
- Private personal leaderboard + replay helpers:
  - `src/lib/game/personal-leaderboard.ts`
  - `src/tests/personal-leaderboard.test.ts`
- Challenge-attempt persistence:
  - `supabase/migrations/20260429181000_challenge_attempts.sql` (local migration file only)
  - `src/lib/supabase/database.types.ts`
  - `src/lib/supabase/types.ts`
  - `src/lib/supabase/repositories/challenge-attempts.ts`
  - `src/app/app/actions.ts` (submit/list leaderboard/replay actions)
- Athlete Just Lift UI integration:
  - `src/components/athlete/demo-screens.tsx`
- Replay breakdown:
  - `src/lib/game/replay-breakdown.ts`
  - `src/components/athlete/replay-breakdown.tsx`
  - `src/tests/replay-breakdown.test.ts`
- Coach read-only challenge insights:
  - `src/lib/coach-workspace.ts`
  - `src/lib/supabase/repositories/coach-state-reader.ts`
  - `src/components/coach/coach-screens.tsx`
  - `src/tests/coach-review-flow.test.ts`

## Data and Privacy Model

- Challenge attempts are athlete-owned rows.
- Coaches can read only via assigned-athlete relationship (`public.is_assigned_athlete(...)`).
- No public/global leaderboard table or endpoint exists.
- No private video URLs are persisted or exposed through MVP5 surfaces.

## Operational Notes

- Migration file is created but not applied to staging/production in this pass.
- To ship MVP5 persistence, run normal migration review and approval workflow first.
- If migration is not yet applied, game-mode challenge writes will fail safely (UI shows error).
- Coach challenge read surface fails gracefully when `challenge_attempts` is missing (empty insights, no dashboard crash).

## Deferred

- Public global leaderboard.
- Friend challenges.
- Social feed.
- Public video sharing.
- Paid challenges.
- Any Stripe/billing coupling.

## Closed-Beta Separation

- MVP5 is optional and non-blocking for closed-beta launch.
- Existing NO-GO blockers remain operational:
  - coach browser login/print-export evidence,
  - mailbox receipt evidence.
- MVP5 does not alter those blocker tracks and should not be used as readiness criteria.

## 2026-05-01 Hotfix Notes

- Athlete home runtime break fixed by filtering invalid legacy movement ids during athlete-state hydration.
- Just Lift staging mismatch fixed by switching feature-flag reads to static `process.env.NEXT_PUBLIC_*` access so client bundles receive `NEXT_PUBLIC_ENABLE_GAME_MODE` correctly.
- Browser re-smoke after redeploy confirms:
  - `/app` no longer falls back with `athletePrompt` error.
  - `/app/trials` renders the enabled Just Lift experience when flag is true.

