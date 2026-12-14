# Vanta — Closed Beta Deployment Checklist

> **Automated gate:** `npm run preflight:closed-beta` (requires `LAUNCH_BASE_URL` in your shell).  
> **Full ship gate:** `npm run preflight:ship` (preflight + type-check + tests + lint + build).  
> **Do not invite external users until every** 🔴 **item is checked.**

---

## Legend

| Badge | Meaning |
|-------|---------|
| 🔴 **launch-blocking** | App broken or unsafe for real users without this. Preflight returns `NO-GO` on most of these. |
| 🟡 **recommended** | Not strictly required for §A, but you will regret skipping it in week 1. |
| 🟢 **fast-follow** | Fine to skip on day 0; resolve within the first sprint. |

---

## §1 — Required Environment Variables

Set all of the following under **Production** in your host (Vercel → Settings → Environment Variables), then **trigger a new production deploy** before running preflight.

### Supabase

| Variable | Example value | Badge |
|----------|--------------|-------|
| `NEXT_PUBLIC_SUPABASE_URL` | `https://abcd1234.supabase.co` | 🔴 launch-blocking |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `eyJhbGciOiJIUzI1NiIs…` | 🔴 launch-blocking |
| `SUPABASE_SERVICE_ROLE_KEY` | `eyJhbGciOiJIUzI1NiIs…` | 🔴 launch-blocking |

> **SUPABASE_SERVICE_ROLE_KEY** is **server-only** — never add a `NEXT_PUBLIC_` prefix. Drives `/api/events`, webhook writes, invites, and `verify-storage.mjs`.

Find these in: Supabase Dashboard → Project Settings → API.

### App origin

| Variable | Example value | Badge |
|----------|--------------|-------|
| `NEXT_PUBLIC_APP_URL` | `https://vanta.vercel.app` | 🔴 launch-blocking |

> Must be the **exact deployed origin** (scheme + host, no trailing slash). Used in password-reset and invite email links. Must match `LAUNCH_BASE_URL` during preflight — mismatch → `NO-GO`.

```
NEXT_PUBLIC_APP_URL=https://vanta.vercel.app
```

### Demo / production mode

| Variable | Required value | Badge |
|----------|--------------|-------|
| `NEXT_PUBLIC_DEMO_MODE` | `false` | 🔴 launch-blocking |

> Must be the **explicit string `"false"`** — not merely unset. `"true"` disables all auth gates for every visitor. Preflight checks `demoModeSetting === "false"` and returns `NO-GO` on any other value.

```
NEXT_PUBLIC_DEMO_MODE="false"
```

### Readiness endpoint security

| Variable | Example value | Badge |
|----------|--------------|-------|
| `INTERNAL_READINESS_SECRET` | `openssl rand -hex 32` | 🟡 recommended |

> `GET /api/internal/readiness` and `GET /api/internal/spotify-probe` require `Authorization: Bearer <value>`. When the secret is unset, empty, or whitespace, both routes return 401 and do not run diagnostics. **Must never use a `NEXT_PUBLIC_` prefix.**

### Build

| Variable | Value | Badge |
|----------|-------|-------|
| `NEXT_TELEMETRY_DISABLED` | `1` | 🟡 recommended |

> Prevents Next.js from making a telemetry network call that can hang builds on restricted networks or in CI.

### Stripe billing

| Variable | Example value | Badge |
|----------|--------------|-------|
| `STRIPE_SECRET_KEY` | `sk_live_…` | 🟢 fast-follow |
| `STRIPE_PRICE_FOUNDING_COACH_MONTHLY` | `price_…` | 🟢 fast-follow |
| `STRIPE_WEBHOOK_SECRET` | `whsec_…` | 🟢 fast-follow |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | `pk_live_…` | 🟢 fast-follow |

> All four are required together. Without them `POST /api/billing/checkout` returns `503` (graceful staged response). Manual coach onboarding is the acceptable substitute for §A.

### Analytics endpoint

| Variable | Value | Badge |
|----------|-------|-------|
| `NEXT_PUBLIC_ANALYTICS_ENDPOINT` | `/api/events` | 🟢 fast-follow |

> Without this, client events are held in `localStorage` only — no data loss for short sessions, but no DB persistence. Also requires `SUPABASE_SERVICE_ROLE_KEY` and the `analytics_events` migration to be applied.

