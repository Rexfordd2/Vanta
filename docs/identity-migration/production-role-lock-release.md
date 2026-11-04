# Production role-lock release

This is the release procedure for the three SQL files named in the preflight. It is not authorization to run them. Production project `puwjpnmlfwaxtrjtxxsj` was not queried, dumped, or modified by this preparation.

The lock does not depend on `20261102220958_clerk_application_identity.sql` or `20261103095000_revoke_browser_enrollment_consume.sql`. The rehearsal applied every migration through `20261007200000_arena_prize_integrity.sql`, then only the lock. `vanta_identity` stayed absent.

## Local rehearsal

A disposable Postgres container received the repo schema through the arena prize migration, synthetic auth users, and one synthetic `rep-videos` object. Before the lock, an athlete updated `profiles.role` to `coach`, created a coach profile, and inserted `team_coaches` on a team they did not coach. A coach who already had `app_metadata.role = coach` but no membership inserted one. Both paths succeeded, and the new membership could read the existing video object.

After the lock, trusted athlete, coach, and admin sessions kept those roles. Four synthetic profiles with no trusted `app_metadata.role` resolved `current_user_role()` to null and could not write a replacement role or membership. A database owner could still set the initial role. `finalize_enrollment_invitation_acceptance` returned `completed`, and the replay returned `already_completed`. The owner and an assigned coach read the video. The administrator read count was 0. A new self-insert returned `42501`.

Applying the lock again, including a second apply, denied self-insert. On Postgres 17 the first draft of the triggers used `pg_catalog.current_user`, which is parsed as a column and rejects every profile and membership write, including service-role enrollment. The release candidate uses unqualified `current_user`. After that correction, the disposable database passed the pre-lock escalation and self-insert, the post-lock denials, enrollment completion and replay, owner and assigned-coach video reads, admin video denial, and the historical unsourced membership still reading video. Rollback reopened self-insert. Reapplying the lock denied it again. `vanta_identity` stayed absent.

A separate disposable proof showed `anon` can execute `consume_enrollment_invitation` when Supabase default privileges granted it at creation. Knowing the invitation id and email, that call marked the invitation accepted and stored a caller-chosen user id. It did not write a profile, role, or membership. The invited user's finalize then returned `invalid`. A wrong email left the invitation pending. An active coach updated `owner_coach_id`. After `20261104173739` and `20261104173740`, anon and authenticated consume returned `42501`, service_role consume still returned accepted, a coach rename still succeeded, an owner change returned `42501`, and a new finalize returned `completed` then `already_completed`. Repeating those two files kept the revoke and the trigger.

## What the four profiles are not

The 2 Nov 2026 read said 92 profiles, 88 already matching `app_metadata.role`, and 4 with no trusted app role. Issue #18's published list is 11 accounts: 7 without a profile and 4 with a profile but no active team or accepted invitation. Those descriptions were not re-identified person by person. Do not treat the four mismatched profiles as the eleven Issue #18 accounts. Thirty-four Auth users had no profile in that same read. No production metadata is changed by this migration.

## Memberships

A later read-only aggregate, not a row export, says all 14 active `team_coaches` rows match `teams.owner_coach_id`. Twelve have no `metadata.source`. Two have `source=default_team_bootstrap`. All 14 accounts have trusted `app_metadata.role` of coach or admin. The four profiles with no trusted app role have no active team membership. This release does not delete or revoke memberships. Missing source is not proof of an invalid row. Owner match is not permanent while an active coach can update `owner_coach_id`.

The private worksheet stays outside git. For each unsourced membership, record only a disposition code: accepted invitation, billing or operator provisioning, owner match already supplied, documented fixture, or none. Do not copy names, emails, or ids into the PR.

## Backup and scratch restore

Do not download production customer data until the founder authorizes that copy and its destination.

`supabase db dump --linked` is not a complete backup. Current CLI documentation says the default dump contains neither data nor custom roles, and `pg_dump` is invoked with flags that exclude managed schemas, including `auth` and `storage`. CLI 2.75.0, the version checked here, supports `--data-only`, `--role-only`, `--schema`, `--use-copy`, and `--linked`. Do not pass `--db-url` or `--password`. Those put the database credential on the command line.

After authorization, write four files to the named encrypted destination outside this repo. Access is the founder and one named operator. CI and the PR do not receive the files.

