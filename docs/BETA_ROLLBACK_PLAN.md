# Beta Rollback Plan

> **V1 note (2026-07-30):** Current production alias is https://vanta-beta.vercel.app @ app commit `5131dd45f722565188540b909b743ebded6d57a4` (`dpl_E3946V51VF5G7tB4gYwojCwa6S8m`). Rollback candidate: promote prior Production deploy `https://vanta-p8u8rr3co-athleteledger.vercel.app`. Full evidence: [`VANTA_V1_RELEASE_REPORT.md`](VANTA_V1_RELEASE_REPORT.md).

- **Phase:** 5 — Closed Beta Week 1
- **Trigger:** Use this plan when a stop condition is met (see `docs/BETA_COHORT_RUNBOOK.md` §8) or when any Critical-severity bug is confirmed.
- **Payment posture:** Stripe remains deferred throughout rollback — do not activate billing.
- **Last updated:** 2026-07-30

---

## 1. Stop Conditions Requiring Immediate Rollback

Invoke this plan immediately if any of the following is confirmed:

- Private video URL (`rep-videos` or `rep-thumbnails`) is accessible without authentication
- An athlete can read or modify another athlete's data (RLS bypass)
- Auth tokens appear in URLs, browser console, or error messages
- An unauthenticated user reaches `/app` or `/coach` without being redirected to `/login`
- A coach can write or delete data belonging to an athlete on a different team
- `/api/internal/readiness` returns `not_ready` (not `degraded`) with a known-good bearer
- Any unexplained Vercel deployment enters a crash-loop (health check returning non-200 repeatedly)

---

## 2. Immediate Response (First 5 Minutes)

1. **Notify cohort.** Send a brief message to all beta participants:
   > "We've identified an issue and are temporarily pausing the beta. You do not need to take any action. We'll update you within the hour."

2. **Do not deploy anything yet.** Gather evidence first.

3. **Capture evidence without printing secrets:**
   ```powershell
   $env:STAGING_BASE_URL = "https://vanta-beta.vercel.app"
   npm run smoke:staging
   node scripts/verify-origin-auth-db.mjs
   ```

4. **Check Supabase logs** (Dashboard → Database → Logs) for RLS policy rejections or unexpected access patterns.

5. **Check Vercel function logs** for the relevant route(s).

---

## 3. Rollback Decision Tree

```
Is the issue in application code (route, component, action)?
  YES → Revert to last known-good commit (see §4)
  NO  → Is the issue in a Supabase migration or RLS policy?
          YES → Contact owner; do NOT apply SQL changes without explicit approval (guardrail)
          NO  → Is the issue in a Vercel env var?
                  YES → Correct env var in Vercel Dashboard → redeploy (see §5)
                  NO  → Escalate to owner
```

---

## 4. Code Rollback Procedure

**Known-good commits (verified staging state):**

| Commit | Description | Verified |
|--------|-------------|---------|
| `8521a08` | docs: record Phase 4G-4K completion — Just Lift browser smoke PASS | Current HEAD — all gates PASS |
| `4cef701` | fix: include user_metadata.role when provisioning smoke accounts | Just Lift RLS smoke: 6/6 PASS |
| `3577334` | chore: restore staging smoke script | smoke:staging restored |

To revert to a prior commit:

```powershell
# Check current state first
git status -sb
git log --oneline -5

# Do NOT hard-reset or force-push without owner approval
# Create a revert commit instead:
git revert <bad-commit-sha>  # creates a new commit undoing that change
git push origin chore/source-control-stabilization
```

Then redeploy:

```powershell
vercel deploy --prod --yes
```

Post-rollback smoke:

```powershell
$env:STAGING_BASE_URL = "https://vanta-beta.vercel.app"
npm run smoke:staging
node scripts/staging-auth-rls-smoke.mjs
```

Expected: smoke exits 0 with PASS WITH STAGED ITEMS; RLS smoke 25 PASS / 0 FAIL.

---

## 5. Environment Variable Correction Procedure

If a bug is caused by a bad env var value in Vercel:

1. Go to Vercel Dashboard → Project → Settings → Environment Variables.
2. Identify the incorrect variable. Do not print or log its value.
3. Update the value.
4. Trigger a redeploy (Vercel Dashboard → Deployments → Redeploy, or `vercel deploy --prod --yes`).
5. Verify with:
   ```powershell
   $env:STAGING_BASE_URL = "https://vanta-beta.vercel.app"
   npm run smoke:staging
   ```

---

## 6. Database / RLS Issue Procedure

**Do not apply SQL changes without owner approval.** This is a hard guardrail.

If a database issue is suspected:

1. Confirm the hypothesis by running:
   ```powershell
   node scripts/staging-auth-rls-smoke.mjs
   node scripts/challenge-attempts-rls-smoke.mjs
   ```
2. If RLS policies are confirmed broken, document the exact policy name and failing test.
3. Stop cohort activity.
4. Escalate to owner with the exact failing test and the last known-good migration SHA.
5. Owner approves SQL fix before any `supabase db push` or MCP `execute_sql` is run.

---

## 7. Post-Rollback Checklist

Before re-opening the cohort after any rollback:

- [ ] `npm run smoke:staging` — PASS WITH STAGED ITEMS
- [ ] `node scripts/staging-auth-rls-smoke.mjs` — 25 PASS / 0 FAIL
- [ ] `node scripts/challenge-attempts-rls-smoke.mjs` — 6 PASS / 0 FAIL
- [ ] `/api/internal/readiness` with bearer returns `200` (not `not_ready`)
- [ ] Stop condition that triggered rollback is confirmed resolved
- [ ] Cohort participants notified that beta is resuming

---

## 8. Guardrails (Non-Negotiable During Rollback)

- Do NOT activate Stripe or billing during a rollback response.
- Do NOT weaken RLS policies to work around a bug.
- Do NOT hard-reset or force-push without explicit owner approval.
- Do NOT expose service-role keys or secrets in logs, chat, or commit messages.
- Do NOT apply new migrations to staging/production without RLS review and explicit owner approval.
- Do NOT reopen cohort access until all post-rollback checks pass.