```
NEXT_PUBLIC_ANALYTICS_ENDPOINT="/api/events"
```

---

## §2 — Host Setup

- [ ] 🔴 All §1 launch-blocking variables set under **Production** (not Preview-only) in Vercel.
- [ ] 🔴 **Redeploy triggered after setting any `NEXT_PUBLIC_*` variable.** The running bundle must reflect the dashboard values — stale deploys cause confusing preflight failures.
- [ ] 🟡 Custom domain (if used) points to the Vercel project and TLS certificate is active.
- [ ] 🟡 `NEXT_TELEMETRY_DISABLED=1` set so builds don't stall on restricted networks.
- [ ] 🟢 Vercel Spend Cap configured (prevents runaway billing).
- [ ] 🟢 Vercel project linked to the correct Git branch (`main`).

---

## §3 — App URL Verification

These steps confirm that the deployed bundle reports the correct origin and that `LAUNCH_BASE_URL` (your preflight shell) matches.

- [ ] 🔴 `curl -sS https://YOUR_ORIGIN/api/health` returns `{"status":"ok"}`.
- [ ] 🔴 `curl -sS https://YOUR_ORIGIN/api/launch/status` returns a JSON object with keys `deployment`, `billing`, `analytics`.
  - `deployment.demoMode` must be `false`.
  - `deployment.demoModeSetting` must be the string `"false"` (not `"unset"` or `"true"`).
  - `deployment.supabaseAnonKeyConfigured` must be `true`.
  - `deployment.supabaseProjectHost` must be non-null.
  - `deployment.configuredAppOrigin` must equal your production origin exactly.
- [ ] 🔴 In your operator shell: `LAUNCH_BASE_URL` origin matches `NEXT_PUBLIC_APP_URL` origin set in Vercel.

**Copy-paste (PowerShell):**
```powershell
$env:LAUNCH_BASE_URL = "https://vanta.vercel.app"
# confirm it matches NEXT_PUBLIC_APP_URL on the host
```

**Copy-paste (bash):**
```bash
export LAUNCH_BASE_URL="https://vanta.vercel.app"
```

---

## §4 — Auth Wiring Verification

Auth is Supabase Auth with trusted JWT `app_metadata.role`. Roles: `athlete`, `coach`, `admin`. `user_metadata.role` is user-editable and is not a gate.

- [ ] 🔴 Open `https://YOUR_ORIGIN/app` in a **private / incognito** window → redirects to `/login?next=…` (unauthenticated users cannot reach the athlete app).
- [ ] 🔴 Open `https://YOUR_ORIGIN/coach` in a **private / incognito** window → redirects to `/login?next=…` (unauthenticated users cannot reach the coach dashboard).
- [ ] 🔴 Athlete session: confirm `/internal/dashboard` is **denied** or redirected (not admin).
- [ ] 🔴 Coach session: confirm `/internal/dashboard` is **denied** or redirected (not admin).
- [ ] 🟡 Admin account: open `/internal/dashboard` → page loads; open `/internal/readiness` → shows readiness checks.
- [ ] 🟡 Verify trusted `app_metadata.role` is `coach`, `athlete`, or `admin` for the fixture accounts before inviting others. Use `scripts/verify-launch-roles.mjs` (set `LAUNCH_VERIFY_ROLE_COACH_ID` / `LAUNCH_VERIFY_ROLE_ATHLETE_ID` in your shell — preflight runs it automatically). Do not copy `user_metadata.role` into `app_metadata`.
- [ ] 🟢 `NEXT_PUBLIC_DEMO_MODE=false` confirmed via `/api/launch/status` — see §3. This is the automated catch for the single most dangerous auth misconfiguration.

**Role verification (operator shell):**
```powershell
$env:LAUNCH_VERIFY_ROLE_COACH_ID   = "<supabase-user-uuid>"
$env:LAUNCH_VERIFY_ROLE_ATHLETE_ID = "<supabase-user-uuid>"
$env:LAUNCH_VERIFY_ROLE_ADMIN_ID   = "<supabase-user-uuid>"
npm run preflight:closed-beta
```

---

## §5 — Database Connectivity Verification

