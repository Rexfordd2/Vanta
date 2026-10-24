# Vanta — Environment Variable Reference

> **Source of truth:** Every variable in this document is proven by at least one
> `process.env` call in `src/` or `scripts/`. Variables not found in code are not listed.
>
> Quick-start template: `.env.example` (repo root)  
> **Deployment checklist:** [DEPLOYMENT_ENV_CHECKLIST.md](./DEPLOYMENT_ENV_CHECKLIST.md)  
> Ship checklist: `SHIP_CHECKLIST.md §A`  
> Preflight: `npm run preflight:closed-beta`  
> Runbook: `docs/closed-beta-launch-runbook.md`  
> Secret rotation: [SECRET_ROTATION_CHECKLIST.md](./SECRET_ROTATION_CHECKLIST.md)

---

## Tier definitions

| Tag | Meaning |
|-----|---------|
| **REQUIRED-PROD** | App is broken in production without this variable. |
| **REQUIRED-CB** | `npm run preflight:closed-beta` returns `RESULT: NO-GO` without this. |
| **OPTIONAL-CB** | May be omitted for closed-beta §A; should be set as a fast-follow. |
| **TOOLING** | Read only by `scripts/`; never read by the Next.js runtime; do not set in Vercel. |
| **DEFAULT** | Has a safe in-code default; override only when the default is wrong. |

---

## 1. Variable matrix

### 1.1 Supabase

| Variable | Tier | Runtime | Code locations | Missing impact |
|----------|------|---------|---------------|----------------|
| `NEXT_PUBLIC_SUPABASE_URL` | **REQUIRED-PROD · REQUIRED-CB** | Client + Server | `src/lib/supabase/env.ts` · `src/lib/server/launch-status.ts` · all scripts | `getRequiredEnv()` throws on first Supabase call; `/api/launch/status` → `supabaseProjectHost: null` → preflight FAIL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | **REQUIRED-PROD · REQUIRED-CB** | Client + Server | `src/lib/supabase/env.ts` · `src/lib/server/launch-status.ts` | Auth and all DB queries broken; `/api/launch/status` → `supabaseAnonKeyConfigured: false` → preflight FAIL |
| `SUPABASE_SERVICE_ROLE_KEY` | **REQUIRED-PROD · REQUIRED-CB** | Server-only | `src/lib/supabase/env.ts` · `src/app/api/events/route.ts` · `src/app/api/webhooks/stripe/route.ts` · `src/app/api/invite/route.ts` · `scripts/verify-storage.mjs` | `POST /api/events` → 503; webhook Supabase writes fail; invite admin calls fail; `verify-storage.mjs` skipped → preflight FAIL at "HTTP probes ran but storage not verified" |
| `SUPABASE_REP_VIDEOS_BUCKET` | DEFAULT | Server-only | `src/lib/supabase/env.ts` | Falls back to `"rep-videos"` — override only if migration used a different bucket name |
| `SUPABASE_REP_THUMBNAILS_BUCKET` | DEFAULT | Server-only | `src/lib/supabase/env.ts` | Falls back to `"rep-thumbnails"` |
| `SUPABASE_MUSIC_TRACKS_BUCKET` | DEFAULT | Server-only | `src/lib/supabase/env.ts` | Falls back to `"music-tracks"` — private athlete MP3 uploads (Phase 6D) |

**Safe defaults for bucket vars:** `"rep-videos"`, `"rep-thumbnails"`, and `"music-tracks"` — `rep-*` names match `supabase/migrations/20260406120000_vanta_initial_schema.sql`; `music-tracks` is created by `supabase/migrations/20260504000000_music_tracks_storage_bucket.sql`.

**Ops note:** The `music-tracks` bucket appears in Supabase only **after** `20260504000000_music_tracks_storage_bucket.sql` is applied (`supabase db push` or CI). Until then, uploads fail with bucket-not-found-style errors (`npm run music-upload:smoke` catches this). **Phase 6D.3:** migration applied on the linked **Vanta** staging project; automated upload smoke **PASS** — see `docs/STAGING_SMOKE_RESULTS.md`.

---

### 1.2 App origin

| Variable | Tier | Runtime | Code locations | Missing impact |
|----------|------|---------|---------------|----------------|
| `NEXT_PUBLIC_APP_URL` | **REQUIRED-PROD · REQUIRED-CB** | Client + Server | `src/lib/server/launch-status.ts` · `src/lib/server/readiness.ts` · `src/app/api/billing/checkout/route.ts` · `src/app/api/invite/route.ts` · `src/app/(auth)/actions.ts` | Password-reset and invite redirect links default to `http://localhost:3000`; `/api/launch/status` → `configuredAppOrigin: null` → preflight FAIL (closed-beta) |

**Required value:** Exact deployed origin, e.g. `https://vanta.vercel.app`. Must match `LAUNCH_BASE_URL` origin (preflight checks equality → NO-GO on mismatch).

---

### 1.3 Demo / production mode

| Variable | Tier | Runtime | Code locations | Missing impact |
|----------|------|---------|---------------|----------------|
| `NEXT_PUBLIC_DEMO_MODE` | **REQUIRED-CB** | Client + Server | `src/config/feature-flags.ts` · `src/middleware.ts` · `src/lib/supabase/env.ts` · `src/lib/env.ts` · `src/lib/server/launch-status.ts` · `src/components/ui/demo-reset-button.tsx` | If **unset**: auth gates active (production-safe) but preflight WARN for closed-beta; if `"true"`: all auth bypassed — **hard NO-GO** for any deployment with real users |

