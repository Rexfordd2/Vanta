# Vanta — Real release ship checklist

> Production / closed-beta gate — not a demo or investor-showcase checklist.  
> Use with `NEXT_PUBLIC_DEMO_MODE=false` on the target deployment.

**Classification**

| Tag | Meaning |
|-----|---------|
| **Repo** | Satisfied by merged code + `npm run build` / tests in CI |
| **Env** | Requires correct variables in the deployment host (e.g. Vercel) |
| **Ops** | Requires human/process steps outside the repo (dashboards, DNS, manual clicks) |

---

## 1. Code verified

| # | Item | Pass condition | How to verify | Type |
|---|------|----------------|---------------|------|
| 1.1 | Build | Production build completes | `npm run build` | Repo |
| 1.2 | Types | No TS errors | `npm run type-check` | Repo |
| 1.3 | Unit/integration tests | All pass | `npm run test` | Repo |
| 1.4 | Lint (if enforced in CI) | Clean | `npm run lint` | Repo |

---

## 2. Env configured

| # | Item | Pass condition | How to verify | Type |
|---|------|----------------|---------------|------|
| 2.1 | Supabase public | URL + anon key set | Vercel env; app loads without Supabase client init errors on public pages | Env |
| 2.2 | App origin | Email/auth links use prod domain | `NEXT_PUBLIC_APP_URL` matches deployed origin (see `.env.local.example`, `src/lib/env.ts`) | Env |
| 2.3 | Service role | Server writes work | `SUPABASE_SERVICE_ROLE_KEY` set server-only; never `NEXT_PUBLIC_*` | Env |
| 2.4 | Production mode | Real auth gates active | `NEXT_PUBLIC_DEMO_MODE=false` (`src/middleware.ts`) | Env |
| 2.5 | Stripe (if selling in-app) | Checkout can create sessions | `STRIPE_SECRET_KEY`, `STRIPE_PRICE_FOUNDING_COACH_MONTHLY` (`src/app/api/billing/checkout/route.ts`) | Env |
| 2.6 | Stripe webhook | Webhooks verify | `STRIPE_WEBHOOK_SECRET` set (`src/app/api/webhooks/stripe/route.ts`) | Env |
| 2.7 | Stripe.js (if UI uses it) | Checkout button can init client | `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` if `CheckoutButton` uses Stripe.js | Env |
| 2.8 | Analytics flush | Client can POST batches to app | `NEXT_PUBLIC_ANALYTICS_ENDPOINT=/api/events` (`src/lib/analytics.ts`) | Env |
| 2.9 | Readiness JSON lockdown (recommended prod) | Strangers cannot scrape readiness JSON | `INTERNAL_READINESS_SECRET` set; curl with Bearer (`src/app/api/internal/readiness/route.ts`) | Env |

---

## 3. Database / migrations verified

| # | Item | Pass condition | How to verify | Type |
|---|------|----------------|---------------|------|
| 3.1 | Core schema | All app tables, RLS, core policies exist | Apply `supabase/migrations/20260406120000_vanta_initial_schema.sql` to prod project in order | Ops |
| 3.2 | Analytics table | Ingest route can insert | Apply `supabase/migrations/20260407130000_analytics_events.sql`; table `analytics_events` exists | Ops |
| 3.3 | Storage DELETE policies | Delete policies match runbook | Apply `supabase/migrations/20260407150000_storage_delete_policies.sql` | Ops |
| 3.4 | Write-path RLS + camera enum parity | Authenticated writes succeed and UI/API angles persist without enum failures | Apply `supabase/migrations/20260414000000_write_policies_and_camera_angles.sql` | Ops |
| 3.5 | Readiness probe | DB checks green | Signed-in admin: `/internal/readiness` — `analytics_events table reachable` OK; or `GET /api/internal/readiness` (Bearer if secret set) | Ops + Env |

---

## 4. Storage / uploads verified

| # | Item | Pass condition | How to verify | Type |
|---|------|----------------|---------------|------|
| 4.1 | Buckets | `rep-videos`, `rep-thumbnails` exist with limits | `node scripts/verify-storage.mjs` with prod URL + service role; or SQL per `docs/supabase-storage-ops.md` | Ops + Env |
| 4.2 | Athlete upload E2E | File reaches Storage and row updated | Athlete login → `/app/capture` → upload video → `rep_captures.video_path` non-null in Supabase | Ops |
| 4.3 | RLS path | Upload rejected for wrong prefix | Confirm policy behavior matches `docs/supabase-storage-ops.md` (spot-check wrong user/path if feasible) | Ops |

