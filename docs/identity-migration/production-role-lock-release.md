# Production role-lock release

Production project: `puwjpnmlfwaxtrjtxxsj`. This runbook is not authorization. Nothing here has been run against production except the read-only export recorded below. Production stays NO-GO until the founder approves the frozen SHA named in the GO request.

## Frozen scope

The release is PR #26 at the SHA in the GO request, built on `main`. It contains three SQL files and the production-compatible application changes in that PR. Nothing else ships.

| File | Git blob |
| --- | --- |
| `supabase/migrations/20261102194500_lock_profile_role_and_team_membership.sql` | `f0221941502f90c1c565a8664b65d49edb1ab54b` |
| `supabase/migrations/20261104173739_revoke_browser_consume_enrollment_invitation.sql` | `eeed0cdd8b930d35da9fdfba057c6985f5dacb6f` |
| `supabase/migrations/20261104173740_protect_team_owner_coach_id.sql` | `8735bc1b96fb9de0d844c53d4e57032d68fb923c` |

These blobs are unchanged from candidate `132191a84382e35d3b822578385ceb3fa1ed15c2`. `scripts/security/run-production-sql.ps1` refuses to run if any of them differs.

The application changes make the app read roles only from `app_metadata.role`, keep invitation consume on the service-role client, and fail closed on internal diagnostics. Compared with `main`, the PR has no Clerk code or migration, no `vanta_identity`, no package changes, and no identity reset. The only Auth user deletion is cleanup inside the disposable GoTrue test. Excluded: `20261102220958_clerk_application_identity.sql`, `20261103095000_revoke_browser_enrollment_consume.sql`, PR #17, and PR #25.

## Local rehearsal

A disposable Postgres container received the repo schema through the arena prize migration, synthetic auth users, and one synthetic `rep-videos` object. Before the lock, an athlete updated `profiles.role` to `coach`, created a coach profile, and inserted `team_coaches` on a team they did not coach. A coach who already had `app_metadata.role = coach` but no membership inserted one. Both paths succeeded, and the new membership could read the existing video object.

After the lock, trusted athlete, coach, and admin sessions kept those roles. Synthetic profiles with no trusted `app_metadata.role` resolved `current_user_role()` to null and could not write a replacement role or membership. A database owner could still set the initial role. `finalize_enrollment_invitation_acceptance` returned `completed`, and the replay returned `already_completed`. The owner and an assigned coach read the video. The administrator read count was 0. A new self-insert returned `42501`.

On Postgres 17 the first draft of the triggers used `pg_catalog.current_user`, which is parsed as a column and rejects every profile and membership write, including service-role enrollment. The release uses unqualified `current_user`. After that correction the rehearsal passed again. `vanta_identity` stayed absent.

A separate disposable proof showed `anon` can execute `consume_enrollment_invitation` when Supabase default privileges granted it at creation. With the invitation id and email, that call marked the invitation accepted and stored a caller-chosen user id. The invited user's finalize then returned `invalid`. An active coach updated `owner_coach_id`. After `20261104173739` and `20261104173740`, anon and authenticated consume returned `42501`, service_role consume still worked, a coach rename still succeeded, and an owner change returned `42501`.

The release scripts were then run on a fresh disposable copy at migration head `20261007200000`:

- The preflight catalog rows passed.
- `production-apply.sql` printed `GUARD PASS`, `VERIFY PASS`, and `APPLY COMMITTED`.
- Every post-check catalog row passed.
- All six canary checks passed, and no canary row persisted.
- A second apply stopped at the guard.
- On a clone with an injected inherited `consume` grant, the apply reached `VERIFY FAIL`, and the whole transaction rolled back. That left no triggers, the insert policy present, no recorded versions, and the old role function.
- The canary against the pre-lock clone failed, as it should.

## Account and membership disposition

No account is promoted, demoted, deleted, or edited by this release. No membership is revoked. No `user_metadata.role` is copied into `app_metadata`.

| Group | Count | Disposition |
| --- | --- | --- |
| Auth users | 126 | Preserved. |
| Profiles with trusted `app_metadata.role` | 88 | Keep their role. No action. |
| Profiles with no trusted role | 4 | Fail closed. `current_user_role()` and app routes resolve null. They cannot write a role or membership. Rows stay. |
| Of those 4, with rep records | 1 | Fail closed. Rep rows, analyses, and Storage objects are preserved and not deleted. Access returns only through the recovery below. |
| Issue #18 accounts | 11 | Unverified. No grant and no deletion. Seven have no profile and get no app role. Four have a profile but no active team or accepted invitation, and fail closed like the group above. Do not assume they are the same four. |
| Active `team_coaches` | 14 | Preserved. All match `teams.owner_coach_id`, and all are on trusted coach or admin roles. Owner changes are blocked after the release. |