**Required production value:** The string `"false"` — not merely unset.  
`/api/launch/status` exposes `deployment.demoModeSetting` as `"true"` / `"false"` / `"unset"`.  
Preflight checks `demoModeSetting === "false"` → NO-GO if not.

**In-code default:** `false` (via `envBool` in `feature-flags.ts`). The app behaves correctly when unset, but the preflight closed-beta gate requires the explicit string.

---

### 1.4 Stripe billing

All four variables work as a group. **All are optional for closed-beta §A.** Without them the checkout route returns a staged 503 — manual coach onboarding is the acceptable alternative for a founding cohort.

| Variable | Tier | Runtime | Code locations | Missing impact |
|----------|------|---------|---------------|----------------|
| `STRIPE_SECRET_KEY` | OPTIONAL-CB | Server-only | `src/modules/billing/plans.ts` · `src/lib/server/readiness.ts` · `src/app/api/billing/checkout/route.ts` · `src/app/api/webhooks/stripe/route.ts` | `POST /api/billing/checkout` → 503; `POST /api/webhooks/stripe` → 503 |
| `STRIPE_PRICE_FOUNDING_COACH_MONTHLY` | OPTIONAL-CB | Server-only | `src/modules/billing/plans.ts` · `src/lib/server/readiness.ts` · `src/app/api/billing/checkout/route.ts` | Checkout 503 even when secret key is set (`isStripeCheckoutSessionConfigured()` requires both) |
| `STRIPE_WEBHOOK_SECRET` | OPTIONAL-CB | Server-only | `src/modules/billing/plans.ts` · `src/lib/server/readiness.ts` · `src/app/api/webhooks/stripe/route.ts` | All Stripe webhook deliveries → 400 (signature check fails); `billing_customers` rows never written from webhook |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | OPTIONAL-CB | Client | `src/modules/billing/plans.ts` · `src/lib/server/readiness.ts` | `CheckoutButton` cannot initialise Stripe.js. Hosted Checkout redirect still works without it. |

**Readiness check IDs** (from `/api/internal/readiness`): `stripe_secret_key`, `stripe_price_id`, `stripe_webhook_secret`, `stripe_publishable_key`.  
These are **not** in `READINESS_CRITICAL_IDS` — their failure produces `WARN` in preflight, not `FAIL`.

---

### 1.5 Analytics

| Variable | Tier | Runtime | Code locations | Missing impact |
|----------|------|---------|---------------|----------------|
| `NEXT_PUBLIC_ANALYTICS_ENDPOINT` | OPTIONAL-CB | Client + Server | `src/lib/analytics.ts` · `src/lib/server/launch-status.ts` · `src/lib/server/readiness.ts` · `src/app/internal/dashboard/kpi-dashboard.tsx` | Client event queue never flushed to Supabase; events held in `localStorage` only. No error — silent no-op in `flush()`. |

**Required value when set:** `/api/events` (relative URL). Also requires `SUPABASE_SERVICE_ROLE_KEY` and the `analytics_events` migration to be applied, otherwise the endpoint itself returns 503.

**Enabling analytics — step-by-step:**

1. Apply the migration (creates `analytics_events` table + indexes + RLS):
   ```
   # local dev
   npx supabase db push

   # production / remote
   npx supabase db push --linked
   ```
2. Set `SUPABASE_SERVICE_ROLE_KEY` in your Vercel environment (server-only; already required for billing/webhooks).
3. Set `NEXT_PUBLIC_ANALYTICS_ENDPOINT=/api/events` in Vercel.

**Smoke-test after deploy:**
```bash
curl -s -X POST https://your-app.vercel.app/api/events \
  -H 'Content-Type: application/json' \
  -d '{"events":[{"name":"smoke_test","props":{},"ts":"'$(date -u +%FT%TZ)'"}]}'
# Expected: {"ok":true,"ingested":1}
# 503 → SUPABASE_SERVICE_ROLE_KEY missing
# 500 → table missing (migration not applied)
# 429 → rate limit (>120 POSTs/min from same IP)
```

Verify the event arrived in Supabase:
```sql
SELECT name, props, ts FROM analytics_events ORDER BY created_at DESC LIMIT 5;
```

**Readiness check ID:** `analytics_endpoint` — WARN level in preflight (not FAIL).  
**Critical check ID:** `analytics_table` — **FAIL** level. Presence of the table (from migration `20260407130000_analytics_events.sql`) is required for the automated closed-beta gate.

---

### 1.5b SoundCloud (Music Bank — Phase 6F)

| Variable | Tier | Runtime | Code locations | Missing impact |
|----------|------|---------|---------------|----------------|
| `SOUNDCLOUD_CLIENT_ID` | OPTIONAL-CB | Server-only | `src/lib/soundcloud/soundcloud-config.ts` · `src/lib/soundcloud/soundcloud-client.ts` | Music Bank shows **“SoundCloud import is not connected yet.”**; search/URL import actions return not-configured; **build is not blocked** |
| `SOUNDCLOUD_CLIENT_SECRET` | OPTIONAL-CB | Server-only | `src/lib/soundcloud/soundcloud-config.ts` · `src/lib/soundcloud/soundcloud-client.ts` | Same as above — **never** use `NEXT_PUBLIC_*`; never log |
| `SOUNDCLOUD_REDIRECT_URI` | OPTIONAL-CB | Server-only | `src/lib/soundcloud/soundcloud-config.ts` | Optional for MVP **client credentials** search/import; required when implementing SoundCloud **authorization code** OAuth (e.g. `https://vanta-beta.vercel.app/api/soundcloud/callback`) |
| `SOUNDCLOUD_API_BASE_URL` | DEFAULT | Server-only | `src/lib/soundcloud/soundcloud-config.ts` | Defaults to `https://api.soundcloud.com` |
| `SOUNDCLOUD_AUTH_BASE_URL` | DEFAULT | Server-only | `src/lib/soundcloud/soundcloud-config.ts` | Defaults to `https://secure.soundcloud.com` (OAuth token) |

