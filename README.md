# Vanta

**Every rep has direction.**

## Production status (V1)

| Item | Value |
|------|--------|
| Status | **Live on production alias** |
| URL | https://vanta-beta.vercel.app |
| Tag | `v1.0.0` |
| Verified app commit | `5131dd45f722565188540b909b743ebded6d57a4` |
| Deployment | `dpl_E3946V51VF5G7tB4gYwojCwa6S8m` |
| Release report | [`docs/VANTA_V1_RELEASE_REPORT.md`](docs/VANTA_V1_RELEASE_REPORT.md) |
| Demo mode | `NEXT_PUBLIC_DEMO_MODE=false` |
| Billing | Deferred (Stripe unset; checkout disabled) |

Vanta is a **coach-first movement-correction platform** for football speed-power athletes. Coaches are the buyers; athletes are the daily users. Athletes submit short video clips (**upload-first**) for analysis. When pose observations are available, the hybrid scoring engine returns a **movement-specific score**, **confidence**, the **biggest mechanical leak**, **one primary coaching cue**, and a **next action**. Low-confidence reps are labeled and routed to coach review. Coaches override, assign **Vanta Trials** (structured retry / proof-of-improvement — not an arcade), and track progress.

**V1 movements:** first-step acceleration, sprint mechanics, basic jump takeoff, landing mechanics.

**Live camera capture** remains **disabled by default** until separately verified. Rhythm / metronome, Just Lift, and Music Bank may exist as optional utilities and must not obscure the primary correction workflow. Synthetic or seeded analysis is allowed only in explicit demo mode.

**Client pose (MediaPipe):** Production loads WASM + the Pose Landmarker lite model from same-origin `/mediapipe/*` (synced by `npm run mediapipe:sync` / `postinstall`). `analysis_status=graded` requires usable landmark frames and real adapter metrics — workflow completion alone is not a grade. See [`docs/VANTA_ANALYSIS_PIPELINE.md`](docs/VANTA_ANALYSIS_PIPELINE.md).

Canonical contract: [`docs/VANTA_V1_SCOPE.md`](docs/VANTA_V1_SCOPE.md). Decisions log: [`docs/VELOX_TO_VANTA_DECISIONS.md`](docs/VELOX_TO_VANTA_DECISIONS.md). Sequencing: [`docs/VANTA_NOW_NEXT_LATER.md`](docs/VANTA_NOW_NEXT_LATER.md).

---

## Tech stack

| Layer | Technology |
|---|---|
| Framework | Next.js 15 (App Router, typed routes) |
| Language | TypeScript 5 (strict) |
| UI | React 19 + Tailwind CSS |
| Auth + DB + Storage | Supabase (SSR cookie-aware) |
| Billing | Stripe Checkout + webhooks |
| Testing | Vitest + Testing Library |
| Deployment | Vercel |

---

## Getting started

### 1. Clone and install

```bash
git clone <repo-url>
cd vanta
npm install
```

### 2. Set environment variables

```bash
cp .env.local.example .env.local
```

Fill in `.env.local`. Required vars:

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon (public) key |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only service role key |
| `NEXT_PUBLIC_APP_URL` | Full origin (e.g. `https://vanta.app`) — used in email links |
| `NEXT_PUBLIC_DEMO_MODE` | Set `true` for investor demo; `false` for real auth |

For Stripe hosted checkout, set at minimum `STRIPE_SECRET_KEY` and `STRIPE_PRICE_FOUNDING_COACH_MONTHLY`. Add `STRIPE_WEBHOOK_SECRET` before taking live payments so webhooks verify. `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` is optional for hosted Checkout (needed for Stripe.js if you add it). For persisted analytics, set `NEXT_PUBLIC_ANALYTICS_ENDPOINT=/api/events`.

### 3. Apply Supabase migrations

Paste each file (in order) into the Supabase SQL editor, or use `supabase db push` with a direct DB URL:

```
supabase/migrations/20260406120000_vanta_initial_schema.sql
supabase/migrations/20260407130000_analytics_events.sql
supabase/migrations/20260407150000_storage_delete_policies.sql
```

### 4. Run locally

```bash
npm run dev         # http://localhost:3000
npm run test        # Vitest unit tests
npm run type-check  # TypeScript strict check
npm run lint        # ESLint
```