Database is Postgres via Supabase. No Prisma/Drizzle — schema is applied via SQL migrations.

- [ ] 🔴 All three migrations applied **in order** to the **same** Supabase project as `NEXT_PUBLIC_SUPABASE_URL`:
  1. `supabase/migrations/20260406120000_vanta_initial_schema.sql`
  2. `supabase/migrations/20260407130000_analytics_events.sql`
  3. `supabase/migrations/20260407150000_storage_delete_policies.sql`

**Verify all migrations applied (Supabase SQL editor):**
```sql
select
  exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'rep_captures'
  ) as core_schema_ok,
  exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'analytics_events'
  ) as analytics_migration_ok,
  exists (
    select 1 from storage.buckets where id = 'rep-videos'
  ) as rep_videos_bucket_ok,
  exists (
    select 1 from storage.buckets where id = 'rep-thumbnails'
  ) as rep_thumbnails_bucket_ok;
```

All four columns must return `true`. If any is `false`, stop — do not continue.

- [ ] 🔴 `NEXT_PUBLIC_SUPABASE_URL` shell value matches `deployment.supabaseProjectHost` from `/api/launch/status` — confirms shell and Vercel target the same project.
- [ ] 🔴 Preflight readiness checks `supabase_public_env` and `supabase_service_role` both `ok` (automated by `npm run preflight:closed-beta`).
- [ ] 🔴 Preflight readiness check `analytics_table` is `ok` — confirms migration `20260407130000_analytics_events.sql` is applied.
- [ ] 🟡 Try a sign-in with a real account and confirm the session persists (no 500 / redirect loop).

---

## §6 — Storage Verification

Storage is Supabase Storage. Buckets: `rep-videos` (150 MB limit) and `rep-thumbnails` (10 MB limit), both private.

- [ ] 🔴 `node scripts/verify-storage.mjs` exits `0`. This script:
  - Confirms `rep-videos` and `rep-thumbnails` buckets exist and are private.
  - Validates `file_size_limit` values.
  - Runs a service-role probe upload → signed URL → delete.

**Run (requires shell env):**
```powershell
$env:NEXT_PUBLIC_SUPABASE_URL  = "https://YOUR_PROJECT.supabase.co"
$env:SUPABASE_SERVICE_ROLE_KEY = "YOUR_SERVICE_ROLE"
node scripts/verify-storage.mjs
```

- [ ] 🔴 A real **athlete** session (not service role) can upload a video at `https://YOUR_ORIGIN/app/capture` → processing → result appears. Record the `rep_captures` row ID or confirm `rep_captures.video_path` in the Supabase dashboard. **This step is not automated by preflight** — it proves RLS policies work end-to-end for a real JWT.
- [ ] 🟡 RLS policies from `20260407150000_storage_delete_policies.sql` applied. Confirm with: `SELECT policyname FROM pg_policies WHERE tablename = 'objects'` in the SQL editor. Expect athlete-read, athlete-write, and admin-delete policies.
- [ ] 🟢 If you used custom bucket names (not `rep-videos` / `rep-thumbnails`), set `SUPABASE_REP_VIDEOS_BUCKET` and `SUPABASE_REP_THUMBNAILS_BUCKET` in Vercel.

---

## §7 — Analytics Verification

Analytics is a custom event queue (`src/lib/analytics.ts`) that flushes to `POST /api/events`, which inserts into `analytics_events` in Supabase.

- [ ] 🔴 `analytics_events` table exists (covered by §5 — migration `20260407130000_analytics_events.sql`).
- [ ] 🟡 `NEXT_PUBLIC_ANALYTICS_ENDPOINT=/api/events` set in Vercel. Without it, events are held in `localStorage` — no server-side data.

```
NEXT_PUBLIC_ANALYTICS_ENDPOINT="/api/events"
```

- [ ] 🟡 Verify endpoint is live: `curl -X POST https://YOUR_ORIGIN/api/events -H "Content-Type: application/json" -d '[]'` → `200` (empty batch is accepted).
- [ ] 🟡 Confirm `SUPABASE_SERVICE_ROLE_KEY` is set in Vercel — without it `POST /api/events` returns `503` even if the endpoint variable is set.
- [ ] 🟢 After first real user session, confirm rows are appearing in `analytics_events` (Supabase Table Editor).
- [ ] 🟢 Internal KPI dashboard at `https://YOUR_ORIGIN/internal/dashboard` loads for admin role and shows event data.

