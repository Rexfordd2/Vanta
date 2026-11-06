# Production cutover

This is the corrected cutover runbook and the founder authorization packet. Nothing in it has been executed against production.

**PRODUCTION PREFLIGHT: NO-GO**

**VANTA CLERK PRODUCTION: NO-GO**

**VANTA LEGACY DATA RESET: NOT EXECUTED**

**CROSS-APP ATHLETE HOUZE INTEGRATION: PENDING**

**PRODUCTION CHANGES: NONE**

The release candidate, the guarded tooling, and the data manifest are ready. The domain and identity decisions are made: Vanta runs at `vanta.athletehouze.com` on the existing Athlete Houze Clerk production instance, with a dedicated Vanta secret key. The cutover still cannot run, because three owner actions are outstanding. They are listed under [Configuration readiness](#configuration-readiness). A passing preview is not authorization to delete production data.

## Release candidate

The execution checkout is the commit on `release/vanta-clerk-clean-slate` that adds `scripts/identity/legacy-write-freeze.mjs`. Set `$sha` to that commit. `7feef642c82f59c603222a7caf10ece746beac6b` is the prior accepted candidate, and `ee965454307a63020bcf9fc1fba54b8cb2d76f1a` is the earlier accepted application. The guarded scripts refuse a different checkout. The current packet is [`06-release-checkpoint.md`](06-release-checkpoint.md).

Application source is unchanged since the tested commit `b7abdda84739e24e49cd1caa50eb6f4f8d16e272`. Commits after it change only these:

- documentation and evidence under `docs/clerk-clean-slate/`
- `e2e/clerk-hosted-acceptance.spec.ts`
- `supabase/migrations/20261105194917_clerk_session_expiry.sql`, which was applied to the preview database before the passing `b7abdda` run
- operator tooling under `scripts/identity/` that is not bundled into the app: `clean-slate-reset.mjs`, `legacy-write-freeze.mjs`, `apply-clerk-migrations.mjs`, and `clerk-production-config.mjs`. `data-api-freeze.mjs` is retired and exits 2.
- `src/tests/clean-slate-reset-plan.test.ts` and `src/tests/production-cutover-config.test.ts`

Migrations on the branch after the production head `20261104173740`, in apply order:

1. `20261105163538_clerk_application_identity.sql`
2. `20261105192723_clerk_profile_email_sync.sql`
3. `20261105194917_clerk_session_expiry.sql`

All three are applied on the preview database `nbwzzvqxrfsmoyzpkzua`. None are applied to production. The role-lock migrations `20261102194500`, `20261104173739`, and `20261104173740` are already applied on both and must not be replayed.

Hosted acceptance on the isolated preview. Each deployment returned `/api/health` 200 with its own SHA as `appVersion`, and the binding `isolated-preview` for `nbwzzvqxrfsmoyzpkzua` with no violations:

| SHA | Deployment | Playwright |
| --- | --- | --- |
| `961a716057a505cd1bb2160853828c5020e7f35b` | `dpl_EPFNmGgU2cME1vGKVY6Vx9jR6tsU` | 13 passed, 0 skipped |
| `b4660579a6af1434157cd81d575051c892324c69` | `dpl_EWmeHonMky6kQiUzKMvBs8atBSgL` | 13 passed, 0 skipped |

The repair candidate `7feef642c82f59c603222a7caf10ece746beac6b` was checked the same way. Its deployment, health, and 13/13 Playwright result are in the checkpoint. The rows above are earlier runs.

## Production Clerk configuration

These were read on 2026-11-05 through the Clerk and Vercel APIs. Only names, IDs, and key fingerprints are recorded. A fingerprint is the first 10 hex characters of the SHA-256 of the key. Nothing was created, rotated, or copied.

### The identity authority

The architecture plan (`01-architecture-and-reset-plan.md`) sets the intent: Vanta signs users in through the shared Athlete Houze Clerk application. One Clerk user can open Vanta, Athlete Houze, and NIL Base, and each product keeps its own UUID and roles. That application's production instance is:

| Item | Value |
| --- | --- |
| Instance ID | `ins_3HYmt6ZkQLTZKxfI33I50KzFc66` |
| Environment | production |
| Primary domain | `athletehouze.com` |
| Frontend API and token issuer | `https://clerk.athletehouze.com` |
| Account Portal | `https://accounts.athletehouze.com` |
| Satellite domains | none |
| Allowed origins | none set |
| Subdomain allowlist | disabled, so every subdomain of `athletehouze.com` is accepted |
| Redirect URL allowlist and JWT templates | none |
| Session mode | single session per browser; partitioned cookies off |
| Sign-up | public, with captcha, password or email code, and email-code verification; no social providers |
| Users | 8. These are shared Athlete Houze accounts. Never delete them. |
| Athlete Houze secret key fingerprint | `cb156b2308` (in the Athlete Houze repository, never used by Vanta) |
| Publishable key fingerprint | `92b58e1ab5`. This is the public `pk_live_` encoding of `clerk.athletehouze.com`, and Vanta reuses it. |
| Signing key | RS256, key ID `ins_3HYmt6ZkQLTZKxfI33I50KzFc66` |

The preview uses a different instance, the Development instance `ins_3GYAK6bsIe9UcGNKQcTJZyABKox` (`outgoing-mite-62.clerk.accounts.dev`). Its keys fingerprint as `657a0ecb1c` (publishable) and `5de93b8491` / `48ce6d234f` (secret). They must never be copied into Vercel Production.

Vanta links Clerk accounts only by issuer and Clerk subject. A matching email address never joins a Clerk user to a Vanta profile. The production issuer string allowed into Vanta is exactly `https://clerk.athletehouze.com`, and the application check (`src/lib/identity/clerk-issuer.ts`) accepts that host in production.

### Role provisioning

- The first verified Clerk sign-in to Vanta calls `provision_clerk_profile`, which is limited to the service role. It creates a new random `profiles.id`, a link keyed by issuer and subject, and an `athlete` grant.
- Because the instance is shared, any Athlete Houze user who opens Vanta becomes a Vanta athlete with no data. Nothing in Athlete Houze changes.
- Coach and administrator grants exist only in `vanta_identity.role_grants`. They are written by an operator call to `grant_application_role`, which is also service-role only, keyed by the Clerk subject. Coach invitations store the role on the invitation and grant it on acceptance. Clerk metadata grants nothing.
- The first production administrator is granted by an operator statement after the canary cleanup.

### Vercel bindings

| Project | ID | Domains | Clerk variables |
| --- | --- | --- | --- |
| vanta | `prj_Qd449WdKWObCAZZlOScQgmzeIFGl` | `vanta-beta.vercel.app` | Preview branch `release/vanta-clerk-clean-slate` only. None in Production. |
| athlete-houze | `prj_LaLBookIyWM346GsKzDqYb670bfT` | `athlete-houze.vercel.app` | `CLERK_SECRET_KEY` (Production), `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` (Preview, Production) |

The team is on the Vercel Pro plan. Deployment protection is `all_except_custom_domains`: it covers preview and generated deployment URLs, and production domains stay public. The private canary proposal in [`08-production-canary-access.md`](08-production-canary-access.md) uses All Deployments and is not applied. The vanta project has no Firewall rules yet.

The vanta project builds Production from the `main` branch of `Rexfordd2/Vanta`. Custom domains are assigned automatically to new production builds. The live production deployment is `dpl_4AWgAyrEJipaM4N7WdXkmkbcVeiv` for `f5e2b4029c9c1fa4429239edc3fd42442601a602`, which is also `origin/main`. The release branch fast-forwards from `main` with no conflicts. Any push to `main` therefore publishes to `vanta-beta.vercel.app`.

The Vanta Production environment still has `SUPABASE_JWT_SECRET` and the Athlete Houze reporting variables. The reporting variables were not read or changed. The reporter only sends for one configured synthetic source athlete ID. That ID is a legacy Vanta UUID that no new Clerk profile can have, so after the reset nothing is reported and nothing old is replayed.

### Supabase Auth on production

| Setting | Value |
| --- | --- |
| Third-party auth providers | none registered |
| PostgREST exposed schemas | `public,graphql_public` |
| GoTrue access-token lifetime | 3600 seconds |
| Sign-ups | disabled |
| Email sender | custom SMTP (a legacy external sender credential) |
| Site URL host | `vanta-athleteledger.vercel.app` |
| Pooler | `aws-1-us-east-2.pooler.supabase.com`, user `postgres.puwjpnmlfwaxtrjtxxsj`; transaction mode on 6543, session mode on 5432 |
| CLI login role | `cli_login_postgres` exists, can log in, and has an expiry |

## Configuration readiness

Checked on 2026-11-05. Only reads were made, apart from minting one 60-second session token for the claim check described below. That token was never printed or stored.

| Area | Status |
| --- | --- |
| Domain | BLOCKED on the Cloudflare DNS record and on authorization to attach the domain |
| Shared Clerk | READY |
| Supabase role claim | BLOCKED. Verified absent today. |
| Production keys | BLOCKED. The publishable key is ready; the dedicated secret key does not exist yet. |
| Database migration access | READY |

### Domain

- **Vercel's requirement.** Vercel needs `vanta.athletehouze.com` as a DNS-only (grey cloud) `CNAME` to `cname.vercel-dns.com`. The `A` fallback is `76.76.21.21`. If the project's domain page shows a project-specific CNAME target after the domain is added, use that value instead. `athletehouze.com` has no CAA records, so Vercel can issue the certificate once the record resolves. Keep the record unproxied, or certificate issuance and routing break.
- **Current DNS.** The `athletehouze.com` zone is on Cloudflare (`naomi`/`keenan.ns.cloudflare.com`).
  - Public DNS shows no A, AAAA, CNAME, TXT, MX, NS, HTTPS, SRV, or CAA record at `vanta.athletehouze.com`, and nothing under it.
  - The name answers NOERROR instead of NXDOMAIN, so the zone owner must confirm in the dashboard that no record of another type exists at that name.
- **What must not change.** Leave these records as they are:
  - `athletehouze.com`, `www`, and `beta`: Athlete Houze Worker custom domains (Cloudflare-proxied)
  - `clerk`, `accounts`, and `clkmail`: Clerk Frontend API, Account Portal, and mail
  - the email records

  Athlete Houze has no wildcard Worker route, so a `vanta` record does not intersect its routes.
- **Credentials.** No credential here can read or edit the zone's records. The wrangler login expired on 2026-10-30 and had only `zone:read`. The Cloudflare value in the Athlete Houze preview env is not a valid API token.
- **Clerk compatibility.** The instance accepts every subdomain of its primary domain. `vanta.athletehouze.com` therefore uses the same publishable key and Frontend API, with no satellite domain and no Clerk domain change.
- **Protected first deployment.** Nobody should reach a half-configured sign-in:
  - The public hold that exists today is project route `vanta-launch-hold` on `GET /v1/projects/prj_Qd449WdKWObCAZZlOScQgmzeIFGl/routes`, not a firewall rule. Leave it enabled. Do not add or remove a rule as part of this runbook until a separate decision attaches the domain. Live DNS, TLS, and request routing for that hostname are unverified.
  - When the Clerk build is published, set `vanta-beta.vercel.app` to redirect (308) to `https://vanta.athletehouze.com`. Production Clerk keys cannot work on the `vercel.app` host.
  - Do not disable `vanta-launch-hold` when canaries finish. Opening the hostname is a separate decision. Live DNS, TLS, and routed requests are still unverified, so this runbook does not claim the public already sees a deny page.

### Shared Clerk

- **How Athlete Houze uses Clerk.** `athlete-houze` at `6e25305` reads only `auth().userId` and `auth.protect()`. It reads no `sessionClaims`, calls no `getToken`, has no JWT templates, and makes no `has()` or organization-role checks. Its ownership, account isolation, and roles (athlete, guardian, coach, trainer, operator) live in its own database, keyed by the Clerk subject. That commit is Athlete Houze's `origin/main`, which its Cloudflare production workflow deploys. The live Worker version was not read. No NIL Base checkout reads a Clerk `role` claim or this issuer. An extra `role` claim is therefore not evaluated by any Athlete Houze authorization path.
- **Vanta's roles.** Vanta grants coach and administrator only from `vanta_identity.role_grants`, written by service-role calls. The Clerk `role: authenticated` claim selects the Postgres role and grants nothing in Vanta.
- **Authorized parties.** Neither app sets `authorizedParties`. That is acceptable for the release. Adding `authorizedParties: ["https://vanta.athletehouze.com"]` to Vanta's middleware is a later hardening change, and it needs a new SHA and acceptance run.
- **Redirects.** Redirect origins are open to every subdomain. Vanta embeds its own `<SignIn>` at `/login` and continues to `/auth/clerk/continue`, so it does not use the Athlete Houze sign-in page.
- **Sessions.** A browser holds one session across `athletehouze.com` and `vanta.athletehouze.com`, because of single-session mode on one Frontend API. Signing in to either app signs in both. Signing out of either signs out both. Vanta's sign-out returns to `/` on Vanta.
- **Emails.** Clerk verification emails carry the application name "Athlete Houze".

### Supabase role claim

- **Today's tokens.** A token minted on the existing active session of Athlete Houze's designated E2E test account (`user_3HawafQrxiKsj1JPI8BSDpuDb0x`) carries only `exp`, `fva`, `iat`, `iss`, `nbf`, `sid`, `sts`, `sub`, and `v`. Its issuer is `https://clerk.athletehouze.com`. There is no `role` claim, so Clerk's Supabase integration is off for this instance.
- **What to enable.** The owner turns on Clerk Dashboard → Athlete Houze → Production → Integrations → Supabase. That adds `role: authenticated` to every session token of the instance, and changes nothing else. Athlete Houze is unaffected because of the code facts above. The token grows by about 20 bytes.
- **Verify after enabling:**

  ```powershell
  node scripts/identity/clerk-production-config.mjs --mode claims --session-user user_3HawafQrxiKsj1JPI8BSDpuDb0x
  ```

  It must print `VERIFIED role claim`. The Athlete Houze owner should then run their signed-in production smoke check.

### Production keys

- **Publishable key.** It is derived in `clerk-production-config.mjs` and matches fingerprint `92b58e1ab5`.
- **Secret key.** The owner creates a new key in Clerk Dashboard → Production → API keys → Secret keys, named `vanta-production`. The Athlete Houze key is not changed. Keep the value in a password manager only. The Backend API cannot create secret keys.
- **Check the new key:**

  ```powershell
  $s = Read-Host -AsSecureString "Vanta Clerk secret"
  $env:VANTA_CLERK_SECRET_KEY = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))
  node scripts/identity/clerk-production-config.mjs --mode check-key
  ```

  It prints the instance, the key fingerprint, and `dedicated: true`. It refuses the Athlete Houze key (that refusal was tested) and any Development key.

### Database migration access

- **Runner.** `apply-clerk-migrations.mjs` connects through the Supabase CLI temporary login role for the linked project (`supabase/.temp/project-ref` is `puwjpnmlfwaxtrjtxxsj`). It uses only the operator's Supabase access token, so no database password is handled.
- **Gates.** It refuses unless all of these hold:
  - The approved SHA is checked out and the approval phrase matches.
  - The project is Vanta and healthy.
  - The Data API is frozen.
  - The dataset is verified clean: head `20261104173740`, no identity schema, 0 auth users, 0 rows in every listed table, and 0 Storage objects.
  - The CLI dry run lists exactly the three Clerk migrations in order.
- **Verification.** After the push it checks the head, the identity schema, 0 `auth.uid()` policies, the 12 storage identity policies, 3 role-lock triggers, 2 storage delete guards, and 0 public buckets.
- **Rehearsal.** Locally, against a database rebuilt at the production head:
  - It refused a dataset with legacy rows.
  - After the reset, it listed exactly the three migrations, applied them, and printed `VERIFIED Clerk schema`.
- **Not yet run on production.** The production dry run waits for the window, because even a dry run renews the temporary role's credential.
- **Fallback.** If the CLI cannot use the login role, the owner resets the password in Supabase Dashboard → `puwjpnmlfwaxtrjtxxsj` → Project Settings → Database → Reset database password. The current password cannot be shown: Vercel stores `POSTGRES_PASSWORD` as sensitive, and Vanta's code never reads the `POSTGRES_*` variables. The operator then runs the same dry run with `supabase db push --db-url` on the session pooler (port 5432).

## What is removed and what stays

Every removal happens only in Supabase project `puwjpnmlfwaxtrjtxxsj` (name Vanta, `us-east-2`). The scripts refuse every other project ref, including Velox.1 `lmcngclletjzukksyszp`, Athlete Ledger `duuvyyvfqbzozuhzlbek`, and Gamespeed.v1 `juyggnkcwfwdbhguzdgn`. They never call a Clerk API, so shared Clerk users and all other Athlete Houze records are outside the reset.

### Manifest

`docs/clerk-clean-slate/evidence/production-manifest.json` is the approved recount. A read-only census on 2026-11-05 at 20:37 UTC matched it exactly: every table, every preserved catalog, 126 auth users, and 110 `rep-videos` objects. Tables not listed in the manifest were 0.

Removed:

| Object | Count | Removed by |
| --- | ---: | --- |
| Storage `rep-videos` objects | 110 (655,192,985 bytes) | Storage API |
| Storage `rep-thumbnails`, `music-tracks` objects | 0 | Storage API |
| `auth.users` | 126 | Auth Admin API |
| `profiles` | 92 | SQL |
| `athlete_profiles` / `coach_profiles` | 66 / 19 | SQL |
| `teams` / `team_coaches` / `team_athletes` | 14 / 14 / 16 | SQL |
| `enrollment_invitations` | 6 | SQL |
| `missions` | 3 | SQL |
| `sessions` | 85 | SQL |
| `rep_captures` / `rep_analyses` | 123 / 113 | SQL |
| `pose_frames` | 597 | SQL |
| `metric_scores` / `detected_faults` / `recommended_cues` | 112 / 52 / 71 | SQL |
| `coach_reviews` / `coach_comments` | 11 / 6 | SQL |
| `challenge_attempts` | 54 | SQL |
| user-owned `music_tracks` | 2 | SQL, filtered |
| `analytics_events` | 432 | SQL |
| `auth_abuse_limits` | 17 | SQL |

`analytics_events` and `auth_abuse_limits` may drift upward before the window; they are the only tables allowed to differ. Any other difference stops the run. So does any row in `privacy_requests`, `billing_customers`, `beta_leads`, or the arena events, matches, rooms, crews, and results tables. A row there needs a new founder review.

Kept:

- The schema, every function, trigger, policy, and grant, and `supabase_migrations.schema_migrations` (38 rows at head `20261104173740`)
- The movement catalog: `movement_profiles` 5, `fault_definitions` 45, `cue_definitions` 51, `scoring_models` 0
- `music_bank_tracks` 3, and the 3 app-preset `music_tracks` rows (`is_app_preset` and no `created_by`); these are seeded by migrations
- `arena_seasons`
- The private bucket definitions `rep-videos`, `rep-thumbnails`, and `music-tracks`; there are no public buckets
- The security protections: the role-lock triggers on `profiles`, `team_coaches`, and `teams`, and `storage.protect_delete()` on `storage.objects` and `storage.buckets`
- `vanta_identity.allowed_issuers` once it exists

### Foreign-key order

The SQL step runs in one transaction and has no `CASCADE`, `TRUNCATE`, schema-wide delete, or Storage or Auth table delete. Each child goes before the parent it references. These are the cascade and restrict edges read from production, and `src/tests/clean-slate-reset-plan.test.ts` asserts every one.

| Parent | Children deleted first |
| --- | --- |
| `rep_analyses` | `recommended_cues`, `detected_faults`, `metric_scores`, `coach_reviews` |
| `rep_captures` | `pose_frames`, `coach_comments`, `coach_reviews`, `rep_analyses` |
| `sessions` | `rep_captures`, `rep_analyses`, `session_scores` |
| `teams` | `team_athletes`, `team_coaches` |
| arena events, matches, rooms, crews, match results | their members, actions, flags, invites, players, results |
| `athlete_profiles` | sessions, captures, analyses, scores, missions, challenge attempts, team membership, coach reviews and comments, achievements, arena membership |
| `coach_profiles` | `team_coaches`, `missions`, coach reviews and comments |
| `profiles` | `athlete_profiles`, `coach_profiles`, `billing_customers`, `privacy_requests`, arena rows they created; and after the Clerk migration, `vanta_identity.role_grants` and `clerk_links` |

The full order is `DELETE_ORDER` in `scripts/identity/clean-slate-reset.mjs`, ending with `public.profiles`. The delete-time triggers `tg_analysis_children_server_only` and `tg_rep_analyses_score_guard` allow the operator connection. Production has no cron jobs, `pg_net`, HTTP triggers, or database webhooks, so no job re-creates the deleted rows.

Storage objects cannot be deleted with SQL. `storage.protect_delete()` blocks that. The script lists object names with a read-only query and removes them through the Storage API with the service key. Auth users are removed through the Auth Admin API after the product rows are gone.

## Rehearsals

| Rehearsal | Where | Result |
| --- | --- | --- |
| Row reset, rolled back | Preview, Clerk schema | Every listed table reached 0 inside the transaction. The rollback restored all counts. |
| Storage API and Auth Admin removal | Preview | A temporary private bucket with 2 objects and 2 disposable users went to 0 objects and 0 users. The bucket was deleted. Acceptance data was unchanged. |
| Data API freeze | Preview | Anon table read went from 200 to 404 when frozen and back to 200 when restored. Health stayed 200. |
| Production-shaped reset | Local, rebuilt to head `20261104173740` with legacy-shaped rows | The rollback rehearsal deleted all rows inside the transaction and left the counts unchanged. The real SQL reset committed, leaving 0 profiles and 0 captures, and the catalog unchanged. |
| Clerk migrations after the reset | Local | All three applied to the empty dataset. Head `20261105194917`. 0 policies reference `auth.uid()`, 12 storage policies use the Clerk profile, 3 role-lock triggers and 2 storage delete guards are present, and there are 0 public buckets. |
| Canary cleanup | Local, Clerk schema | Historical unscoped rehearsal: the provisioned canary link, grant, and profile went to 0. That path is retired. The scoped proof is `scripts/identity/canary-cleanup.test.mjs`. |
| Guarded migration runner | Local, rebuilt at head `20261104173740` | It refused a dataset with legacy rows. After the reset, the dry run listed exactly the three migrations, the apply succeeded, and it printed `VERIFIED Clerk schema`. |
| Key and claim checks | Production Clerk, read-only plus one 60-second token | The Athlete Houze key was identified as the production instance and refused as not dedicated. The claim check reported `role` absent. |
| Refusals | Production | `execute`, `canary-cleanup`, `freeze`, the migration dry run, `register-issuer`, and `store-vercel` each printed `STOP founder approval phrase missing or different`. Production is unchanged: exposed schemas `public,graphql_public`. An anonymous table request can return HTTP 200 with an empty body; that status alone is not row exposure. See the checkpoint. |

The local Auth service (CLI 2.75) rejects service tokens, so the Storage and Auth API steps were rehearsed on the preview, not locally. Locally, the script stopped at the Storage API step before deleting any rows.

## Guarded procedure

Run each step from a clean checkout of the approved SHA. Keep the founder approval phrase in the operator's session:

```powershell
$env:VANTA_CUTOVER_APPROVAL = "APPROVE VANTA CLEAN-SLATE CUTOVER puwjpnmlfwaxtrjtxxsj <approved SHA>"
$env:VANTA_FREEZE_APPROVAL = "APPROVE VANTA LEGACY WRITE FREEZE puwjpnmlfwaxtrjtxxsj <approved SHA>"
$env:SUPABASE_ACCESS_TOKEN = "<operator's Supabase personal access token>"
$sha = "<approved SHA>"
```

The cutover phrase does not activate the freeze. The freeze phrase does not authorize deletion. Neither phrase is requested while retention is unresolved.

Every step stops on the first unexpected value. A `STOP` line means do not continue; return to the founder with the printed reason.

### Phase 0: before the window

1. Owner prerequisites. None of them changes Vanta data:
   - The Clerk Supabase integration is on, and `--mode claims` printed `VERIFIED role claim`.
   - The `vanta-production` secret key exists, and `--mode check-key` passed in this session.
   - The zone owner has confirmed that `vanta.athletehouze.com` and `vanta-canary.athletehouze.com` hold no record.
2. Leave route `vanta-launch-hold` enabled and unstaged. Do not attach `vanta.athletehouze.com` or `vanta-canary.athletehouze.com`. Do not add a firewall rule. Do not change `ssoProtection.deploymentType` from `all_except_custom_domains`. The private canary proposal is [`08-production-canary-access.md`](08-production-canary-access.md).
3. Confirm `git rev-parse HEAD` equals `$sha`, and `git status` shows no tracked changes.
4. Confirm `origin/main` is still `f5e2b4029c9c1fa4429239edc3fd42442601a602` and production health returns that SHA.
5. Run the read-only census and compare it with the manifest:

   ```powershell
   node scripts/identity/clean-slate-reset.mjs --target production --mode census
   ```

6. Announce the maintenance window. During it, Vanta sign-in, uploads, and coach work are unavailable.

### Phase 1: write freeze

```powershell
node scripts/identity/legacy-write-freeze.mjs --target production --action inspect --sha $sha
node scripts/identity/legacy-write-freeze.mjs --target production --action dry-run --sha $sha
node scripts/identity/legacy-write-freeze.mjs --target production --action freeze --sha $sha --state freeze-state.json
```

`inspect` and `dry-run` do not call Supabase. `freeze` reads the live catalogs first and fails closed if any writer is uncontrolled. It then applies the controls in [`07-legacy-write-freeze.md`](07-legacy-write-freeze.md): empty exposed schema `vanta_freeze`, grant revoke, storage trigger, signup and password-provider disable, session and refresh-token deletion, and legacy API keys disabled. It writes the captured prior settings to `freeze-state.json`.

Session and refresh-token deletion is irreversible. An already issued access token stays valid until it expires; the revoke and trigger cover that window. Do not treat a generic HTTP error as proof.

**Pre-deletion rollback.** Up to this point no application rows, Storage objects, or Auth users have been deleted. To abort:

```powershell
node scripts/identity/legacy-write-freeze.mjs --target production --action restore --sha $sha --state freeze-state.json
```

Restore returns the captured schema, grants, policies, provider booleans, and legacy-key flag. It does not recreate sessions. The old app on `dpl_4AWgAyrEJipaM4N7WdXkmkbcVeiv` can write again only after restore, and existing browsers must sign in again.

### Phase 2: clean the legacy dataset (irreversible)

```powershell
node scripts/identity/clean-slate-reset.mjs --target production --mode execute --sha $sha --manifest docs/clerk-clean-slate/evidence/production-manifest.json
```

Before writing, the script checks all of these:

- The checkout is the approved SHA, and the approval phrase names this project and SHA.
- The project is named Vanta and is `ACTIVE_HEALTHY`.
- The Data API freeze is active.
- The migration head is `20261104173740` and `vanta_identity` does not exist.
- Every counted table, auth user count, and bucket matches the manifest, except the two drift tables. Every preserved count also matches.
- There are no public buckets and no rows in the review-required tables.

It then removes Storage objects through the Storage API, runs the ordered SQL reset, and removes Auth users through the Admin API. Last it recounts. It prints `VERIFIED clean dataset` only when every listed table is 0, all three buckets are empty, `auth.users` is 0, and every preserved count is unchanged.

No Clerk profile exists at this point, and none can be created until Phase 3.

### Phase 3: apply the Clerk schema

Use only the guarded runner. A plain `supabase db push` is not run by hand.

```powershell
node scripts/identity/apply-clerk-migrations.mjs --target production --mode dry-run --sha $sha
node scripts/identity/apply-clerk-migrations.mjs --target production --mode apply --sha $sha
```

The runner refuses unless all of these hold:

- The linked project is `puwjpnmlfwaxtrjtxxsj`.
- The checkout and approval are valid, and the freeze is active.
- The dataset is verified clean.
- The dry run lists exactly `20261105163538`, `20261105192723`, and `20261105194917`, in that order.

After the push it must print `VERIFIED Clerk schema`. That covers head `20261105194917`, `vanta_identity` present, 0 policies on `auth.uid()`, the storage identity policies, 3 role-lock triggers, 2 storage delete guards, and 0 public buckets.

### Phase 4: confirm the dataset is still empty

A legacy Supabase Auth access token can stay valid for up to 3600 seconds after its user is deleted. Until Phase 3 replaced the storage policies, such a token could still upload. Confirm the dataset is still empty after that window. Do not use canary cleanup as that sweep. Canary cleanup rejects a missing or empty subject list, and it is not a full reset.

```powershell
node scripts/identity/clean-slate-reset.mjs --target production --mode census
```

Census must show head `20261105194917`, 0 auth users, and 0 rows in the reset tables. The first production Clerk account starts from that census.

### Phase 5: register the production issuer

```powershell
node scripts/identity/clerk-production-config.mjs --mode register-issuer --sha $sha
```

Before writing, it checks the approval, the freeze, and the Clerk schema. It refuses if any other issuer or third-party provider already exists. It then does two things:

- inserts the one row `https://clerk.athletehouze.com` / `production` into `vanta_identity.allowed_issuers`
- registers Supabase third-party auth with OIDC issuer `https://clerk.athletehouze.com`, using the same request body that registered the preview's Development issuer

It must print `VERIFIED production issuer`, which means 1 allowed issuer and 1 provider with resolved JWKS. The Development issuer is never inserted.

### Phase 6: Vercel Production configuration

With `VANTA_CLERK_SECRET_KEY` loaded through the secure prompt shown under [Production keys](#production-keys):

```powershell
node scripts/identity/clerk-production-config.mjs --mode store-vercel --sha $sha
```

It re-runs the key check, then writes only the vanta project's Production environment:

| Variable | Value | Type |
| --- | --- | --- |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | the derived `pk_live_` key (fingerprint `92b58e1ab5`) | encrypted |
| `CLERK_SECRET_KEY` | the dedicated `vanta-production` key | sensitive |
| `CLERK_ISSUER_DOMAIN` | `clerk.athletehouze.com` | encrypted |
| `NEXT_PUBLIC_APP_URL` | `https://vanta.athletehouze.com` | encrypted |

It removes `SUPABASE_JWT_SECRET`, which nothing in the Clerk build reads. It passes values to Vercel on stdin, so they never appear in a command line or log.

Billing variables and every `ATHLETE_HOUZE_*` variable stay unchanged. No Development key is written.

### Phase 7: publish the exact build

Fast-forward `main` to the approved SHA. Vercel builds Production from `main`:

```powershell
git push origin "${sha}:refs/heads/main"
```

This is a fast-forward, not a force push. If Git refuses it, stop. While the build runs, set `vanta-beta.vercel.app` to redirect with 308 to `https://vanta.athletehouze.com`, in Vercel → vanta → Settings → Domains. Old links then reach the protected domain instead of a sign-in that cannot work there.

Wait for the Production deployment to be Ready. Do not attach `vanta.athletehouze.com` as part of this phase. The configured public control is the project route `vanta-launch-hold` (exact host, HTTP 503), not a firewall rule. Leave that route enabled and unstaged. Health for the approved SHA is read from the protected deployment URL until a separate decision attaches the domain. Attaching it while the route remains enabled would return 503 for every path on that host.

If the build fails, `main` and production still serve `f5e2b40`, with the data already deleted. Recovery is forward only, as described under [Recovery limits](#recovery-limits).

### Phase 8: open the Data API and run canaries

```powershell
node scripts/identity/legacy-write-freeze.mjs --target production --action restore --sha $sha --state freeze-state.json
```

Do not disable `vanta-launch-hold`. The custom domain is not the canary entry while that route is the public control. From the protected deployment URL, using founder-authorized canary Clerk accounts on the production instance, verify each of these:

- **Onboarding and email.** A new Clerk sign-in creates a new profile UUID with the verified Clerk email stored and an `athlete` grant. Signing in again returns the same UUID. An account with no verified email is refused.
- **Assessments.** A human clip produces a graded result. A clip with no person returns a no-person, ungraded result.
- **Private video and isolation.** The upload lands under the athlete's own profile path. A second athlete cannot read the first athlete's capture, analysis, or video. The video URL is a short-lived signed URL, and the bucket is not public.
- **Coach privileges.** A coach granted through `grant_application_role` sees only assigned athletes, and cannot change roles or team ownership.
- **Admin privileges.** An operator-granted administrator reaches the internal pages, and an athlete is refused there.
- **Session controls.** An expired token and a revoked link both resolve to no profile.
- **Retired login.** The old password login path is retired.
- **Shared session.** Signing out of Vanta also signs that browser out of Athlete Houze, and an Athlete Houze sign-in opens Vanta as that person's own Vanta athlete. No Athlete Houze record changes.
- **Monitoring.** `/api/health` is 200. Vercel runtime logs show no `vanta.server.failure` entries for the canary requests. Supabase API logs show requests signed by `https://clerk.athletehouze.com` only.
- **Unchanged integrations.** Payments stay unconfigured. Athlete Houze reporting stays as configured, and no report is sent for a canary profile.

### Phase 9: canary cleanup, first administrator, open

1. Freeze the Data API again. Remove only the inventoried canary run. This is not authorized until the checkpoint says the cleanup proof, acceptance, credentials, domain protection, and retention exceptions are all in place.

   ```powershell
   node scripts/identity/clean-slate-reset.mjs --target production --mode canary-dry-run --sha $sha --canary-inventory <inventory.json>
   node scripts/identity/clean-slate-reset.mjs --target production --mode canary-cleanup --sha $sha --canary-inventory <inventory.json>
   ```

   The inventory names the production issuer `https://clerk.athletehouze.com`, the exact Clerk subjects from that run, their profile ids, the dependent row ids, and the exact storage keys. Dry-run prints a sanitized manifest and does not delete. Execute deletes only rows and keys the planner proved belong to that inventory. It stops on a missing, ambiguous, malformed, or expanded scope. It does not delete `auth.users`, shared Clerk accounts, catalogs, issuers, or migration history, and it does not call the full reset. A partial failure stops. A retry uses the same inventory.

2. Grant the first production administrator with the operator `grant_application_role` call for the founder's Clerk subject.

3. Restore the Data API. Opening `https://vanta.athletehouze.com` is a separate decision. The public control is project route `vanta-launch-hold`, not a firewall rule. Do not disable that route as part of canary cleanup.

### Phase 10: post-cutover verification

Recount with `--mode census`. The expected result is:

- 0 `auth.users` and 0 legacy Storage objects
- `profiles` equal to the number of real Clerk sign-ins since opening
- head `20261105194917`, and `allowed_issuers` 1
- catalog counts unchanged: 5 movements, 45 faults, 51 cues, music bank 3, presets 3

Recheck after 24 hours to show no old account data has reappeared. There are no cron jobs or webhooks, and the reporter is inert for new profiles.

After that, with founder approval, disable the Supabase Auth email provider and remove the custom SMTP sender from production Auth, then rotate that SMTP credential at its provider. This retires the last legacy external sender.

## Recovery limits

**Before Phase 2.** Rollback is complete. Restore the Data API, and production stays on `f5e2b40` / `dpl_4AWgAyrEJipaM4N7WdXkmkbcVeiv` with its data intact. The Phase 0 configuration can stay in place or be removed without affecting data:

- deployment protection, which this runbook does not change in Phase 0
- route `vanta-launch-hold`, which stays enabled
- the dedicated Clerk key, which can be revoked in the Clerk Dashboard
- the Clerk Supabase integration, whose only effect is the `role` claim

**From Phase 2 onward.** Recovery is forward only. Rolling back the app does not restore deleted database rows, Storage objects, or Auth users.

- The organization is on the free plan, with no point-in-time recovery. Treat platform backups as unavailable.
- The encrypted operator copy at `C:\Users\13109\AppData\Local\VantaSecurityBackup` is not part of this plan and must not be restored.
- Rolling Vercel back to `dpl_4AWgAyrEJipaM4N7WdXkmkbcVeiv` only returns the old code. That code signs users in with Supabase Auth, whose users are gone. After Phase 3 its table and Storage policies no longer apply either.

Forward fixes by phase:

| Failure | Forward recovery |
| --- | --- |
| Phase 2 stops partway | Stay frozen. Rerun the census. Rerun `execute` only if the founder approves the changed counts. Otherwise fix forward. |
| Migration fails | Stay frozen. Fix the migration in a new reviewed commit, and get a new approval for that SHA. |
| Issuer or third-party auth misconfigured | Stay frozen. Correct the entry. Nothing user-facing exists yet. |
| Production build fails or health is wrong | Stay frozen. Fix forward with a new approved SHA. |
| A canary check fails | Re-freeze, fix forward, run the canary cleanup, then repeat Phase 8. |

## Founder authorization packet

1. **SHA.** The release-candidate SHA reported with this preflight. No application source changed after `b7abdda84739e24e49cd1caa50eb6f4f8d16e272`.
2. **Preview and tests.** The isolated preview on `nbwzzvqxrfsmoyzpkzua` passed 13 of 13 hosted Playwright tests with 0 skipped on `961a716` and on `b4660579`. The final candidate's rerun, unit tests, type check, and lint are reported with the preflight result.
3. **Manifest and counts.** `evidence/production-manifest.json`. The 2026-11-05 recount matched it exactly. The run stops on any change except the two drift tables.
4. **Supabase project.** `puwjpnmlfwaxtrjtxxsj`, named Vanta, in `us-east-2`, at head `20261104173740`. It is the only project written to.
5. **Clerk config.**
   - Instance `ins_3HYmt6ZkQLTZKxfI33I50KzFc66`, issuer `https://clerk.athletehouze.com`, shared with Athlete Houze. No Clerk user is deleted.
   - Domain `vanta.athletehouze.com`.
   - The Supabase integration supplies `role: authenticated`.
   - Vanta uses its own dedicated `vanta-production` secret key and the instance's publishable key.
6. **Sequence.** Phases 0 to 10 above: freeze, clean, migrate, sweep, issuer, Vercel config, publish, canaries, canary cleanup, open, verify.
7. **Backup, retention, rollback, and forward recovery.**
   - Full rollback is available only before Phase 2.
   - From Phase 2 onward, recovery is forward only. Deleted rows, the 110 videos (655 MB), and the 126 Auth users are not recoverable.
   - There is no point-in-time recovery, and the encrypted backup will not be restored.
8. **Destructive actions.**
   - Delete the 110 `rep-videos` objects and the 126 Supabase Auth users of `puwjpnmlfwaxtrjtxxsj`.
   - Delete every row in the listed tables: 92 profiles and all their sessions, captures, analyses, teams, invitations, analytics, and abuse counters.
   - Later, delete the canary Vanta rows.
   - Nothing else is deleted. Not shared Clerk users, not Athlete Houze records, not other projects, not the schema, catalogs, buckets, or migration history.
9. **Approval statement.** The founder sends this exact text, with the SHA filled in:

   > APPROVE VANTA CLEAN-SLATE CUTOVER puwjpnmlfwaxtrjtxxsj \<SHA\>
   >
   > I approve, for that SHA only:
   > - the Phase 2 deletions listed in item 8
   > - the three Clerk migrations
   > - the production issuer `https://clerk.athletehouze.com`
   > - Supabase third-party auth for it
   > - the Vercel Production Clerk variables from instance `ins_3HYmt6ZkQLTZKxfI33I50KzFc66` using the dedicated `vanta-production` key (fingerprint \<fp\>), and removal of `SUPABASE_JWT_SECRET`
   > - no attachment of `vanta.athletehouze.com` or `vanta-canary.athletehouze.com`, and no change to route `vanta-launch-hold`
   > - fast-forwarding `main`
   >
   > I understand that deleted data cannot be restored.

10. **STOP list.** Stop and return to the founder if any of these happens:
    - The checkout is not the approved SHA, or the approval text differs from the statement above.
    - The project ref, name, or health differs.
    - The freeze is not active when deleting, or the anonymous read still succeeds after freezing.
    - Any recount differs outside the two drift tables, or a review-required table has rows.
    - A public bucket exists.
    - The migration head is not `20261104173740` before Phase 2, or not `20261105194917` after Phase 3.
    - The dry run lists any migration other than the three Clerk migrations.
    - Any script prints `STOP`, or `VERIFIED clean dataset` is missing.
    - A Development key or issuer would be placed in Production, or the Athlete Houze secret key would be reused.
    - `--mode claims` does not print `VERIFIED role claim`.
    - Any Cloudflare record other than the new `vanta` CNAME would change.
    - `vanta.athletehouze.com` is publicly reachable before Phase 9.
    - Any step would delete a Clerk user or touch another Supabase project or Athlete Houze data.
    - `git push` to `main` is not a fast-forward.
    - Health does not report the approved SHA.
    - Any canary check fails.
    - Payments or Athlete Houze reporting would change.

## Release gates

These stay open until the approved cutover is exercised in production.

- [ ] Clerk is the only Vanta user sign-in provider on production
- [ ] Production starts from a clean dataset
- [ ] Vanta-only legacy data reset is verified
- [ ] A new production athlete creates and retains a profile
- [ ] Production video assessment passes
- [ ] Production coach and admin permissions are verified
- [ ] Production athlete isolation is verified
- [ ] The production deployment passes its own acceptance tests
- [ ] The Clerk production release monitoring is exercised