**Product note:** Imports store **metadata + permalink + optional official embed URL** only; **`preview_url` / stream URLs are not persisted** for SoundCloud. Manual BPM drives Metronome / Just Lift. **Do not** label SoundCloud catalog as copyright-free. **Stripe** remains unrelated.

**Smoke helper:** `npm run soundcloud:smoke` (`scripts/soundcloud-smoke.mjs`) — optional token + search check against merged `.env*` / process env; **never prints secrets or tokens**; exits **0** with **SKIP** when **`SOUNDCLOUD_*`** absent (**safe default**); use **`--require`** when CI expects secrets present.

---

### 1.5c Spotify (Music Bank — Phase 6F.3, active priority)

| Variable | Tier | Runtime | Code locations | Missing impact |
|----------|------|---------|---------------|----------------|
| `SPOTIFY_CLIENT_ID` | OPTIONAL-CB | Server-only | `src/lib/spotify/spotify-config.ts` · `src/lib/spotify/spotify-client.ts` | Music Bank shows **“Spotify import is not connected yet.”**; search/import return not-configured; **build is not blocked** |
| `SPOTIFY_CLIENT_SECRET` | OPTIONAL-CB | Server-only | `src/lib/spotify/spotify-config.ts` · `src/lib/spotify/spotify-client.ts` | Same as above — **never** use `NEXT_PUBLIC_*`; never log |
| `SPOTIFY_REDIRECT_URI` | OPTIONAL-CB | Server-only | `src/lib/spotify/spotify-config.ts` | Reserved for future **authorization code** OAuth (e.g. `https://vanta-beta.vercel.app/api/spotify/callback` — route not implemented in Client Credentials MVP) |
| `SPOTIFY_API_BASE_URL` | DEFAULT | Server-only | `src/lib/spotify/spotify-config.ts` | Defaults to `https://api.spotify.com` |
| `SPOTIFY_TOKEN_URL` | DEFAULT | Server-only | `src/lib/spotify/spotify-config.ts` | Defaults to `https://accounts.spotify.com/api/token` |
| `SPOTIFY_MARKET` | OPTIONAL | Server-only | `src/lib/spotify/spotify-config.ts` | When set, must be a **valid ISO 3166-1 alpha-2** territory code (e.g. `US`, `GB`). Invalid values (including **`UK`** — use **`GB`**) or **`from_token`** (requires a **user** access token for market inference; **not** valid with **client-credentials** alone) are **ignored** so search omits `market` instead of sending a parameter that yields **HTTP 400**. |

**Search request shape:** Spotify **`GET /v1/search`** documents **`limit`** in range **`0`–`10`** per returned item type. The server caps catalog search at **`10`** in **`src/lib/spotify/spotify-client.ts`** (`SPOTIFY_SEARCH_LIMIT`). Sending a higher limit yields **HTTP 400** with **`Invalid limit`** (independent of **`SPOTIFY_MARKET`** normalization).

**Product note:** Imports store **metadata + open.spotify.com external URL + optional official embed URL** only; **`preview_url` / Spotify streaming URLs are not persisted**. Manual BPM drives Metronome / Just Lift. **Do not** claim Spotify catalog as copyright-free. **Do not** stream Spotify inside Vanta or sync rep timing to Spotify audio in MVP. **Stripe** remains unrelated.

**Smoke helper:** `npm run spotify:smoke` (`scripts/spotify-smoke.mjs`) — same safety rules as SoundCloud smoke; for CI gates use **`npm run spotify:smoke:ci`** (runs with `--require`). If `npm run spotify:smoke -- --require` does not seem to apply `--require` (observed on some Windows/npm setups), use **`spotify:smoke:ci`** or run **`node scripts/spotify-smoke.mjs --require`** directly.

**Ops probe (staging):** **`GET /api/internal/spotify-probe`** — same **`INTERNAL_READINESS_SECRET`** Bearer gate as **`GET /api/internal/readiness`**; returns **configured** / **tokenStatus** / **searchStatus** / HTTP status fields / **normalizedResultCount** only (**no** tokens, secrets, or raw Spotify payloads). **Triage:** when Music Bank shows Spotify **connected** but UI search returns **temporarily unavailable**, use this probe (or **`vanta.spotify`** function logs) to see whether **client-credentials token** or **`/v1/search`** failed — before rotating **`SPOTIFY_*`** on a guess.

**Local secrets note:** `vercel env pull` can materialize **encrypted** project variables as empty quoted strings (`KEY=""`) for Spotify credentials; **`spotify-smoke` then behaves as “env missing.”** Use a secure local `.env.local` / CI secret store with real values when exercising the smoke, without printing them.

---

### 1.6 Internal readiness API

| Variable | Tier | Runtime | Code locations | Missing impact |
|----------|------|---------|---------------|----------------|
| `INTERNAL_READINESS_SECRET` | OPTIONAL-CB | Server-only | `src/lib/server/readiness.ts` · `scripts/launch-preflight.mjs` | When **unset**: `GET /api/internal/readiness` is open to any caller (dev-safe; **treat as launch-blocking on any host reachable from the public internet**). When set but preflight shell value doesn't match: preflight FAIL on `/api/internal/readiness → 401`. |

