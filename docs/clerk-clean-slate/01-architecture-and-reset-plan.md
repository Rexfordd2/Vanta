# Vanta Clerk clean-slate architecture and reset plan

Reviewed 5 November 2026. This document is a plan. No production schema, data, Storage object, Clerk user, or Vercel environment was changed while it was written.

Release branch: `release/vanta-clerk-clean-slate`, created from `983307d2a27c26b384ade7533663777a6db026c4` (`security/production-role-lock-rc-20261103`). That commit already contains `origin/main` at `f5e2b4029c9c1fa4429239edc3fd42442601a602`.

## Verdict

Rebuild Vanta accounts on the existing Supabase project `puwjpnmlfwaxtrjtxxsj`. Clerk is the only sign-in system. Supabase remains Postgres, Row Level Security, and private Storage. Do not add a second hosted database, and do not migrate the 126 Supabase Auth users into Clerk.

The November role-lock migrations are already recorded and present in production. Do not apply them again. PR #25 and PR #26 stay unmerged. Their useful pieces are copied onto this branch as new commits, after the conflicts below are removed.

## Evidence collected this session

All database statements were a single `SELECT`. Projects other than Vanta were listed and not queried.

| Check | Result |
| --- | --- |
| Linked project | `puwjpnmlfwaxtrjtxxsj`, name Vanta, East US (Ohio), created 2026-04-12. `supabase projects list` and `supabase/.temp/project-ref`. |
| Other projects in the same org | `lmcngclletjzukksyszp` Velox.1, `duuvyyvfqbzozuhzlbek` Athlete Ledger, `juyggnkcwfwdbhguzdgn` Gamespeed.v1. Not queried. |
| `supabase migration list --linked` | Local and remote both end at `20261104173740`. 38 versions. Clerk versions `20261102220958` and `20261103095000` are absent. |
| Live catalog | Migration head `20261104173740`. Role-lock versions present: `20261102194500`, `20261104173739`, `20261104173740`. `vanta_identity` is absent. |
| Role lock objects | Triggers `protect_profile_role`, `prevent_team_coaches_membership_mutation`, and `protect_team_owner` are present. `team_coaches_insert_team_coach` is absent. `anon` and `authenticated` cannot execute `consume_enrollment_invitation`. `service_role` can. `authenticated` can still execute `finalize_enrollment_invitation_acceptance`. |
| Role function | `current_user_role()` contains `app_metadata` and does not contain `user_metadata` or `vanta_identity`. `protect_profile_role()` and `prevent_team_coaches_membership_mutation()` use `current_user in ('anon', 'authenticated', 'authenticator')`. They do not call `pg_catalog.current_user()`. |
| Policies | 78 public or storage policies still call `auth.uid()`. `profiles` still has one foreign key to `auth.users`. |
| Deployed app | `GET https://vanta-beta.vercel.app/api/health` at `2026-11-05T16:26:24Z` returned `appVersion` `f5e2b4029c9c1fa4429239edc3fd42442601a602`. Launch status: `demoMode` false, Supabase host `puwjpnmlfwaxtrjtxxsj.supabase.co`, billing disabled. |
| Clerk Development issuer | `GET https://outgoing-mite-62.clerk.accounts.dev/.well-known/jwks.json` returned HTTP 200. |
| Encrypted backup | Files in `C:\Users\13109\AppData\Local\VantaSecurityBackup` match the byte sizes and SHA-256 hashes in `docs/identity-migration/production-role-lock-release.md`. They were not decrypted. |
| Planner estimates | `supabase inspect db table-stats --linked` reported estimated row count 0 for populated tables. Those estimates are stale. The counts below are exact `count(*)` results. |

`scripts/security/production-preflight.sql` still expects migration head `20261007200000` and zero role-lock versions. Running it against production today fails because the lock is already applied. That failure is not a reason to run `production-apply.sql`.

## Current architecture

```text
Browser
  -> Vercel production (alias vanta-beta.vercel.app)
  -> Next.js on origin/main f5e2b40
  -> Supabase Auth password session (GoTrue)
  -> Postgres RLS and private Storage on pujwpnmlfwaxtrjtxxsj
```

