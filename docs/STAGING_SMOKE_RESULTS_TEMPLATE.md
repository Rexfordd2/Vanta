# Staging Smoke Results Template

Use this sheet while executing the live smoke runbook.

- Runbook reference: `docs/LIVE_STAGING_SMOKE_RUNBOOK.md`
- RLS reference: `docs/RLS_AND_DATA_ACCESS_SMOKE.md`
- Date/time (start): `________________`
- Date/time (end): `________________`
- Build/commit: `________________`

## Failure Class Key

Use one of:
- `code`
- `env`
- `Supabase`
- `email provider`
- `storage/RLS`
- `Stripe-related`
- `process`

## Step Results Log

| Step Number | Area | Tester | Environment URL | Pass/Fail | Evidence / Link / Screenshot Note | Failure Class | Owner | Fix Applied | Retest Result | Final Status |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | Environment verification |  |  |  |  |  |  |  |  |  |
| 2 | Readiness endpoint verification |  |  |  |  |  |  |  |  |  |
| 3 | Demo mode verification |  |  |  |  |  |  |  |  |  |
| 4 | Auth signup/login/logout |  |  |  |  |  |  |  |  |  |
| 5 | Invite email flow |  |  |  |  |  |  |  |  |  |
| 6 | Reset password email flow |  |  |  |  |  |  |  |  |  |
| 7 | Athlete upload flow |  |  |  |  |  |  |  |  |  |
| 8 | Analysis persistence |  |  |  |  |  |  |  |  |  |
| 9 | Athlete history/result visibility |  |  |  |  |  |  |  |  |  |
| 10 | Coach roster update |  |  |  |  |  |  |  |  |  |
| 11 | Coach review/publish |  |  |  |  |  |  |  |  |  |
| 12 | Coach comment visibility |  |  |  |  |  |  |  |  |  |
| 13 | Report print/export |  |  |  |  |  |  |  |  |  |
| 14 | RLS/data-access matrix |  |  |  |  |  |  |  |  |  |
| 15 | Billing/checkout posture |  |  |  |  |  |  |  |  |  |
| 16 | Final go/no-go decision |  |  |  |  |  |  |  |  |  |

## Blockers Summary

| Blocker ID | Related Step | Description | Failure Class | Owner | ETA | Status |
|---|---|---|---|---|---|---|
| B-01 |  |  |  |  |  |  |
| B-02 |  |  |  |  |  |  |
| B-03 |  |  |  |  |  |  |

## Retest Summary

| Retest Round | Scope | Tester | Result | Notes |
|---|---|---|---|---|
| R1 |  |  |  |  |
| R2 |  |  |  |  |
| R3 |  |  |  |  |

## Final Sign-Off

- Decision: `GO / NO-GO`
- Decision owner: `________________`
- Date/time: `________________`
- Notes:
  - `________________`
  - `________________`