---

## 5. Auth / roles verified

| # | Item | Pass condition | How to verify | Type |
|---|------|----------------|---------------|------|
| 5.1 | Athlete gate | Unauthed → login for `/app/*` | Incognito: open `/app` → redirect to `/login?next=…` (`src/middleware.ts`) | Ops |
| 5.2 | Coach gate | Unauthed → login for `/coach/*` | Same for `/coach` | Ops |
| 5.3 | Admin gate | Non-admin cannot open `/internal/*` | Coach/athlete session: `/internal/dashboard` redirects away | Ops |
| 5.4 | Admin access | Admin reaches internal tools | User with Supabase JWT `app_metadata.role` = `admin` can load `/internal/dashboard` (same gate as middleware; `profiles.role` is not used) | Ops |
| 5.5 | Invite / reset links | Supabase Auth URLs correct | `NEXT_PUBLIC_APP_URL`; test password reset + invite flow on staging | Env + Ops |
| 5.6 | Email delivery | Users receive magic/invite mail | Supabase Auth SMTP/provider configured in Supabase dashboard | Ops |

---

## 6. Coach workflow verified

| # | Item | Pass condition | How to verify | Type |
|---|------|----------------|---------------|------|
| 6.1 | Coach home | Dashboard loads with session | Login as coach → `/coach` | Ops |
| 6.2 | Review queue | Low-confidence / needs-review reps appear | Produce or seed a rep in `needs_review`; open coach review UI (`src/components/coach/coach-screens.tsx` flows) | Ops |
| 6.3 | Override / publish | Coach action persists | Complete review; confirm `rep_analyses` / publish flags per product rules | Ops |
| 6.4 | Invite athlete (if used) | `POST /api/invite` succeeds | Coach triggers invite; athlete completes `/invite` (`src/app/api/invite/route.ts`) | Ops |

---

## 7. Internal / admin verified

| # | Item | Pass condition | How to verify | Type |
|---|------|----------------|---------------|------|
| 7.1 | Readiness page | Reflects live env | Admin: `/internal/readiness` — no unexpected FAIL | Ops + Env |
| 7.2 | KPI dashboard DB section | Matches expectations or shows explicit errors | Admin: `/internal/dashboard` — database block OK or clear `service_role_missing` / `query_failed` (`src/app/internal/dashboard/`) | Ops + Env |
| 7.3 | Session diagnostic | Understood as browser-local | Confirm copy labels localStorage section when DB unavailable | Ops |
| 7.4 | JSON readiness (optional) | CI/script can probe | `curl -H "Authorization: Bearer …" https://host/api/internal/readiness` → `overall` | Env + Ops |

---

## 8. Billing / Stripe verified

| # | Item | Pass condition | How to verify | Type |
|---|------|----------------|---------------|------|
| 8.1 | Checkout session | Authenticated coach gets Checkout URL | `/beta` or landing → start checkout → redirect to `checkout.stripe.com` | Env + Ops |
| 8.2 | Webhook | Subscription state in Supabase | Complete test payment; Stripe dashboard shows delivery; `billing_customers` updated (`src/app/api/webhooks/stripe/route.ts`) | Ops + Env |
| 8.3 | `client_reference_id` | Auto-link when logged in | Confirm session has `client_reference_id` = coach `user.id` in Stripe event payload | Ops |
| 8.4 | Unauth checkout policy | Team accepts manual link if guest checkout | If marketing checkout without session, webhook logs / manual process documented | Ops |

---

## 9. Analytics verified

