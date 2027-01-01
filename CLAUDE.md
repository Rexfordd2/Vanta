# Vanta: quick start for short sessions

Read this first so a short session doesn't have to relearn the setup. Facts marked "as of" can go stale: check the live source before acting on them. This repo is public, so nothing secret goes in it.

## What this is
- Camera-based movement coaching: assessment, rep analysis and game modes. Part of the Athlete Houze ecosystem; it reports to Athlete Houze over HTTP after a consented pairing.
- Next.js 15.5 (App Router), React 19, Supabase (auth, Postgres, storage), MediaPipe pose in the browser, Stripe for billing (off unless switched on).
- Key docs: `README.md`, `docs/VANTA_V1_SCOPE.md` (frozen V1 contract), `SHIP_CHECKLIST.md`, `docs/VANTA_ANALYSIS_PIPELINE.md`.

## Where it runs (as of Jan 1, 2027)
| What | Where |
|---|---|
| Hosting | Vercel (team athleteledger). Pushes to main deploy to Production; PR branches get Preview deploys |
| Production alias | vanta-beta.vercel.app (per README) |
| Database | Supabase project "Vanta". Previews and production share it, so a preview can change real data |
| Live version | main at `a2d0622` (PR #52), deployed Jan 1 |

## Run and test (Windows cmd)
```
npm ci
copy .env.local.example .env.local
npm run dev
npm run type-check
npm run lint
npm run test
npm run build
```
`npm ci` also syncs the MediaPipe files into `public/mediapipe`. CI (`.github/workflows/ci.yml`) runs type-check, tests, lint and build on Node 20. `npm run preflight:ship` is the release gate.

## Switches (set in Vercel project settings, build time)
All default off. The code reads them in `src/config/feature-flags.ts`.
- `NEXT_PUBLIC_ENABLE_LIVE_CAMERA`, `NEXT_PUBLIC_ENABLE_MOVEMENT_LAB`, `NEXT_PUBLIC_ENABLE_REP_ANALYSIS`, `NEXT_PUBLIC_ENABLE_GAME_MODE`, `NEXT_PUBLIC_ENABLE_SOLO_MODE`, `NEXT_PUBLIC_ENABLE_LIVE_MOVEMENT_GAMES`, `NEXT_PUBLIC_ENABLE_LIVE_COACH_*`, `NEXT_PUBLIC_ENABLE_VOICE_*`.
- `NEXT_PUBLIC_DEMO_MODE` must be `false` on production. `NEXT_PUBLIC_BILLING_ENABLED` turns on checkout.
- `GET /api/launch/status` on a deployment shows demo mode and billing state without signing in.
- Which switches are on in production is only visible in Vercel; check there, not from memory.

## Database changes
- Migrations live in `supabase/migrations`. The live database and the repo disagree (see open items), so the "Supabase Preview" check fails on main.
- Never apply a migration to the live project without Guy's yes. Test on a local Postgres first.

## Guardrails
- Go ahead without asking: branches, tests, draft PRs, local databases.
- Stop for Guy's yes: merging (a merge to main deploys to production), changing Vercel env vars, any change to the live Supabase project, Stripe settings.
- Keep keys and tokens out of the repo, PRs and chat. Only the Supabase publishable key may appear in client code.

## Open items (as of Jan 1, 2027)
- Migration drift: live has `lock_profile_role_and_team_membership`, `revoke_browser_consume_enrollment_invitation`, `protect_team_owner_coach_id` with no repo file, and `athlete_houze_links` is 20261214184212 live but 20261214040000 in the repo.
- Supabase security checks still open: 5 functions with a mutable search_path, 4 tables with RLS on and no policies, leaked-password protection off.
- PR #28 (Next.js 15.5.22 to 15.5.29, security) is open and not merged.
- One known test failure in `live-camera-signoff.test.ts` (seen Dec 29).
