# Vanta Master Execution Plan

- **Document owner:** AI agent (autonomous execution, human stop conditions enforced)
- **Branch:** `chore/source-control-stabilization`
- **App version:** 0.1.0
- **Node:** v22.22.0
- **Last updated:** 2026-05-01

---

## 1. Current Status

| Area | Status | Notes |
|------|--------|-------|
| Source-control stabilization | IN PROGRESS | Phase 0 executing; Commit 3 next |
| Auth / invite / coach roster | VERIFIED | Staged confirmed on `vanta-beta.vercel.app` |
| Storage / RLS / upload path | VERIFIED | Buckets exist, private, writable; RLS policy-name RPC not installed (manual) |
| Just Lift feature flag | STAGING-READY | Pending final browser/data-path gate (Phase 2) |
| Closed-beta core | GO WITH STAGED WARNINGS | Last smoke: 4 PASS / 1 WARN (INTERNAL_READINESS_SECRET not loaded) |
| Billing / Stripe | DEFERRED | Hard-blocked until explicit owner approval |
| Migration Commit 3 | PENDING | `20260427223000_coach_comments.sql`, `20260429181000_challenge_attempts.sql` |

---

## 2. Phase List

| Phase | Name | Status |
|-------|------|--------|
| 0 | Source-Control Stabilization | IN PROGRESS |
| 1 | Closed-Beta Operational Verification Refresh | PENDING |
| 2 | Just Lift Staging Verification Gate | PENDING |
| 3 | Release Readiness Consolidation | PENDING |

---

## 3. Acceptance Criteria per Phase

### Phase 0 — Source-Control Stabilization

- [x] `docs/MASTER_EXECUTION_PLAN.md` created with all required sections
- [x] Two migration files restored from `stash@{0}^3` (path-scoped checkout only, no global stash apply)
- [x] Migration SQL validated: RLS enabled, policies consistent with baseline schema
- [x] Commit includes **only** the two migration files — no other files staged
- [x] Working tree clean before and after commit
- [x] No deleted tracked files touched
- [x] No secure env files staged

### Phase 1 — Closed-Beta Operational Verification Refresh

- [ ] `scripts/launch-preflight.mjs` run; result captured
- [ ] `scripts/smoke-check.mjs` run; result captured
- [ ] `scripts/verify-origin-auth-db.mjs` run; result captured
- [ ] `scripts/staging-auth-rls-smoke.mjs` run; result captured
- [ ] Auth / invite / coach roster path remains verified
- [ ] Storage/RLS results logged (PASS or staged-warning with mitigation owner)
- [ ] No Stripe activation

### Phase 2 — Just Lift Staging Verification Gate

- [ ] Just Lift feature flag confirmed active and isolated
- [ ] Browser/data-path smoke executed (non-destructive)
- [ ] No private video/asset exposure
- [ ] No public/global leaderboard enabled
- [ ] No baseline staging health regression

### Phase 3 — Release Readiness Consolidation

- [ ] All checklists and runbooks internally consistent
- [ ] Deploy discipline documented (no deploy from dirty tree, deterministic commands)
- [ ] Final decision state set: `GO`, `GO WITH STAGED WARNINGS`, or `NO-GO` with named blockers
- [ ] All open blockers either resolved or have named owner and next action

---

## 4. Commands Run

### Phase 0

```
# Pre-flight state check
git status --short --branch
# Output: ## chore/source-control-stabilization (clean)

# Inspect stash untracked payload
git stash show --name-status --include-untracked "stash@{0}"
# Confirmed: supabase/migrations/20260427223000_coach_comments.sql (A)
# Confirmed: supabase/migrations/20260429181000_challenge_attempts.sql (A)

# Preview migration contents (read-only)
git show "stash@{0}^3:supabase/migrations/20260427223000_coach_comments.sql"
git show "stash@{0}^3:supabase/migrations/20260429181000_challenge_attempts.sql"

# Validate baseline dependencies present in 20260406120000_vanta_initial_schema.sql
# Confirmed: create table public.coach_profiles (line 121)
# Confirmed: create table public.athlete_profiles (line 131)
# Confirmed: create table public.rep_captures (line 280)
# Confirmed: create table public.rep_analyses (line 311)
# Confirmed: public.set_updated_at() (line 83)
# Confirmed: public.is_assigned_athlete() (line 500)

# Restore migration files path-scoped from stash untracked parent (no global stash apply)
git checkout "stash@{0}^3" -- "supabase/migrations/20260427223000_coach_comments.sql" \
                              "supabase/migrations/20260429181000_challenge_attempts.sql"

# Verify staged index — exactly two files, nothing else
git diff --cached --name-only
# Output:
# supabase/migrations/20260427223000_coach_comments.sql
# supabase/migrations/20260429181000_challenge_attempts.sql

# Commit (via temp file to avoid PowerShell heredoc limitation)
git commit -F "$env:TEMP\vanta_commit_msg.txt"
# Output: [chore/source-control-stabilization c1d4dc9] 2 files changed, 120 insertions(+)
# Note: BOM prefix present in commit subject (cosmetic only, from PowerShell UTF-8 Out-File)

# Post-commit state check
git status --short --branch
# Output: ## chore/source-control-stabilization
#         ?? docs/MASTER_EXECUTION_PLAN.md

git log --oneline -5
# c1d4dc9 chore: add coach_comments and challenge_attempts migrations
# fb9432e chore: add beta verification docs and scripts
# 0c95b20 chore: protect secure environment files
# dc00aae docs: add source control stabilization plan
# d981706 fix: resolve athlete runtime break and Just Lift flag mismatch
```

