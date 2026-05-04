# Beta Monitoring Checklist

- **Phase:** 5 — Closed Beta Week 1
- **Cohort:** **1 coach**, **3–5 athletes** — never widen beyond **5 athletes** in this cohort.
- **Cadence:** Run through this checklist **once per day** (morning recommended) during the beta window.
- **Payment posture:** Stripe deferred — **billing failures / missing Stripe keys are NOT an escalation trigger.**
- **Staging URL:** https://vanta-beta.vercel.app  

**Last updated:** 2026-05-04  

---

## Daily Automated Checks (recommended)

Run from repo root unless noted:

```powershell
$env:STAGING_BASE_URL = "https://vanta-beta.vercel.app"
$env:INTERNAL_READINESS_SECRET = "<value from .env.production.secure>"   # readiness gate only — never commit

npm run smoke:staging
npm run music-tracks:rls-smoke
npm run music-upload:smoke
node scripts/challenge-attempts-rls-smoke.mjs
```

**Expected norms (consult latest runbook baseline):**

- `npm run smoke:staging` — typically **`PASS WITH STAGED ITEMS`** — e.g. **4 PASS** / bounded WARN / **0 FAIL**.
- Music + challenge scripts — **0 FAIL** streaks preserved.

If `smoke:staging` exits **non-zero** or introduces **unexpected new FAIL** lines versus the documented staged baseline — **pause cohort usage** until triaged.

Append high-level observations to **`docs/BETA_DAILY_MONITORING_LOG.md`** daily.

---

## Daily Log Review (Dashboard)

### Vercel Function Logs (Vercel → Functions)

Check error-level noise on routes such as:

- [ ] `/api/analyze` — 500s or unhandled exceptions
- [ ] `/api/invite` — 500s or session confusion
- [ ] `/auth/callback` — redirect failures or loops
- [ ] `/api/health`, `/api/launch/status` — stable 200s
- [ ] `/api/internal/readiness` — must not regress to **`not_ready`** for bearer-authenticated checks

Expected / ignorable THIS phase:

- Stripe-related “missing env” noise — deferred by agreement
- Heuristic analysis messages where documented
- Uptime probes without bearer hitting readiness (401 patterns)

---

### Supabase Authentication Logs

- [ ] Repeated failed logins single-email — unblock / regenerate OTP via `scripts/generate-invite-link.mjs` flow (`docs/BETA_COHORT_RUNBOOK.md`)
- [ ] OTP expiry — refresh invite pipeline
- [ ] JWT malformed / spam — escalate

---

### Supabase Database Logs

- [ ] RLS bulk `permission denied` spikes — unintended policy regression?
- [ ] Unexpected `challenge_attempts` reads across users
- [ ] Broken coach-athlete linkage writes

---

### Supabase Storage

- [ ] Athlete uploads land in expected buckets (e.g. `rep-videos`)
- [ ] Confirm **private** reads do **not** succeed anonymously for signed URLs expectation

Never publish raw media URLs in operator notes.

---

## Weekly / Mid-Week Scripted Matrix (Stronger Assurance)

Optional mid-week rerun from `docs/BETA_COHORT_LAUNCH_CHECKLIST.md` full gate block, plus:

```powershell
node scripts/staging-auth-rls-smoke.mjs
```

Target: **25 PASS / 0 FAIL** (baseline from runbook).

---

## Stop Conditions — Immediate Cohort Pause

**Stop inviting and pause active cohort testing immediately** when **confirmed**:

| Condition | Meaning |
|-----------|---------|
| Wrong athlete sees another athlete’s data | Hard stop — RLS suspicion |
| Private uploaded audio/video becomes **public** | Hard stop |
| Invite / auth **broken cohort-wide** | Magic links/OTP/session unusable for multiple users |
| Upload / storage fails for **>** **one distinct user at once** | Systemic breakage |
| Coach sees **unrelated** athletes | Roster bleed |
| **Payment/billing UX** surfaces unexpectedly | Out-of-scope leakage |
| **Hard crash** on core flow — login, Music Bank→Metronome save, roster | Blocking |

Rollback: **`docs/BETA_ROLLBACK_PLAN.md`**

---

## Escalation Table (Operational)

| Signal | Action |
|--------|--------|
| `npm run smoke:staging` exits non-zero or new FAIL | Stop daily athlete activity; triage now |
| Readiness bearer check returns **`not_ready`** | Stop cohort; escalate |
| Data isolation / exposed media suspicion | **`docs/BETA_ROLLBACK_PLAN.md`** — immediate |
| Two+ unrelated users same hard failure pattern | Severity High bug; Consider pause |
| Single-user confusion UX | Log via bug template; **no** automatic cohort pause |

---

## End-of-Beta Metrics (Capture)

Rough counts suffice:

- Invites issued / accepted login success
- Music Bank Spotify vs manual retries
- Metronome save successes
- Just Lift attempts logged
- Bug report count Critical / High

Roll into **`docs/STAGING_SMOKE_RESULTS.md`** dated section (`docs/BETA_MONITORING_CHECKLIST.md` predecessor guidance).

---

## Known Staged Warnings (baseline — not Alerts)

Aligned with staged smoke PASS posture:

1. Stripe readiness omissions — deliberate deferral (`docs/deployment/STRIPE_RUNBOOK.md` unrelated to active billing).
2. Analysis heuristic fallback banners when upstream thin.
3. Optional verify RPC omissions if smoke encodes allowances.
4. Browser print quirks on `/coach/review/[repId]` — noted, rarely blocking.