Sign-in, password reset, and invite completion call Supabase Auth. `profiles.id` equals `auth.users.id`. The deployed route guard is `getSessionRole` on `origin/main`: it prefers `app_metadata.role` and then falls back to user-editable `user_metadata.role`.

The database has moved ahead of that deployment. Since the three November versions were recorded, `current_user_role()` trusts only `app_metadata.role`, profile-role changes and coach membership self-inserts are trigger-locked, and browser roles cannot execute `consume_enrollment_invitation`. The application commit that removes the `user_metadata` fallback is `983307d2a27c26b384ade7533663777a6db026c4` and is not the deployed `appVersion`.

There is no `vanta_identity` schema and no Clerk code on the deployed revision. Production launch status does not report a Clerk configuration. This pass did not list Vercel environment variable names.

Storage buckets `rep-videos`, `rep-thumbnails`, and `music-tracks` are private. Object paths are authorized by `auth.uid()` through `storage_path_athlete_id`.

Athlete Houze reporting in this repo is the synthetic canary in `src/lib/athlete-houze-reporter.ts`. Arena does not send Houze venue, passport, or prize data.

## Target architecture

```text
Browser
  -> Clerk session on the shared Athlete Houze Clerk application
  -> Next.js on this release branch
  -> Supabase client with the Clerk session token as accessToken
  -> vanta_identity.clerk_links (issuer + clerk_sub -> new profile UUID)
  -> vanta_identity.role_grants (athlete, coach, administrator)
  -> RLS and Storage policies use vanta_identity.profile_id()
```

Clerk owns the person, the session, and MFA. The Postgres role on that connection stays `authenticated`. That claim is only the end-user database role. Athlete, coach, and administrator come from `vanta_identity.role_grants`, written by the service role after a verified Clerk session. Clerk public metadata and Supabase `user_metadata` grant nothing.

A Clerk subject such as `user_…` is not a UUID, so it cannot be `auth.uid()` or `profiles.id`. `provision_clerk_profile` creates a new `profiles.id` with `gen_random_uuid()` and inserts `clerk_links` for an issuer that is already in `allowed_issuers`. Email is not the link key. A revoked link resolves to no profile.

The shared-identity rule is: one Clerk user can open Vanta, Athlete Houze, and NIL Base, and each product keeps its own UUID and its own roles. Vanta does not issue sessions for those products, and this reset does not delete or update Clerk users.

`allowed_issuers` does not receive the Development issuer inside the migration. Local databases opt in through seed data. Production receives one approved production issuer in a separate reviewed statement. The Development issuer verified above is `https://outgoing-mite-62.clerk.accounts.dev`.

Supabase Auth passwords, GoTrue users, and `app_metadata.role` end at cutover. They are not a second production login system during or after the release.

## Exact source commits

### Keep as the branch base

| Commit | What it already contains | Disposition |
| --- | --- | --- |
| `f5e2b4029c9c1fa4429239edc3fd42442601a602` | `origin/main`. Live Vercel `appVersion`. | Already an ancestor of this branch. |
| `983307d2a27c26b384ade7533663777a6db026c4` | PR #26 head. App reads `app_metadata.role` only. Three role-lock SQL files. | Branch point. Do not re-apply the SQL. |

Role-lock blobs already applied, and present unchanged on this branch:

| File | Blob |
| --- | --- |
| `supabase/migrations/20261102194500_lock_profile_role_and_team_membership.sql` | `f0221941502f90c1c565a8664b65d49edb1ab54b` |
| `supabase/migrations/20261104173739_revoke_browser_consume_enrollment_invitation.sql` | `eeed0cdd8b930d35da9fdfba057c6985f5dacb6f` |
| `supabase/migrations/20261104173740_protect_team_owner_coach_id.sql` | `8735bc1b96fb9de0d844c53d4e57032d68fb923c` |

Live function text matches the fixed assignment `current_user in (...)`, which is the text in blob `f0221941…`.

### Copy from PR #25, as new commits

PR #25 head is `271f08f6514718d5ddd85758bd53462028e250e3` on `feature/clerk-only-auth-20261102`. Its base is `security/trusted-role-metadata-proof-sprint-20261008` at `b7606390087d4034f059f0178c5ba204b55a12e1`, so a merge would also miss later `main` and PR #26 commits. Do not merge the pull request.

