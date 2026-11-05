# Production cutover

Hosted acceptance of the isolated preview passed. Production has not been changed.

**VANTA CLERK PRODUCTION: NO-GO**

**VANTA LEGACY DATA RESET: NOT EXECUTED**

**CROSS-APP ATHLETE HOUZE INTEGRATION: PENDING**

**PRODUCTION CUTOVER PREPARED: YES**

**PRODUCTION CHANGES: NONE**

## Founder authorization

There is no founder authorization to change production.

The next production action needs a separate approval that names all of these:

- Supabase project `puwjpnmlfwaxtrjtxxsj` (name Vanta, region `us-east-2`)
- The release commit that contains migrations `20261105163538`, `20261105192723`, and `20261105194917`
- This deletion manifest
- The statement that shared Clerk users, and the Velox.1, Athlete Ledger, and Gamespeed.v1 projects, are outside the deletion

A passing preview is not that approval.

## Tested preview

| Item | Value |
| --- | --- |
| SHA exercised by Playwright | `b7abdda84739e24e49cd1caa50eb6f4f8d16e272` |
| Deployment | `dpl_8uza6dH1QxQqHHpNSdUdNsuDxj9N` |
| URL | `https://vanta-fnxrk4x87-athleteledger.vercel.app` |
| Binding | `isolated-preview` for `nbwzzvqxrfsmoyzpkzua` |
| Playwright | 13 passed, 0 skipped |
| Placeholder emails | 0 of 4 profiles |

Details are in `docs/clerk-clean-slate/03-hosted-acceptance.md`.

## Production identity, unchanged

Checked again after the preview acceptance. Organization Velox, free plan.

| Project | Ref | Region | Status |
| --- | --- | --- | --- |
| Vanta | `puwjpnmlfwaxtrjtxxsj` | `us-east-2` | `ACTIVE_HEALTHY` |
| vanta-clerk-preview | `nbwzzvqxrfsmoyzpkzua` | `us-east-1` | `ACTIVE_HEALTHY` |
| Velox.1 | `lmcngclletjzukksyszp` | `us-west-1` | `INACTIVE` |
| Athlete Ledger | `duuvyyvfqbzozuhzlbek` | `us-west-2` | `INACTIVE` |
| Gamespeed.v1 | `juyggnkcwfwdbhguzdgn` | `us-west-2` | `INACTIVE` |

`GET https://vanta-beta.vercel.app/api/health` still returns `appVersion` `f5e2b4029c9c1fa4429239edc3fd42442601a602` and no preview binding. The current production deployment is `dpl_4AWgAyrEJipaM4N7WdXkmkbcVeiv`.

