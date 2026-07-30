# Vanta — Live Beta Verification Log

> Purpose: Confirm the three critical founding cohort flows work end-to-end in a
> live production (or staging) environment before any coach is onboarded.
>
> Updated: July 30, 2026  
> Environment: Production alias `https://vanta-beta.vercel.app` (Vercel project `vanta`)  
> Tester: Cursor release agent (automated + browser MCP)  
> App URL: https://vanta-beta.vercel.app  
> Release commit: `5131dd45f722565188540b909b743ebded6d57a4`  
> Deployment: `dpl_E3946V51VF5G7tB4gYwojCwa6S8m`  
> Full report: [`VANTA_V1_RELEASE_REPORT.md`](VANTA_V1_RELEASE_REPORT.md)

**Launch-day procedure:** [`closed-beta-launch-runbook.md`](closed-beta-launch-runbook.md) (this file is evidence detail, not the step order).

Do not fill in the Evidence or Result columns speculatively. Only record what
actually happened. If a step cannot be executed yet (e.g. env vars not set),
mark it `BLOCKED` and note the blocker.

**Readiness checks (`GET /api/internal/readiness`):** When `INTERNAL_READINESS_SECRET`
is set, callers must send `Authorization: Bearer <same value>`. When it is
unset, the JSON route accepts any request (dev / trusted networks only). The
HTML panel at `/internal/readiness` is always gated by the same admin middleware
as other `/internal/*` routes (no query token).

---

## Global Prerequisites

| # | Prerequisite | How to confirm | Status |
|---|-------------|----------------|--------|
| P-01 | Supabase project live with all migrations applied | Run `node scripts/verify-storage.mjs`; expect exit 0 | **PASS** — storage verify exit 0; readiness `core_schema` + `analytics_table` ok |
| P-02 | `NEXT_PUBLIC_DEMO_MODE=false` **explicitly** in production | `GET /api/launch/status` → `demoMode === false` and `demoModeSetting === "false"` | **PASS** |
| P-03 | App deployed and reachable | `curl <APP_URL>/api/health` → `200` | **PASS** — `appVersion=5131dd4…` |
| P-04 | At least one coach account exists | Auth users with `app_metadata.role = "coach"` | **PASS** — role-workflow coach |
| P-05 | Athlete email available to invite | Real mailbox not yet registered | **PARTIAL** — invite SMTP provider failure |

---

## Flow 1 — Athlete Rep Upload

### Test Steps

| Step | Action | Actual result | Pass/Fail |
|------|--------|---------------|-----------|
| 1 | Log in as athlete | Playwright production-smoke signed in | **PASS** |
| 2–5 | Grade/upload path with fixture video | Upload progress UI appeared | **PASS** |
| 6–8 | Processing → graded | `/app/processing/a299231c-…` then `status=graded` | **PASS** |
| 9 | Result page | `/app/result/a299231c-…`; refresh preserved | **PASS** |
| 10 | DB/manifest | Grade manifest tag recorded in smoke report | **PASS** |

### Evidence

- [x] `tmp/production-smoke-result.json` (`smokeTest=PASS`, rep `a299231c-451c-4382-a498-779c42758b9e`)
- [x] Storage verification exit 0
- [x] Cross-user access denied for foreign rep

### Result

| | |
|-|-|
| **Outcome** | ☑ PASS |
| **Date/Time** | 2026-07-30T19:16Z–19:17Z |
| **Tester** | Playwright `@production-smoke` |
| **Notes** | Historical MediaPipe CDN CSP console errors blocked real pose WASM. Fixed by self-hosting `/mediapipe/*` + middleware exclusion; workflow completion alone is not pose-proven grading. Preview asset smoke: `tmp/mediapipe-preview-smoke-result.json` (commit `1d9f19b`). Live real-person pose proof still blocked pending authorized fixture. |

---

## Flow 2 — Coach Checkout (Stripe)

### Result

| | |
|-|-|
| **Outcome** | ☑ BLOCKED |
| **Date/Time** | 2026-07-30 |
| **Notes** | `billing.status=disabled`; Stripe keys unset (readiness WARN). Unit coverage via `npm run smoke:billing` PASS. Intentional deferral. |

---

## Flow 3 — Coach Invite → Athlete Signup → Dashboard Access

| Step | Actual result | Pass/Fail |
|------|---------------|-----------|
| Invite API send | `502` provider_failure / SMTP | **BLOCKED** |
| Invite duplicate | `409 already_invited` | **PASS** |
| Athlete `/app` home | role-workflow | **PASS** |
| Coach review → publish | `published=true` | **PASS** |
| Trial assign → proof | mission + retry IDs | **PASS** |
| Logout | session cleared | **PASS** |
| Password reset request | check-email + origin | **PASS** |

### Result

| | |
|-|-|
| **Outcome** | ☑ PARTIAL / email **BLOCKED** |
| **Date/Time** | 2026-07-30 |
| **Tester** | Playwright `@role-workflow` |
| **Notes** | Use `scripts/generate-invite-link.mjs` until SMTP restored. |

---

## Additional gates (V1 release)

| Gate | Result |
|------|--------|
| Incognito `/app` `/coach` `/internal` | **PASS** → `/login?next=…` |
| `/demo` with demoMode false | **PASS** → `/` |
| `/privacy` `/terms` | **PASS** |
| Analytics live persist | **PASS** |
| Zoom 200% horizontal overflow | **PASS** (`overflowX=false`) |
| Lighthouse a11y ≥90 | **BLOCKED** (tooling network error) |
| iPhone / Android matrix | **PENDING_MANUAL** |

---

## Signoff

| | |
|-|-|
| **Tester** | Cursor release agent |
| **Date** | 2026-07-30 |
| **Environment / commit SHA** | https://vanta-beta.vercel.app @ `5131dd45f722565188540b909b743ebded6d57a4` / `dpl_E3946V51VF5G7tB4gYwojCwa6S8m` |
| **Stripe mode used** | Deferred / disabled |
| **Overall** | **GO for V1 production alias** with Stripe + invite-email limitations — see `VANTA_V1_RELEASE_REPORT.md` |