---

## §8 — Billing Verification

Billing is Stripe hosted checkout. All four Stripe variables are **optional for §A** — missing them causes `POST /api/billing/checkout` to return `503` (graceful), not a crash. Manual coach onboarding is the acceptable §A substitute.

- [ ] 🟡 If enabling self-serve checkout for §A: all four Stripe variables set in Vercel (see §1).
- [ ] 🟡 Stripe webhook endpoint registered in Stripe Dashboard → Developers → Webhooks:
  - URL: `https://YOUR_ORIGIN/api/webhooks/stripe`
  - Events: at minimum `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`
  - Copy the `whsec_…` signing secret into `STRIPE_WEBHOOK_SECRET` on Vercel.
- [ ] 🟡 Test webhook delivery from the Stripe Dashboard → confirm `POST /api/webhooks/stripe` returns `200`.
- [ ] 🟡 `STRIPE_PRICE_FOUNDING_COACH_MONTHLY` is a **live mode** price ID (`price_…`), not a test ID. Confirm in Stripe Dashboard → Products.
- [ ] 🟢 End-to-end checkout test with a Stripe test card (`4242 4242 4242 4242`) to confirm `billing_customers` row is written after webhook delivery.
- [ ] 🟢 `NEXT_PUBLIC_BILLING_ENABLED=true` set in Vercel when self-serve checkout UI should be visible to users (default is `false` — feature gated off).

---

## §9 — Automated Preflight (run last, before invites)

`npm run preflight:closed-beta` runs all automated checks. It **must** exit `0` (`RESULT: GO`) before you send any invite.

**Set shell vars and run:**

```powershell
cd \path\to\vanta
$env:LAUNCH_BASE_URL           = "https://vanta.vercel.app"
$env:NEXT_PUBLIC_SUPABASE_URL  = "https://YOUR_PROJECT.supabase.co"
$env:SUPABASE_SERVICE_ROLE_KEY = "YOUR_SERVICE_ROLE"
# Optional: lock the readiness endpoint during the run
$env:INTERNAL_READINESS_SECRET = "SAME_VALUE_AS_VERCEL"
# Optional: verify known user roles
$env:LAUNCH_VERIFY_ROLE_COACH_ID   = "<uuid>"
$env:LAUNCH_VERIFY_ROLE_ATHLETE_ID = "<uuid>"
$env:LAUNCH_VERIFY_ROLE_ADMIN_ID   = "<uuid>"

npm run preflight:ship   # includes type-check, test, lint, build
# — or —
npm run preflight:closed-beta   # HTTP + storage only (no local build)
```

**Expected output:** `RESULT: GO  (0 critical failures, N warnings)`

**If you see `RESULT: NO-GO`:** fix every item in the "Blockers" section of the output, then rerun. Do not invite users until this exits `0`.

---

## §10 — Launch Gate Sign-off

```
Date:            ________________________
Deployment URL:  ________________________
Deployment ID:   ________________________
LAUNCH_BASE_URL: ________________________

§1  Environment variables set and deployed:  PASS / FAIL
§2  Host setup complete:                     PASS / FAIL
§3  App URL verified (/api/health, /api/launch/status):  PASS / FAIL
§4  Auth gates verified (incognito tests):   PASS / FAIL
§5  Database migrations applied (SQL check): PASS / FAIL
§6  Storage verified (verify-storage.mjs + real upload):  PASS / FAIL
§7  Analytics endpoint live:                 PASS / FAIL / SKIPPED (fast-follow)
§8  Billing wired:                           PASS / FAIL / SKIPPED (fast-follow)
§9  preflight:closed-beta exit code:         0 (GO) / 1 (NO-GO)

Sign-off: ________________________________
```

---

## Quick reference: stop-ship conditions

- `NEXT_PUBLIC_DEMO_MODE` is not the explicit string `"false"` on the host.
- Migrations not applied, or applied to the wrong Supabase project.
- `npm run preflight:closed-beta` exits `1` (`NO-GO`).
- Unauthenticated session can reach `/app` or `/coach` (auth gate bypassed).
- Real athlete upload fails on the deployed URL (storage RLS broken).
- Legal pages not reviewed before external invites (`SHIP_CHECKLIST.md §10.4`).

