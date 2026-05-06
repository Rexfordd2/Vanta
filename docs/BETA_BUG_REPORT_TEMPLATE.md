# Beta Bug Report Template

- **Phase:** 5 — Closed Beta Week 1
- **How to use:** File one report per distinct bug. Copy this template into a new entry in `docs/BETA_BUG_REPORTS.md` (create that file if it does not exist) or track in your preferred tool. Date and initial each report.
- **Last updated:** 2026-05-02

---

## Bug Report

**Report ID:** `BUG-<sequential-number>` (e.g. `BUG-001`)
**Date filed:** `YYYY-MM-DD HH:MM -07:00`
**Filed by:** (operator / athlete-smoke / coach-smoke / athlete name)
**Severity:** Critical / High / Medium / Low

---

### Summary

One-line description of the bug.

---

### Flow

Which beta focus flow does this affect?

- [ ] Login / onboarding
- [ ] Upload
- [ ] Analysis result
- [ ] Coach review
- [ ] Just Lift
- [ ] Replay
- [ ] Report / export
- [ ] Other: ___

---

### Steps to reproduce

1. (Start state — e.g. signed in as athlete, on `/app`)
2. (Action taken)
3. (Observed result)

---

### Expected behavior

What should have happened instead?

---

### Actual behavior

What happened? Include exact error messages, page titles, or UI text if visible.

---

### Environment

- URL: `https://vanta-beta.vercel.app`
- Browser: (Chrome / Safari / Firefox / other)
- Device: (desktop / mobile / tablet)
- Account role: (athlete / coach)

---

### Screenshots or logs

Attach screenshot paths or paste relevant log lines (strip any tokens/secrets before pasting).

---

### Severity rationale

| Severity | Definition |
|----------|------------|
| Critical | Data leakage, auth bypass, private video exposed, RLS bypass, app unusable for all users |
| High | Core flow broken for one or more users (upload fails, analysis never returns, invite broken) |
| Medium | Flow partially broken or significantly confusing; workaround exists |
| Low | Minor UX confusion, cosmetic issue, or copy problem |

---

### Resolution

**Status:** Open / In triage / Fixed / Won't fix / Deferred
**Fix commit:** (if resolved)
**Notes:**

---

## Filing guidelines

- Do not file Stripe or billing failures as bugs this week — they are intentionally deferred.
- Do not file `analysis.sourceStatus=heuristic` as a bug — expected.
- Do not file readiness-endpoint `401` without a bearer as a bug — expected.
- Do file any of the following as Critical immediately:
  - Athlete can see another athlete's video or analysis
  - Unauthenticated user reaches `/app` or `/coach`
  - Private video URL appears in page source without auth
  - Coach can modify data for an athlete on a different team
