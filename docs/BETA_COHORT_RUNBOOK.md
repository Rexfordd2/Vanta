# Beta Cohort Runbook

- **Phase:** 5 — Closed Beta Cohort Execution
- **Cohort size:** 3–5 athletes, 1 coach
- **Duration:** 1 week
- **Payment posture:** No payment friction. Stripe is deferred. Do not enable billing.
- **Launch packet:** `docs/BETA_OPERATOR_SUMMARY.md`, `docs/BETA_COHORT_LAUNCH_CHECKLIST.md`, `docs/BETA_INVITE_PLAN.md`, `docs/BETA_DAILY_MONITORING_LOG.md`
- **Staging URL:** https://vanta-beta.vercel.app

**Last updated:** 2026-05-04

---

## 1. Cohort Definition

| Role | Count | How selected |
|------|-------|--------------|
| Coach | 1 | Trusted operator; already knows the product |
| Athlete | 3–5 | Recruited by coach from real training relationships; NOT cold-recruited |

Athlete prerequisites:
- Has a recent lift or movement they want analyzed
- Can complete a 10-minute onboarding walkthrough
- Available for a short debrief (async or live) at end of week

---

## 2. Pre-Cohort Checklist (Operator Actions)

Run these before inviting anyone:

- [ ] `npm run preflight:closed-beta` exits 0 (requires `SUPABASE_SERVICE_ROLE_KEY` in shell)
- [ ] `npm run smoke:staging` → PASS WITH STAGED ITEMS (4 PASS / ≤5 WARN / 0 FAIL)
- [ ] After smoke auth identities exist: `node scripts/challenge-attempts-rls-smoke.mjs` → 6 PASS / 0 FAIL (`challenge_attempts` RLS)
- [ ] Cumulative Music Bank + Just Lift + Metronome athlete smoke: latest section in [`STAGING_SMOKE_RESULTS.md`](STAGING_SMOKE_RESULTS.md) (operators copy PASS/FAIL into cohort notes)
- [ ] `/api/internal/readiness` with bearer returns `200` (staged warnings for billing are expected and acceptable)
- [ ] `node scripts/verify-storage.mjs` exits 0 — both buckets writable
- [ ] `node scripts/staging-auth-rls-smoke.mjs` → 25 PASS / 0 FAIL
- [ ] Vercel Production env contains: `NEXT_PUBLIC_ENABLE_GAME_MODE=true`
- [ ] Staging alias `https://vanta-beta.vercel.app` points to latest deploy with correct `appVersion`

---

## 3. Athlete Invite Sequence

For each athlete:

1. Obtain their email address.
2. Run:
   ```powershell
   $env:NEXT_PUBLIC_SUPABASE_URL   = "<value from .env.production.secure>"
   $env:SUPABASE_SERVICE_ROLE_KEY  = "<value from .env.production.secure>"
   $env:NEXT_PUBLIC_APP_URL        = "https://vanta-beta.vercel.app"
   node scripts/generate-invite-link.mjs --email <athlete-email> --coach-id <coach-uuid>
   ```
3. Verify safe-mode output shows:
   - `redirectToExactMatch=true`
   - `decodedRedirectToPathname=/invite/complete`
   - `decodedRedirectToCoachMatches=true`
4. Deliver the invite link to the athlete via a trusted channel (direct message, not bulk email).
5. Ask athlete to complete invite within 24 hours — Supabase OTP links expire.
6. Confirm DB artifact creation after acceptance:
   - `profiles` row exists
   - `athlete_profiles` row exists
   - active `team_athletes` row with `source=invite_accept`

---

## 4. Week-1 Focus Flows

Each athlete should attempt these flows in order:

| # | Flow | Success condition |
|---|------|-------------------|
| 1 | Login | Lands on `/app` without error |
| 2 | Upload | Video submitted, processing begins |
| 3 | Analysis result | Result visible on `/app/result/[repId]` |
| 4 | Coach review | Coach sees athlete in queue, publishes review |
| 5 | Just Lift | `/app/trials` loads, challenge cards render, attempt scores |
| 6 | Replay | `/app/compare/[repId]` or `/app/session/[sessionId]` loads |
| 7 | Report/export | Coach print/PDF action from `/coach/review/[repId]` |

---

## 5. Communication During the Week

- **Day 1:** Send invite + orientation message with flow list above.
- **Day 3:** Check-in message — ask athletes to note anything that felt confusing or broken.
- **Day 7:** Debrief — async form link (see `docs/BETA_FEEDBACK_FORM.md`) or 15-minute call.

---

## 6. Monitoring Responsibilities

See `docs/BETA_MONITORING_CHECKLIST.md` for the daily operator checklist.

Summary of what to watch:
- Vercel function error rates (auth, upload, analysis)
- Supabase auth logs for failed logins or anomalous JWT errors
- Storage upload success rate
- RLS-related 403 patterns in Supabase logs
- `/api/internal/readiness` — should remain non-`not_ready` throughout the week

---

## 7. End-of-Cohort Closeout

1. Collect all feedback form responses (see `docs/BETA_FEEDBACK_FORM.md`).
2. Triage all bugs filed against `docs/BETA_BUG_REPORT_TEMPLATE.md`.
3. Update `docs/STAGING_SMOKE_RESULTS.md` with any new evidence gathered.
4. Decide: proceed to wider beta, iterate first, or hold.
5. If proceeding: do not open billing or remove payment deferral until Stripe activation is explicitly approved by owner.

---

## 8. Stop Conditions

**Tiny beta cohort activity stops immediately** (pause invites, freeze non-essential use, notify owner, follow `docs/BETA_ROLLBACK_PLAN.md`) if **any** of the following is **confirmed**:

- Wrong athlete sees another athlete's data (RLS / isolation failure)
- Private uploaded audio or video becomes publicly visible or reachable without proper authorization
- Invite or auth breaks for the cohort overall (invite completion / login materially blocked)
- Upload or storage is broken **for more than one distinct user** at the same time
- Coach can see unrelated athletes outside the expected roster relationship
- Payment or billing appears unexpectedly while billing is deliberately disabled / Stripe deferred
- App hard-crashes on a **core** flow — login; Music Bank manual + Spotify/BPM paths; Metronome run + save attempt; coach roster access

Triggers that overlap with infra hardening:

- Any private media URL exposed to unrelated or unauthenticated users
- Auth tokens exposed in URLs, logs, or user-visible error surfaces
- Readiness endpoint returns `not_ready` (with valid bearer checks), not merely `degraded`
- Deploy health regressions sustained (non-200 where expected)
- A coach can modify data for athletes who are clearly not theirs

Rollback procedure: **`docs/BETA_ROLLBACK_PLAN.md`**.