---

## Quick reference: rollback actions

| Trigger | Action |
|---------|--------|
| Broad 5xx or auth collapse after deploy | Pause invites; promote prior Vercel deployment; diff env vars; redeploy fix — **do not** set `NEXT_PUBLIC_DEMO_MODE=true` on a host with real data |
| Storage broken | Rerun `node scripts/verify-storage.mjs`; check Supabase Storage logs; inspect `rep_captures` rows |
| Analytics 503 | Confirm `SUPABASE_SERVICE_ROLE_KEY` set in Vercel; confirm `analytics_events` migration applied |
| Stripe webhook 400 | Verify `STRIPE_WEBHOOK_SECRET` matches the Stripe Dashboard signing secret for this endpoint |
| Isolated user auth issues | Check trusted `app_metadata.role` in Supabase Dashboard → Authentication → Users; re-run `verify-launch-roles.mjs`. `user_metadata.role` does not grant access. |

---

## §11 — Diagnostics: Origin, Auth, and DB Wiring

Use this section when preflight returns `NO-GO`, when invite/reset emails are
broken, or when you suspect a mismatch between the deployment host and Supabase.

### Quick-verify script

```powershell
# PowerShell — runs all three checks: origin, auth callback URLs, direct DB
$env:LAUNCH_BASE_URL           = "https://vanta.vercel.app"
$env:NEXT_PUBLIC_SUPABASE_URL  = "https://YOUR_PROJECT.supabase.co"
$env:SUPABASE_SERVICE_ROLE_KEY = "YOUR_SERVICE_ROLE"
node scripts/verify-origin-auth-db.mjs
```

```bash
# bash
export LAUNCH_BASE_URL="https://vanta.vercel.app"
export NEXT_PUBLIC_SUPABASE_URL="https://YOUR_PROJECT.supabase.co"
export SUPABASE_SERVICE_ROLE_KEY="YOUR_SERVICE_ROLE"
node scripts/verify-origin-auth-db.mjs
```

This script exits `0` on success and prints the exact URL values to enter in the
Supabase dashboard. It does **not** require the app to be deployed for the DB
section — `LAUNCH_BASE_URL` is optional.

---

### Values that must match exactly

These three sets of values must be identical across every configuration surface.
A mismatch in any cell causes a `NO-GO` or a silently broken auth/email flow.

| What | Where | Required value |
|------|-------|----------------|
| App origin | Vercel → Environment Variables → `NEXT_PUBLIC_APP_URL` | `https://your-app.vercel.app` (no trailing slash) |
| App origin | Operator shell `LAUNCH_BASE_URL` (preflight only) | same as above |
| Site URL | Supabase Auth → URL Configuration → Site URL | same as above |
| Auth callback base | Supabase Auth → Redirect URLs (entry 1) | `https://your-app.vercel.app/auth/callback` |
| Password-reset callback | Supabase Auth → Redirect URLs (entry 2) | `https://your-app.vercel.app/auth/callback?next=/login/reset-password` |
| Invite callback | Supabase Auth → Redirect URLs (entry 3) | `https://your-app.vercel.app/auth/callback?next=/invite*` |
| Supabase project URL | Vercel → `NEXT_PUBLIC_SUPABASE_URL` | `https://<ref>.supabase.co` |
| Supabase project URL | Shell `NEXT_PUBLIC_SUPABASE_URL` (preflight + verify scripts) | same as above |

> **How to find the Supabase values:** Supabase dashboard → Authentication → URL Configuration.

---

### Origin / URL failure modes

| Symptom | Root cause | Fix |
|---------|-----------|-----|
| `RESULT: NO-GO` → `configuredAppOrigin is null` | `NEXT_PUBLIC_APP_URL` not set in Vercel | Set it and trigger a new deploy |
| `RESULT: NO-GO` → origin mismatch | `LAUNCH_BASE_URL` ≠ `NEXT_PUBLIC_APP_URL` | Update the one that's wrong |
| Password-reset email links go to `localhost:3000` | `NEXT_PUBLIC_APP_URL` defaulted to localhost or not set | Set correct value in Vercel → redeploy |
| Invite email links go to `localhost:3000` | Same as above | Same fix |
| `readiness` check `next_public_app_url: warn` | `NEXT_PUBLIC_APP_URL` set to a localhost URL | Update Vercel env → redeploy |
| `readiness` check `next_public_app_url: fail` | `NEXT_PUBLIC_APP_URL` missing or invalid URL string | Set/fix the value → redeploy |

