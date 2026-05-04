# Tiny Beta — Cohort Launch Checklist

- **Staging:** https://vanta-beta.vercel.app  
- **Cohort:** 1 coach, 3–5 athletes — **never** expand beyond **5 athletes** in this phase.  
- **Billing:** **Disabled.** Stripe — **do not activate.**  
**Last updated:** 2026-05-04  

---

## A. Preconditions (Governance)

- [ ] Ops owner acknowledges **tiny beta GO** posture.  
- [ ] Coaches and athletes understand this is **not** a billing test.  
- [ ] Invite list is finalized (coach + athlete emails secured).  

---

## B. Repo / Deploy Alignment

- [ ] Staging hostname resolves to beta deploy (prefer alignment with staging runtime `2c4884b`).  
- [ ] Vercel production env excludes any surprise billing-enable flags for this cohort (billing remains disabled by product decision).  

---

## C. Automated Gates (Machine)

Run locally from repo root after `npm install`:

```powershell
npm test
npm run build
npm run type-check
$env:STAGING_BASE_URL = "https://vanta-beta.vercel.app"
npm run smoke:staging
npm run music-tracks:rls-smoke
npm run music-upload:smoke
node scripts/challenge-attempts-rls-smoke.mjs
```

- [ ] `npm test` — exit 0  
- [ ] `npm run build` — succeeds  
- [ ] `npm run type-check` — exit 0  
- [ ] `npm run smoke:staging` — **PASS WITH STAGED ITEMS** (or current documented acceptable posture); **stop** if new FAIL regressions vs baseline  
- [ ] `npm run music-tracks:rls-smoke` — all checks pass  
- [ ] `npm run music-upload:smoke` — all checks pass  
- [ ] `node scripts/challenge-attempts-rls-smoke.mjs` — 6 PASS / 0 FAIL (or documented equivalent)  

If any gate fails unexpectedly, **do not send invites** until fixed or explicitly waived by owner.

---

## D. Security & Privacy (Do Not Invite Without)

- [ ] No intentional widening of cohort beyond **5 athletes**.  
- [ ] Operators will **not** share private media URLs in public channels.  
- [ ] **RLS/auth** anomalies in recent logs — investigated or noted with owner sign-off.

---

## E. Participant Materials Ready

- [ ] `docs/BETA_INVITE_PLAN.md` — shared with operators.  
- [ ] `docs/BETA_OPERATOR_SUMMARY.md` — internal operator read-through.  
- [ ] `docs/BETA_FEEDBACK_FORM.md` — ready for pulse / week close.  
- [ ] Bug path: `docs/BETA_BUG_REPORT_TEMPLATE.md`.

---

## F. Immediate Stop Conditions Reminder

**Stop the beta immediately** if any of:

- Wrong athlete sees another athlete’s data.  
- Private uploaded audio/video is publicly reachable.  
- Invite/auth fundamentally broken for the cohort.  
- Upload/storage broken for **>** 1 user (simultaneously affected).  
- Coach sees unrelated athletes.  
- Payment/billing appears unexpectedly.  
- Hard crash on core flow (login, Music Bank loop, Metronome save, coach roster).  

Procedure: **`docs/BETA_ROLLBACK_PLAN.md`**.
