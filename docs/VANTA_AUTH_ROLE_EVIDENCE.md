# Vanta Auth & Role Evidence

> **Audit date:** 2026-07-30  
> **Environment:** staging / closed-beta (`NEXT_PUBLIC_APP_URL` → `vanta-beta` / preview alias)  
> **Secrets:** never printed; credentials not stored in this document.

---

## Verdict

**PASS (code + automated gates)** for authentication surfaces, JWT role gating, and independent server-action role checks.  
**PARTIAL** for live invite/password-reset **inbox** delivery — see `docs/VANTA_EMAIL_DELIVERY_CHECKLIST.md`.

Overall auth/role release call for this pass: see final return in the operator summary (GO / NO-GO).

---

## Test users (by role — no credentials)

| Role | Email pattern used | Purpose |
|------|--------------------|---------|
| Athlete | `role-athlete-<stamp>@vanta.test` | Route home `/app`, denied `/coach` + `/internal`, logout, result after publish |
| Coach | `role-coach-<stamp>@vanta.test` | Route home `/coach`, denied `/internal`, review/override, invite API, roster |
| Admin | `role-admin-<stamp>@vanta.test` | Route home `/internal`, diagnostics dashboard |
| Invite target | `role-invite-<stamp>@vanta.test` | Invite send + duplicate `409` |
| Staging RLS (pre-existing) | `athlete-smoke@vanta.test`, `coach-smoke@vanta.test`, `athlete-unrelated-smoke@vanta.test`, `coach-unrelated-smoke@vanta.test` | `scripts/staging-auth-rls-smoke.mjs` matrix |
| Preview smoke | `preview-smoke-test@vanta.local` (env) | Athlete upload smoke only |

Passwords are ephemeral (generated per run) and **not** recorded here.

---

## Authentication matrix

| Flow | Implementation | Evidence |
|------|----------------|----------|
| Signup | `signupAction` → Auth `signUp` + service-role `app_metadata.role` + profiles | Unit: `src/tests/signup-action.test.ts`; UI errors for rate-limit / invalid-email |
| Login | `loginAction` → `signInWithPassword` → `roleHome` or validated `next` | Middleware unit tests; Playwright role homes |
| Logout | `logoutAction` → `signOut` → `/` | Playwright `logout_athlete` |
| Session refresh | Middleware `getUser()` + cookie `setAll` | Code path in `src/middleware.ts` / `src/lib/supabase/ssr.ts` |
| Forgot password | `requestPasswordResetAction` → always `/login?message=check-email` | Playwright `forgot_password_request` |
| Reset password | Callback → `/login/reset-password` + `updatePasswordAction` | Link origin via Admin `generateLink` (`password_reset_link_origin`) |
| Invite acceptance | `/invite/complete` hydrator + `acceptInviteAction` | Unit: `invite-accept-action.test.ts`; expired UI Playwright |
| Expired invite | Callback/OTP failure → `/invite?error=session-expired` | Playwright `expired_invite_handling` |
| Duplicate invite | `POST /api/invite` → `409 already_invited` / `already_connected` | Playwright `invite_duplicate` |
| Safe redirect | `next` must start with `/` and not `//` | Playwright `safe_redirect`; callback `safeNext` |
| Email confirmation | Signup handles session-now **or** `check-email` | Unit signup tests; local `enable_confirmations` may differ from prod |

---

## Roles

| Role | JWT source of truth | Home |
|------|---------------------|------|
| athlete | `app_metadata.role` only. `user_metadata.role` is ignored. | `/app` |
| coach | same | `/coach` |
| admin | same (`sessionHasAdminRole`) | `/internal/dashboard` |

Missing, unknown, or user-editable claims do not grant a role. `profiles.role` is not a route or RLS authorization source. `current_user_role()` uses JWT `app_metadata.role`. Client updates cannot change `profiles.role` or attach `team_coaches` membership; that lock is migration `20261102194500_lock_profile_role_and_team_membership.sql` and is not a production deploy by itself.

Self-signup allows **athlete** and **coach** only. Admin is granted via Admin API / Dashboard.

---

## Authorization matrix

| Rule | Gate | Evidence |
|------|------|----------|
| Unauthenticated cannot access `/app`, `/coach`, `/internal` | Middleware | Unit + Playwright |
| Athletes cannot access coach or internal | Middleware role mismatch → `/app` | Unit + Playwright |
| Coaches cannot access internal | Middleware → `/coach` | Unit + Playwright |
| Admins can access internal diagnostics | Middleware + dashboard actions `sessionHasAdminRole` | Playwright |
| Coach access requires explicit team relationship | `verifyCoachCanAccessAthlete` + RLS | Playwright deactivate roster; staging RLS smoke |
| Removing relationship removes access | `team_athletes.is_active=false` | Playwright `relationship_removed` |
| Server actions validate role + ownership | `getAuthenticatedCoach` requires coach; `tryAthleteAuth` requires athlete; review/video ownership checks | Code + unit/e2e |
| UI hiding is not authorization | Documented; server/middleware/RLS are SoT | This doc + coach/athlete action guards |

---

## Commands run

| Command | Purpose |
|---------|---------|
| `npm test` | Unit/integration including auth middleware, signup, invite, coach review |
| `npm run type-check` | Type safety |
| `npx playwright test e2e/role-workflow.spec.ts` | Staging browser role workflow |
| `node scripts/staging-auth-rls-smoke.mjs` | Coach/athlete RLS matrix (when env present) |

Artifact: `tmp/role-workflow-result.json`

---

## Gaps / follow-ups

1. Live mailbox proof for invite + reset emails (ops) — checklist separate.
2. Full PKCE invite-accept browser loop still depends on email link delivery.
3. Session refresh is middleware-proven, not a dedicated Playwright timer test.