**Security note:** Must not use a `NEXT_PUBLIC_` prefix. The value is never returned in any response; only a boolean presence check is exposed.

---

### 1.7 Feature flags

All have safe in-code defaults in `src/config/feature-flags.ts`. Set only to override.

| Variable | Default | Runtime | Missing impact |
|----------|---------|---------|----------------|
| `NEXT_PUBLIC_BILLING_ENABLED` | `false` | Client + Server | Gates paid-plan UI features. `false` means all features accessible. |
| `NEXT_PUBLIC_MANUAL_REVIEW_FALLBACK` | `true` | Client + Server | `true` = low-confidence reps routed to coach review queue (production-safe). |
| `NEXT_PUBLIC_ENABLE_GAME_MODE` | `false` | Client + Server | Enables the game-modes beta surface (`/app/game-modes`, related nav/routes). Keep `false` outside beta rollout. |
| `NEXT_PUBLIC_CLIENT_POSE` | `true` (when unset / empty) | Client + Server | `false` skips browser MediaPipe pose sampling before `analyzeRepAction`; scoring falls back to paths without frame data. |
| `NEXT_PUBLIC_MEDIAPIPE_WASM_BASE` | `/mediapipe/wasm` (same-origin default) | Client | Override only for experiments. Production uses self-hosted assets from `scripts/sync-mediapipe-assets.mjs`. |
| `NEXT_PUBLIC_MEDIAPIPE_MODEL_URL` | `/mediapipe/models/pose_landmarker_lite.task` | Client | Optional override for the Pose Landmarker model URL. |
| `ENABLE_DEBUG_LOGGING` | `false` | Server-only | No debug logs emitted. |
| `SKIP_ANALYSIS_CACHE` | `false` | Server-only | Analysis cache enabled (normal operation). |

---

### 1.8 Build / tooling

| Variable | Tier | Runtime | Notes |
|----------|------|---------|-------|
| `NEXT_TELEMETRY_DISABLED` | DEFAULT | Build + Runtime | Consumed by Next.js, not by `src/` code. Set to `1` to prevent network calls that can hang restricted-network builds. |
| `NODE_ENV` | — | All | Set automatically by Node.js / Next.js. Read in `src/` for dev-only logging. Never set manually in Vercel. |

---

### 1.9 Operator shell — preflight only (never set in Vercel)

| Variable | Tier | Code location | Missing impact |
|----------|------|--------------|----------------|
| `LAUNCH_BASE_URL` | TOOLING · **REQUIRED-CB** | `scripts/launch-preflight.mjs` | `preflight:closed-beta` exits 1 immediately at `runEnvSanity()` — `RESULT: NO-GO` before any HTTP probe runs |
| `LAUNCH_VERIFY_ROLE_COACH_ID` | TOOLING | `scripts/verify-launch-roles.mjs` | Role check skipped (exit 0 with SKIP message) |
| `LAUNCH_VERIFY_ROLE_ATHLETE_ID` | TOOLING | `scripts/verify-launch-roles.mjs` | Role check skipped |
| `LAUNCH_VERIFY_ROLE_ADMIN_ID` | TOOLING | `scripts/verify-launch-roles.mjs` | Role check skipped |

**Note:** `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` must also be present in the operator shell (same values as Vercel) to enable `verify-storage.mjs` and the Supabase-host alignment check in preflight.

---

### 1.10 Demo seed script only

| Variable | Tier | Code location | Missing impact |
|----------|------|--------------|----------------|
| `DEMO_SEED_PASSWORD` | TOOLING | `scripts/seed-demo.mjs` | Falls back to `"VantaDemo123!"` |

---

## 2. Every `preflight:closed-beta` NO-GO condition

The table below maps every `fail()` call in `scripts/launch-preflight.mjs` to its trigger and the fix.

### Group A — Env sanity (runs first; blocks all subsequent checks)

| # | Condition | Trigger variable / state | Fix |
|---|-----------|------------------------|-----|
| A-1 | `LAUNCH_BASE_URL` absent with `--closed-beta` | `LAUNCH_BASE_URL` unset in shell | Set in operator shell before running preflight |
| A-2 | `LAUNCH_BASE_URL` not `http(s)` | Invalid protocol | Use `https://` URL |
| A-3 | `LAUNCH_BASE_URL` unparseable as URL | Malformed string | Correct the URL |
| A-4 | `NEXT_PUBLIC_SUPABASE_URL` in shell is invalid URL | Shell value malformed | Fix the URL value in shell |

### Group B — Storage verification

| # | Condition | Trigger | Fix |
|---|-----------|---------|-----|
| B-1 | `verify-storage.mjs` exits non-zero | `NEXT_PUBLIC_SUPABASE_URL` or `SUPABASE_SERVICE_ROLE_KEY` absent from shell → script skipped; then HTTP probes run → `httpProbesRan && !storageVerified` FAIL | Set both in shell |
| B-2 | `verify-storage.mjs` exits non-zero | Buckets `rep-videos` / `rep-thumbnails` missing | Apply `20260406120000_vanta_initial_schema.sql` |
| B-3 | `verify-storage.mjs` exits non-zero | Probe upload/delete fails | Check storage RLS and bucket config |

### Group C — Auth role verification (when `LAUNCH_VERIFY_ROLE_*` vars set)

| # | Condition | Trigger | Fix |
|---|-----------|---------|-----|
| C-1 | `verify-launch-roles.mjs` exits non-zero | Any configured user UUID has the wrong trusted `app_metadata.role` or does not exist | Review that account individually. Stamp `app_metadata.role` only through the Auth Admin API after invitation or operator approval. Do not edit raw user metadata |

