# Vanta V1 Release Report

> **Verdict: GO** (with documented non-blocking limitations)  
> **Date (UTC):** 2026-07-30  
> **Branch:** `release/vanta-v1`  
> **Operator:** Cursor release agent

---

## Identifiers

| Item | Value |
|------|--------|
| Release commit SHA (gate fixes / verified app) | `5131dd45f722565188540b909b743ebded6d57a4` |
| Publish commit (docs + preflight isolation) | `314df4f6697a3712a3478af9626f56e8a1840ee5` |
| Prior feature tip | `ae1888d057ca39c8b922008bc932a4f6a7f52c0c` |
| Production URL | https://vanta-beta.vercel.app |
| Also aliased | https://vanta-athleteledger.vercel.app |
| Deployment ID | `dpl_E3946V51VF5G7tB4gYwojCwa6S8m` |
| Deployment URL | https://vanta-6l907f92i-athleteledger.vercel.app |
| Preview (SSO-gated) | `dpl_7AWEzzDrXhbWjzpaJHms6P3VPAfE` → https://vanta-hp05hw5d3-athleteledger.vercel.app |
| Live `appVersion` at smoke | `5131dd45f722565188540b909b743ebded6d57a4` |
| Tag | `v1.0.0` → publish commit `314df4f` |
| Supabase project host | `puwjpnmlfwaxtrjtxxsj.supabase.co` |

---

## Final GO / NO-GO

### **GO**

All hard promotion blockers passed with evidence:

| Gate | Result | Evidence |
|------|--------|----------|
| Build | PASS | `npm run build` exit 0; Vercel production build READY |
| Types | PASS | `npm run type-check` exit 0 |
| Tests | PASS | 90 files / 933 tests |
| Lint | PASS | `npm run lint` exit 0 (warnings only) |
| Migration verification | PASS | readiness `core_schema` + `analytics_table` ok |
| Storage verification | PASS | `verify-storage.mjs` exit 0 (9 pass / 1 warn) |
| Athlete core loop | PASS | Playwright production-smoke `smokeTest=PASS`; rep `a299231c-…` graded → result |
| Coach review | PASS | role-workflow `review_override`, trial assign, proof, relationship removal |
| Auth gates | PASS | unauthenticated `/app` `/coach` `/internal` → login; role isolation |
| Privacy / terms | PASS | `/privacy` + `/terms` HTTP 200 + content verified |
| Production mode | PASS | `demoMode=false`, `demoModeSetting="false"` |
| Rollback readiness | PASS | Prior production deploy documented below |

`npm run preflight:ship` → **RESULT: GO** (28 PASS / 4 WARN / 0 FAIL). Warnings are Stripe optional §A omissions only.

---

## Environment verification

| Check | Result |
|-------|--------|
| `NEXT_PUBLIC_DEMO_MODE=false` | PASS (explicit string) |
| Supabase host matches shell | PASS `puwjpnmlfwaxtrjtxxsj.supabase.co` |
| `NEXT_PUBLIC_APP_URL` / origin | PASS `https://vanta-beta.vercel.app` |
| Service role server-only | PASS (readiness ok; not in HTML; `server-only` modules) |
| Readiness protected | PASS (401 without matching Bearer; 200 with Vercel secret) |
| No seeded demo on real routes | PASS (`/demo` redirects to `/` when demo false) |
| Billing | **Deferred** — `billing.status=disabled`; Stripe keys unset (WARN, intentional) |

---

## Command outputs (summary)

| Command | Exit | Notes |
|---------|------|-------|
| `npm ci` | 0 | After stopping local `next dev` file lock |
| `npm run type-check` | 0 | |
| `npm run test` | 0 | 933 passed |
| `npm run lint` | 0 | Unused-var warnings only |
| `npm run build` | 0 | |
| `npm run preflight:repo` | 0 | `RESULT: REPO_GO` |
| `node scripts/verify-storage.mjs` | 0 | RLS policy-name RPC warn only |
| `npm run preflight:ship` | 0 | `RESULT: GO` |
| `npx playwright test e2e/production-smoke.spec.ts` | 0 | `tmp/production-smoke-result.json` |
| `npx playwright test e2e/role-workflow.spec.ts` | 0 | verdict PARTIAL (invite SMTP) |
| `npm run smoke:analytics -- --live https://vanta-beta.vercel.app` | 0 | ingested event |
| `npm run smoke:billing` | 0 | unit + live-mode guard; Stripe unset WARN |

Gate-fix commit `5131dd4` unblocked types/tests (`Json` cast, `Retry-After` headers, Vitest `server-only` shim). Preflight script isolates `NEXT_PUBLIC_APP_URL` during repo child processes so ship runs do not pollute unit tests.

---

## Migration ledger

Applied / present in repo (timestamp order):