Production environment names do not include `CLERK_SECRET_KEY`, `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, or `CLERK_ISSUER_DOMAIN`. They still include `SUPABASE_JWT_SECRET` and the Athlete Houze reporting variables. Those reporting variables were not read, rotated, or enabled.

Read-only production aggregates:

| Measure | Value |
| --- | --- |
| Migration rows | 38 |
| Migration head | `20261104173740` |
| Clerk migration `20261105163538` | 0 |
| `vanta_identity.clerk_links` | absent |
| `auth.users` | 126 |
| `profiles` | 92 |

## Schema audit

The production database is the role-lock schema. It does not have `vanta_identity`. The preview database is ahead by these unapplied production migrations:

- `20261105163538_clerk_application_identity.sql`
- `20261105192723_clerk_profile_email_sync.sql`
- `20261105194917_clerk_session_expiry.sql`

Do not replay `20261102194500`, `20261104173739`, or `20261104173740`. Do not `supabase db push --linked` from this checkout. The linked ref is the production project.

## Production Clerk configuration required later

Names only. No secret values are recorded here.

| Variable | Required class |
| --- | --- |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | `pk_live_` for the Vanta production Clerk instance |
| `CLERK_SECRET_KEY` | `sk_live_` for that same instance |
| `CLERK_ISSUER_DOMAIN` | The production Clerk issuer host |

The production issuer must be inserted into `vanta_identity.allowed_issuers` with environment `production`. The Development issuer `outgoing-mite-62.clerk.accounts.dev` must not be inserted there. The Development `sk_test_` and `pk_test_` keys used by the preview must not be copied to Production.

The Athlete Houze repository has a separate live Clerk secret. It was not used and it is not assumed to be the Vanta production instance until the founder identifies that instance.

## Deletion manifest

Not executed. Recount these aggregates immediately before any delete. The counts below are the Task 1 census, and today's read still shows 126 auth users and 92 profiles.

Remove, only inside `puwjpnmlfwaxtrjtxxsj`, after the founder approval:

| Object | Census count |
| --- | ---: |
| `auth.users` | 126 |
| `profiles` | 92 |
| `athlete_profiles` | 66 |
| `coach_profiles` | 19 |
| `teams` | 14 |
| `team_coaches` | 14 |
| `team_athletes` | 16 |
| `enrollment_invitations` | 6 |
| `sessions` | 85 |
| `rep_captures` | 123 |
| `rep_analyses` | 113 |
| `pose_frames` | 597 |
| `coach_reviews` | 11 |
| `coach_comments` | 6 |
| `challenge_attempts` | 54 |
| `analytics_events` | 432 |
| Storage `rep-videos` | 110 objects |
| `music_tracks` / `music_bank_tracks` | 5 / 3 rows, no storage bytes |

Also remove dependent arena, mission, and enrollment rows if any exist at recount time. `privacy_requests`, `billing_customers`, `beta_leads`, and `scoring_models` were 0.

Keep the schema, the migration history, both private bucket definitions, and the movement catalog: `movement_profiles`, `fault_definitions` (45), and `cue_definitions` (51). Keep secrets, the production domain, and the role-lock triggers until the legacy rows are gone.

Do not call the Clerk user-delete API. Do not delete rows in any other Supabase project. Do not delete `storage.objects` with a direct SQL delete. A local rehearsal on `supabase_db_vanta` accepted the product-table deletes and then rolled them back. `delete from storage.objects` raised `storage.protect_delete()`. Storage objects have to be removed through the Storage API. The local database had 0 profiles before that rehearsal. After rollback it still has 4 movement profiles and 45 fault definitions.

## Cutover sequence, after approval only

1. Recount the manifest. Stop if `vanta_identity` already exists or the counts need a new founder look.
2. Add the production Clerk key names above to the Vercel Production environment. Leave preview keys in place. Leave billing and Athlete Houze reporting unset or unchanged.
3. Insert only the approved production issuer.
4. Apply the three Clerk migrations to `puwjpnmlfwaxtrjtxxsj` by an explicit database URL for that project. Do not use `--linked` blindly and do not push the other projects.
5. Deploy the approved commit to the existing Vercel project. Confirm `/api/health` returns that SHA on `https://vanta-beta.vercel.app`.
6. Prove a new Clerk user gets a new profile UUID, the verified email, an athlete grant, a private upload, and a denial for another athlete. Prove an expired token and a revoked link return no profile.
7. Delete the legacy rows in the manifest and the `rep-videos` objects through the Storage API.
8. Re-read aggregates: 0 `auth.users`, 0 legacy captures, 0 `rep-videos` objects, catalog counts unchanged.

## Monitoring and recovery

Production health for the current release is `GET https://vanta-beta.vercel.app/api/health`. It returned 200 for `f5e2b4029c9c1fa4429239edc3fd42442601a602` after the preview acceptance.

If a Clerk deployment is promoted by mistake, roll Vercel back to `dpl_4AWgAyrEJipaM4N7WdXkmkbcVeiv` before any database wipe. Do not restore the encrypted backup at `C:\Users\13109\AppData\Local\VantaSecurityBackup`.

## Release gates

Preview evidence is recorded in the acceptance report. The production release gates stay open until the approved cutover is exercised on `vanta-beta.vercel.app`.

- [ ] Clerk is the only Vanta user sign-in provider on production
- [ ] Production starts from a clean dataset
- [ ] Vanta-only legacy data reset is verified
- [ ] A new production athlete creates and retains a profile
- [ ] Production video assessment passes
- [ ] Production coach and admin permissions are verified
- [ ] Production athlete isolation is verified
- [ ] The production deployment passes its own acceptance tests
- [ ] The Clerk production release monitoring is exercised