| # | Item | Pass condition | How to verify | Type |
|---|------|----------------|---------------|------|
| 9.1 | Ingest configured | No silent 500 for missing role | `POST /api/events` returns **503** with clear JSON if `SUPABASE_SERVICE_ROLE_KEY` missing (`src/app/api/events/route.ts`) | Env |
| 9.2 | Ingest success | Rows appear | Trigger app events; `SELECT count(*) FROM analytics_events` increases | Ops + Env |
| 9.3 | Client flush | Browser queue drains | `NEXT_PUBLIC_ANALYTICS_ENDPOINT=/api/events`; network tab shows POST `/api/events` 200 | Env + Ops |
| 9.4 | Operator snapshot | Safe JSON for tooling | `GET /api/launch/status` reflects billing/analytics + `deployment` (demoMode, hosts) (`src/lib/server/launch-status.ts`) | Repo + Env |

---

## 10. Manual QA verified

| # | Item | Pass condition | How to verify | Type |
|---|------|----------------|---------------|------|
| 10.1 | Core athlete loop | Upload → processing → result | Full path on staging/prod URL | Ops |
| 10.2 | Coach + billing (if live) | Paid path works | `docs/live-beta-verification.md` Flow 2 or equivalent | Ops |
| 10.3 | Invite flow (if live) | New athlete lands in `/app` | Flow 3 in `docs/live-beta-verification.md` or equivalent | Ops |
| 10.4 | Legal / marketing | Accurate for your entity | `/privacy`, `/terms` reviewed by owner; beta form writes to `beta_leads` if used | Ops |

---

## 11. Rollback / monitoring prepared

| # | Item | Pass condition | How to verify | Type |
|---|------|----------------|---------------|------|
| 11.1 | Vercel rollback | Previous deployment known | Document prior stable deployment ID; practice promote/rollback in Vercel | Ops |
| 11.2 | Env rollback | Break-glass path documented | How to revert env var change + redeploy (avoid toggling `DEMO_MODE=true` on prod with real data) | Ops |
| 11.3 | Health | Liveness probe | `GET /api/health` returns 200 on prod | Ops |
| 11.4 | Logs | Errors visible | Vercel function logs + Supabase logs for Auth/DB/API | Ops |
| 11.5 | Stripe dashboard | Webhook failures visible | Stripe → Webhooks → recent deliveries | Ops |
| 11.6 | Data backups | RPO acceptable | Supabase backup/point-in-time policy per your plan | Ops |

---

## A. Minimum set — **closed beta** (invite-only, small cohort)

**Must complete**

- **§1** entire (code verified).  
- **§2**: 2.1–2.4 (Supabase public + `NEXT_PUBLIC_APP_URL` + service role + `DEMO_MODE=false`).  
- **§3**: 3.1–3.4 (all four migrations on the prod Supabase project).  
- **§4**: 4.1–4.2 (storage verified + at least one real athlete upload smoke on the deployed URL).  
- **§5**: 5.1–5.5 (gates + admin for internal tools if you use them; 5.6 if you rely on email).  
- **§6**: 6.1–6.3 (coach dashboard + review + override on real or test data).  
- **§10**: 10.1 (core loop) + **10.4** legal review if athletes/coaches are external.

**Optional for closed beta** (ship without only if explicitly accepted)

- **§2** Stripe + analytics extras (2.5–2.8) — use manual billing / manual onboarding instead.  
- **§7** full internal polish — optional if you do not rely on internal dashboards.  
- **§8** — skip if no self-serve payment.  
- **§9** — skip if you do not need persisted product analytics yet (accept local-only queue).  
- **§2.9** — can wait on trusted network; prefer before wider exposure.

---

## B. Additional set — **public launch** (self-serve, marketing, scale)

Everything in **A**, plus:

- **§2**: 2.5–2.8 (Stripe + webhook + publishable key as needed + analytics endpoint).  
- **§3.4** + **§7** (readiness and internal analytics trusted for go/no-go).  
- **§8** entire (billing end-to-end, including webhook monitoring).  
- **§9** entire (persisted analytics + launch status sanity).  
- **§10** entire (including invite + billing flows if those are public paths).  
- **§11** entire (rollback rehearsed, monitoring routine, backups acknowledged).  
- **§5.6** production email delivery proven.  
- **§2.9** `INTERNAL_READINESS_SECRET` on production JSON readiness API (unless you accept an open JSON endpoint — not recommended for public URLs).

---

## GO / NO-GO (closed beta — §A)

Use this after **`docs/closed-beta-launch-runbook.md`** Phases 0–5. **`npm run preflight:closed-beta`** (or **`npm run preflight:ship`** with `--repo`) wraps `scripts/launch-preflight.mjs` — automatable slice only; it does **not** replace browser QA or migration sign-off.