### 5. CI (GitHub Actions)

On every push and pull request to `main`, `.github/workflows/ci.yml` runs:

`type-check` → `test` → `lint` → `build`

This mirrors **SHIP_CHECKLIST.md §1** (code verified). Use the same commands locally before pushing.

---

## Project structure

```
src/
  app/
    (auth)/         # Login, signup, invite, forgot-password, reset-password
    (marketing)/    # Landing, beta, pricing, legal, checkout
    app/            # Athlete-facing app (/app/* — role-gated)
    coach/          # Coach dashboard (/coach/* — role-gated)
    demo/           # Investor showcase (demo mode only)
    internal/       # KPI dashboard + readiness diagnostics
    api/            # API routes: health, analyze, events, billing, webhooks, invite
    auth/callback/  # Supabase PKCE/OTP exchange
  components/
    athlete/        # Capture, session, result, processing, compare screens
    coach/          # Dashboard, review queue, insights, workspace provider
    marketing/      # Checkout button, beta form, legal wrapper
    nav/            # Athlete nav, coach nav, logo
    ui/             # Design system primitives (button, card, badge, etc.)
  lib/
    supabase/       # SSR client, admin client, repositories
    analytics.ts    # Event queue + flush
    env.ts          # Env validation
  modules/
    analysis-adapters/   # Orchestrator, production hybrid adapter, stub, manual review
    movements/           # Phase-1 movement definitions
    scoring/             # Scoring engine, confidence routing
    faults/ cues/        # Fault detection, cue recommendation
    missions/ trials/    # Mission + trial loop logic
    billing/             # Stripe plan metadata
  config/
    brand.ts             # Brand constants, copy, CTAs
    feature-flags.ts     # FLAGS: demoMode, manualReviewFallback, billingEnabled
  types/                 # Shared domain types
```

---

## Route map

| Path | Who | Notes |
|---|---|---|
| `/` | Public | Marketing landing |
| `/beta` | Public | Beta offer + checkout |
| `/login` `/signup` `/forgot-password` | Public | Auth |
| `/login/reset-password` | Public (post-reset link) | Password update after email link |
| `/invite` | Public (post-invite link) | Athlete invite acceptance |
| `/app/*` | Athletes only | Home, capture, processing, result, compare, progress, trials |
| `/coach/*` | Coaches only | Dashboard, athletes, review queue, insights |
| `/demo` | Demo mode only | Investor showcase (bypasses auth) |
| `/internal/dashboard` | Admins only (middleware) | KPI dashboard |
| `/internal/readiness` | Admins only (middleware) | Production config diagnostics (HTML) |
| `GET /api/health` | Open | Liveness probe |
| `GET /api/internal/readiness` | Bearer-gated when secret set | Deep readiness check (JSON) |
| `GET /api/launch/status` | Open | Billing/analytics flags + `deployment` snapshot (`demoMode`, `demoModeSetting`, anon key flag, Supabase host, app origin) |
| `POST /api/analyze` | Bearer-gated | Same scoring orchestration + pose payload contract as athlete flows; intended for Bearer-authenticated callers (CLI, workers). Browser uploads primarily use **`analyzeRepAction`** with optional client-extracted **`poseFrames`**. |
| `POST /api/events` | Open | Analytics event ingestion |
| `POST /api/billing/checkout` | Public (no login required; session optional for profile link) | Stripe checkout session creation |
| `POST /api/webhooks/stripe` | Stripe-signed | Billing webhook handler |
| `POST /api/invite` | Coach-only | Invite athlete by email |

---

## Auth flows

- **Login** → `/login` → `loginAction` → role-appropriate home
- **Sign up** → `/signup` → `signupAction` → creates `profiles` + role profile row → email confirmation or direct home
- **Forgot password** → `/forgot-password` → reset email → `/auth/callback?next=/login/reset-password` → `/login/reset-password` → `updatePasswordAction`
- **Invite** → coach sends invite → athlete clicks link → `/auth/callback?type=invite&next=/invite` → `/invite` → `acceptInviteAction`

**Roles and onboarding (trusted JWT `app_metadata.role`, admin setup, internal tools):** see [`docs/auth-roles-onboarding.md`](docs/auth-roles-onboarding.md).