| Commit | Use |
| --- | --- |
| `69dc3280e56e5fabc6c4855a78e871ce02ac4f83` | Retire Supabase password login and add the Clerk session path. |
| `99f893b70618a2f75cd4dc5059c25f67a5e94694` | Keep Clerk preview work off the production Supabase project. |
| `c230ccfa4fdf3d50e1eac78abd955398d76a364e` | Local proof that policies can authorize a Clerk subject. |
| `ef2753ade7c7383d5842f09ec10fed197a4e4cc8` | Real Clerk Development sessions against local Supabase. |
| `27425f57081a52ca8d6b9625353a2bc864d61b4e` | Local browser journeys and the Houze contract note. Recorded local authentication and browser verdicts passed. The capture journey at this commit failed before upload. |
| `8968f981aa5fa2cb07aae9c9ef24bcd3112cbb54` | Capture reaches Storage HTTP 200 and an honest `needs_review` result on local Clerk plus local Supabase. |
| `271f08f6514718d5ddd85758bd53462028e250e3` | Evidence stamp for that capture run. |

The identity implementation to carry forward is the shape in `supabase/migrations/20261102220958_clerk_application_identity.sql` and `src/lib/identity/clerk-supabase-client.ts`: a service-role provision function, `clerk_links`, `role_grants`, `current_user_role()` reading `vanta_identity.app_role()`, and policies rewritten from `auth.uid()` to `vanta_identity.profile_id()`. Land that SQL as a new migration whose version is greater than `20261104173740`. Do not edit `20261102220958` onto a database that never recorded it, and do not `db push` the historical filename over production.

`createClerkSupabaseClient` passes the Clerk session token as `accessToken` and refuses a service-role key. That is the client to keep.

### Leave out of the release

| Source | Why it stays out |
| --- | --- |
| PR #25 file edit of `20261102194500_lock_profile_role_and_team_membership.sql` | Blob on that branch is `89e3d0556b261d70df3be83344e4b523dc088754`. It changes the applied function to `pg_catalog.current_user()`, which the role-lock rehearsal showed rejects every profile and membership write. Production already has the fixed text. |
| `20261103095000_revoke_browser_enrollment_consume.sql` | The same revoke is already live as `20261104173739`. |
| Edit to applied seed `20260731064328_seed_analysis_fault_cue_catalog.sql` | Historical migrations are not rewritten. |
| `f418c94644e6851ec2cc844fc453b3c91369cc9e` | Prototype that maps a Clerk subject onto an existing Vanta UUID. Clean-slate profiles are new UUIDs. |
| `bc5e1c2f4cd55f2423d49fb18dccf823ec819d76` and `4de2edb0459c7f44abdcf0b42f0e8810d70a6b92` | Point-in-time notes that the role lock was unapplied and that hosted preview was blocked. Both are superseded by the checks in this document. |
| Pairing-code preservation of legacy athlete UUIDs | That path keeps accounts the founder has decided not to preserve. |
| Any Clerk user delete, Clerk instance reset, or write to Gamespeed, Athlete Ledger, Velox.1, Athlete Houze, NIL Roster, NIL Base, or Secrets of Athleticism | Out of scope. The Vanta reset is limited to project `puwjpnmlfwaxtrjtxxsj`. |

PR #26 application commits are already in `983307d`. They stay until the Clerk cutover replaces `getSessionRole`. After cutover, route authorization reads `vanta_identity.app_role()` for the verified Clerk subject. Supabase `app_metadata` leaves with the GoTrue users.

## Supabase Auth dependents

These files on the role-lock baseline call `supabase.auth` for the session, password, or OAuth exchange. Pages that only call a server action depend on that action's `getUser()`.