No sign-ins were recorded in the last 30 days, so no current session is expected to change behavior at release.

Access for any fail-closed account returns only by an operator Auth-admin `app_metadata.role` stamp, after all of the following:

- the evidence comes from outside anything the user can edit, such as an accepted invitation, a billing record, or the founder's written confirmation;
- the decision is recorded in the private worksheet outside git;
- the founder approves that one account;
- the user signs in again afterward.

Missing `metadata.source` on a membership is not proof that it is invalid, and the 12 unsourced rows are not changed.

## Backup and scratch restore

The read-only export of `puwjpnmlfwaxtrjtxxsj` is complete. It was made with CLI 2.75.0 and `--linked`, and encrypted with AES-256-CBC plus HMAC-SHA256, with a DPAPI-wrapped key for `MSI\13109`. The files are in `C:\Users\13109\AppData\Local\VantaSecurityBackup`, outside git, with an ACL for `MSI\13109` only.

| File | Bytes | SHA-256 |
| --- | ---: | --- |
| `roles.sql.aes` | 416 | `05DC240B8CE4D629A1A56214453AEA583F74DFE53010B6DC59E6914ED7D8C3C7` |
| `schema.sql.aes` | 286896 | `C6B9E7164DE4DC80A4CCADCFDC8D07533E1C35CE940F0A07DC1DFD23848DBCE9` |
| `data.sql.aes` | 3533792 | `DD1FA80ECCF6526E2D4D8EDF31E96ADB966F7840F943299E599A1D5C3FB5E6DD` |
| `auth-data.sql.aes` | 236432 | `01A3E0D6C2C3ED9EF06B4B15399EEF037505399D71C0236F8956E609F0A49CD3` |
| `vanta-backup-key.dpapi` | 294 | `6E1C6A17A4ABA7759AF07E06114D18857105E365316D3B245E19D299795DE22D` |

On CLI 2.75.0, `--data-only --use-copy` already contains `auth.users` and `auth.identities`, so `auth-data.sql` is a check file and is not loaded on top.

The scratch restore passed. The restore order was `roles.sql`, then `schema.sql`, then `data.sql`, into a new local database. Results:

- **Row counts:** all 77 populated tables matched the dump, with 0 mismatches. Auth had 126 users and 126 identities. Public had 92 profiles, 14 teams, 14 `team_coaches`, and 6 invitations.
- **Foreign keys:** 0 orphans across 123 constraints.
- **Schema objects:** the public tables, functions, triggers, policies, RLS flags, and indexes all matched the schema file.

The scratch stack ran production's Auth v2.194.0 and Storage v1.67.23. Three differences from production were handled in the scratch database only:

- Four empty hosted-only Auth tables were skipped.
- Seven hosted columns were added as nullable text.
- The `supabase_admin` timeout was not applied.

The scratch database and decrypted files were deleted.

Storage object bytes are not in the backup. A database restore does not recover video files.

Retention: keep the encrypted files and key until the founder records that the production release was validated, then delete them within 7 days. Delete on day 30 if that record is not written, unless the founder extends the date in writing.

## Execution sequence

Run from a clean checkout of the frozen SHA on the operator machine. Each step must finish before the next. Every SQL step prints aggregates only.

1. **Identity.** Confirm the following. Any mismatch is STOP.
   - `git rev-parse HEAD` equals the frozen SHA, and `git status --porcelain --untracked-files=no` is empty.
   - `supabase/.temp/project-ref` reads `puwjpnmlfwaxtrjtxxsj`.
   - `.\scripts\security\run-production-sql.ps1 -Step preflight -ExpectedSha <SHA> -VerifyOnly` prints `FILES_VERIFIED=3`.
   - The current production deployment is recorded (it was `vanta-kdabclo1y-athleteledger.vercel.app` at preparation).
   - The encrypted backup hashes above still match.
2. **Preflight, read-only.** Run `.\scripts\security\run-production-sql.ps1 -Step preflight -ExpectedSha <SHA>`. The password is typed into a hidden prompt. Every row must read PASS:
   - the migration head is `20261007200000`;
   - the lock triggers are absent, the insert policy is present, and anon can still execute `consume`;
   - `vanta_identity` is absent;
   - the counts match the backup: 126 users, 126 identities, 92 profiles, 14 teams, 14 memberships, 6 invitations, and 4 profiles without a trusted role.

   Any FAIL is STOP.
