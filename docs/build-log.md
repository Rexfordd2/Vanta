# Vanta — Build Log

Chronological record of implementation milestones and decisions. Updated at the end of each significant prompt/session.

---

## 2026-04-06 | Foundation Bootstrap

**Phase:** Foundation  
**Prompt intent:** Create the investor-demo-ready MVP foundation — docs, config, types, domain scaffolding, and route placeholders.

### What was built

#### Project skeleton
- Initialized greenfield Next.js 15 App Router project with TypeScript (strict), Tailwind CSS, ESLint
- Added Vitest + Testing Library for unit/component tests
- Added Zod, Supabase JS client, Recharts, lucide-react, shadcn primitives (clsx, tailwind-merge, cva)
- `.env.local.example` with all required env vars documented

#### Product docs
- `docs/product-constitution.md` — encodes brand, audience, movement taxonomy, rep analysis contract, scoring philosophy, feature flags, and non-negotiables
- `docs/build-log.md` — this file

#### Brand and feature-flag configuration
- `src/config/brand.ts` — single source of truth for name, tagline, colors, copy, roles, emotional hooks
- `src/config/feature-flags.ts` — typed flags for `demoMode`, `manualReviewFallback`, `billingEnabled`; supports env overrides

#### Shared domain types
- `src/types/movements.ts` — movement IDs, metadata, phase-1 registry
- `src/types/scoring.ts` — scoring profile, component score, score band
- `src/types/analysis.ts` — `RepAnalysisResult`, `ConfidenceLevel`, `NextAction`, `CoachOverride`
- `src/types/faults.ts` — fault definitions with severity
- `src/types/cues.ts` — cue library type definitions
- `src/types/missions.ts` — Vanta Trials mission and trial state types
- `src/types/index.ts` — barrel export

#### Domain modules (scaffold)
- `src/modules/movements/` — movement registry, constants, index
- `src/modules/scoring/` — scoring profile stubs per phase-1 movement
- `src/modules/faults/` — fault registry stubs
- `src/modules/cues/` — cue library stubs
- `src/modules/missions/` — trial mission stubs
- `src/modules/analysis-adapters/` — adapter interface stubs

#### Route placeholders
- `src/app/page.tsx` — landing / splash using brand constants
- `src/app/(athlete)/page.tsx` — athlete dashboard placeholder (mobile-first)
- `src/app/(coach)/page.tsx` — coach dashboard placeholder (desktop-friendly)
- `src/app/trials/page.tsx` — Vanta Trials entry placeholder
- `src/app/demo/page.tsx` — demo mode landing

#### Tests
- `src/tests/setup.ts` — Vitest setup with Testing Library matchers
- `src/tests/foundation.test.ts` — validates brand constants, movement registry, feature flags, and analysis result shape

### Decisions made

- **Movement IDs as const enum strings** — avoids runtime enum weirdness, keeps Zod integration clean
- **Feature flags default-off** except `manualReviewFallback` which defaults to `true` per product constitution
- **Mobile-first Tailwind** with `sm:` breakpoints pushing to desktop — athlete pages default to mobile layout
- **Domain modules keep product logic pure** — `src/lib/` is only for framework/infra concerns (Supabase, utils)
- **Vanta Trials named as skill loop** in all copy — "Trial" not "Challenge" or "Game"

### What is NOT yet built (next prompts)

- Supabase schema and migrations
- Actual movement analysis logic (AI adapter wiring)
- Scoring algorithm implementations per movement
- Video upload and storage flow
- Full athlete session UI
- Full coach review/override UI
- Authentication (Supabase Auth)
- Billing (Stripe integration behind flag)

---

*Future sessions: add a new `## YYYY-MM-DD | Phase | Summary` section here*

---

## 2026-04-07 | B-02 Closure | Upload Flow, Test Coverage, Release Gate

**Phase:** B-02 — Video upload wiring + release verification  
**Prompt intent:** Finish B-02 cleanly, verify the full release gate (lint/typecheck/tests/build), add targeted test coverage for the upload and session/rep flow, and document the final state honestly.

### Commands run and results