| Area | Files |
| --- | --- |
| Session gate | `src/middleware.ts`, `src/lib/auth/session-role.ts` |
| Password login, signup, reset, sign-out | `src/app/(auth)/actions.ts`, `src/app/(auth)/login/reset-password/complete/page.tsx`, `src/app/auth/callback/route.ts` |
| Invite acceptance | `src/app/(auth)/invite/page.tsx`, `src/app/(auth)/invite/complete/page.tsx`, `src/app/api/invite/route.ts`, `src/app/api/internal/enrollment-invite/route.ts` |
| Athlete app | `src/app/app/actions.ts`, `src/app/app/settings/actions.ts`, `src/app/app/privacy-actions.ts`, `src/app/app/game-mode-actions.ts` |
| Arena | `src/app/app/arena-pack-actions.ts`, `arena-event-actions.ts`, `arena-just-lift-actions.ts`, `arena-crew-actions.ts`, `arena-party-actions.ts`, `arena-challenge-actions.ts`, `arena-rankings-actions.ts`, `arena-season-actions.ts` |
| Coach | `src/app/coach/actions.ts`, `src/app/coach/settings/actions.ts` |
| Public codes | `src/app/(marketing)/event/[code]/page.tsx`, `crew/[code]/page.tsx`, `party/[code]/page.tsx` |
| Analysis, billing, ops | `src/app/api/analyze/route.ts`, `src/app/api/billing/checkout/route.ts`, `src/lib/server/athlete-rep-access.ts`, `src/app/internal/dashboard/actions.ts` |

On PR #25, password login is removed from the auth actions, and these password calls are still present and must be removed rather than copied:

- `src/app/app/settings/actions.ts` (`signInWithPassword`, `updateUser` password)
- `src/app/coach/settings/actions.ts` (same)
- `src/app/(auth)/invite/complete/page.tsx` and `src/app/(auth)/login/reset-password/complete/page.tsx` (`setSession` / `getSession`)
- `src/app/auth/callback/route.ts` (`exchangeCodeForSession`, `verifyOtp`)

Every `auth.uid()` policy is also an identity dependency. Production has 78 of them across `public` and `storage`. The Clerk migration on PR #25 replaces those expressions with `vanta_identity.profile_id()` and raises if any `auth.uid()` policy or public function remains. That assertion is part of the new migration. Helper functions such as `is_assigned_athlete` and `storage_path_athlete_id` have to compare the mapped profile UUID, not the Clerk subject.

## Database and Storage reset scope

Counts were read from `puwjpnmlfwaxtrjtxxsj` on 5 November 2026. No sign-in was recorded in the prior 30 days.

### Remove with the Vanta GoTrue directory and product rows

| Object | Exact count |
| --- | ---: |
| `auth.users` | 126 |
| `auth.identities` | 126 |
| `profiles` | 92 (65 athlete, 22 coach, 5 admin) |
| Profiles whose `app_metadata.role` is not athlete, coach, or admin | 4 |
| `athlete_profiles` | 66 |
| `coach_profiles` | 19 |
| `teams` | 14 |
| `team_coaches` (all active) | 14 |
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
| Storage `rep-videos` | 110 objects, 655,192,985 bytes |
| Athlete date of birth, guardian email, age band | 0 date-of-birth values, 0 guardian emails, all 66 athlete profiles have no `settings.age_band` |

Also remove the dependent rows that reference those accounts: arena membership and result tables if any rows exist at cutover (`arena_rooms` and `arena_matches` were 0), mission and score rows, and enrollment or abuse-limit rows tied to the deleted users. `privacy_requests` is 0, including 0 queued or in review. `billing_customers` is 0. `beta_leads` is 0. `scoring_models` is 0. `rep-thumbnails` and `music-tracks` contain no objects.

`music_tracks` has 5 rows and `music_bank_tracks` has 3. They have no Storage bytes. They are disposable content in this reset, not a legal hold.

### Keep

| Object | Exact count | Reason |
| --- | ---: | --- |
| Schema, extensions, buckets, and the 38 recorded migrations | — | The application still needs this database. |
| `movement_profiles` | 5 | Movement catalog, not athlete history. |
| `fault_definitions` | 45 | Seeded coaching catalog. |
| `cue_definitions` | 51 | Seeded coaching catalog. |
| Bucket definitions for `rep-videos`, `rep-thumbnails`, `music-tracks` | 3 private buckets | Recreated objects use the same private buckets. |

The encrypted backup outside git matches the role-lock runbook hashes. It is an operator copy of the data this plan deletes. Do not restore it over production. After the founder accepts the cutover, delete that backup on the clock already written in the role-lock runbook.

One `cli_login%` Postgres role was visible during the census. This task did not drop or alter it. It is not Vanta application data and it is not part of the account reset.

## Legal and retention constraints

