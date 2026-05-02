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

- `challenge_attempts` migration is now confirmed applied on staging (local/remote migration list in sync).
- Staging RLS matrix for `challenge_attempts` is now exercised with dedicated smoke checks:
  - athlete own read/insert allowed
  - cross-athlete read/insert denied
  - assigned coach read allowed
  - unrelated coach read denied
- Coach challenge read surface still degrades safely when rows are absent.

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

## 2026-05-02 Phase 4D/4E/4F Notes

- `NEXT_PUBLIC_ENABLE_GAME_MODE` was set to `true` in Vercel production env for the beta alias deployment.
- Clean-source production redeploy completed from detached `HEAD` (`e9b625d760e4dc624c270cf4f2f718d0d963b2e8`).
- API probes passed (`/api/health`, `/api/launch/status`, readiness with bearer).
- Authenticated browser Just Lift walkthrough for athlete + coach remains blocked in automation due login-submit execution not producing auth network requests in the test session.
- Overall MVP5 status for this pass: persistence and RLS are validated; browser evidence for full athlete/coach Just Lift UX remains pending.

## 2026-05-02 Phase 4G–4K Notes

- Smoke script wiring restored: `"smoke:staging": "node scripts/smoke-check.mjs"` added to `package.json`.
- Browser auth blocker diagnosed: smoke accounts lacked `user_metadata.role` (only `app_metadata.role`); middleware reads `user_metadata.role` via `getSessionRole`. All four smoke accounts updated via admin API; `staging-auth-rls-smoke.mjs` updated to include `user_metadata.role` in future runs.
- Athlete browser smoke: login → `/app` authenticated; `/app/trials` renders enabled Just Lift with 5 challenge cards; honest empty states for result/leaderboard/replay; no private video URLs.
- Coach browser smoke: login → `/coach` authenticated; `/coach/athletes` shows only assigned athlete; athlete detail shows "Just Lift insights (read-only)" with live Tempo Squat attempt; no unrelated athlete data; no private video URLs.
- Overall MVP5 status: **staging-ready**. Persistence, RLS, and browser evidence for full athlete/coach Just Lift UX are all validated.

