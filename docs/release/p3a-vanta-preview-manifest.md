# P3A — Vanta preview preparation

Release score: 57/100, NO-GO. Preparation only: no Supabase project was created, no Vercel variable was written, nothing was deployed or pushed, and no production Auth record was read or changed. The full cross-app manifest is Athlete Houze `docs/release/p3a-preview-manifest.md`; the browser stages are in `docs/release/p3a-staged-browser-acceptance.md` there.

## Source

- PR #22, branch `cursor/p3-authenticated-acceptance-b303`, head `6f87298a50984d378008602b1e83fef23625c733`, based on #21 `9954235071abf66140753a85d99d915853b726eb`.
- Production Vanta `f5e2b4029c9c1fa4429239edc3fd42442601a602` is unchanged and still falls back to `user_metadata`.
- Branch alias `vanta-git-cursor-p3-authenticated-acceptance-b303-athleteledger.vercel.app`: `GET /api/launch/status` returned HTTP 302 to Vercel SSO at 2026-10-13T18:23:45Z, without cookies. That shows only that the alias exists.

## Why a separate P3 check

`runReleaseEnvPreflight` (`src/lib/env/release-preflight.ts`) requires `puwjpnmlfwaxtrjtxxsj`, so it passes the unsafe preview and fails an isolated one. It is left unchanged because production uses it. `src/tests/p3-preview-isolation.test.ts` records that behavior.

P3 uses `scripts/lib/p3-preview-isolation.mjs` through `node scripts/p3-preview-preflight.mjs [--p3-env-file=…] [--hosted]`, with the template `.env.p3.preview.example`. It refuses:

- the Vanta production and GameSpeed production refs, and any ref other than the founder-named `P3_SUPABASE_PROJECT_REF`
- anon or service-role JWTs whose `ref` belongs to another project, or whose `role` is wrong. Opaque `sb_` keys pass only with a provenance attestation.
- server credentials under `NEXT_PUBLIC_*`
- an app URL that is the beta alias, another team, or the Houze origin
- demo, billing, or live camera set to anything other than exactly `false`
- reporting in any mode other than `off`. `canary` passes only with `P3_REPORTING_APPROVAL=houze_and_vanta_isolation_approved`, an `athlete-houze-*-athleteledger.vercel.app/api/app-reports` URL, a 32+ character HMAC attested fresh, and a fingerprint equal to the Houze preview's.
- a production or legacy Houze report URL, even while reporting is off

`--hosted` checks `/api/launch/status` with the bypass header: new project host, `supabaseAnonKeyConfigured`, demo explicitly false, `billing.status=disabled`, and an origin equal to the alias.

## Supabase quota — likely the only recurring-cost decision

Org Velox is on Free, with Vanta and GameSpeed active. Supabase Free normally allows two active free projects, so a third active project may require a paid org plan. Confirm in the Velox billing page. Do not pause either production project, and do not reactivate a paused project. If the founder declines, Vanta hosted acceptance stays BLOCKED; Houze can still reach stage 2 with Vanta reporting off.

## Issue #18

Unchanged. The 11 legacy roles follow `p3-issue-18-operator-checklist.md`, one user at a time, from a server-controlled source. No automatic grant. P3 synthetic users are not legacy accounts and do not close #18.