### GO

All of the following are true:

- **§1** — `npm run type-check`, `npm run test`, `npm run lint`, `npm run build` succeed on the shipped commit (or preflight `--repo` exits 0).
- **§2.1–§2.4** — Production host has real Supabase URL + anon + service role, correct `NEXT_PUBLIC_APP_URL`, and `NEXT_PUBLIC_DEMO_MODE=false`.
- **§3.1–§3.4** — All four migrations applied to the production Supabase project.
- **§4.1** — `node scripts/verify-storage.mjs` exits 0 against that project (or equivalent SQL verification in `docs/supabase-storage-ops.md`).
- **§4.2 + §10.1** — At least one real athlete upload → processing → result on the **deployed** URL.
- **§5.1–§5.3** — Incognito gates for `/app/*` and `/coach/*`; non-admin cannot use `/internal/*`.
- **§6.1–§6.3** — Coach dashboard + review queue + publish/override proven on live data.
- **§10.4** — `/privacy` and `/terms` (and beta lead capture if used) signed off **if** external users are invited.
- **Preflight** — **Deploy verification:** `npm run preflight:closed-beta` (or `node scripts/launch-preflight.mjs --closed-beta`) with `LAUNCH_BASE_URL` set → exit **0** (`RESULT: GO`) and **Roll-up** `0 FAIL`. That run **requires** successful `verify-storage.mjs` in the same shell (includes Storage + core table head queries on the URL’s project) and checks `GET /api/launch/status` for: `deployment.demoMode === false`, **`deployment.demoModeSetting === "false"`** (explicit prod flag on the host), **`deployment.supabaseAnonKeyConfigured === true`**, **`deployment.configuredAppOrigin` non-null**, Supabase URL host present, `LAUNCH_BASE_URL` origin vs `configuredAppOrigin`, and **mandatory** shell `NEXT_PUBLIC_SUPABASE_URL` matching deployment Supabase host for `--closed-beta`. Optionally runs `verify-launch-roles.mjs` when `LAUNCH_VERIFY_ROLE_*` UUIDs are set. **Repo-only (§1):** `preflight:repo` without `LAUNCH_BASE_URL` exits **0** with `RESULT: REPO_GO` (not `RESULT: GO`) — §1 only, not the deploy gate. **`preflight:closed-beta` without `LAUNCH_BASE_URL` is NO-GO (exit 1).** Exit **2** (`RESULT: INCOMPLETE`) only if `npm run preflight` / `preflight:repo` runs without `--closed-beta` and neither HTTP nor `--repo` ran. **Still manual:** real athlete upload §4.2 / §10.1 (RLS path) after preflight **GO**.

### NO-GO

Any one of the following is true:

- Any **§1** command fails on the candidate build.
- Migrations **§3.1–§3.4** missing, out of order, or applied to the wrong Supabase project.
- **`NEXT_PUBLIC_DEMO_MODE=true`** on the deployment used for real coaches/athletes.
- Storage verification **§4.1** fails or buckets/policies do not match migrations.
- Core **athlete loop** (§4.2 / §10.1) or **coach review path** (§6.1–§6.3) fails on the **live** URL.
- Auth **mis-gate** (unauthenticated access to protected app routes, or coaches/athletes reaching `/internal/*`).
- **`launch-preflight.mjs`** exits **1** (`RESULT: NO-GO`).
- **`launch-preflight.mjs`** exits **2** (`RESULT: INCOMPLETE`) — not a verified run; **NO-GO** until rerun with `LAUNCH_BASE_URL` (and typically `--repo` on the shipped commit).
- **`deployment.demoModeSetting` ≠ `"false"`** or **`deployment.configuredAppOrigin` null** or **anon key not configured** on the live deployment (as reported by `GET /api/launch/status`) — preflight **NO-GO** for closed beta.
- **§10.4** not satisfied while inviting **external** users.

---

*Related: `docs/closed-beta-launch-runbook.md` (ordered launch procedure), `LAUNCH_CHECKLIST.md` (detailed historical gates), `docs/live-beta-verification.md` (evidence log), `.env.local.example` (variable reference).*
