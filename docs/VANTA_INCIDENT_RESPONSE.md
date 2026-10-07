# Vanta Incident Response

Operational playbook for security and privacy incidents involving accounts,
athlete video, or production credentials. Complements `docs/BETA_ROLLBACK_PLAN.md`
and `docs/deployment/SECRET_ROTATION_CHECKLIST.md`.

## Severity

| Level | Examples |
|-------|----------|
| SEV-1 | Confirmed unauthorized access to athlete video; service-role key leaked; public bucket misconfiguration |
| SEV-2 | Suspected account takeover; webhook forgery attempt; mass invite abuse |
| SEV-3 | Single-user access bug; failed deletion request backlog; dependency CVE pending patch |

## Immediate actions (first 30–60 minutes)

1. **Contain** — Disable public access if any; revoke leaked keys; rotate Supabase service role, Stripe secrets, and app secrets per rotation checklist.
2. **Stop writes** — If storage/RLS failure, pause uploads (feature flag / maintenance) rather than deleting evidence mid-incident.
3. **Preserve evidence** — Export relevant logs (`analytics_events` if useful, hosting logs, Stripe events). Do not scrub audit trails.
4. **Assess youth impact** — Note whether minors’ media or guardian emails were exposed.
5. **Notify program owner** — Product owner decides external notification with counsel for SEV-1/2.

## Roles

- **Incident lead** — Coordinates contain → eradicate → recover
- **Eng on-call** — Executes rotations, RLS/storage verification, deploys
- **Privacy operator** — Tracks affected `privacy_requests` / user outreach
- **Counsel** — Notification obligations (do not invent legal timelines here)

## Eradication & recovery

1. Confirm buckets remain `public=false` (`scripts/verify-storage.mjs`).
2. Re-run RLS smoke (`docs/RLS_AND_DATA_ACCESS_SMOKE.md`).
3. Verify webhook signatures still enforced; check idempotency table/rows for duplicates.
4. Scan client bundles for secrets (`npm run audit:bundle-secrets`).
5. Patch dependency CVEs (`npm run audit:deps`).
6. Restore service gradually; monitor invite/analyze/upload rate-limit 429s for continued abuse.

## Communication

- Internal: single incident channel; avoid pasting signed URLs or PII into chat.
- External: only after owner + counsel approve; use `/support` as contact path.
- Users: prefer authenticated Settings messaging when available.
- Day-to-day participant support channel, verification rules, and templates:
  `docs/VANTA_SUPPORT_OPERATIONS.md`, `docs/VANTA_SUPPORT_TEMPLATES.md`.

## Post-incident

- Root-cause write-up within 5 business days
- Update attorney-review list if a legal gap was exposed
- Add regression tests for the failure mode
- Review retention of incident artifacts with counsel
