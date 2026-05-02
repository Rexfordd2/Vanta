# Beta Monitoring Checklist

- **Phase:** 5 — Closed Beta Week 1
- **Cohort:** 3–5 athletes, 1 coach
- **Cadence:** Run through this checklist once per day (morning recommended) during the 1-week cohort.
- **Payment posture:** Stripe deferred — billing failures are expected and are not an escalation trigger.
- **Last updated:** 2026-05-02

---

## Daily Health Checks (5 minutes)

Run these commands each morning:

```powershell
# Set environment
$env:STAGING_BASE_URL        = "https://vanta-beta.vercel.app"
$env:INTERNAL_READINESS_SECRET = "<value from .env.production.secure>"

# Smoke check
npm run smoke:staging
```

Expected result: `PASS WITH STAGED ITEMS` — 4 PASS / ≤5 WARN / 0 FAIL.

If result is **FAIL** or shows unexpected new failures beyond the known staged warnings, stop and triage before athletes use the product that day.

---

## Daily Log Review

### Vercel Function Logs (Vercel Dashboard → Functions tab)

Check for error-level entries in these routes:
- [ ] `/api/analyze` — any 500s or unhandled exceptions
- [ ] `/api/invite` — any 500s or session errors
- [ ] `/auth/callback` — any unexpected redirect failures
- [ ] `/api/health` and `/api/launch/status` — should be 200 all day
- [ ] `/api/internal/readiness` — should not be `not_ready`

Acceptable/expected log patterns (not an alert):
- Stripe-related `missing env` warnings — billing is deferred
- Analysis provider `heuristic` fallback messages
- `INTERNAL_READINESS_SECRET` 401 from automated uptime probers without bearer

### Supabase Auth Logs (Supabase Dashboard → Authentication → Logs)

- [ ] Check for repeated failed login attempts on the same email — may indicate a cohort member blocked
- [ ] Check for `otp_expired` errors — if a participant's invite link expired before use, regenerate via `generate-invite-link.mjs`
- [ ] Check for JWT decode errors or `invalid_token` patterns — escalate if seen

### Supabase Database Logs (Supabase Dashboard → Database → Logs)

- [ ] Check for RLS policy rejection spikes — `permission denied for table` pattern
- [ ] Check for unexpected `challenge_attempts` access from unrelated users
- [ ] Check for `coach_comments` insert failures

### Supabase Storage Logs (Supabase Dashboard → Storage)

- [ ] Confirm athlete uploads are landing in `rep-videos` (non-empty object list)
- [ ] No public/unprotected reads on `rep-videos` from unauthenticated requests

---

## Weekly Verification Script (run once, mid-week)

```powershell
# Full RLS + auth smoke matrix
node scripts/staging-auth-rls-smoke.mjs
# Expected: 25 PASS / 0 FAIL

# challenge_attempts isolation check
node scripts/challenge-attempts-rls-smoke.mjs
# Expected: 6 PASS / 0 FAIL
```

---

## Escalation Thresholds

| Signal | Action |
|--------|--------|
| `npm run smoke:staging` exits non-zero | Stop cohort activity, triage immediately |
| `/api/internal/readiness` returns `not_ready` | Stop cohort activity, triage immediately |
| Any athlete can read another athlete's data | Invoke rollback plan (`docs/BETA_ROLLBACK_PLAN.md`) |
| Private video URL visible without auth | Invoke rollback plan |
| Auth tokens appear in error messages or URLs | Invoke rollback plan |
| Two or more athletes report identical hard failure | File bug, consider pausing cohort |
| Single athlete reports a confusing UX | File bug, do NOT pause cohort |

---

## Metrics to Capture (End of Week)

- Total invites sent
- Total invites accepted (profiles created)
- Total videos uploaded
- Total analysis results generated
- Total coach reviews published
- Total Just Lift attempts scored
- Number of bug reports filed
- Number of confusion reports

Record these in `docs/STAGING_SMOKE_RESULTS.md` as a new dated section at end of week.

---

## Known Staged Warnings (Expected, Not Alerts)

These will always appear in monitoring output this week:

1. **Stripe readiness fails** — `stripe_secret_key`, `stripe_price_id`, `stripe_webhook_secret` absent. Deferred by design.
2. **Analysis provider heuristic** — `analysis.sourceStatus=heuristic`. Beta-safe fallback.
3. **`verify_storage_policies` RPC missing** — optional; policy-name verification is manual. No impact on athletes.
4. **Print/PDF browser behavior** — may vary by browser; note but do not block on.
