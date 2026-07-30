# Vanta Monitoring Runbook

> **Goal:** Observe health, readiness, billing webhooks, analysis/upload failures, and release identity without risking core release.  
> **Companion docs:** `docs/BETA_MONITORING_CHECKLIST.md` · `docs/BETA_ROLLBACK_PLAN.md` · `docs/VANTA_INCIDENT_RESPONSE.md` · `docs/VANTA_BILLING_VERIFICATION.md`

---

## 1. Endpoints

| Endpoint | Auth | Use |
|----------|------|-----|
| `GET /api/health` | Public | Liveness; returns `status`, `service`, `appVersion`, `ts` |
| `GET /api/internal/readiness` | Bearer `INTERNAL_READINESS_SECRET` when set | Deep checks (Supabase, Stripe env presence, analytics, schema, buckets) |
| `GET /api/launch/status` | Public (non-secret payload) | Launch / billing / analytics staged flags + version |

```bash
curl -sS "$BASE_URL/api/health"
curl -sS -H "Authorization: Bearer $INTERNAL_READINESS_SECRET" \
  "$BASE_URL/api/internal/readiness"
```

If `INTERNAL_READINESS_SECRET` is unset, readiness is open — **set it in staging and production**.

---

## 2. Release annotation (commit SHA)

Every deploy must be identifiable:

1. Prefer `VERCEL_GIT_COMMIT_SHA` (automatic on Vercel)  
2. Or set `APP_COMMIT_SHA` / `NEXT_PUBLIC_APP_VERSION` to the git SHA  
3. Confirm via health:

```bash
curl -sS "$BASE_URL/api/health" | jq .appVersion
# Expect the release commit SHA (or annotated version containing it)
```

Record in the daily log / ship notes:

| Field | Value |
|-------|-------|
| Deploy time (UTC) | |
| Commit SHA | |
| Environment | demo / staging / production |
| Operator | |

---

## 3. Monitoring owner checklist

Assign a named owner for each row. Check daily during beta; weekly after public launch.

| # | Signal | Where to look | Owner | Cadence | Escalate when |
|---|--------|---------------|-------|---------|---------------|
| 1 | Health 200 + SHA | `/api/health` | | Daily | Non-200 or SHA mismatch vs intended release |
| 2 | Readiness (Bearer) | `/api/internal/readiness` | | Daily | `not_ready` / unexpected fails |
| 3 | Vercel errors | Vercel → Functions / Runtime Logs | | Daily | Spike of 5xx on `/api/analyze`, upload, invite, webhooks |
| 4 | Supabase Auth logs | Supabase → Auth | | Daily | Login/OTP failure storms |
| 5 | Supabase DB logs | Supabase → Logs | | Daily | RLS denial spikes, write storms |
| 6 | Supabase Storage | Storage + logs | | Daily | Upload failures, public bucket leaks |
| 7 | Stripe webhooks | Stripe → Webhooks → Recent deliveries | | Daily (when billing on) | Sustained 4xx/5xx; signature failures |
| 8 | Analysis failure alert | Vercel logs + `analysis_*` / grading_failed | | Daily | Elevated grading_failed / analyze 500 |
| 9 | Upload failure alert | Client upload errors + storage logs | | Daily | Elevated upload 4xx/5xx or stuck `uploaded` |
| 10 | Analytics ingest | `/api/events` 429/500 + table growth | | Daily | Persist failures or PII scrub regressions |
| 11 | Backup policy | Supabase backups / PITR | | Weekly | Backup disabled or restore untested |
| 12 | Rollback procedure | `docs/BETA_ROLLBACK_PLAN.md` | | Per release | Cannot name previous good SHA |
| 13 | Release annotation | Health `appVersion` = deploy SHA | | Per deploy | Missing / wrong SHA |

**Payment posture until billing verification signed off:** Stripe deferred — missing live billing keys are **not** an escalation trigger. Test-mode verification still owns webhook visibility in staging.

---

## 4. Alert playbooks (short)

### Analysis failure
1. Confirm `/api/health` OK and readiness Supabase/storage OK  
2. Vercel logs for `/api/analyze` and pipeline workers  
3. Sample failing `rep_captures` / analysis status  
4. If pose/model outage: enable manual review path; announce coach review backlog  
5. Page on-call if >10% of uploads fail grading for 15+ minutes

### Upload failure
1. Validate client error codes vs storage RLS  
2. Confirm `rep-videos` bucket private + policies intact  
3. Check size/MIME validation false positives  
4. Pause new invites if storage quota / auth breakage confirmed

### Stripe webhook failure
1. Confirm **test vs live** mode matches environment  
2. Signature 400 → rotate/fix `STRIPE_WEBHOOK_SECRET`  
3. 500 → Supabase write path; Stripe will retry  
4. Use billing verification manual recovery SQL if checkout succeeded without profile link  
5. Keep `NEXT_PUBLIC_BILLING_ENABLED=false` until test-mode matrix is green

---

## 5. Backup policy

| Asset | Policy |
|-------|--------|
| Postgres | Supabase managed backups / PITR enabled on production project; verify restore monthly |
| Storage (`rep-videos`, thumbnails) | Treat as durable; rollback must **not** delete athlete media |
| Secrets | Rotation checklist: `docs/deployment/SECRET_ROTATION_CHECKLIST.md` |
| Analytics | Non-PII; rebuildable; retention per `docs/VANTA_DATA_MAP.md` |

---

## 6. Rollback procedure (summary)

1. Identify last known-good commit SHA from health / Vercel deployment  
2. Promote previous Vercel deployment **or** revert merge and redeploy  
3. Do **not** reverse enum-adding migrations casually — prefer forward-fix  
4. Preserve storage objects  
5. Align env vars with the rolled-back SHA (especially Stripe mode + analytics endpoint)  
6. Stripe: leave deferred / test-only unless billing already live and verified  
7. Annotate incident with before/after SHA  

Full detail: `docs/BETA_ROLLBACK_PLAN.md` · `docs/VANTA_INCIDENT_RESPONSE.md`.

---

## 7. Daily automated probes

```powershell
$env:STAGING_BASE_URL = "https://<staging-host>"
$env:INTERNAL_READINESS_SECRET = "<secret>"

npm run smoke:staging
npm run smoke:billing
npm run smoke:analytics
```

Append outcomes to `docs/BETA_DAILY_MONITORING_LOG.md`.

---

## 8. Public-launch monitoring gate

Do **not** call commercial public launch ready until:

- [ ] Health + readiness green with Bearer secret set  
- [ ] Release SHA annotated and verified  
- [ ] Backup / rollback owners named  
- [ ] Analysis + upload alert paths exercised once  
- [ ] Billing remains disabled **or** test-mode verification fully signed off  
- [ ] Analytics contract smoke green; demo/staging/prod events separable by `env`