```
npx next lint          → ✔ No ESLint warnings or errors
npx tsc --noEmit       → clean (exit 0)
npx vitest run         → 20 test files, 329 tests, all passed
npx next build         → ✓ Compiled successfully (12s), 30/30 static pages generated (exit 0)
```

### What was fixed to reach a clean gate

#### 1. Lint error — `src/app/app/actions.ts`
Two dead-code issues introduced by a refactor were removed:
- `analysisIds` — a derived array that was computed and immediately discarded (the downstream query already used `analysesWithId`). Removed.
- `analyses` — a redundant first query fetching a subset of what `analysesWithId` fetched anyway. Removed the duplicate. The remaining `analysesWithId` query selects all required columns.

#### 2. TypeScript errors — `src/tests/processing-page.test.ts`
The `.find()` predicate used destructuring syntax `([payload]: [Record<string, unknown>])` that TypeScript 5.x rejects because `vi.mock.calls` is typed as `any[][]` and the tuple narrowing doesn't hold. Changed to `(args: unknown[]) => (args[0] as Record<string, unknown>)?.analysis_status === "..."` which satisfies both the type checker and the runtime behavior.

The `@typescript-eslint/no-throw-literal` rule no longer exists in the version of `@typescript-eslint` in use. The comment was updated to throw `new Error(...)` instead of a raw string, which also eliminates the issue entirely.

#### 3. TypeScript error — `src/tests/session-rep-service.test.ts`
`makeSessionRow` fixture was using `rep_count` and `best_rep_id` fields that do not exist on the `sessions` Row type in `database.types.ts`. Replaced with the actual schema fields: `coach_id`, `team_id`, `mission_id`, `camera_angle`, `device_metadata`, `session_summary`.

### What was built for B-02 test coverage

**New file:** `src/tests/upload-flow.test.ts` — 22 tests covering:

| Group | Tests | What is verified |
|-------|-------|-----------------|
| `uploadRepVideo — success` | 3 | SDK called with correct bucket/path/body; `upsert` flag respected; default bucket name |
| `uploadRepVideo — failure` | 3 | `StorageError` thrown for bucket-not-found; RLS policy violation propagated; rejection not swallowed |
| `uploadRepThumbnail — success/failure` | 2 | `rep-thumbnails` bucket used; `thumbnail/` subfolder in path; size-limit error thrown |
| `createRepCaptureAction — rep creation` | 4 | Row inserted with `analysis_status: "queued"`; invalid movement rejected before DB call; `upload_metadata.source` stored; `retryOfRepId` carried through |
| `analyzeRepAction — storage stamping` | 2 | `video_path`/`storage_bucket` written to `rep_captures` before analysis; no-file path runs cleanly |
| `analyzeRepAction — invalid movement` | 1 | Throws before `updateRepCapture` or `orchestrateAnalysis` are called |
| `analyzeRepAction — processing handoff` | 2 | `analysis_status: "processing"` stamp happens *before* `orchestrateAnalysis` (verified via `invocationCallOrder`); outcome shape matches what the processing page expects |
| `startSessionAction — session creation` | 2 | `createSession` called with correct `movement_id` and `source: "athlete_app"`; all four Phase-1 movements succeed |
| Storage path helpers — regression | 3 | Path format contracts, filename sanitization |

### What changed in B-02 (code layer — complete)

#### Storage strategy

Supabase Storage is used directly from the browser via an XHR request. The path format is:

```
rep-videos/{athleteId}/{sessionId}/{repCaptureId}/{sanitizedFilename}
rep-thumbnails/{athleteId}/{sessionId}/{repCaptureId}/thumbnail/{sanitizedFilename}
```

The athlete's Supabase JWT (from `auth.getSession()`) is sent as a Bearer token. The RLS policy on the bucket enforces that the path prefix matches `auth.uid()`, preventing cross-user writes.

The Supabase SDK's `.storage.from(...).upload(...)` was already implemented in `src/lib/supabase/storage.ts`. The new `upload-client.ts` bridges from React component land (which has a `File` and a browser Supabase client) to that shared helper.

#### Session/rep flow

The pre-B-02 `submitRepAction` was a single server round-trip: create row + run analysis. This worked for the "record" source (no file) but could never persist a file because the `rep_captures.id` (the storage path key) isn't known until after the row is inserted.

B-02 splits this into three explicit phases client-side:

