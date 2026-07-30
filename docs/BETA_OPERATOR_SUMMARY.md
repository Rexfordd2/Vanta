# Tiny Beta Operator Summary

> **HISTORICAL / SUPERSEDED (2026-07-30):** Runtime and GO/NO-GO for V1 are recorded in [`VANTA_V1_RELEASE_REPORT.md`](VANTA_V1_RELEASE_REPORT.md). This summary retains cohort operating notes from the earlier tiny-beta period and must not be treated as the current release authority.

- **Staging URL:** https://vanta-beta.vercel.app  
- **Cohort posture:** Tiny beta cohort is **GO** — 1 coach, **3–5 athletes only**. Do **not** widen beyond this band.  
- **Verified staging revision (runtime):** `2c4884b` — prefer this deploy alignment when auditing production traffic.  
- **Docs tip baseline:** `9e313a7`  
- **Payment posture:** Stripe is **deferred**. Billing stays **disabled**. Do **not** start Stripe or enable billing for this cohort.

---

## Who to Invite

| Role | Count | Notes |
|------|-------|-------|
| Coach | **1** | Trusted; runs roster and coach UI checks. |
| Athletes | **3–5** | Real training relationships with the coach; not cold outreach. |

Recruit athletes the coach trusts to report bugs and confusion quickly.

---

## What to Test (Athlete Focus)

Confirm these flows during the cohort (mirror `docs/BETA_INVITE_PLAN.md`):

1. Login and land on `/app`.  
2. **Music Bank — manual track** (add/track in bank).  
3. **Spotify import** into the bank or session flow where applicable.  
4. **Sync BPM** with imported or manual titles.  
5. **Metronome** — run and **save attempt**.  
6. **Just Lift** (`/app/trials`) — challenge cards load; score attempts.  

Also encourage **lifting capture / upload** where athletes already train with video — but prioritize the music-centric loop above since it is pre-verified in staging.

Coach should validate roster, athlete drill-down, read-only/coach-visible insights surfaces, and **print/export from `/coach/review/[repId]`** when available (`docs/BETA_INVITE_PLAN.md` coach checklist).

---

## What Not to Test

- **Stripe**, checkout, subscriptions, receipts, plan changes — **billing is off**.  
- **Payment or paywalls** surfaced in UI — flag as Critical if anything billing-like appears unexpectedly.  
- **Stress / load** beyond the tiny cohort — not a scalability exercise.  
- **Sharing URLs** to private uploads outside the cohort — privacy is a guardrail; do not widen access.  
- **Auth/RLS experiments** — do not loosen policies or weaken auth flows to “help” testers.

Operators should record **skipped or partial checks** honestly (see known limitations).

---

## Known Limitations (This Beta)

| Area | Limitation |
|------|------------|
| Billing | Deferred; Stripe not in scope for this cohort. |
| Browser file picker MP3 upload | Operator path not fully exercised with real picker in-browser — optional follow-up smoke. |
| Coach browser flows | Insight and **isolation between athletes** validated manually by operator when possible; automate later. |
| Print / export | `/coach/review/[repId]` print/export varies by browser; treat as exploratory, not a gate. |

---

## Daily Monitoring Commands

Run from the repo root — see full detail in `docs/BETA_MONITORING_CHECKLIST.md`.

```powershell
$env:STAGING_BASE_URL = "https://vanta-beta.vercel.app"

npm run smoke:staging
npm run music-tracks:rls-smoke
npm run music-upload:smoke
node scripts/challenge-attempts-rls-smoke.mjs   # equivalent to challenge-attempts RLS verification
```

For `/api/internal/readiness`, supply `INTERNAL_READINESS_SECRET` exactly as documented in deployment env docs (never commit secrets).

Additionally: scan **Vercel** function logs, **Supabase** Auth / Database / Storage logs per `docs/BETA_MONITORING_CHECKLIST.md`. Paste daily summary fields into `docs/BETA_DAILY_MONITORING_LOG.md`.

---

## Stop Conditions — Beta Stops Immediately

Beta activity **halts**, cohort is notified, and the owner engages **rollback** procedures if **any** of these is confirmed:

1. Wrong athlete sees another athlete’s data.  
2. Private uploaded **audio or video** becomes **publicly** visible or accessible without authorization.  
3. **Invite or auth** is broadly broken for the cohort (cannot sign in complete invite flow reliably).  
4. **Upload or storage** is broken for **more than one** distinct user at the same time.  
5. Coach can **see or act on unrelated athletes** (outside their roster/team expectation).  
6. **Payment or billing** UX appears unexpectedly.  
7. App **hard-crashes** on a **core** athlete or coach flow (login, Music Bank loop, Metronome save, coach roster).

Overlap with runbook wording: see also `docs/BETA_COHORT_RUNBOOK.md` §8 and escalation table in `docs/BETA_MONITORING_CHECKLIST.md`.

---

## Rollback Procedure

Follow **`docs/BETA_ROLLBACK_PLAN.md`** — do **not** enable billing during rollback decisions.

---

## Bug Reporting Procedure

1. One bug per incident; copy **`docs/BETA_BUG_REPORT_TEMPLATE.md`**.  
2. Prefer **`docs/BETA_BUG_REPORTS.md`** (create if missing) or your internal tracker.  
3. **Critical**: data bleed, exposed media URLs, auth breaks — page the owner immediately.  
4. Do **not** direct athletes to expose private media in bug reports — describe reproduction with **neutral text** only.

---

## Feedback Collection

Pulse and end-of-week: questions in **`docs/BETA_FEEDBACK_FORM.md`**.

---

## Launch Checklists

| Document | Purpose |
|----------|---------|
| `docs/BETA_COHORT_LAUNCH_CHECKLIST.md` | Gates before inviting anyone. |
| `docs/BETA_INVITE_PLAN.md` | Order of invites + first-session steps. |
| `docs/BETA_MONITORING_CHECKLIST.md` | Daily dashboards + escalation. |
| `docs/BETA_DAILY_MONITORING_LOG.md` | Running dated log rows. |

**Last updated:** 2026-05-04