1. Confirm the linked ref is `puwjpnmlfwaxtrjtxxsj`. Confirm point-in-time recovery in the dashboard. The last recorded state was off. An empty backup list is not a restore test.
2. `supabase db dump --linked -f roles.sql --role-only`
3. `supabase db dump --linked -f schema.sql`
4. `supabase db dump --linked -f data.sql --use-copy --data-only`
5. `supabase db dump --linked -f auth-data.sql --use-copy --data-only --schema auth`

The schema file is public and other non-managed schemas. The data file is their rows. `auth-data.sql` is the independent Auth export. It includes `auth.users` and `auth.identities`, which a public data dump omits. It also contains session material, so the file stays encrypted and is never printed. Storage object bytes are not in any of these files. `storage` is a managed schema, and object bytes live in Storage, not in the SQL dump. Counting `storage.objects` is a separate read-only check. Copying video bytes is a separate authorization and is not part of this preflight.

Restore into a new empty database. Do not restore over the local Vanta database or over production. Order, from the Supabase backup guide: roles, then schema, then data with `session_replication_role` set to `replica`, then the auth data file into that scratch database.

Compare counts only. Require equality with the same counts read from production:

```sql
select
  (select count(*) from auth.users) as auth_users,
  (select count(*) from auth.identities) as auth_identities,
  (select count(*) from public.profiles) as profiles,
  (select count(*) from public.team_coaches) as memberships,
  (select count(*) from public.enrollment_invitations) as invitations,
  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind = 'r') as public_tables;
```

Do not select email, names, video paths, passwords, tokens, or metadata. A scratch database that cannot show the same `auth.users` count is not a verified backup. Keep the files only until that record exists, and no longer than 7 days. Then delete the four files and the scratch database.

## Preflight

- Founder approval names these three files and excludes both Clerk migration files: `20261102194500_lock_profile_role_and_team_membership.sql`, `20261104173739_revoke_browser_consume_enrollment_invitation.sql`, and `20261104173740_protect_team_owner_coach_id.sql`.
- `auth.jwt()` exists. Hosted Supabase provides it. The lock reads `auth.jwt() -> 'app_metadata' ->> 'role'`.
- `protect_profile_role` and `protect_team_owner` are absent, so those locks are not already applied.
- Policy `team_coaches_insert_team_coach` is present.
- `anon` and `authenticated` can still execute `consume_enrollment_invitation(uuid,uuid,text)`.
- Schema `vanta_identity` is absent.
- The scratch restore counts matched, including `auth.users`.
- A written disposition exists for the four profiles and, separately, for Issue #18. Do not bulk-copy `user_metadata.role` into `app_metadata`.

## Release order

1. Complete the preflight.
2. Apply only these three files, in this order. Do not run `supabase db push`.
   - `20261102194500_lock_profile_role_and_team_membership.sql`
   - `20261104173739_revoke_browser_consume_enrollment_invitation.sql`
   - `20261104173740_protect_team_owner_coach_id.sql`
3. Run the post-release catalog checks below.
4. Ship the diagnostic fail-closed commits with the application deploy. They are `7bd1039` and `cbc5490`. They are not part of the SQL file. Missing, blank, and wrong `INTERNAL_READINESS_SECRET` bearers return 401 and do not run the probe.

## Rollback

`scripts/security/rollback-role-lock.sql` restores `current_user_role()` from `profiles.role`, drops the two triggers, and recreates the client self-insert policy. The local rehearsal proved that this brings the hole back. The migration itself does not delete rows, so the function rollback is enough unless someone has since deleted memberships by hand. Restoring the logical dump is the path if row data was changed outside this migration. Rolling back returns production to the vulnerable policies, so it is an incident action, not a routine step.

## Post-release checks

Run these as catalog and count queries. Do not print user rows.

- `current_user_role()` contains `app_metadata` and does not read `public.profiles`.
- Triggers `protect_profile_role`, `prevent_team_coaches_membership_mutation`, and `protect_team_owner` exist.
- Policy `team_coaches_insert_team_coach` is absent.
- `anon` and `authenticated` cannot execute `consume_enrollment_invitation(uuid,uuid,text)`. `service_role` can.
- `vanta_identity` is absent.
- A trusted coach session still resolves `coach`. An account with no `app_metadata.role` resolves null.
- `GET /api/internal/readiness` and `GET /api/internal/spotify-probe` return 401 when the bearer secret is absent.

## Decision

Production application is NO-GO until the founder authorizes the encrypted backup and its scratch restore, the counts match, and a later approval names the three SQL files above. Do not copy `user_metadata.role` into `app_metadata`. Do not revoke memberships. Do not run `scripts/security/rollback-role-lock.sql` as recovery.