---

### Auth callback failure modes

| Symptom | Root cause | Fix |
|---------|-----------|-----|
| Invite or reset email link returns Supabase 400 error page | `redirectTo` URL not in Supabase redirect allowlist | Add the URL to Supabase Auth → URL Configuration → Redirect URLs |
| `/auth/callback` returns 404 on live URL | Route not deployed (build issue) | Check Vercel build logs; confirm `src/app/auth/callback/route.ts` exists |
| Callback redirects to `/login?error=auth-callback-failed` | OTP expired or already used; or `NEXT_PUBLIC_SUPABASE_URL` points at wrong project | Check Supabase Auth logs; re-invite or reset; confirm project URL |
| After invite: athlete lands at `/coach` instead of `/app` | Trusted `app_metadata.role` is `coach` instead of `athlete` | Inspect the invitation row and Auth admin `app_metadata`. `user_metadata.role` is not the gate. |

---

### DB connectivity failure modes

| Symptom | Root cause | Fix |
|---------|-----------|-----|
| `readiness` check `core_schema: fail` → "Table query failed" | Migration not applied | Apply `20260406120000_vanta_initial_schema.sql` to the correct project |
| `readiness` check `core_schema: fail` → "Unexpected error" | Supabase project paused or unreachable | Reactivate at app.supabase.com; check project status |
| `readiness` check `supabase_service_role: fail` | `SUPABASE_SERVICE_ROLE_KEY` missing in Vercel | Set it (server-only, no `NEXT_PUBLIC_` prefix) → redeploy |
| `verify-origin-auth-db.mjs` → profiles 401/403 | Wrong service role key in shell | Copy the `service_role` secret from Supabase dashboard → Project Settings → API |
| `verify-origin-auth-db.mjs` → Supabase project mismatch | Shell `NEXT_PUBLIC_SUPABASE_URL` ≠ Vercel value | Align both to the same Supabase project URL |
| `POST /api/events` returns `503` | `SUPABASE_SERVICE_ROLE_KEY` missing or analytics migration not applied | Set the key in Vercel; apply `20260407130000_analytics_events.sql` |

---

### One-liner DB health check (no app required)

```bash
# Confirm profiles table is reachable and returns HTTP 200.
curl -s \
  -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" \
  -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
  "$NEXT_PUBLIC_SUPABASE_URL/rest/v1/profiles?select=id&limit=1"
# Expected: [] or [{"id":"..."}]  — anything other than 4xx/5xx means DB is reachable.
```

```powershell
# PowerShell equivalent
$headers = @{
  "apikey"        = $env:SUPABASE_SERVICE_ROLE_KEY
  "Authorization" = "Bearer $($env:SUPABASE_SERVICE_ROLE_KEY)"
}
Invoke-RestMethod -Uri "$($env:NEXT_PUBLIC_SUPABASE_URL)/rest/v1/profiles?select=id&limit=1" -Headers $headers
```

---

## Related docs

| Document | Purpose |
|----------|---------|
| [`docs/deployment/ENVIRONMENT.md`](ENVIRONMENT.md) | Full variable-by-variable reference with impact tables and all preflight NO-GO conditions |
| [`docs/closed-beta-launch-runbook.md`](../closed-beta-launch-runbook.md) | Ordered launch-day procedure with phase ownership and rollback triggers |
| [`docs/auth-roles-onboarding.md`](../auth-roles-onboarding.md) | How trusted `app_metadata.role` is set and enforced |
| [`docs/supabase-storage-ops.md`](../supabase-storage-ops.md) | Upload / RLS debugging playbook |
| [`docs/live-beta-verification.md`](../live-beta-verification.md) | Manual flow evidence templates |
| [`.env.example`](../../.env.example) | Copy-paste env template with all variables and tier annotations |
| [`SHIP_CHECKLIST.md`](../../SHIP_CHECKLIST.md) | Hard gate §A — minimum set for closed beta |
