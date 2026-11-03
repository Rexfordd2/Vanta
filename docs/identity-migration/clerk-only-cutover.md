# Clerk-only cutover

Checked 2 Nov 2026. No hosted data was changed. A real Clerk Development session was issued locally, and its `role` claim is still absent.

## Inventory

Supabase project `puwjpnmlfwaxtrjtxxsj` (Vanta, us-east-2) is `INACTIVE`. Its database host did not resolve, so these counts are unverified:

- Auth accounts
- profiles
- team and coach memberships
- rep captures
- assessment results
- storage objects
- invitations and consent
- billing and Stripe rows
- administrator accounts

`supabase backups list` reports WAL-G enabled, point-in-time recovery disabled, and no restore timestamp. A restore procedure was not verified. Nothing was deleted. The earlier 126-account figure is not evidence that those accounts are disposable.

Velox.1 and Athlete Ledger are also inactive. Gamespeed.v1 is active and was not queried. Athlete Houze, NIL Roster, NIL Base, and Secrets of Athleticism were not modified.

## Backup rule

Do not drop Auth users, profiles, or storage until a restored Vanta database has been counted and a logical dump has been restored into a scratch database with matching counts. The migration in `supabase/migrations/20261102220958_clerk_application_identity.sql` is forward-only and does not delete rows. It has been applied only to the disposable local database. It has not been applied to the inactive production project.

## Application identity

Vanta sign-in is Clerk. Password sign-in and password reset no longer call Supabase Auth. The shared Development issuer is `https://outgoing-mite-62.clerk.accounts.dev`, the same Development instance used by Athlete Houze. Houze production was not changed. The local Houze `sk_test_` values were already rejected by Clerk and were not copied.

A verified session maps `issuer + clerk subject` to a new Vanta profile UUID in `vanta_identity.clerk_links`. Roles live in `vanta_identity.role_grants`. `role: authenticated` remains only the Postgres role. Clerk public metadata is not copied into the session. A revoked link resolves to no profile. A legacy Supabase Auth issuer is not an allowed issuer.

`NEXT_PUBLIC_DEMO_MODE` does not bypass protected routes unless `VANTA_ALLOW_DEMO_MODE=true`, the process is not production, and the Supabase URL is not the Vanta production project.

## Local acceptance

`docs/identity-migration/live-provider-evidence.json` separates local real Clerk JWTs, hosted preview, simulated tokens, blocked checks, and checks that were not run. Hosted preview acceptance is not run because no hosted preview exists. The authorization matrix is `docs/identity-migration/authorization-matrix.md`.