### Group D — HTTP probe: `/api/health`

| # | Condition | Trigger | Fix |
|---|-----------|---------|-----|
| D-1 | Non-200 or `status !== "ok"` | App not deployed / unreachable | Deploy app; check `LAUNCH_BASE_URL` is the live URL |

### Group E — HTTP probe: `/api/launch/status`

| # | Condition | Trigger variable | Fix |
|---|-----------|-----------------|-----|
| E-1 | Non-200 or missing `deployment` / `billing` / `analytics` keys | Stale deployment missing these fields | Redeploy from current `main` |
| E-2 | `deployment.demoMode === true` | `NEXT_PUBLIC_DEMO_MODE=true` on Vercel | Set `NEXT_PUBLIC_DEMO_MODE=false` in Vercel → redeploy |
| E-3 | `deployment.demoModeSetting` missing (not a string) | Stale deployment | Redeploy from current `main` |
| E-4 | `deployment.demoModeSetting !== "false"` | `NEXT_PUBLIC_DEMO_MODE` unset or `"true"` on Vercel | Set `NEXT_PUBLIC_DEMO_MODE=false` explicitly → redeploy |
| E-5 | `deployment.supabaseAnonKeyConfigured` missing | Stale deployment | Redeploy from current `main` |
| E-6 | `deployment.supabaseAnonKeyConfigured === false` | `NEXT_PUBLIC_SUPABASE_ANON_KEY` absent on Vercel | Set it in Vercel → redeploy |
| E-7 | `deployment.supabaseProjectHost` is null | `NEXT_PUBLIC_SUPABASE_URL` absent/invalid on Vercel | Set it in Vercel → redeploy |
| E-8 | `deployment.configuredAppOrigin` is null | `NEXT_PUBLIC_APP_URL` absent/invalid on Vercel | Set it in Vercel → redeploy |
| E-9 | Shell Supabase host ≠ deployment Supabase host | Shell and Vercel point at different Supabase projects | Ensure operator shell `NEXT_PUBLIC_SUPABASE_URL` matches Vercel |
| E-10 | Shell missing `NEXT_PUBLIC_SUPABASE_URL` (closed-beta) | Not set in operator shell | Set in shell (same value as Vercel) |
| E-11 | `LAUNCH_BASE_URL` origin ≠ `NEXT_PUBLIC_APP_URL` origin | Mismatch between shell probe URL and deployed app URL config | Make both values point to the same origin |

### Group F — HTTP probe: `/api/internal/readiness`

| # | Condition | Trigger | Fix |
|---|-----------|---------|-----|
| F-1 | Returns 401 and `INTERNAL_READINESS_SECRET` is set in shell | Shell secret doesn't match Vercel secret | Use matching value in shell |
| F-2 | Non-2xx (other than 401) | App error | Check Vercel function logs |
| F-3 | Missing `checks[]` array | Stale deployment | Redeploy from current `main` |
| F-4 | `supabase_public_env` check → `fail` | `NEXT_PUBLIC_SUPABASE_URL` or `NEXT_PUBLIC_SUPABASE_ANON_KEY` absent on Vercel | Set both → redeploy |
| F-5 | `supabase_service_role` check → `fail` | `SUPABASE_SERVICE_ROLE_KEY` absent on Vercel | Set it → redeploy |
| F-6 | `analytics_table` check → `fail` | `analytics_events` table missing (migration not applied) or service role missing | Apply `20260407130000_analytics_events.sql`; ensure service role is set |

### Group G — Roll-up

| # | Condition | Fix |
|---|-----------|-----|
| G-1 | HTTP probes ran but `storageVerified = false` | `verify-storage.mjs` must succeed in the same preflight run: set both Supabase shell vars and fix any bucket/probe failures |

---

## 3. Vercel deployment checklist (env vars)

Set all of the following under **Production** in Vercel → Settings → Environment Variables, then **trigger a new production deploy** before running preflight.

```
# === REQUIRED for any production deployment ===
NEXT_PUBLIC_SUPABASE_URL          https://<ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY     <anon-key>
SUPABASE_SERVICE_ROLE_KEY         <service-role-key>         # server-only
NEXT_PUBLIC_APP_URL               https://<your-domain>
NEXT_PUBLIC_DEMO_MODE             false                      # the string, not unset

# === RECOMMENDED before any external access ===
INTERNAL_READINESS_SECRET         <openssl rand -hex 32>     # server-only
NEXT_TELEMETRY_DISABLED           1

# === OPTIONAL for closed beta §A (fast-follow week 1) ===
STRIPE_SECRET_KEY                 sk_live_…                  # server-only
STRIPE_PRICE_FOUNDING_COACH_MONTHLY  price_…                # server-only
STRIPE_WEBHOOK_SECRET             whsec_…                    # server-only
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY   pk_live_…
NEXT_PUBLIC_ANALYTICS_ENDPOINT    /api/events
```

---

## 4. Operator shell checklist (preflight run)

```powershell
# Required for preflight:closed-beta
$env:LAUNCH_BASE_URL             = "https://<your-domain>"
$env:NEXT_PUBLIC_SUPABASE_URL    = "https://<ref>.supabase.co"  # must match Vercel
$env:SUPABASE_SERVICE_ROLE_KEY   = "<service-role-key>"         # must match Vercel

# Optional: lock the readiness JSON endpoint during preflight
$env:INTERNAL_READINESS_SECRET   = "<same-value-as-vercel>"

# Optional: verify trusted app_metadata.role for reviewed accounts
$env:LAUNCH_VERIFY_ROLE_COACH_ID   = "<supabase-user-uuid>"
$env:LAUNCH_VERIFY_ROLE_ATHLETE_ID = "<supabase-user-uuid>"
$env:LAUNCH_VERIFY_ROLE_ADMIN_ID   = "<supabase-user-uuid>"

npm run preflight:ship
# Expected: RESULT: GO  (exit 0, 0 FAIL)
```