`docs/VANTA_ATTORNEY_REVIEW.md` says engineering must not invent legal conclusions. The repo does not cite a statute that requires Vanta to preserve training video, pose frames, assessments, or performance history. The founder has decided those records are not preserved.

What the repo does record:

- Account deletion and export are queued in `privacy_requests` and fulfilled by an operator. The table comment says this is not an automatic wipe. The live queue has 0 rows, so there is no open request to finish before the reset.
- Operator targets in `docs/VANTA_DATA_MAP.md`, still marked pending attorney confirmation: analytics about 90 days, privacy-request audit rows at least 24 months after completion, inactive beta accounts reviewed after 12 months. There are 0 privacy-request rows to retain. The 432 analytics events are inside the product being reset, and this plan does not treat the 90-day note as a duty to keep them.
- Under-13 self-service is blocked in product copy. No stored age band, date of birth, or guardian email was found. That is an absence of those fields, not a counsel opinion that no minor ever used an account.
- Billing and tax records are not in this database: 0 `billing_customers`, and live launch status reports billing disabled and webhook unconfigured.
- Biometric, likeness, student-privacy, and deletion-SLA questions remain on the attorney list. They are reasons to avoid claiming a compliance badge. They are not a reason this plan keeps the video archive.

Shared Clerk identities, and the databases of Athlete Houze, NIL Roster, GameSpeed, Secrets of Athleticism, and NIL Base, are outside this deletion. Deleting a Vanta profile must not call a Clerk user-delete API.

## Required security changes

1. Add `vanta_identity` in a new migration: `allowed_issuers`, `clerk_links`, `role_grants`, with RLS forced and no privileges for `anon`. The Development issuer is not inserted.
2. Replace `current_user_role()` so it returns the grant for `vanta_identity.profile_id()`. Keep the null result for a missing, revoked, or forged grant.
3. Drop the `profiles` foreign key to `auth.users` so a profile can exist for a Clerk subject after GoTrue users are removed.
4. Rewrite the 78 `auth.uid()` policies and the public functions that still call `auth.uid()`, including Storage policies on `rep-videos`, `rep-thumbnails`, and `music-tracks`. End the migration with the existing assertion that no `auth.uid()` policy or public function remains.
5. Provision and role grants stay `service_role` only. A signed-in user cannot insert their own `clerk_links` or `role_grants` row.
6. Keep the applied role-lock triggers until the GoTrue users and their profile rows are gone. Do not restore `team_coaches_insert_team_coach`, and do not grant `consume_enrollment_invitation` back to `anon` or `authenticated`.
7. Remove the password settings, invite-session, and auth-callback paths listed above. Account settings change name and email through Clerk, not `supabase.auth.updateUser`.
8. `NEXT_PUBLIC_DEMO_MODE` stays false. The PR #25 guard that refuses demo bypass on the production Supabase URL stays.
9. Service-role and Clerk secret keys stay in the host environment. The browser receives the Clerk publishable key and the Supabase publishable key only.

Signed Storage URLs remain bearer tokens until they expire. PR #25 measured a 15-minute TTL. Revoking a Clerk link blocks new authenticated reads. It does not invalidate a URL that was already issued. Cutover should delete the legacy objects so those URLs no longer point at live bytes.

## Production cutover

Do this only after a founder go decision for a named commit on this branch. This plan is not that decision.

1. Freeze the commit. Confirm `git rev-parse HEAD`, a clean tree, and linked project `puwjpnmlfwaxtrjtxxsj`.
2. Re-run the read-only census. Stop if the role-lock versions are missing, if `vanta_identity` already exists, or if the user and object counts need a new founder look.
3. Confirm the production Clerk application is the one Athlete Houze and NIL Base already use. Insert only that production issuer. Do not point production at `outgoing-mite-62.clerk.accounts.dev`.
4. Apply the new identity migration to Vanta only. Do not run `supabase db push` against the other three projects. Do not replay `20261102194500`, `20261104173739`, or `20261104173740`.
5. Deploy the release commit to the existing Vercel project. Add Clerk environment variables there. Leave Gamespeed and the other products on their current hosts.
6. Prove a new Clerk user receives a new Vanta profile UUID, an athlete grant, a private upload, and a denial for another athlete's result. Prove an unlinked Clerk subject gets no rows. Prove a forged Clerk public-metadata admin stays an athlete.
7. Delete Vanta GoTrue users, the legacy profile and performance rows, and the `rep-videos` objects in `puwjpnmlfwaxtrjtxxsj`. Keep the movement, fault, and cue catalog. Do not call Clerk's user-delete API.
8. Re-read aggregate counts: 0 GoTrue users, 0 legacy captures, 0 `rep-videos` objects, catalog counts unchanged, and `vanta_identity` present. Record the deployment id. Leave emails, user ids, and secrets out of the record.
9. Delete the encrypted backup after the founder accepts the cutover, on the existing retention clock.

