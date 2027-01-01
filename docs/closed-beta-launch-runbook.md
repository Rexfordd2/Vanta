# Closed beta — launch verification runbook

> **Release gate:** [`SHIP_CHECKLIST.md`](../SHIP_CHECKLIST.md) **§A — Minimum set (closed beta)**.  
> **Executable preflight:** `npm run preflight:closed-beta` (requires `LAUNCH_BASE_URL`) or `npm run preflight:ship` (same + local §1 via `--repo`). See [`../package.json`](../package.json).  
> **Do not treat the repo as “live” until §A is satisfied on the real deployment URL.**

This runbook is the **single ordered procedure** for launch day. Deeper evidence templates live in [`live-beta-verification.md`](live-beta-verification.md); variable names in [`.env.local.example`](../.env.local.example); roles in [`auth-roles-onboarding.md`](auth-roles-onboarding.md).

---

## Roles (ownership)

| Role | Typical owner |
|------|----------------|
| **Ops** | Whoever applies migrations, Vercel env, Supabase dashboard |
| **Engineering** | Correct env values, redeploy, code rollback decision |
| **Product** | Legal §10.4, coach/athlete acceptance sign-off |

---

## Before launch — execute in this order

### Phase 0 — Repo gate (Engineering, local or CI)

**Pass condition:** [`SHIP_CHECKLIST.md`](../SHIP_CHECKLIST.md) §1 complete.

```bash
cd /path/to/vanta
npm ci
npm run type-check
npm run test
npm run lint
NEXT_TELEMETRY_DISABLED=1 npm run build
```

**Stop-ship:** Any command non-zero.

---

### Phase 1 — Supabase (Ops)

**Pass condition:** [`SHIP_CHECKLIST.md`](../SHIP_CHECKLIST.md) §3.1–§3.3 applied **in order** to the **same** project as `NEXT_PUBLIC_SUPABASE_URL`:

1. `supabase/migrations/20260406120000_vanta_initial_schema.sql`
2. `supabase/migrations/20260407130000_analytics_events.sql`
3. `supabase/migrations/20260407150000_storage_delete_policies.sql`

**Highest-risk mistake:** Running migrations in **project A** while Vercel’s `NEXT_PUBLIC_SUPABASE_URL` still points at **project B**. Preflight compares shell vs deployment Supabase **hostnames** (Phase 4) — that only helps if your shell uses the **same** URL you intend for production.

**Stop-ship:** Migrations not applied or applied to the wrong project.

**Rollback trigger:** Wrong project targeted — stop; do not point production traffic at that URL until fixed.

**Hard DB check (Supabase SQL editor, same project you will put in Vercel):** all booleans must come back `true`. If any row is missing, migrations are not on this project — do not continue.

```sql
select
  exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'analytics_events'
  ) as analytics_events_migration_ok,
  exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'rep_captures'
  ) as core_schema_migration_ok,
  exists (
    select 1 from storage.buckets where id = 'rep-videos'
  ) as rep_videos_bucket_ok,
  exists (
    select 1 from storage.buckets where id = 'rep-thumbnails'
  ) as rep_thumbnails_bucket_ok;
```

---

### Phase 2 — Deployment env (Ops + Engineering)

**Pass condition:** [`SHIP_CHECKLIST.md`](../SHIP_CHECKLIST.md) §2.1–§2.4 on the **host** (e.g. Vercel):

- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `NEXT_PUBLIC_APP_URL` = exact production origin (scheme + host) — **must match** the origin you will put in `LAUNCH_BASE_URL` for preflight (no path; `https://app.example.com` not `https://app.example.com/` junk path as the sole source of truth)
- `SUPABASE_SERVICE_ROLE_KEY` (server-only)
- `NEXT_PUBLIC_DEMO_MODE=false` — **literal string `false` on the host, then rebuild/redeploy.** Unset is not enough for `npm run preflight:closed-beta` (it checks `deployment.demoModeSetting`).

**Highest-risk mistake — demo mode:** `NEXT_PUBLIC_DEMO_MODE=true` **turns off real auth gates** for everyone hitting that deployment. There is no safe “half beta” on the same URL.

**Automated catch:** Preflight **fails** if `deployment.demoMode` is `true` **or** if `deployment.demoModeSetting` is not `"false"` (includes unset builds). `curl` the JSON and confirm both before inviting anyone.

**Highest-risk mistake — wrong/missing public env:** If `NEXT_PUBLIC_SUPABASE_URL` or `NEXT_PUBLIC_APP_URL` is wrong, athletes get the wrong DB, broken redirects, or bad email links. Preflight fails if the deployment reports no Supabase host or if `LAUNCH_BASE_URL` ≠ `configuredAppOrigin` when both are set.

