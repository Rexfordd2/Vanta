# Vanta Closed Beta Readiness Audit

> Updated: April 27, 2026  
> Scope: closed-beta hardening pass after MVP4 coach beta loop completion

---

## 1) MVP Status Snapshot

### Code scope status

- **MVP1 Core Analyzer:** implemented and previously validated.
- **MVP2 Load/Velocity:** implemented and previously validated (note live velocity confidence still depends on upstream motion data quality).
- **MVP3 Coach Layer:** implemented and previously validated.
- **MVP4 Coach Dashboard:** implemented in prior pass (athlete detail, deterministic dashboard stats, published-only coach feedback visibility, review/publish polish, report preview + print-to-PDF).
- **MVP5:** intentionally **deferred** (not in this readiness pass).

### What this pass is for

This pass does **not** add major product features. It prepares existing MVP1-4 behavior for real staging/production-like smoke execution by confirming environment, auth, RLS/storage, email, and operator diagnostics readiness.

---

## 2) Readiness Split: Code vs Live Infrastructure

## A. Code Readiness (build/test/product behavior)

Current code readiness is **high** for closed beta:

- MVP1-4 flows are implemented.
- Prior pass validation completed:
  - `npm test` passed (484 tests).
  - `npm run build` passed.
- Coach flow behavior required for beta exists:
  - invite + accept path,
  - coach review/publish path,
  - athlete-visible coach comments gated to published/reviewed results,
  - browser print/export for coach report preview.

Code-ready means the implemented flows are available in the app. It does **not** by itself guarantee deployed environment correctness.

## B. Live Infrastructure Readiness (deployment/auth/data dependencies)

Infrastructure readiness is **conditional** and must be proven in staging/prod-like environment before external beta usage:

- Supabase project alignment (`NEXT_PUBLIC_SUPABASE_URL` + deployed project consistency).
- Auth redirect URL correctness (callback, invite, reset-password).
- Service-role server wiring for invite/admin/event paths.
- RLS/storage policy behavior with real JWT sessions (not only service-role probes).
- Email delivery reliability for invite/reset flows.
- Readiness diagnostics endpoint and operator preflight signals.
- Optional system gates (analytics ingestion, Stripe billing mode) configured intentionally.

Infrastructure-ready means environment, policy, and provider integrations behave correctly under real deployed conditions.

---

## 3) Required Live Systems Checklist

Use this table as the minimum closed-beta systems inventory.

| System | Required for closed beta | Ready state definition | If not ready |
|---|---|---|---|
| Supabase auth | Yes | Login/signup/session/callback succeed for athlete + coach roles | Block launch |
| Supabase database | Yes | Core schema + write paths reachable in deployed project | Block launch |
| Supabase storage bucket | Yes | `rep-videos`/`rep-thumbnails` exist, private, and real upload flow works | Block launch |
| RLS policies | Yes | Real athlete/coach JWT flows can read/write expected rows; unauthorized access blocked | Block launch |
| Email delivery | Yes | Invite + reset emails are delivered and links resolve correctly | Block launch |
| Invite accept flow | Yes | Coach invite -> athlete accept -> role/team linkage complete | Block launch |
| Password reset | Yes | Forgot-password email and reset callback complete with new login success | Block launch |
| Analysis pipeline | Yes | Upload/process/result path completes for real staging data | Block launch |
| Coach review/publish | Yes | Pending rep appears, review saves, publish state persists | Block launch |
| Coach comments | Yes | Coach comments persist; athlete sees comments only on published/reviewed results | Block launch |
| Report print/export | Yes | Coach report preview prints and saves clean PDF without leaking private URLs | Block launch |
| Analytics/events | Optional for day-0; recommended | `/api/events` available and rows persist to `analytics_events` | Allowed to defer if intentionally disabled |
| Stripe/billing | Optional for day-0 | Either fully staged (keys + webhook + price) or explicitly disabled with manual onboarding | Allowed to defer if intentionally disabled |

---

## 4) Known Blockers and Constraints

These conditions must be explicitly acknowledged before smoke sign-off:

1. **Demo mode must be false**
   - `NEXT_PUBLIC_DEMO_MODE` must be explicit string `"false"` in staging/prod-like deployment.