3. **Apply, one transaction.** Run `.\scripts\security\run-production-sql.ps1 -Step apply -ExpectedSha <SHA> -ConfirmProject puwjpnmlfwaxtrjtxxsj`. The script works in this order:
   - It runs `BEGIN` with `lock_timeout` of 5 seconds and `statement_timeout` of 120 seconds.
   - It runs the guard, then includes the three files unchanged, in order.
   - It records the three versions in `supabase_migrations.schema_migrations`.
   - It runs the in-transaction verification, then `COMMIT`.

   Expected output is `GUARD PASS`, `VERIFY PASS`, and `APPLY COMMITTED`. Any error aborts the whole transaction, and production keeps its prior state. Do not retry until the output is reviewed. Do not run `supabase db push`, `supabase migration up`, or the files one at a time.
4. **Catalog and RLS check, read-only.** Run `-Step postcheck`. Every row must read PASS:
   - `current_user_role()` reads `app_metadata` and not profiles;
   - three triggers are enabled, and the insert policy is absent;
   - anon and authenticated cannot execute `consume`, service_role can, and authenticated can still execute `finalize`;
   - RLS is on for the four key tables, and the counts are unchanged.
5. **Synthetic canary, rolled back.** Run `-Step canary`. It uses a made-up user id with no Auth user or profile, sets JWT claims in the transaction, and always ends in ROLLBACK. All six lines must read `CANARY PASS`:
   - a trusted coach claim resolves `coach`;
   - membership self-insert is denied;
   - profile role insert is denied;
   - authenticated `consume` is denied;
   - a `user_metadata`-only admin resolves null;
   - anon `consume` is denied.
6. **Application deploy.** Deploy the frozen SHA to Vercel production from the same clean checkout with `vercel deploy --prod --yes`, and record the deployment id. Production env already has `INTERNAL_READINESS_SECRET` and the Supabase keys, and no Clerk variables. Merge PR #26 into `main` with a merge commit only after the post-deploy check passes, so `main` matches what is live.
7. **Post-deploy check.**
   - `GET /api/health` returns 200.
   - `GET /api/internal/readiness` and `GET /api/internal/spotify-probe` without a bearer return 401.
   - A trusted coach sign-in reaches the coach home.
   - An account with only `user_metadata.role` gets no role route.
   - Rerun `-Step postcheck`. It must still pass.
8. **Record.** Write the SHA, deployment id, and PASS lines into the PR. Leave out user rows, emails, ids, and credentials. The founder then records release validation, which starts the backup retention clock.

SQL goes before the app deploy because `main` is already compatible with the lock:
- Settings saves upsert the profile with its role unchanged, which the trigger allows.
- Enrollment uses the security-definer finalize.
- `consume` is called only with the service-role client.

The deploy then removes `main`'s `user_metadata.role` route fallback.

## STOP procedure

STOP means freeze in the safest state reached. It never reopens a closed path. If any step reports FAIL, STOP, or an unexpected error:

1. Stop. Do not retry, do not run the next step, and do not deploy.
2. Before step 3 commits, production is unchanged. Record the failing check and end.
3. If step 3 aborted, the transaction rolled back and production is unchanged. Run `-Step preflight` once to confirm the prior state. Record and end.
4. After step 3 committed, keep the lock in place. Do not run `scripts/security/rollback-role-lock.sql`. Do not recreate `team_coaches_insert_team_coach`. Do not grant `consume` back to anon or authenticated. Do not restore the backup over production.
5. After step 6, do not roll the app back to the pre-release deployment on your own. That deployment trusts `user_metadata.role`, including for admin routes. Fix forward with a new commit through CI. If the site has to come down, block traffic at the Vercel project and do not roll back. Rolling back needs a separate written founder decision.
6. Report to the founder with aggregate output only.

## Fail-closed incident recovery

- **A legitimate account lost access.** Use the account recovery in the disposition section. That is an operator `app_metadata` stamp from evidence the user cannot edit, recorded privately, with founder approval and a fresh sign-in. Never copy `user_metadata.role`.
- **Service-role enrollment or bootstrap fails after the release.** That is a defect in the triggers. Keep the lock, stop enrollment, and fix forward with a new reviewed migration.
- **Row data was damaged outside this release.** Restore into a new scratch project from the encrypted backup, compare first, and copy back only the affected rows, with separate approval. Never restore over production.
- **Existing sessions.** Tokens keep their claims until expiry. A new `app_metadata.role` takes effect at the user's next sign-in or refresh.

`scripts/security/rollback-role-lock.sql` restores `profiles.role` as the role source and recreates the client self-insert policy. It reopens the vulnerability. It is not part of this procedure, and using it requires a separate written founder decision.

## Decision

Production stays NO-GO until the founder approves the frozen SHA, the three files above, and the deploy of that SHA. That approval does not cover account role changes, membership changes, deletions, a backup restore over production, Storage byte copies, PR #17, PR #25, or `supabase db push`.