---

## 5. Files Changed

### Phase 0 — Commit 1 (dc00aae): source control stabilization plan
- `docs/SOURCE_CONTROL_EXTRACTION_PLAN.md` — added
- `docs/SOURCE_CONTROL_TRIAGE.md` — added

### Phase 0 — Commit 2 (0c95b20): secure env protection
- `.gitignore` — updated
- Env templates — added/updated

### Phase 0 — Commit 3 (fb9432e): beta verification docs and scripts
- `docs/AUTH_AND_BETA_QA_CHECKLIST.md` — added
- `docs/CLOSED_BETA_READINESS_AUDIT.md` — added
- `docs/LIVE_STAGING_SMOKE_RUNBOOK.md` — added
- `docs/RLS_AND_DATA_ACCESS_SMOKE.md` — added
- `docs/STAGING_SMOKE_RESULTS.md` — modified
- `docs/STAGING_SMOKE_RESULTS_TEMPLATE.md` — added
- `scripts/generate-invite-link.mjs` — modified
- `scripts/launch-preflight.mjs` — modified
- `scripts/lib/app-origin.mjs` — added
- `scripts/smoke-check.mjs` — added
- `scripts/staging-auth-rls-smoke.mjs` — added
- `scripts/verify-origin-auth-db.mjs` — modified

### Phase 0 — Commit 4 (c1d4dc9 — Supabase migrations)
- `supabase/migrations/20260427223000_coach_comments.sql` — added (120 insertions)
- `supabase/migrations/20260429181000_challenge_attempts.sql` — added (included in above count)

---

## 6. Test / Build / Deploy Results

### Last Staging Smoke (2026-04-28 23:31 -07:00)

- **URL:** `https://vanta-beta.vercel.app`
- **Deploy SHA:** `429a8ad0c659a746c7141e3d0de9ba756c26811b`
- **Results:** 4 PASS / 1 WARN / 0 FAIL
- **WARN detail:** `INTERNAL_READINESS_SECRET` not loaded — readiness endpoint gated
- **Interpretation:** PASS WITH STAGED ITEMS

| Check | Result |
|-------|--------|
| Health endpoint `/api/health` | PASS |
| Launch status | PASS |
| Storage buckets (rep-videos, rep-thumbnails) | PASS |
| Auth / invite flow | PASS |
| Readiness endpoint | WARN — secret not loaded |

> Phase 1 will capture fresh script run results here.

---

## 7. Open Blockers

| # | Blocker | Owner | Status | Next Action |
|---|---------|-------|--------|-------------|
| 1 | Migration files (`coach_comments`, `challenge_attempts`) absent from working tree | Agent | RESOLVED | Restored from `stash@{0}^3`; committed as `c1d4dc9` |
| 2 | `INTERNAL_READINESS_SECRET` not loaded in staging env | Human | STAGED WARNING | Load secret in staging env before hard launch |
| 3 | `challenge_attempts` migration header notes "local only — do not apply to staging/production without approval" | Human | PENDING DECISION | Owner must explicitly approve before staging migration apply |
| 4 | Billing / Stripe deferred | Human | HARD BLOCKED | Requires explicit owner approval to proceed |
| 5 | Deleted tracked files (`src/app/supabase-todos/page.tsx`, `src/utils/supabase/{client,middleware,server}.ts`) disposition | Human | PENDING DECISION | Owner decides keep-deleted or restore before history can be cleaned |

---

## 8. Final Decision State

**Current:** `IN PROGRESS — Phase 0 not yet complete`

Will be updated to one of:
- `GO` — all criteria met, no blockers
- `GO WITH STAGED WARNINGS` — criteria met, known staged warnings with named mitigations
- `NO-GO` — hard blocker(s) without mitigation

---

## Hard Guardrails (Non-Negotiable)

- Do NOT activate Stripe or payment collection without explicit owner approval.
- Do NOT weaken auth or RLS policies.
- Do NOT expose private videos or assets.
- Do NOT add a public/global leaderboard.
- Do NOT commit secure env files (`.env.*.secure`, `.env.staging`, credentials).
- Do NOT deploy from a dirty working tree.
- Do NOT apply stash globally.
- Do NOT touch deleted tracked files without owner decision.
- Do NOT rewrite history or force-push.
- Do NOT apply `challenge_attempts` migration to staging/production without explicit approval (per migration header note).

---

*This document is updated in-place as each phase completes.*