---

## 5. Local development

For local dev, copy `.env.example` to `.env.local` and fill in:

```
NEXT_PUBLIC_SUPABASE_URL=https://<dev-ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<dev-anon-key>
SUPABASE_SERVICE_ROLE_KEY=<dev-service-role-key>
NEXT_PUBLIC_APP_URL=http://localhost:3000
NEXT_PUBLIC_DEMO_MODE=false
NEXT_TELEMETRY_DISABLED=1
```

To run the demo showcase without Supabase credentials:

```
NEXT_PUBLIC_DEMO_MODE=true
```

(All other vars may be omitted — `getRequiredEnv()` in `src/lib/supabase/env.ts` returns `""` in demo mode instead of throwing.)

---

## 6. Variable-to-source index

| Variable | Primary source file |
|----------|-------------------|
| `NEXT_PUBLIC_SUPABASE_URL` | `src/lib/supabase/env.ts` |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `src/lib/supabase/env.ts` |
| `SUPABASE_SERVICE_ROLE_KEY` | `src/lib/supabase/env.ts` |
| `SUPABASE_REP_VIDEOS_BUCKET` | `src/lib/supabase/env.ts` |
| `SUPABASE_REP_THUMBNAILS_BUCKET` | `src/lib/supabase/env.ts` |
| `SUPABASE_MUSIC_TRACKS_BUCKET` | `src/lib/supabase/env.ts` |
| `NEXT_PUBLIC_APP_URL` | `src/lib/server/launch-status.ts` |
| `NEXT_PUBLIC_DEMO_MODE` | `src/config/feature-flags.ts` |
| `NEXT_PUBLIC_BILLING_ENABLED` | `src/config/feature-flags.ts` |
| `NEXT_PUBLIC_MANUAL_REVIEW_FALLBACK` | `src/config/feature-flags.ts` |
| `NEXT_PUBLIC_CLIENT_POSE` | `src/config/feature-flags.ts` |
| `NEXT_PUBLIC_MEDIAPIPE_WASM_BASE` | `src/lib/capture/extract-client-pose-frames.ts` |
| `ENABLE_DEBUG_LOGGING` | `src/config/feature-flags.ts` |
| `SKIP_ANALYSIS_CACHE` | `src/config/feature-flags.ts` |
| `STRIPE_SECRET_KEY` | `src/modules/billing/plans.ts` |
| `STRIPE_PRICE_FOUNDING_COACH_MONTHLY` | `src/modules/billing/plans.ts` |
| `STRIPE_WEBHOOK_SECRET` | `src/modules/billing/plans.ts` |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | `src/modules/billing/plans.ts` |
| `NEXT_PUBLIC_ANALYTICS_ENDPOINT` | `src/lib/analytics.ts` |
| `INTERNAL_READINESS_SECRET` | `src/lib/server/readiness.ts` |
| `LAUNCH_BASE_URL` | `scripts/launch-preflight.mjs` |
| `LAUNCH_VERIFY_ROLE_COACH_ID` | `scripts/verify-launch-roles.mjs` |
| `LAUNCH_VERIFY_ROLE_ATHLETE_ID` | `scripts/verify-launch-roles.mjs` |
| `LAUNCH_VERIFY_ROLE_ADMIN_ID` | `scripts/verify-launch-roles.mjs` |
| `DEMO_SEED_PASSWORD` | `scripts/seed-demo.mjs` |
| `NODE_ENV` | Set by runtime; read in `src/app/error.tsx`, `src/lib/analytics.ts` |
| `NEXT_TELEMETRY_DISABLED` | Consumed by Next.js binary; not read in `src/` |

---

## 7. Sample preflight output

### 7.1 GO — all checks pass

