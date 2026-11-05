# Production cutover

This is the corrected cutover runbook and the founder authorization packet. Nothing in it has been executed against production.

**PRODUCTION PREFLIGHT: NO-GO**

**VANTA CLERK PRODUCTION: NO-GO**

**VANTA LEGACY DATA RESET: NOT EXECUTED**

**CROSS-APP ATHLETE HOUZE INTEGRATION: PENDING**

**PRODUCTION CHANGES: NONE**

The release candidate, the deletion tooling, and the data manifest are ready. The cutover cannot run yet, because five items need founder decisions or production configuration. They are listed under [Blocking items](#blocking-items). A passing preview is not authorization to delete production data.

## Release candidate

The candidate is the commit on `release/vanta-clerk-clean-slate` that adds this file. Its full SHA is reported with the preflight result, and it must equal `git rev-parse HEAD` on the machine that runs the cutover. The guarded scripts refuse any other checkout.

Application source is unchanged since the tested commit `b7abdda84739e24e49cd1caa50eb6f4f8d16e272`. Commits after it change only these:

- documentation and evidence under `docs/clerk-clean-slate/`
- `e2e/clerk-hosted-acceptance.spec.ts`
- `supabase/migrations/20261105194917_clerk_session_expiry.sql`, which was applied to the preview database before the passing `b7abdda` run
- `scripts/identity/clean-slate-reset.mjs` and `scripts/identity/data-api-freeze.mjs` (operator tooling, not bundled into the app)
- `src/tests/clean-slate-reset-plan.test.ts`

Migrations on the branch after the production head `20261104173740`, in apply order:

1. `20261105163538_clerk_application_identity.sql`
2. `20261105192723_clerk_profile_email_sync.sql`
3. `20261105194917_clerk_session_expiry.sql`

All three are applied on the preview database `nbwzzvqxrfsmoyzpkzua`. None are applied to production. The role-lock migrations `20261102194500`, `20261104173739`, and `20261104173740` are already applied on both and must not be replayed.

Hosted acceptance of `961a716057a505cd1bb2160853828c5020e7f35b`:

| Item | Value |
| --- | --- |
| Deployment | `dpl_EPFNmGgU2cME1vGKVY6Vx9jR6tsU` |
| URL | `https://vanta-2nq55quxt-athleteledger.vercel.app` |
| `/api/health` | 200, `appVersion` `961a716057a505cd1bb2160853828c5020e7f35b` |
| Binding | `isolated-preview` for `nbwzzvqxrfsmoyzpkzua`, no violations |
| Playwright | 13 passed, 0 skipped, 0 failed |

The final candidate is checked again the same way. A file cannot name the commit that contains it, so that deployment, its health, and its Playwright result are reported with the preflight result.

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
| Satellite domains | none |
| Allowed origins | none set |
| Users | 8. These are shared Athlete Houze accounts. Never delete them. |
| Live secret key fingerprint | `cb156b2308` (in the Athlete Houze repository, not in Vanta) |
| Live publishable key fingerprint | `92b58e1ab5` (paired with that secret by JWKS key ID) |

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

## Blocking items

1. **The production domain.** Clerk production instances do not run on `*.vercel.app` hosts, and the production instance's domain is `athletehouze.com`. With its current domain, `vanta-beta.vercel.app` cannot use the production keys. The founder has to choose one of these:
   - Serve Vanta on a subdomain of `athletehouze.com`, for example `vanta.athletehouze.com`. Sessions are then shared with Athlete Houze. This needs a DNS record and a domain on the vanta Vercel project. It changes the public Vanta domain.
   - Add an owned Vanta domain to the instance as a Clerk satellite domain. This also changes the public domain, and it needs DNS records.
   - Give Vanta its own Clerk application. This means a separate identity authority from Athlete Houze, which contradicts the architecture plan.
2. **The `role: authenticated` claim.** Supabase only accepts a Clerk token as an end-user request when the token carries `role: authenticated`. Clerk's Supabase integration adds that claim. The Clerk API does not expose whether it is on for `ins_3HYmt6ZkQLTZKxfI33I50KzFc66`. A production token was not minted to check, because every user there is a shared account. Someone with Clerk dashboard access has to confirm or enable it. Enabling it adds the claim to Athlete Houze session tokens too.
3. **Supabase third-party auth for production.** It is not registered for `https://clerk.athletehouze.com` on `puwjpnmlfwaxtrjtxxsj`. Registration is part of the cutover, after the schema step, and needs the domain decision first.
4. **Vercel Production Clerk variables.** These are absent. They require authorization to add, and they come from the production instance, never from Development. Using the Athlete Houze key copies a live credential into a second project. Issuing a Vanta-only secret key on the same instance creates a production credential. Either choice needs explicit founder authorization.
5. **The production database password.** It is required at execution for `supabase db push --db-url`. It is not stored in this environment, and it was not requested.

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
| Canary cleanup | Local, Clerk schema | The provisioned canary link, grant, and profile went to 0. The issuer and the catalog were kept. |
| Refusals | Production | `execute`, `canary-cleanup`, and `freeze` each printed `STOP founder approval phrase missing or different`. Production is unchanged: exposed schemas `public,graphql_public`, anon read 200. |

The local Auth service (CLI 2.75) rejects service tokens, so the Storage and Auth API steps were rehearsed on the preview, not locally. Locally, the script stopped at the Storage API step before deleting any rows.

## Guarded procedure

Run each step from a clean checkout of the approved SHA. Keep the founder approval phrase in the operator's session:

```powershell
$env:VANTA_CUTOVER_APPROVAL = "APPROVE VANTA CLEAN-SLATE CUTOVER puwjpnmlfwaxtrjtxxsj <approved SHA>"
$env:SUPABASE_ACCESS_TOKEN = "<operator's Supabase personal access token>"
$sha = "<approved SHA>"
```

Every step stops on the first unexpected value. A `STOP` line means do not continue; return to the founder with the printed reason.

### Phase 0: before the window

1. Resolve the five blocking items. Record the chosen Vanta domain, the confirmed `role: authenticated` claim, and the names (not values) of the production keys to be used.
2. Confirm `git rev-parse HEAD` equals `$sha`, and `git status` shows no tracked changes.
3. Confirm `origin/main` is still `f5e2b4029c9c1fa4429239edc3fd42442601a602` and production health returns that SHA.
4. Run the read-only census and compare it with the manifest:

   ```powershell
   node scripts/identity/clean-slate-reset.mjs --target production --mode census
   ```

5. Announce the maintenance window. During it, Vanta sign-in, uploads, and coach work are unavailable.

### Phase 1: write freeze

```powershell
node scripts/identity/data-api-freeze.mjs --target production --action freeze --sha $sha
```

This removes `public` from the PostgREST exposed schemas. Every table read and write by the old app, anonymous or signed in, returns an error. The command proves the freeze with an anonymous table read that must fail. It refuses unless the exposed schemas are exactly `public,graphql_public`.

Storage and the old Supabase Auth sign-in stay reachable. The phases below cover them.

**Pre-deletion rollback.** Up to this point no data has been deleted. To abort, run `--action restore`. The anonymous read returns 200 and the old app works again on `dpl_4AWgAyrEJipaM4N7WdXkmkbcVeiv`.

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

Use the session pooler connection string for `puwjpnmlfwaxtrjtxxsj` from the Supabase dashboard, on port 5432. Never use `--linked`.

```powershell
supabase db push --db-url "<puwjpnmlfwaxtrjtxxsj session pooler URL>" --dry-run
supabase db push --db-url "<puwjpnmlfwaxtrjtxxsj session pooler URL>"
```

The dry run must list exactly `20261105163538`, `20261105192723`, and `20261105194917`. Anything else is a stop.

After the push, the census must show all of these:

- head `20261105194917`
- `vanta_identity` present
- 0 policies on `auth.uid()`
- the role-lock and storage delete guards present
- 0 public buckets

### Phase 4: post-migration sweep

A legacy Supabase Auth access token can stay valid for up to 3600 seconds after its user is deleted. Until Phase 3 replaced the storage policies, such a token could still upload. Sweep again now that only Clerk profiles can pass the policies:

```powershell
node scripts/identity/clean-slate-reset.mjs --target production --mode canary-cleanup --sha $sha --canary-subs none
```

The script refuses unless all of these hold: the head is `20261105194917`, the freeze is active, there are 0 auth users, and no Clerk link exists outside the listed subjects. It must print `VERIFIED clean dataset`. This is the clean dataset that the first production Clerk account starts from.

### Phase 5: register the production issuer

1. Insert only the approved issuer, as a separate reviewed statement through the Management API query endpoint:

   ```sql
   insert into vanta_identity.allowed_issuers (issuer, environment)
   values ('https://clerk.athletehouze.com', 'production');
   ```

   Confirm `allowed_issuers` has exactly 1 row. The Development issuer must not be inserted.

2. Register Supabase third-party auth for `puwjpnmlfwaxtrjtxxsj` with OIDC issuer `https://clerk.athletehouze.com`. Use `POST /v1/projects/puwjpnmlfwaxtrjtxxsj/config/auth/third-party-auth`. Confirm it lists one provider with resolved JWKS.

### Phase 6: Vercel Production configuration

Change only the vanta project's Production environment:

- Add `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` (a `pk_live_` for `ins_3HYmt6ZkQLTZKxfI33I50KzFc66`; its fingerprint is recorded, not its value).
- Add `CLERK_SECRET_KEY` (an `sk_live_` for the same instance, as authorized).
- Add `CLERK_ISSUER_DOMAIN` = `clerk.athletehouze.com`.
- Set `NEXT_PUBLIC_APP_URL` to the chosen Vanta domain. Attach that domain to the vanta project.
- Remove `SUPABASE_JWT_SECRET`. Nothing in the Clerk build reads it.

Leave billing variables and every `ATHLETE_HOUZE_*` variable unchanged. Do not add any Development key.

### Phase 7: publish the exact build

Fast-forward `main` to the approved SHA. Vercel builds Production from `main`:

```powershell
git push origin "${sha}:refs/heads/main"
```

This is a fast-forward, not a force push. If Git refuses it, stop. Wait for the Production deployment to be Ready. Then confirm `/api/health` on the chosen domain returns 200, `appVersion` equals `$sha`, and no preview binding is reported.

If the build fails, `main` and production still serve `f5e2b40`, with the data already deleted. Recovery is forward only, as described under [Recovery limits](#recovery-limits).

### Phase 8: open the Data API and run canaries

```powershell
node scripts/identity/data-api-freeze.mjs --target production --action restore --sha $sha
```

The public domain is not announced yet. Using founder-authorized canary Clerk accounts on the production instance, verify each of these:

- **Onboarding and email.** A new Clerk sign-in creates a new profile UUID with the verified Clerk email stored and an `athlete` grant. Signing in again returns the same UUID. An account with no verified email is refused.
- **Assessments.** A human clip produces a graded result. A clip with no person returns a no-person, ungraded result.
- **Private video and isolation.** The upload lands under the athlete's own profile path. A second athlete cannot read the first athlete's capture, analysis, or video. The video URL is a short-lived signed URL, and the bucket is not public.
- **Coach privileges.** A coach granted through `grant_application_role` sees only assigned athletes, and cannot change roles or team ownership.
- **Admin privileges.** An operator-granted administrator reaches the internal pages, and an athlete is refused there.
- **Session controls.** An expired token and a revoked link both resolve to no profile.
- **Retired login.** The old password login path is retired.
- **Monitoring.** `/api/health` is 200. Vercel runtime logs show no `vanta.server.failure` entries for the canary requests. Supabase API logs show requests signed by `https://clerk.athletehouze.com` only.
- **Unchanged integrations.** Payments stay unconfigured. Athlete Houze reporting stays as configured, and no report is sent for a canary profile.

### Phase 9: canary cleanup, first administrator, open

1. Freeze the Data API again. Remove only the canary data:

   ```powershell
   node scripts/identity/clean-slate-reset.mjs --target production --mode canary-cleanup --sha $sha --canary-subs <canary user_ IDs, comma-separated>
   ```

   It refuses if any link belongs to a Clerk subject outside that list. It never deletes the Clerk accounts themselves.

2. Grant the first production administrator with the operator `grant_application_role` call for the founder's Clerk subject.

3. Restore the Data API. Announce the Vanta domain.

### Phase 10: post-cutover verification

Recount with `--mode census`. The expected result is:

- 0 `auth.users` and 0 legacy Storage objects
- `profiles` equal to the number of real Clerk sign-ins since opening
- head `20261105194917`, and `allowed_issuers` 1
- catalog counts unchanged: 5 movements, 45 faults, 51 cues, music bank 3, presets 3

Recheck after 24 hours to show no old account data has reappeared. There are no cron jobs or webhooks, and the reporter is inert for new profiles.

After that, with founder approval, disable the Supabase Auth email provider and remove the custom SMTP sender from production Auth, then rotate that SMTP credential at its provider. This retires the last legacy external sender.

## Recovery limits

**Before Phase 2.** Rollback is complete. Restore the Data API, and production stays on `f5e2b40` / `dpl_4AWgAyrEJipaM4N7WdXkmkbcVeiv` with its data intact.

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
2. **Preview and tests.** The isolated preview on `nbwzzvqxrfsmoyzpkzua` passed 13 of 13 hosted Playwright tests with 0 skipped on `961a716` (see `03-hosted-acceptance.md`). The final candidate's rerun is reported with the preflight result. On the candidate: Vitest passed 1511 with 1 skipped, and `tsc --noEmit` and ESLint were clean.
3. **Manifest and counts.** `evidence/production-manifest.json`. The 2026-11-05 recount matched it exactly. The run stops on any change except the two drift tables.
4. **Supabase project.** `puwjpnmlfwaxtrjtxxsj`, named Vanta, in `us-east-2`, at head `20261104173740`. It is the only project written to.
5. **Clerk config.** Instance `ins_3HYmt6ZkQLTZKxfI33I50KzFc66`, issuer `https://clerk.athletehouze.com`, shared with Athlete Houze, with no Clerk user deletion. Decisions needed: the domain, the `role` claim, and which production key Vanta uses.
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
   > - the Vercel Production Clerk variables from instance `ins_3HYmt6ZkQLTZKxfI33I50KzFc66` (key: \<existing Athlete Houze key | new Vanta key\>)
   > - the Vanta domain \<domain\>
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
    - A Development key or issuer would be placed in Production.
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