The free Supabase organization already has Vanta and three other projects. Do not create a third active project or a production branch that copies athlete data. Local Supabase remains the rehearsal target.

## Features after the reset

"Functional" means the feature works for a new Clerk-linked profile on the cutover commit. Historical rows listed above are gone.

| Feature | After the reset |
| --- | --- |
| Marketing pages, terms, privacy, support, beta consent | Functional. They do not read account rows. |
| Password signup, login, and reset | Removed. Clerk is the sign-in. |
| New athlete or coach sign-in | Functional after the production issuer is allowed and provision runs. |
| Capture, upload, analysis, result, breakdown, comparison | Functional for new profiles. The 123 existing captures and 110 videos are deleted. |
| History, progress, sessions | Functional and empty. |
| Coach home, roster, review, comments, invites | Functional for teams created after cutover. The 14 existing teams are deleted. |
| Arena rooms, matches, events, crews, seasons, rankings, party | Functional. Production already has 0 rooms and 0 matches. |
| Game modes and trials | Functional. The 54 challenge attempts are deleted. |
| Metronome and music bank | Functional. The 8 metadata rows and 0 audio objects are not retained. Spotify and SoundCloud stay optional integrations. |
| Movement catalog, faults, and cues | Functional. The 5, 45, and 51 catalog rows stay. |
| Stripe billing | Unchanged and unused. Live billing is disabled and there are 0 customers. |
| Privacy request queue | Functional once its policies use the mapped profile id. Nothing is queued today. |
| Internal readiness and enrollment tools | Functional on this branch's fail-closed diagnostics. They are not the deployed `f5e2b40` behavior until this branch ships. |
| Athlete Houze canary | Stays off for real reports. No production report URL is part of this reset. |
| Demo mode | Stays off. |

## Risks and blockers

1. **Deployed app and database differ.** Vercel is `f5e2b40`, which still accepts `user_metadata.role`. The database ignores that claim and has the write lock. Shipping this release replaces both. Until then, do not treat route access on the live site as the database authorization result.
2. **PR #25 cannot be merged as written.** It rewrites an applied migration into the broken `pg_catalog.current_user()` form and repeats the consume revoke.
3. **Hosted Clerk preview was not run.** Local browser acceptance passed at `27425f57`. Local capture passed later at `8968f981` against local Supabase. Production remains NO-GO until the cutover checks above pass on the release commit.
4. **Password settings remain on the Clerk branch.** Copying those files would leave a Supabase password path in place.
5. **Production Clerk issuer is not selected in this repo.** The Development JWKS is live and is the issuer used for the local Houze regression note. Production Vanta must use the shared production Clerk application, and this pass did not open the Athlete Houze repository.
6. **`auth.uid()` covers 78 policies.** A Clerk token does not make `auth.uid()` equal to a Vanta profile. Cutover before that rewrite would make authenticated reads return no rows.
7. **Signed URLs outlive revocation** for up to 15 minutes. Delete legacy objects as part of cutover.
8. **The encrypted backup still holds the old dump.** Leaving it after cutover keeps a copy of the data the founder chose to drop. Deleting it is an operator step, not a database restore.
9. **Preflight SQL is stale.** `production-preflight.sql` expects the pre-lock head. Do not "repair" that by applying the lock again.
10. **Catalog versus content.** Movement, fault, and cue rows stay. Music metadata is in the delete set because it is not required for a new account to use the product. Say so in the cutover record if an operator later finds a track the product still needs to seed.

## What this task did not do

No migration was applied. No Auth user, profile, policy, trigger, or Storage object was updated. No Clerk user was created or deleted. Velox.1, Athlete Ledger, and Gamespeed.v1 were not queried. The backup was hashed and not decrypted.
