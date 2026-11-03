# Production role-lock release

This is the release procedure for `supabase/migrations/20261102194500_lock_profile_role_and_team_membership.sql`. It is not authorization to run it. Production project `puwjpnmlfwaxtrjtxxsj` was not queried, dumped, or modified.

The lock does not depend on `20261102220958_clerk_application_identity.sql` or `20261103095000_revoke_browser_enrollment_consume.sql`. The rehearsal applied every migration through `20261007200000_arena_prize_integrity.sql`, then only the lock. `vanta_identity` stayed absent.

## Local rehearsal

A disposable Postgres container received the repo schema through the arena prize migration, synthetic auth users, and one synthetic `rep-videos` object. Before the lock, an athlete updated `profiles.role` to `coach`, created a coach profile, and inserted `team_coaches` on a team they did not coach. A coach who already had `app_metadata.role = coach` but no membership inserted one. Both paths succeeded, and the new membership could read the existing video object.

After the lock, trusted athlete, coach, and admin sessions kept those roles. Four synthetic profiles with no trusted `app_metadata.role` resolved `current_user_role()` to null and could not write a replacement role or membership. A database owner could still set the initial role. `finalize_enrollment_invitation_acceptance` returned `completed`, and the replay returned `already_completed`. The owner and an assigned coach read the video. The administrator read count was 0. A new self-insert returned `42501`.

Applying the rollback script restored self-insert. Applying the lock again, including a second apply, denied it. Checks: 16 before, 28 after, 1 rollback, 2 reapplied, 0 failed. Counts are in `role-lock-rehearsal.json`.

## What the four profiles are not

The 2 Nov 2026 read said 92 profiles, 88 already matching `app_metadata.role`, and 4 with no trusted app role. Issue #18's published list is 11 accounts: 7 without a profile and 4 with a profile but no active team or accepted invitation. Those descriptions were not re-identified person by person. Do not treat the four mismatched profiles as the eleven Issue #18 accounts. Thirty-four Auth users had no profile in that same read. No production metadata is changed by this migration.

## Memberships without independent evidence

`team_coaches` has no invitation foreign key. A server enrollment writes `metadata.source = default_team_bootstrap`. A client self-insert writes no source. In the rehearsal, two unsourced rows remained after the lock, and the historical self-insert could still read the video because `is_assigned_athlete` trusts the row. This release does not delete memberships. Production was not counted. An operator review of rows whose `metadata.source` is empty is a separate authorized task.

## Backup and scratch restore

Do not download production customer data until the founder authorizes that copy.

1. Confirm the target ref is `puwjpnmlfwaxtrjtxxsj`.
2. Confirm point-in-time recovery in the Supabase dashboard. It was off when last listed. An empty backup list is not a restore test.
3. After authorization, take a logical dump with `supabase db dump --linked` or the dashboard backup. Store it outside the git repo.
4. Restore that dump into a new local database. Do not restore it over the Clerk acceptance database or over production.
5. Compare counts only:

```sql
select
  (select count(*) from auth.users) as auth_users,
  (select count(*) from public.profiles) as profiles,
  (select count(*) from public.team_coaches) as memberships,
  (select count(*) from public.enrollment_invitations) as invitations;
```

6. Run the same count query against production and require equal counts. Do not select email, names, metadata, or tokens.
7. Destroy the scratch database and the dump when the compare is recorded.

## Preflight

- Founder approval names `20261102194500_lock_profile_role_and_team_membership.sql` and excludes both Clerk migration files.
- `auth.jwt()` exists. Hosted Supabase provides it. The lock reads `auth.jwt() -> 'app_metadata' ->> 'role'`.
- `protect_profile_role` is absent, so the lock is not already applied.
- Policy `team_coaches_insert_team_coach` is present.
- Schema `vanta_identity` is absent.
- The scratch restore counts matched.
- A written disposition exists for the four profiles and, separately, for Issue #18. Do not bulk-copy `user_metadata.role` into `app_metadata`.

## Release order

1. Complete the preflight.
2. Apply only the lock file. Do not run `supabase db push` if that would also apply the Clerk files.
3. Run the post-release catalog checks below.
4. Ship the diagnostic fail-closed commits with the application deploy. They are `7bd1039` and `cbc5490`. They are not part of the SQL file. Missing, blank, and wrong `INTERNAL_READINESS_SECRET` bearers return 401 and do not run the probe.

## Rollback

`scripts/security/rollback-role-lock.sql` restores `current_user_role()` from `profiles.role`, drops the two triggers, and recreates the client self-insert policy. The local rehearsal proved that this brings the hole back. The migration itself does not delete rows, so the function rollback is enough unless someone has since deleted memberships by hand. Restoring the logical dump is the path if row data was changed outside this migration. Rolling back returns production to the vulnerable policies, so it is an incident action, not a routine step.

## Post-release checks

Run these as catalog and count queries. Do not print user rows.

- `current_user_role()` contains `app_metadata` and does not read `public.profiles`.
- Triggers `protect_profile_role` and `prevent_team_coaches_membership_mutation` exist.
- Policy `team_coaches_insert_team_coach` is absent.
- `vanta_identity` is absent.
- A trusted coach session still resolves `coach`. An account with no `app_metadata.role` resolves null.
- `GET /api/internal/readiness` and `GET /api/internal/spotify-probe` return 401 when the bearer secret is absent.

## Decision

Local rehearsal of this lock is ready for review. Production application is NO-GO until the founder approval, the scratch restore, and the separate dispositions for the four profiles and Issue #18 are recorded.
