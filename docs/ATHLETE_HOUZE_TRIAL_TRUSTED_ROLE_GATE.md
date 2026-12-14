# Athlete Houze companion trial — Vanta trusted-role release gate

Status: DRAFT, preview verification only. Owner: Athlete Houze / Vanta operator.

## Security issue being addressed

`getSessionRole` previously fell back to `user_metadata.role`. Supabase users may edit `user_metadata`, so route guards and privileged actions must **not** trust that role. The candidate branch accepts only service-controlled `app_metadata.role`. Existing users can lose access if they have no trusted role.

## Existing users and data safety

Before merging:
1. Export **aggregate-only** counts of Vanta Auth users by app metadata role, user metadata role, and `profiles.role`, scoped to authorized accounts. Do not export emails, JWTs, passwords or unrelated athlete health data.
2. Identify users needing reconciliation in a protected operator workflow; DO NOT promote `user_metadata.role` directly or in bulk.
3. Verify each intended athlete / coach role against a server-controlled enrollment invitation, team assignment, coach approval or verified `profiles` ownership and active consent. For administrators, require an explicit founder/operator approval and audit trail.
4. Stage metadata changes in a **non-production** Supabase project. Verify each synthetic athlete/coach can reach only their rightful pages and never access other athletes.
5. Prepare a reviewed per-user production reconciliation and rollback approach for the later authorized release. Never auto-grant admin.
6. Rerun auth regression suite and manual sign-in after force-refreshing JWTs. Existing JWTs can lag metadata changes.

## Companion-access contract

- Keep Vanta's current independent product auth. Athlete Houze must NEVER issue a Vanta session token, share a password, or pretend that a Houze grant alone authorizes Vanta routes.
- Separate preview-only identity linking requires two authenticated accounts and unambiguous adult/guardian consent, a short-lived one-use challenge, signed server acknowledgment, exact athlete subject, replay defense and revocation.
- Access grant must be verified on Vanta server for the correct athlete. `expires_at` is exclusive; a refunded/revoked package loses premium privileges promptly. Continuing free Vanta functionality must not depend on a package.
- Do not enable `ATHLETE_HOUZE_REPORTING_MODE` beyond the approved synthetic canary until signed real-source delivery and privacy review passes.
- Do not use the Vanta production Supabase reference `puwjpnmlfwaxtrjtxxsj` for a destructive preview test, including tests running from Vercel Preview or Cursor.

## Mandatory CI + two-family acceptance

`npm ci`; `npm run typecheck`; `npm test`; `npm run build`; relevant Playwright e2e.

Synthetic family A: enrollment, sign-in, training/assessment save, owned result, consent, trial grant and expiry.
Synthetic family B: independent enrollment, sign-in and data; must receive 404/403 and no data for A's resources and grants.
Also test admin spoof via `user_metadata.role='admin'`, expired/reused challenges, clock boundary, withdrawal of consent, report replays and server-to-server outages.

Record run IDs, commit, sanitized URLs, environment fingerprint (not secret contents), timestamps and before/after row counts in the PR. No merge/deploy/prod env/billing changes without explicit owner go/no-go.

Related: Athlete Houze PR #43 and Vanta issue #16.