2. **Stripe must be staged or disabled intentionally**
   - Partial Stripe wiring is not acceptable; use either complete staging setup or keep checkout gated off.
3. **Live E2E has not yet been executed in this pass**
   - Prior local code verification is strong, but deployed closed-loop verification is still required.
4. **Velocity quality depends on upstream motion data quality**
   - Velocity/UI can function, but data trust depends on input capture fidelity and upstream analysis quality.

---

## 5) What Can Be Beta-Tested Now vs Deferred/Hidden

### Beta-test now

- Full coach-led loop (invite -> athlete upload -> coach review/publish -> athlete feedback visibility).
- Athlete result/progress surfaces for MVP1-4 scope.
- Coach dashboard/athlete detail/review queue behavior and deterministic summary metrics.
- Coach report preview and browser print-to-PDF export.
- Password reset and invite acceptance under real auth.

### Hide or defer (do not expand in this pass)

- MVP5 scope.
- Gamification.
- Paid LLM/API coaching features.
- Any architecture rewrite.
- Self-serve billing if Stripe is not fully staged (use manual onboarding fallback).

---

## 6) Exact Staging Smoke Checklist (Closed Beta Hardening)

Run in a staging/prod-like deployment with real Supabase/Auth/Storage wiring and real email delivery.  
Record pass/fail evidence for each step.

### Phase 0: Environment and diagnostics gate

1. Confirm deployed env has:
   - `NEXT_PUBLIC_DEMO_MODE="false"`
   - valid Supabase URL/anon key
   - server-only `SUPABASE_SERVICE_ROLE_KEY`
   - `NEXT_PUBLIC_APP_URL` exact deployed origin.
2. Open `/api/health` -> must return healthy response.
3. Open `/api/launch/status` -> confirm demo mode false and deployment wiring is present.
4. Open `/api/internal/readiness` (with bearer secret if configured) -> no critical failures.
5. If using operator scripts, run preflight (`preflight:closed-beta` or equivalent) and require GO status before invites.

### Phase 1: Auth and email readiness

6. Signup/login test for athlete and coach test accounts.
7. Password reset test end-to-end:
   - request reset email,
   - open link,
   - set new password,
   - login with new password.
8. Coach invite test:
   - send invite to fresh email,
   - confirm email received,
   - open invite link/callback,
   - complete accept flow,
   - verify role/session and access.

### Phase 2: RLS/storage/data-path readiness

9. Athlete (real JWT, not service role) uploads clip from capture flow.
10. Confirm processing completes and result page loads for that rep.
11. Validate row/bucket expectations:
   - capture/analyze data persisted,
   - storage object path exists in expected private bucket,
   - no unauthorized cross-user data access observed.
12. Confirm rep appears in coach surfaces (roster/review queue) with correct athlete mapping.

### Phase 3: Coach review/publish/comments/report loop

13. Coach opens pending rep review screen.
14. Coach adds comment and verifies persistence after refresh.
15. Coach publishes review (approve or override), verify publish state persists.
16. Athlete opens the same result and verifies:
   - published feedback visible,
   - unpublished/private comments not leaked.
17. Coach opens report preview and performs browser print/save PDF.
18. Validate PDF output quality and privacy expectations (no raw private video URL leakage).

### Phase 4: Optional systems and operator verification

19. Analytics check (if enabled):
   - client events reach `/api/events`,
   - rows appear in `analytics_events`.
20. Billing check:
   - if enabled, run staged Stripe checkout + webhook delivery test;
   - if disabled, verify billing UI is hidden and manual onboarding path is documented.

### Smoke pass criteria

- All Phase 0-3 steps pass.
- No auth-gate bypass (logged-out or wrong-role users cannot access protected routes).
- Invite/reset emails work with correct callback targets.
- Real upload/review/publish loop completes without dead ends.
- Any optional deferred systems (analytics/Stripe) are explicitly marked disabled with fallback operations.

---

## 7) Audit Conclusion

- **Code readiness:** MVP1-4 is ready for closed-beta smoke; MVP5 remains deferred.
- **Infrastructure readiness:** requires execution evidence from the exact staging smoke checklist above.
- **Launch posture:** proceed with closed-beta smoke only after Phase 0 gates pass and demo mode is explicitly off.