```
createRepCaptureAction()   →   rep_captures row (queued)   →   repCaptureId known
uploadRepVideoWithProgress()  →  file bytes to Storage
analyzeRepAction()          →  stamps video_path, runs analysis, returns result
```

`submitRepAction` is preserved unchanged for the "record" path and any fallback case where no file is present.

#### Demo vs. production behavior

The demo path in `handleSubmit` calls `submitDemoRep()` and returns immediately with `return;` before any server action runs. This is unchanged. The production upload path (`handleUploadFile`) only executes when `FLAGS.demoMode === false` and a real `File` is present. There is no partial bleed between modes.

In demo mode: `rep_captures` is never touched. Files are never read. Storage is never called. The demo state lives in localStorage.

In production mode (when Supabase env vars are set and the user is authenticated): every rep creates a real `rep_captures` row, uploads the video, and persists the analysis result to the database.

### B-02 final status

**Code layer: complete.** The three-phase upload sequence is implemented, type-safe, lint-clean, and covered by 22 unit tests. Build passes. All 329 tests pass.

**Not yet resolved end-to-end.** Two blocking gaps remain before B-02 can be called fully resolved:

| Gap | Type | Required action |
|-----|------|----------------|
| Supabase Storage buckets not deployed | Ops | Apply `20260406120000_vanta_initial_schema.sql` to a live Supabase project. Without this every upload fails with "Bucket not found." |
| No E2E smoke test with real video bytes | Verification | Run the app against a live Supabase project with `NEXT_PUBLIC_DEMO_MODE=false`, upload a real video file, and confirm `rep_captures.video_path` is set and the processing page redirects correctly. |

### Remaining launch blockers after B-02

| Blocker | Owner | Severity |
|---------|-------|----------|
| Supabase project not provisioned (buckets, migrations, env vars) | DevOps | 🔴 |
| B-02 E2E smoke test not run | Engineering | 🔴 (before calling B-02 resolved) |
| Stripe env vars not set | DevOps / Business | 🔴 (for self-serve checkout) |
| `analytics_events` migration not applied | Engineering | 🟡 |
| No end-to-end auth flow test (invite → signup → dashboard) | Engineering | 🟡 |
| Accessibility audit not completed (B-08) | Engineering | 🟡 |
| Async analysis pipeline (B-06) | Engineering | 🟡 (Phase 2) |

---

## 2026-04-07 | Beta Launch Layer | Billing, Analytics, and Release Readiness

**Phase:** Beta launch layer  
**Prompt intent:** Finish the business-critical launch layer so Vanta is beta-launchable
and investor-demo ready. Implement the first paid offer, Stripe checkout, analytics
ingestion, billing UI, dashboard wiring, and coherent marketing pages.

### What was built

#### Billing — Founding Coach Beta offer, end to end

**`src/app/api/billing/checkout/route.ts`** — Converted from GET 503 stub to a real `POST`
route. Creates a Stripe Checkout Session (`mode: "subscription"`) when
`STRIPE_SECRET_KEY` and `STRIPE_PRICE_FOUNDING_COACH_MONTHLY` are set. Returns
`{ url }` for client-side redirect to Stripe hosted checkout. Falls back to a
`503` with guidance when Stripe env vars are absent. Kept the old GET handler alive
(returns 200 + guidance) so any tooling checking the endpoint doesn't break.

**`src/app/api/webhooks/stripe/route.ts`** — New. Handles:
- `checkout.session.completed` — upserts `billing_customers` when `client_reference_id`
  (profile_id) is present; logs for manual link otherwise.
- `customer.subscription.deleted` — sets `subscription_status = "inactive"`.
- `customer.subscription.updated` — syncs subscription status.
- Verifies Stripe signature with `stripe.webhooks.constructEvent`.

**`src/modules/billing/plans.ts`** — `getBillingReadiness()` now returns
`status: "ready"` when all four Stripe env vars are set (previously always `"staged"`).
`enabled` is also true when Stripe is ready, independent of the feature flag.

**`src/components/marketing/checkout-button.tsx`** — New client component. Tracks
`checkout_started`, calls `POST /api/billing/checkout`, redirects to the returned
Stripe URL. Shows inline error if checkout is not yet configured (graceful fallback
for environments without Stripe keys).