1. `20260406120000_vanta_initial_schema.sql`
2. `20260407130000_analytics_events.sql`
3. `20260407150000_storage_delete_policies.sql`
4. `20260414000000_write_policies_and_camera_angles.sql`
5. `20260427223000_coach_comments.sql`
6. `20260429181000_challenge_attempts.sql`
7. `20260502130000_music_bank_tracks.sql`
8. `20260503120000_music_tracks.sql`
9. `20260504000000_music_tracks_storage_bucket.sql`
10. `20260505120000_music_tracks_provider_spotify.sql`
11. `20260511120000_rep_captures_upload_error.sql`
12. `20260511180000_rep_pipeline_status_pose_rls.sql`
13. `20260511190503_video_rls_storage_hardening.sql`
14. `20260512200000_analysis_status_graded.sql`
15. `20260513120000_spotify_track_bpm_cache.sql`
16. `20260513130000_rep_video_rls_storage_hardening.sql`
17. `20260601173000_training_games_beta_schema.sql`
18. `20260623120000_capture_manifest.sql`
19. `20260730182034_trust_privacy_youth_safeguards.sql`

Live confirmation: readiness `core_schema=ok`, `analytics_table=ok`, `storage_buckets=ok`.

---

## Browser / device results

| Surface | Result | Evidence |
|---------|--------|----------|
| Desktop Chromium (Playwright production smoke) | PASS | upload → processing → graded → result; cross-user deny |
| Desktop Chromium (role-workflow) | PASS / PARTIAL | coach override, trials, logout, password-reset request; invite SMTP BLOCKED |
| Cursor browser MCP (marketing / legal / athlete shell) | PASS | home, privacy, terms; skip link; athlete nav labels |
| Zoom 200% overflow | PASS | `overflowX=false` via CDP on `/app` |
| Keyboard Tab / SR labels | PASS (spot) | Skip link + named nav/links in a11y tree |
| Lighthouse a11y ≥90 | BLOCKED | `npx lighthouse` network `ECONNRESET` this run |
| iPhone Safari | PENDING_MANUAL | see smoke `mobileChecklist` |
| Android Chrome | PENDING_MANUAL | not executed this session |
| Desktop Safari / Firefox | PENDING_MANUAL | Chromium covered; Safari/Firefox not in CI |

Screenshots / artifacts:

- Browser MCP captures of `/`, `/privacy`, athlete `/app`
- `tmp/production-smoke-result.json`
- `tmp/role-workflow-result.json`
- `tmp/phase2-preflight-ship-3.log`
- `tmp/storage-verify.log`
- `tmp/analytics-live.log`

---

## Workflow checklist (requested)

| Flow | Result |
|------|--------|
| Athlete upload → analysis / manual-review → result | PASS (`graded` → `/app/result/…`) |
| Coach review → override → publish | PASS (`review_override`) |
| Invite → acceptance → athlete dashboard | PARTIAL — API/duplicate PASS; email delivery BLOCKED (SMTP provider) |
| Password reset | PASS request + redirect origin; mailbox click-through not completed |
| Signed video playback | PARTIAL — signed URL path + storage probe; live coach clip depends on `video_path` |
| Trial assign → retry → proof | PASS |
| Stripe test checkout | NOT RUN live — billing disabled / keys unset (unit coverage PASS) |
| Stripe test webhook | NOT RUN live — same |
| Analytics persistence | PASS live ingest |
| Deletion / logout | Logout PASS; account deletion operator path not fully exercised this run |
| Incognito route gates | PASS (curl no-cookie 307 → login; `/demo` → `/`) |

---

## Known non-blocking limitations

1. **Stripe deferred** — checkout/webhook env unset; readiness WARN; unit smoke covers handlers.
2. **Invite email SMTP** — `provider_failure` / 502; use admin invite-link script until provider fixed (`docs/VANTA_EMAIL_DELIVERY_CHECKLIST.md`).
3. **MediaPipe CDN CSP (historical)** — Production previously loaded WASM from jsDelivr; CSP blocked it, so pose extraction failed while the analysis workflow could still write a terminal status. **Mitigated** on `fix/vanta-mediapipe-production`: same-origin `/mediapipe/wasm` + `/mediapipe/models`, and `analysis_status=graded` only when usable observations produced real metrics (else `needs_review`). Prior “upload smoke passed” evidence is **not** pose-proven analysis.
4. **Game beat-counter step** — production-smoke FAIL on beat UI; not a V1 hard gate.
5. **Mobile Safari/Android + Lighthouse** — pending manual / blocked tooling this session.
6. **Local `.env.local` INTERNAL_READINESS_SECRET** — fingerprint differs from Vercel; use `.env.production.secure` for probes.
7. **Preview deployments** — Vercel SSO protection; use production alias for public verification.

---

## Rollback deployment

| Item | Value |
|------|--------|
| Current production | `dpl_E3946V51VF5G7tB4gYwojCwa6S8m` @ `5131dd4` |
| Rollback candidate (previous listed Production) | https://vanta-p8u8rr3co-athleteledger.vercel.app |
| Procedure | Vercel → Project `vanta` → Deployments → open prior Production deploy → **Promote to Production** |
| Post-rollback checks | `GET /api/health` + `/api/launch/status` for expected `appVersion`; smoke login |
| Plan doc | `docs/BETA_ROLLBACK_PLAN.md` (environment URL still `vanta-beta`) |

---

## Promotion actions completed

1. Exact verified app commit deployed to production alias `vanta-beta`.
2. Immediate smoke: health, launch status, readiness, athlete upload loop, coach workflow.
3. Tag `v1.0.0` applied after this report (repository had no prior tags).
4. README production status updated.
5. Stale launch docs labeled historical where applicable.