```
Vanta — launch preflight (closed-beta gate)
CWD:  /path/to/vanta
Time: 2026-04-11T14:22:07.341Z
Mode: --repo --closed-beta

── Env sanity [A] ────────────────────────────────────────────────────────────
  PASS  LAUNCH_BASE_URL → https://vanta.vercel.app
  PASS  NEXT_PUBLIC_SUPABASE_URL valid in shell (abcd1234.supabase.co)

── Shell prerequisites [B] ───────────────────────────────────────────────────
  PASS  NEXT_PUBLIC_SUPABASE_URL set in shell
  PASS  SUPABASE_SERVICE_ROLE_KEY set in shell

── Repo — SHIP_CHECKLIST §1 [C] ──────────────────────────────────────────────
  PASS  type-check exited 0
  PASS  test exited 0
  PASS  lint exited 0
  PASS  build exited 0

── Storage — SHIP_CHECKLIST §4.1 [D] ─────────────────────────────────────────
  ✅  Bucket "rep-videos" exists
  ✅  Bucket "rep-videos" is private
  ✅  Bucket "rep-videos" file_size_limit = 157286400
  ✅  Bucket "rep-thumbnails" exists
  ✅  Bucket "rep-thumbnails" is private
  ✅  Bucket "rep-thumbnails" file_size_limit = 10485760
  ⚠️   RLS policy names — manual verification required
       ↳ The optional verify_storage_policies RPC is not installed in this project.
       ↳ Policies applied via the migration SQL are assumed present.
       ↳ Verify manually: SELECT policyname FROM pg_policies WHERE tablename='objects'...
  ✅  Probe upload to "rep-videos" succeeded
  ✅  createSignedUrl returned a valid URL
  ✅  Probe object deleted cleanly
  ✓  Storage checks passed (buckets, policies where applicable, service-role probe).
  PASS  verify-storage.mjs exited 0

── Auth roles — optional [E] ─────────────────────────────────────────────────
  PASS  LAUNCH_VERIFY_ROLE_COACH_ID → role="coach" confirmed (user: coach@example.com)
  PASS  LAUNCH_VERIFY_ROLE_ATHLETE_ID → role="athlete" confirmed (user: athlete@example.com)
  PASS  verify-launch-roles.mjs exited 0

── Deployed app — HTTP probes [F] ────────────────────────────────────────────
  PASS  GET /api/health → 200 ok
  PASS  GET /api/launch/status → 200, payload ok
  PASS  deployment.demoMode=false
  PASS  deployment.demoModeSetting="false" (explicit, not unset)
  PASS  deployment.supabaseAnonKeyConfigured=true
  PASS  deployment Supabase host: abcd1234.supabase.co
  PASS  deployment.configuredAppOrigin: https://vanta.vercel.app
  PASS  Shell Supabase host matches deployment (abcd1234.supabase.co)
  PASS  LAUNCH_BASE_URL matches NEXT_PUBLIC_APP_URL (https://vanta.vercel.app)
  PASS  GET /api/internal/readiness → 200
  PASS  readiness "supabase_public_env": ok
  PASS  readiness "supabase_service_role": ok
  PASS  readiness "analytics_table": ok
  WARN  readiness "stripe_secret_key" (optional for §A): Missing — POST /api/billing/checkout returns 503.
  WARN  readiness "analytics_endpoint" (optional for §A): Not set — events queued in localStorage only.
  PASS  readiness overall=degraded

────────────────────────────────────────────────────────────────────────────
Roll-up: 24 PASS  3 WARN  0 FAIL

RESULT: GO  (0 critical failures, 3 warnings)
        SHIP_CHECKLIST §A automated gate passed.

  ╔══════════════════════════════════════════════════════════════╗
  ║  STOP — automated checks are not a cohort invite alone.      ║
  ║  Manual steps still required (SHIP_CHECKLIST §A):            ║
  ║  • Real athlete upload on the live origin — §4.2 / 10.1      ║
  ║  • Incognito auth-gate tests: /app, /coach — §5.1–5.2        ║
  ║  • Coach dashboard + review queue on live data — §6.1–6.3    ║
  ║  • Legal pages reviewed before external invites — §10.4      ║
  ║  See docs/closed-beta-launch-runbook.md Phase 5.             ║
  ╚══════════════════════════════════════════════════════════════╝
```

### 7.2 NO-GO — missing shell vars and deployment misconfiguration

```
Vanta — launch preflight (closed-beta gate)
CWD:  /path/to/vanta
Time: 2026-04-11T14:05:12.881Z
Mode: --closed-beta

── Env sanity [A] ────────────────────────────────────────────────────────────
  FAIL  LAUNCH_BASE_URL is not set
         ↳ Set it in your operator shell before running preflight:
         ↳   export LAUNCH_BASE_URL=https://your-app.vercel.app
         ↳ This is the URL preflight uses to probe /api/health, /api/launch/status,
         ↳ and /api/internal/readiness on the deployed app.

── Shell prerequisites [B] ───────────────────────────────────────────────────
  FAIL  NEXT_PUBLIC_SUPABASE_URL is not set in this shell
         ↳ export NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co
         ↳ Must match the value set in Vercel.
         ↳ Why: preflight confirms the shell and deployment target the same Supabase
         ↳ project, and verify-storage.mjs needs it to connect to the right database.
         ↳ Find it: Supabase dashboard → Project Settings → API → Project URL
  FAIL  SUPABASE_SERVICE_ROLE_KEY is not set in this shell
         ↳ export SUPABASE_SERVICE_ROLE_KEY=<service-role-key>
         ↳ Must match the value set in Vercel (server-only — never commit or expose).
         ↳ Why: verify-storage.mjs uses it to confirm bucket config and run a probe upload.
         ↳ Find it: Supabase dashboard → Project Settings → API → service_role

── Repo — SHIP_CHECKLIST §1 [C] ──────────────────────────────────────────────
  SKIP  --repo not set. Pass it to run SHIP_CHECKLIST §1 (type-check, test, lint, build).

── Storage — SHIP_CHECKLIST §4.1 [D] ─────────────────────────────────────────
  SKIP  Skipped — NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY missing in shell.
        See Shell prerequisites [B] above.

── Auth roles — optional [E] ─────────────────────────────────────────────────
  SKIP  No LAUNCH_VERIFY_ROLE_* IDs configured — role checks skipped.

── Deployed app — HTTP probes [F] ────────────────────────────────────────────
  SKIP  Skipped — LAUNCH_BASE_URL failed env sanity. Fix [A] and rerun.

── Blockers (3 failures) ─────────────────────────────────────────────────────

  [1]  LAUNCH_BASE_URL is not set
         ↳ Set it in your operator shell before running preflight:
         ↳   export LAUNCH_BASE_URL=https://your-app.vercel.app
         ↳ This is the URL preflight uses to probe /api/health, /api/launch/status,
         ↳ and /api/internal/readiness on the deployed app.

  [2]  NEXT_PUBLIC_SUPABASE_URL is not set in this shell
         ↳ export NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co
         ↳ Must match the value set in Vercel.
         ↳ Find it: Supabase dashboard → Project Settings → API → Project URL

  [3]  SUPABASE_SERVICE_ROLE_KEY is not set in this shell
         ↳ export SUPABASE_SERVICE_ROLE_KEY=<service-role-key>
         ↳ Find it: Supabase dashboard → Project Settings → API → service_role

────────────────────────────────────────────────────────────────────────────
Roll-up: 0 PASS  0 WARN  3 FAIL

RESULT: NO-GO  (3 critical failures, 0 warnings)
        Fix the 3 blockers listed above, then rerun:
          npm run preflight:closed-beta
```