**Stop-ship:** `NEXT_PUBLIC_DEMO_MODE=true` on a deployment with real users (see §11.2 in ship checklist).

**Manual verification:** In the host’s env UI, confirm values match the migrated Supabase project and production domain. **Redeploy after changing any `NEXT_PUBLIC_*` variable** so the running bundle matches the dashboard.

---

### Phase 3 — Deploy candidate (Engineering)

Deploy the commit that passed Phase 0. Record the deployment ID (Vercel) as the rollback target for the *previous* good deployment.

---

### Phase 4 — Automated preflight (Ops or Engineering)

**Rule when `LAUNCH_BASE_URL` is set:** preflight **must** run `verify-storage.mjs` successfully in the **same** shell (service role + `NEXT_PUBLIC_SUPABASE_URL`). Skipping storage while probing production is **NO-GO** — you have not proven §4.1 on the project you think you are on.

**Closed-beta shell discipline:** `NEXT_PUBLIC_SUPABASE_URL` in that same shell **must** match the deployment’s Supabase host — preflight **fails** the gate if the deployment reports a host and your shell URL is missing or points at a different project (stops “migrate project A, app points at B”).

**Optional role automation:** set `LAUNCH_VERIFY_ROLE_COACH_ID`, `LAUNCH_VERIFY_ROLE_ATHLETE_ID`, `LAUNCH_VERIFY_ROLE_ADMIN_ID` (Auth user UUIDs) in the shell; `preflight:closed-beta` runs `scripts/verify-launch-roles.mjs`. If unset, the script **SKIP**s — you must still prove roles in the browser (`docs/auth-roles-onboarding.md`).

**One short sequence (recommended):** set env vars, then `npm run preflight:ship` (deploy + repo §1) or `npm run preflight:closed-beta` (deploy only). Missing `LAUNCH_BASE_URL` with `preflight:closed-beta` is **NO-GO** (exit **1**), not “incomplete”.

PowerShell example (full ship gate):

```powershell
cd \path\to\vanta
$env:LAUNCH_BASE_URL="https://YOUR_PRODUCTION_ORIGIN"
$env:NEXT_PUBLIC_SUPABASE_URL="https://YOUR_PROJECT.supabase.co"
$env:SUPABASE_SERVICE_ROLE_KEY="YOUR_SERVICE_ROLE"
# If production has INTERNAL_READINESS_SECRET set:
$env:INTERNAL_READINESS_SECRET="SAME_VALUE_AS_VERCEL"

npm run preflight:ship
```

Deploy + storage + HTTP only (no local type-check / test / lint / build):

```powershell
$env:LAUNCH_BASE_URL="https://YOUR_PRODUCTION_ORIGIN"
# ... same Supabase + optional readiness secret ...
npm run preflight:closed-beta
```

**Pass condition:** Script exits **0** (`RESULT: GO`) with a **Roll-up** line showing `0 FAIL`. Investigate every `FAIL` line.

**Stop-ship:** Script exits **1** (`RESULT: NO-GO`). Exit **2** (`RESULT: INCOMPLETE`) applies only to `npm run preflight` / `preflight:repo` without `--closed-beta` when neither HTTP nor `--repo` ran — **not** a pass; use `preflight:closed-beta` for a definitive deploy NO-GO.

**What preflight does *not* prove:** **§4.2 / §10.1** — a real browser upload through RLS with an athlete session. `verify-storage.mjs` includes a service-role Storage probe and DB table sanity checks; it still **does not** prove an athlete JWT can upload under Storage RLS. If Phase 4 is **GO** and Phase 5.5 is **not** done, you are **still NO-GO** for closed beta per [`SHIP_CHECKLIST.md`](../SHIP_CHECKLIST.md) §A.

**What this automates vs manual:** See **GO / NO-GO** at the end of [`SHIP_CHECKLIST.md`](../SHIP_CHECKLIST.md).

---

### Phase 5 — Browser verification (Ops + Product)

Use **private/incognito** unless noted. Replace origin with `LAUNCH_BASE_URL`.

| Step | Owner | Action | Pass condition |
|------|--------|--------|----------------|
| 5.1 | Ops | Open `/app` | Redirect to `/login?next=…` ([`SHIP_CHECKLIST.md`](../SHIP_CHECKLIST.md) §5.1) |
| 5.2 | Ops | Open `/coach` | Redirect to `/login?next=…` (§5.2) |
| 5.3 | Ops | Coach/athlete session: open `/internal/dashboard` | Denied / redirected — not admin (§5.3) |
| 5.4 | Ops | **Admin** JWT (`app_metadata.role` = `admin`): `/internal/dashboard` then `/internal/readiness` | Pages load; readiness shows no unexpected **FAIL** (§7.1). `user_metadata.role` alone must not open these pages. |
| 5.5 | Product | Athlete account: `/app/capture` → upload → processing → result | Core loop works on **live** URL (§4.2, §10.1). **Record** `rep_capture` id or confirm `rep_captures.video_path` in Supabase — without this, storage could be “green” for service role only. |
| 5.6 | Product | Coach account: `/coach` → `/coach/review` → open a rep if queue non-empty; complete review/publish | §6.1–§6.3 |
| 5.7 | Ops | Open `/demo` | Redirects to `/` ([`src/middleware.ts`](../src/middleware.ts) — not a prod auth bypass) |