**`src/app/(marketing)/checkout/success/page.tsx`** — New. Confirms subscription,
explains next steps (onboarding call, seat setup), links to coach dashboard.
`robots: { index: false }`.

**`src/app/(marketing)/checkout/cancel/page.tsx`** — New. Confirms no charge was
made, offers return to beta page or demo. `robots: { index: false }`.

**`src/app/(marketing)/beta/page.tsx`** — Updated. Shows `CheckoutButton` (live CTA)
when Stripe is configured, falls back to the manual "handled directly" message when not.
Added a second checkout shortcut below the lead form for committed buyers.

**`src/app/(marketing)/page.tsx`** — Updated. The "Beta offer" section's primary CTA
is now a `CheckoutButton` when Stripe is ready; falls back to a `<Link href="/beta">`
when not. Switched from `getFoundingCoachPlan()` to `getBillingLaunchOffer()` to get
readiness state.

**`package.json`** — Added `stripe` (v22) as a production dependency.

#### Analytics — Real ingestion path

**`src/app/api/events/route.ts`** — New. `POST /api/events` accepts
`{ events: QueuedEvent[] }` (max 500), validates with Zod, inserts to
`analytics_events` table via Supabase admin client. Used as
`NEXT_PUBLIC_ANALYTICS_ENDPOINT`.

**`supabase/migrations/20260407130000_analytics_events.sql`** — New migration. Adds
`analytics_events(id, name, props, session_id, ts, created_at)` with indexes on
`name` and `ts`. RLS enabled; no user-facing policies (service role only).

**`src/lib/analytics.ts`** — Updated:
- Flush now reads `process.env.NEXT_PUBLIC_ANALYTICS_ENDPOINT` directly
  (Next.js inlines this at build time) instead of reading from `window.*`.
- Only clears the queue on successful flush (`res.ok`).
- New event types: `coach_signup`, `athlete_invite_accepted`, `rep_uploaded`,
  `mission_completed`, `checkout_started`, `checkout_completed`.
- `getLocalKpis()` now returns `checkoutsStarted`, `checkoutsCompleted`,
  `missionsCompleted`.
- `clip_upload` kept for backward compat; `rep_uploaded` is the canonical name
  going forward. `getLocalKpis()` aggregates both.

#### Internal dashboard

**`src/app/internal/dashboard/kpi-dashboard.tsx`** — Updated:
- Added `Checkouts Started` and `Checkouts Completed` stat cards.
- Added `Missions Completed` stat card.
- Updated blockers list to reflect current state (B-04 and B-05 partially resolved).
- **Current architecture:** `/internal/*` is admin-only via middleware (`user_metadata.role === "admin"`).
  There is no client env token for the dashboard; do not set `NEXT_PUBLIC_INTERNAL_DASHBOARD_TOKEN`
  (removed from `.env.local.example`).

#### Demo mode

**`src/app/demo/demo-showcase.tsx`** — Updated `TechHonestySection`:
- "Live" column now includes Stripe checkout route and analytics ingestion.
- "Beta only" column accurately reflects what still needs wiring (video upload,
  pose model, auth bypass in demo only, analytics endpoint).
- "Not yet" column focused on post-beta items (async pipeline, multi-device sync,
  multi-coach, native app).

#### Documentation and environment

**`.env.local.example`** — Added `NEXT_PUBLIC_ANALYTICS_ENDPOINT` and structured section headers.
Commented out optional storage bucket overrides. (Historic note: a reserved
`NEXT_PUBLIC_INTERNAL_DASHBOARD_TOKEN` line existed briefly; internal routes use admin middleware only.)

**`BLOCKERS.md`** — B-04 and B-05 updated to "Partially Resolved" with full
details of what changed, what files were changed, and what still requires ops action.
Added "Release Readiness Assessment" section with four quadrants:
what is launch-ready, what is beta-only, what is demo-only, what would concern
an investor or pilot coach.

**`LAUNCH_CHECKLIST.md`** — Restructured. Section 5 (Billing) is new and fully
covers the Stripe setup checklist. Section 6 (Analytics) updated with new events
and migration steps. Section 9.8 added (manual E2E checkout test). Section 11
(Post-Launch Monitoring) updated with checkout conversion tracking.