### 7.3 NO-GO — deployment misconfigured (vars missing from Vercel)

```
── Deployed app — HTTP probes [F] ────────────────────────────────────────────
  PASS  GET /api/health → 200 ok
  PASS  GET /api/launch/status → 200, payload ok
  FAIL  deployment.demoMode=true — auth bypass is active on this deployment
         ↳ Set NEXT_PUBLIC_DEMO_MODE=false in Vercel → trigger a new production deploy.
         ↳ Never invite real users to a deployment with demoMode=true.
  FAIL  deployment.demoModeSetting="true" — must be the explicit string "false"
         ↳ Set NEXT_PUBLIC_DEMO_MODE=false (the explicit string) in Vercel → redeploy.
         ↳ Why: preflight distinguishes "false" (explicitly set) from "unset".
  FAIL  deployment.supabaseAnonKeyConfigured=false — anon key not set on this deployment
         ↳ Set NEXT_PUBLIC_SUPABASE_ANON_KEY in Vercel → redeploy.
         ↳ Find it: Supabase dashboard → Project Settings → API → anon / public
  FAIL  deployment.configuredAppOrigin is null — NEXT_PUBLIC_APP_URL not set on deployment
         ↳ Set NEXT_PUBLIC_APP_URL=https://your-app.vercel.app in Vercel → redeploy.
  PASS  GET /api/internal/readiness → 200
  FAIL  readiness "supabase_service_role" failed: Missing — server-side writes will fail.
         ↳ Set SUPABASE_SERVICE_ROLE_KEY in Vercel (server-only — never use NEXT_PUBLIC_ prefix) → redeploy.
         ↳ Find it: Supabase dashboard → Project Settings → API → service_role secret.
  FAIL  readiness "analytics_table" failed: Skipped — Supabase env vars are missing.
         ↳ Apply migration: supabase/migrations/20260407130000_analytics_events.sql
         ↳ Also confirm SUPABASE_SERVICE_ROLE_KEY is set in Vercel → redeploy.

── Blockers (6 failures) ─────────────────────────────────────────────────────

  [1]  deployment.demoMode=true — auth bypass is active on this deployment
         ↳ Set NEXT_PUBLIC_DEMO_MODE=false in Vercel → trigger a new production deploy.
  [2]  deployment.demoModeSetting="true" — must be the explicit string "false"
         ↳ Set NEXT_PUBLIC_DEMO_MODE=false (the explicit string) in Vercel → redeploy.
  [3]  deployment.supabaseAnonKeyConfigured=false — anon key not set
         ↳ Set NEXT_PUBLIC_SUPABASE_ANON_KEY in Vercel → redeploy.
  [4]  deployment.configuredAppOrigin is null — NEXT_PUBLIC_APP_URL not set
         ↳ Set NEXT_PUBLIC_APP_URL=https://your-app.vercel.app in Vercel → redeploy.
  [5]  readiness "supabase_service_role" failed
         ↳ Set SUPABASE_SERVICE_ROLE_KEY in Vercel → redeploy.
  [6]  readiness "analytics_table" failed
         ↳ Apply migration 20260407130000_analytics_events.sql → confirm service role → redeploy.

────────────────────────────────────────────────────────────────────────────
Roll-up: 4 PASS  0 WARN  6 FAIL

RESULT: NO-GO  (6 critical failures, 0 warnings)
        Fix the 6 blockers listed above, then rerun:
          npm run preflight:closed-beta
```

---

## 8. Quick fix command reference

Run these in order when starting from zero (all vars missing):

```bash
# ── Operator shell (run before npm run preflight:closed-beta) ──────────────

# Required shell vars
export LAUNCH_BASE_URL=https://your-app.vercel.app
export NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co
export SUPABASE_SERVICE_ROLE_KEY=<service-role-key>

# Optional: locks /api/internal/readiness during preflight
export INTERNAL_READINESS_SECRET=<same-token-as-vercel>

# Optional: verify trusted app_metadata.role for reviewed accounts
export LAUNCH_VERIFY_ROLE_COACH_ID=<uuid>
export LAUNCH_VERIFY_ROLE_ATHLETE_ID=<uuid>

# ── Vercel dashboard vars (Settings → Environment Variables → Production) ──

# NEXT_PUBLIC_SUPABASE_URL          https://<ref>.supabase.co
# NEXT_PUBLIC_SUPABASE_ANON_KEY     <anon-key>
# SUPABASE_SERVICE_ROLE_KEY         <service-role-key>        ← server-only
# NEXT_PUBLIC_APP_URL               https://your-app.vercel.app
# NEXT_PUBLIC_DEMO_MODE             false                     ← the string, not unset
# INTERNAL_READINESS_SECRET         <random-token>            ← server-only
# NEXT_TELEMETRY_DISABLED           1

# ── After setting Vercel vars, trigger a new production deploy, then: ──────

npm run preflight:ship   # --closed-beta --repo combined
# Expected: RESULT: GO  (0 critical failures, N warnings)
```