---

## Demo mode

Set `NEXT_PUBLIC_DEMO_MODE=true` to bypass all Supabase auth. All routes pass through middleware. `/demo` is reachable. Athlete and coach state lives in `localStorage`. Used for investor demos and sales calls.

**Never enable in production with real data.**

Closed-beta preflight expects **`NEXT_PUBLIC_DEMO_MODE=false` explicitly** on the deployment (see `deployment.demoModeSetting` in `GET /api/launch/status`).

---

## Deployment

**Closed beta gate:** [`SHIP_CHECKLIST.md`](SHIP_CHECKLIST.md) §A and **GO / NO-GO** at the bottom of that file.  
**Launch day order:** [`docs/closed-beta-launch-runbook.md`](docs/closed-beta-launch-runbook.md).  
Historical detail: `LAUNCH_CHECKLIST.md`. Known gaps: `BLOCKERS.md`.

**Closed-beta preflight** (one command: env sanity, optional `verify-launch-roles.mjs`, `/api/health`, `/api/launch/status`, `/api/internal/readiness` when secret provided, `verify-storage.mjs` when Supabase service env is set — closed-beta mode **requires** shell `NEXT_PUBLIC_SUPABASE_URL` to match the deployment):

```bash
# Definitive deploy gate — fails (exit 1) if LAUNCH_BASE_URL is unset
set LAUNCH_BASE_URL=https://your-domain.com
set NEXT_PUBLIC_SUPABASE_URL=…
set SUPABASE_SERVICE_ROLE_KEY=…
set INTERNAL_READINESS_SECRET=…   # optional; required to probe JSON if prod sets it

npm run preflight:closed-beta
```

Full ship (§1 repo checks + deploy gate):

```bash
npm run preflight:ship
```

Looser entry points: `npm run preflight` (optional HTTP), `npm run preflight:repo` (§1 only). Each line is tagged **PASS** / **WARN** / **FAIL** / **SKIP**; summary ends with `Roll-up: …` and `RESULT: GO` or `NO-GO`.

Exit codes: **0** = `RESULT: GO` (`0 FAIL`); **1** = `NO-GO` (any **FAIL**); **2** = `INCOMPLETE` only when using `preflight` / `preflight:repo` without `--closed-beta` and neither HTTP nor `--repo` ran.

Manual equivalents:

```bash
curl -sS https://your-domain.com/api/health
curl -sS https://your-domain.com/api/launch/status
# launch/status includes deployment.demoMode, deployment.demoModeSetting,
# deployment.supabaseAnonKeyConfigured, deployment.supabaseProjectHost,
# deployment.configuredAppOrigin — use for quick sanity before invites.
curl -sS -H "Authorization: Bearer <INTERNAL_READINESS_SECRET>" \
  https://your-domain.com/api/internal/readiness
# If INTERNAL_READINESS_SECRET is unset on the server, omit the Bearer header (dev only).
# HTML: sign in as admin → /internal/readiness
```

---

## Key docs

| File | Purpose |
|---|---|
| `docs/VANTA_V1_SCOPE.md` | **Frozen V1 production contract** |
| `docs/VANTA_V1_RELEASE_REPORT.md` | **V1 release evidence + GO/NO-GO** |
| `docs/VELOX_TO_VANTA_DECISIONS.md` | Retained / deferred / rejected from origin vision |
| `docs/VANTA_NOW_NEXT_LATER.md` | Now / next / later sequencing |
| `docs/product-constitution.md` | Product principles and design rules |
| `SHIP_CHECKLIST.md` | Production / closed-beta release gate + GO / NO-GO |
| `docs/closed-beta-launch-runbook.md` | Ordered launch procedure for operators |
| `BLOCKERS.md` | Known gaps, severities, resolution status |
| `LAUNCH_CHECKLIST.md` | Pre-launch gate checklist (historical detail) |
| `docs/production-readiness.md` | Readiness diagnostics reference |
| `docs/supabase-storage-ops.md` | Storage bucket setup and verification |
| `docs/live-beta-verification.md` | Pre-beta gate verification procedures |
| `docs/auth-roles-onboarding.md` | Coach / athlete / admin roles and JWT setup |
| `.env.local.example` | All environment variables documented |
