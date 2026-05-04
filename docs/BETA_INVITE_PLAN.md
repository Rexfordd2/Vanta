# Tiny Beta Invite Plan

- **Staging URL:** https://vanta-beta.vercel.app  
- **Cohort size:** **1 coach**, **3–5 athletes** (hard cap five athletes here).  
- **Billing:** Off. **Stripe:** deferred — do **not** test or enable.  

**Last updated:** 2026-05-04  

---

## Recommended Invite Order

1. **Coach first** — provisions trust path, roster visibility, and coach-side instrumentation.  
2. **Exactly one athlete** — validate the **first complete loop** (login → Music Bank → Metronome → Just Lift reporting) without parallel confusion.  
3. **Remaining athletes** — invite **after** the first athlete’s loop is verified successful (login, core flows OK, no red-stop conditions).

Avoid bulk-sending invites before the coach and first athlete have proven the environment.

---

## Athlete First-Session Checklist

Have the athlete confirm each step before moving on. If anything breaks, pause and **file bugs** (`docs/BETA_BUG_REPORT_TEMPLATE.md`).

| Step | Action | Success |
|------|--------|---------|
| 1 | **Login** (invite / magic link completed) | Lands on **`/app`** without error screens |
| 2 | **Open app** home | Nav works; session stable |
| 3 | **Add manual track** to Music Bank | Track appears usable |
| 4 | **Import Spotify track** | Import completes ; track usable |
| 5 | **Sync BPM** | BPM aligns with expectation for that title |
| 6 | **Run Metronome** | Playback / timing behaves |
| 7 | **Save attempt** (Metronome) | Persisted; revisitable |
| 8 | **Open Just Lift** (`/app/trials`) | Challenge cards visible |
| 9 | **Report** confusion / bugs | Operator logs in bug template |

(Optional same week: lifting video capture if athlete already trains with video.)

---

## Coach Checklist (First Session After Athlete Onboarding)

| Step | Action | Success |
|------|--------|---------|
| 1 | **Login** | Lands on **`/coach`** (or cohort landing) cleanly |
| 2 | **Verify roster** | Only **expected athletes** visible — **never** stray profiles |
| 3 | **Open one athlete** | Detail / session paths load |
| 4 | **Verify insights / read-only data** | Data matches athlete you selected; feels appropriate to coach-athlete boundary |
| 5 | **Try print/export** on **`/coach/review/[repId]`** *if available* | Note browser quirks; failures are bugs but not Stripe-related |

---

## Communication Snippet (Coach → Athletes)

Suggested short message:

> We’re testing a staging build ([vanta-beta](https://vanta-beta.vercel.app)), not billing. Spend ~15 minutes: log in, add a manual music track, import from Spotify, sync BPM, use the Metronome and save once, open Just Lift, and ping me anything confusing.

---

## Invite Technical Steps

Use `scripts/generate-invite-link.mjs` and flow from **`docs/BETA_COHORT_RUNBOOK.md` §3** — maintain `NEXT_PUBLIC_APP_URL=https://vanta-beta.vercel.app` for redirects.