**Stop-ship:** Any gate wrong (e.g. unauthenticated access to `/app/*` or `/coach/*`); capture/processing broken on live URL; admin tools exposed to coach/athlete.

**Rollback trigger:** Mass auth failure or 5xx on core routes right after deploy — see § Rollback below.

---

### Phase 6 — Optional closed-beta items (only if you rely on them)

If you use self-serve checkout: [`SHIP_CHECKLIST.md`](../SHIP_CHECKLIST.md) §2.5–§2.8, §8 — follow [`live-beta-verification.md`](live-beta-verification.md) Flow 2.

If you use persisted analytics: §2.8, §9 — confirm `POST /api/events` and DB growth (not fully covered by preflight).

If production sets `INTERNAL_READINESS_SECRET`: §2.9 — JSON readiness must require Bearer (test with curl without header → 401).

---

## Launch command center (what to keep open)

| Resource | Why |
|----------|-----|
| **Executable preflight** — `npm run preflight:closed-beta` or `npm run preflight:ship` | Single command: PASS / WARN / FAIL + exit code (Phase 4); optional `verify-launch-roles.mjs` |
| **`scripts/verify-launch-roles.mjs`** | Auto-check trusted `app_metadata.role` when `LAUNCH_VERIFY_ROLE_*` set |
| [`SHIP_CHECKLIST.md`](../SHIP_CHECKLIST.md) §A | Hard gate |
| This runbook | Order of operations |
| [`.env.local.example`](../.env.local.example) | Variable semantics |
| [`auth-roles-onboarding.md`](auth-roles-onboarding.md) | Trusted JWT `app_metadata.role` |
| [`live-beta-verification.md`](live-beta-verification.md) | Detailed flow evidence |
| [`supabase-storage-ops.md`](supabase-storage-ops.md) | Upload / RLS debugging |
| [`BLOCKERS.md`](../BLOCKERS.md) | Known gaps (e.g. B-02 ops checklist) |

**First command after deploy:** same as Phase 4 — preflight with `LAUNCH_BASE_URL` and Supabase service-role env set. Manual duplicates if you need raw JSON in the terminal:

```bash
curl -sS "https://YOUR_ORIGIN/api/health"
curl -sS "https://YOUR_ORIGIN/api/launch/status"
```

---

## Stop-ship conditions (summary)

- §1 repo checks fail.
- Wrong Supabase project or migrations missing.
- Production `NEXT_PUBLIC_DEMO_MODE` not `false` for real cohort.
- `launch-preflight.mjs` **NO-GO** (exit 1).
- Auth gates wrong; core athlete or coach workflow broken on **deployed** URL.
- Product blocker: §10.4 not done while external users are invited.

---

## Rollback triggers & actions

| Trigger | Action |
|---------|--------|
| Broad 5xx or auth collapse after deploy | Pause invites; **promote prior Vercel deployment** (§11.1); diff env vars; redeploy fix — **do not** enable demo mode on prod with real data (§11.2) |
| Upload/storage only broken | Re-run `node scripts/verify-storage.mjs`; Supabase Storage logs; `rep_captures` vs objects |
| Processing stuck | Function logs; service role / DB connectivity |
| Isolated user issues | Re-login so the JWT refreshes; trusted `app_metadata.role` per [`auth-roles-onboarding.md`](auth-roles-onboarding.md) |

---

## Post-launch — first 24 hours watchlist

| Watch | Likely failure | Response |
|-------|----------------|----------|
| Host function logs | Env/URL mismatch, cold-start 5xx | Rollback; fix env |
| Supabase Auth / DB / Storage logs | RLS, missing migration, quota | Fix schema/policy; verify migrations |
| `GET /api/health` | App down | Rollback or scale; check deploy |
| Stripe dashboard (if live) | Webhook delivery failures | Fix signing secret / endpoint URL |

---

## Pass/fail log template

```
Date:
Deployment ID:
LAUNCH_BASE_URL:

Phase 0 (§1): PASS / FAIL
Phase 1 (migrations): PASS / FAIL
Phase 2 (env): PASS / FAIL
Phase 4 (launch-preflight.mjs): GO / NO-GO
Phase 5 (browser): PASS / FAIL

Sign-off: _______________
```