### Architecture decisions

- **Stripe POST, not GET** — The checkout route is `POST` to avoid browser
  pre-fetching the route and consuming Stripe Checkout Session quota. The old
  GET handler is preserved with a 200 guidance response.

- **Webhook profile linking via `client_reference_id`** — The webhook can auto-link
  a Stripe checkout to a Supabase profile when `client_reference_id` is set
  (typically the coach's profile UUID). For marketing-page checkouts where the
  buyer is not yet authenticated, the webhook logs and the team links manually.
  This is acceptable for the founding cohort.

- **Analytics flush uses `process.env`, not `window`** — In Next.js, `NEXT_PUBLIC_*`
  vars are statically inlined at build time. Reading from `process.env` is the
  correct and idiomatic approach. The old `window.*` pattern worked in some
  environments but was not reliable and confused the TypeScript compiler.

- **No new pricing tiers** — Constraint honored. The only paid offer is
  Founding Coach Beta ($149/mo, 25 seats). No freemium, no per-seat pricing,
  no annual plan in this build.

- **No fake traction or fake AI claims** — Constraint honored. The demo
  TechHonestySection now accurately describes what is live, what is beta-only,
  and what is not yet built.

### What still blocks a real production launch

| Blocker | Owner |
|---------|-------|
| Stripe env vars not set in production | DevOps |
| Stripe webhook not registered | DevOps |
| `analytics_events` migration not applied to production | Engineering |
| `NEXT_PUBLIC_ANALYTICS_ENDPOINT` not set | DevOps |
| Video upload is still a localStorage stub (B-02) | Engineering |
| Pose extraction requires client-side MediaPipe setup | Engineering |

---

## 2026-04-07 | B-02 Ops | Supabase Storage Deployment Audit

**Phase:** B-02 — Storage ops verification, missing migration, deployment runbook  
**Prompt intent:** Close the ops side of B-02 by auditing the live Supabase Storage
setup requirements, identifying exactly what the migration covers, adding a missing
DELETE policy migration, creating a verification script, and producing a complete
deployment and verification runbook.

### Migration audit findings

#### `20260406120000_vanta_initial_schema.sql` — storage coverage confirmed

This migration is the sole source of truth for Storage setup. It contains:

| Item | Lines | Status |
|------|-------|--------|
| `storage_path_athlete_id(object_name)` helper function | 93–103 | ✅ present |
| `rep_captures` table with `video_path`, `storage_bucket`, `thumbnail_path`, `thumbnail_bucket` | 280–298 | ✅ present |
| `sessions` table | 262–278 | ✅ present |
| `INSERT INTO storage.buckets` — `rep-videos` (150 MiB, private, mp4/quicktime/webm) | 1141–1161 | ✅ present |
| `INSERT INTO storage.buckets` — `rep-thumbnails` (10 MiB, private, jpeg/png/webp) | 1141–1161 | ✅ present |
| `ON CONFLICT DO UPDATE` — idempotent re-run safe | 1157–1161 | ✅ present |
| `rep_videos_read` / `rep_videos_insert` / `rep_videos_update` policies | 1163–1207 | ✅ present |
| `rep_thumbnails_read` / `rep_thumbnails_insert` / `rep_thumbnails_update` policies | 1209–1253 | ✅ present |

**Bucket creation method: SQL migration** — not seed script, not manual dashboard setup.
The `INSERT INTO storage.buckets` is idempotent and will not error on repeated application.

#### `20260407130000_analytics_events.sql` — no storage content

Analytics events table only. No storage objects or policies.

#### Gap identified: no DELETE policies

The initial schema migration did not include DELETE policies on `storage.objects`. This
means orphaned objects from failed or superseded uploads can never be removed
programmatically. The retry path (`retryOfRepId`) creates a new storage object per
attempt — without DELETE policies those accumulate forever.

#### `20260407150000_storage_delete_policies.sql` — new migration added

Adds `rep_videos_delete` and `rep_thumbnails_delete` policies mirroring the same
athlete+coach scope as the existing INSERT/UPDATE policies.

#### No `supabase/config.toml` present

The Supabase CLI is not configured as a local development stack in this repo. Migrations
must be applied via:
- Supabase dashboard SQL editor (recommended for first deploy)
- `supabase db push --db-url` with the direct Postgres URL

### What was built

**`supabase/migrations/20260407150000_storage_delete_policies.sql`** (new)  
Adds DELETE policies for `rep-videos` and `rep-thumbnails` on `storage.objects`.
Scope: athlete (own path) or assigned coach. Service role bypasses RLS regardless.

**`scripts/verify-storage.mjs`** (new)  
Node.js verification script that:
- Connects to the live Supabase project using service role key
- Lists buckets and validates existence, privacy, file size limits
- Attempts a probe upload → signed URL → delete round-trip against `rep-videos`
- Checks for expected RLS policies via a DB RPC (falls back gracefully if helper not installed)
- Exits 0 on all-pass, exits 1 with per-check detail on failure

Usage:
```bash
NEXT_PUBLIC_SUPABASE_URL=<url> SUPABASE_SERVICE_ROLE_KEY=<key> node scripts/verify-storage.mjs
```

**`docs/supabase-storage-ops.md`** (new)  
Complete ops reference covering:
- Required buckets (names, visibility, size limits, MIME types)
- Expected storage object path format for both buckets
- Full RLS policy table (8 policies, 2 migrations)
- How bucket creation is managed (SQL migration, idempotent)
- Three deployment options (dashboard SQL editor, CLI with DB URL, CLI with linked project)
- Verification steps: dashboard UI, automated script, SQL queries, manual smoke test
- What must be done in the live project vs. locally

### Documents updated

**`BLOCKERS.md`** — B-02 entry expanded with:
- Explicit ops deployment checklist (8 steps with commands and target)
- "Confirmed via migration audit" section listing each item and its migration status
- "What still cannot be confirmed without a live project" section
- Updated file references including new migration and script

**`LAUNCH_CHECKLIST.md`** — Expanded:
- Items 1.7 and 1.8: now reference specific migrations, verification script, and SQL queries
- Section 10 (Deployment Steps): rewritten with 9 explicit steps, migration application options, and storage verification step between migrations and seed

### What this does NOT change

- No product logic changed
- No schema changes to existing tables
- No existing RLS policies modified
- No client code changed
- B-02 status remains 🟡 — code complete, ops not yet deployed

### Remaining B-02 gaps (unchanged)

| Gap | Required action |
|-----|----------------|
| Migrations not applied to live Supabase project | Apply all three migrations via dashboard or CLI |
| No live verification run | Run `node scripts/verify-storage.mjs` after applying migrations |
| No E2E smoke test with real video bytes | Manual test per `docs/supabase-storage-ops.md` section 6d |

---

## 2026-04-07 | Release Gate | Lint, Build, and Env Hardening

**Phase:** Release gate — pre-product  
**Prompt intent:** Pass lint, typecheck, tests, and `next build` before touching product logic. Add env validation layer for demo/production separation.

### Commands run and results

```
npx next lint          → ✔ No ESLint warnings or errors
npx tsc --noEmit       → clean (exit 0)
npx vitest run         → 10 test files, 120 tests, all passed
npx next build         → ✓ Compiled successfully (11s), 23/23 static pages generated (exit 0)
```

Build required `NEXT_TELEMETRY_DISABLED=1` — without it Next.js 15 hangs indefinitely on this machine waiting for a telemetry network call. Added to `.env.local.example`.

### What was fixed

#### 1. Lint error — `src/app/(marketing)/beta/page.tsx`
`readiness` was destructured from `getBillingLaunchOffer()` but never used. Removed it from the destructure.

#### 2. React-hooks dependency warnings

**`src/components/athlete/demo-screens.tsx`**  
`AthleteProcessingScreen` defined `const messages = [...]` inside the component body and referenced it inside a `useEffect` without including it in the dependency array. Since the array was recreated on every render, `messages` would be stale in the closure. Fixed by hoisting it to module scope as `PROCESSING_MESSAGES` (it is static data with no runtime dependency).

**`src/components/coach/coach-screens.tsx`**  
`CoachReviewRepScreen` had a `useEffect` that guarded with `if (!effective) return;` — referencing `effective` directly — while only listing `effective?.score`, `effective?.fault?.faultId`, etc. as dependencies. The linter correctly flagged `effective` as an implicit dependency not covered by the property-level entries. Fixed by removing the guard and using optional chaining throughout the effect body (`effective?.score ?? 0` etc.), making the deps list fully describe what the effect reads.

#### 3. `themeColor` in metadata — root layout
Next.js 15 moved `themeColor` out of `Metadata` and into `Viewport`. Added `export const viewport: Viewport = { themeColor: BRAND_COLORS.black }` to the root layout and removed `themeColor` from the `metadata` export.

#### 4. Server Component event handlers — `/signup` and `/invite`
Both pages had `onSubmit={(e) => e.preventDefault()}` on `<form>` elements inside Server Components. Auth is not yet wired, so these handlers were placeholder stubs with no functional purpose. Removed the handlers; the forms remain as scaffolding for when Supabase Auth is connected.

#### 5. `useSearchParams()` missing Suspense boundary — `/app/capture`
`AthleteCaptureScreen` calls `useSearchParams()`. Next.js 15 requires a Suspense boundary around any Client Component that calls `useSearchParams()` for static rendering to work. Wrapped `<AthleteCaptureScreen />` in `<Suspense>` at the page level.

#### 6. Build hang — `NEXT_TELEMETRY_DISABLED`
`npx next build` was hanging indefinitely at startup on this machine. Root cause: Next.js 15 makes a telemetry/update-check network call before compilation begins; on networks where this call does not complete promptly, the build never starts. Fixed by setting `NEXT_TELEMETRY_DISABLED=1`. Documented in `.env.local.example`.

#### 7. Eager Supabase client initialization — `src/lib/supabase/client.ts`
`export const supabase = getSupabaseBrowserClient()` at module level caused the Supabase SDK to be instantiated at import time, which (a) threw when env vars were absent and (b) was a likely contributor to build hangs on prior attempts. Removed the eager export. Callers must use `getSupabaseBrowserClient()` at call-site.

#### 8. Env validation layer — `src/lib/env.ts` (new file)
Created `src/lib/env.ts` with:
- `validateEnv()` — called from root layout; logs warnings for missing vars, never throws; deduplicates via a module-level `_envLogged` flag to avoid noise during static generation
- `isProductionReady()` — returns `true` if all required public env vars are set
- `isDemoModeActive()` — canonical check for whether the app is in demo mode

#### 9. Demo-mode-aware Supabase env — `src/lib/supabase/env.ts`
`getRequiredEnv()` now checks `NEXT_PUBLIC_DEMO_MODE` before throwing. In demo mode it logs a warning and returns an empty string so the SDK can be instantiated without crashing. In production mode it still throws immediately so broken deployments fail fast.

### What still blocks a real production launch

| Blocker | Owner |
|---------|-------|
| Supabase env vars not provisioned (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) | DevOps / deployment |
| Auth not wired — `/login`, `/signup`, `/invite`, `/forgot-password` are UI stubs only | Engineering |
| Stripe billing vars not set — billing feature flag is off; Stripe keys are empty | Engineering / Business |
| `NEXT_PUBLIC_DEMO_MODE` must be explicitly set to `false` before a production deploy | DevOps |
| `NEXT_TELEMETRY_DISABLED=1` must be set in all CI/CD build environments | DevOps |
| Supabase migrations not applied to a live project | Engineering |
| No end-to-end tests for auth flows or Supabase write paths | Engineering |

### What is safe to ship right now

The demo mode app builds cleanly, passes all 120 unit tests, and generates all 23 static pages without errors. The env validation layer clearly signals what is missing on startup. All core product logic (movement analysis, scoring, cues, trials, coach review) is exercised by tests and does not depend on Supabase being live.

---

## 2026-04-08 | B-04 Closure | client_reference_id Wired into Stripe Checkout

**Phase:** B-04 — Billing auto-linking  
**Prompt intent:** Wire `client_reference_id` into the Stripe checkout creation flow so
completed purchases auto-link to the correct coach profile without manual intervention.

### What was built

#### `src/app/api/billing/checkout/route.ts` — `resolveProfileId()` helper

New server-side function that calls `createSupabaseServerComponentClient()` and returns
`user.id` from the active Supabase auth session.

**ID chosen: `user.id` (Supabase auth UUID)**

This is the correct and only identifier to use because:

1. **Stable** — The UUID is assigned at account creation and never changes.
2. **Schema-aligned** — `profiles.id` is the same UUID (Supabase auth UID = profile PK).
   `billing_customers.profile_id` references `profiles.id`. Passing this ID makes the
   webhook's upsert a direct, no-lookup operation.
3. **No PII** — A random UUID carries no personally identifying information. Safe to send
   to Stripe as an opaque reference.
4. **Server-only** — Resolved inside the API route handler, never returned to the browser.
   The `CheckoutButton` client component is unchanged; it only sends `{ plan }` in the POST body.

**Fallback:** If the Supabase session is absent (unauthenticated marketing-page checkout)
or the client throws, `resolveProfileId()` returns `null`. The spread `...(profileId !== null
? { client_reference_id: profileId } : {})` keeps the key entirely absent from the Stripe
session object — Stripe receives no `client_reference_id` at all. The webhook's existing
`else` branch logs the customer ID and email for manual linking.

#### `src/tests/billing-checkout.test.ts` — 15 new tests

New Vitest test file covering:

| Group | Tests | What is verified |
|-------|-------|-----------------|
| `POST /api/billing/checkout` | 7 | `client_reference_id` set when authed; key absent when unauthed; graceful fallback on session error; `metadata.planKey` present; 404 for unknown plan; 503 when Stripe unconfigured; 400 for bad JSON |
| `POST /api/webhooks/stripe — checkout.session.completed` | 5 | Upsert with correct `profile_id`; upsert skipped + logged when `client_reference_id` absent; upsert skipped when no customer; 400 on bad signature; 400 on missing header |
| `POST /api/webhooks/stripe — subscription lifecycle` | 3 | `subscription_status` → `inactive` on deleted; → `active` on updated/active; → `inactive` on updated/past_due |

Mock strategy: `vi.hoisted` declares shared mock functions before `vi.mock` factories are
hoisted, avoiding the temporal dead zone error that occurs when factory closures reference
top-level `const`/`let` declarations.

### Test results

```
npx vitest run
21 test files, 344 tests, all passed (was 329/20 before this session)
```

### Architecture decisions

**Omit vs. null for unauthenticated checkout:**
The spread conditional `...(profileId !== null ? { client_reference_id: profileId } : {})`
ensures the key is structurally absent from the Stripe payload, not set to `null`. Stripe
accepts `null` for `client_reference_id` but treats it as "no ID provided" anyway — using
key absence makes intent explicit and avoids any Stripe API validation edge cases.

**No new tables or schema changes:**
The `billing_customers` table already has a `profile_id` column and an `onConflict: "profile_id"`
upsert path in the webhook. This change closes the gap by supplying the value that was
always expected.

**Webhook unchanged:**
The webhook handler already reads `session.client_reference_id` and branches on it. No
modifications to the webhook were needed — only the checkout route required changes.

### Files changed

| File | Change |
|------|--------|
| `src/app/api/billing/checkout/route.ts` | Added `resolveProfileId()` + import + `client_reference_id` spread |
| `src/tests/billing-checkout.test.ts` | New — 15 tests covering checkout + webhook linking flow |
| `LAUNCH_CHECKLIST.md` | 5.12 marked ✅; test count updated to 344/21 |
| `BLOCKERS.md` | B-04 updated with full `client_reference_id` detail, risks, and test summary |
| `docs/build-log.md` | This entry |

### Remaining billing linking risks

| Risk | Likelihood | Mitigation |
|------|-----------|-----------|
| Coach checks out from marketing page before signing in | Low (founding cohort is pre-onboarded) | Webhook logs Stripe customer ID + email; manual `billing_customers` insert required |
| Coach session expires between clicking checkout and completing payment | Very low | Same manual path; Stripe receipt email provides customer ID for linking |
| Multiple coach accounts share an email | Not possible (Supabase enforces unique email) | N/A |
| `profiles.id` row does not exist when webhook fires | Possible if signup didn't complete | Webhook upsert on `billing_customers` will succeed; `profile_id` FK may fail if profiles row is missing. Monitor for FK errors in Supabase logs. |
