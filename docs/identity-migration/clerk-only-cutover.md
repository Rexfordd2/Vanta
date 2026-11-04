# Clerk-only cutover

Checked 2 Nov 2026. No hosted data was changed. A real Clerk Development session was issued locally, and its `role` claim is still absent.

## Inventory

Supabase project `puwjpnmlfwaxtrjtxxsj` (Vanta, us-east-2, Velox organization, Free plan) was `ACTIVE_HEALTHY` on 2 Nov 2026. A read-only query confirmed:

- 126 Auth users, 0 signed in during the prior 30 days
- 92 profiles: 65 athlete, 22 coach, 5 administrator
- 34 Auth users have no profile
- 88 profiles match trusted `app_metadata.role`; 4 differ because that trusted role is absent and an editable metadata role is present
- 14 teams, 14 coach memberships, 16 athlete memberships
- 123 rep captures, 113 rep analyses, 11 coach reviews
- 110 private `rep-videos` objects, 655,192,985 bytes, about 625 MiB
- 13 of those objects have no exact `rep_captures.video_path` match
- 0 billing customer rows

These records are potentially non-disposable. The project is not empty and it is not safe to reset. Production `current_user_role()` selects `role` from `profiles`. The role-protection trigger, the coach-membership trigger, and the Clerk identity schema are absent. The coach self-insert policy is present. No production migration was applied.

Velox.1 and Athlete Ledger are also inactive. Gamespeed.v1 is active and was not queried. Athlete Houze, NIL Roster, NIL Base, and Secrets of Athleticism were not modified.

## Hosted preview

Vanta and Gamespeed.v1 are both active on the Velox Free plan, which allows two active projects. A third hosted project would require a paid organization plan and would bill Gamespeed.v1 as well. Branching production would copy athlete data. The isolated environment remains the local Supabase stack. No preview was created.

## Backup rule

Do not drop Auth users, profiles, or storage until a restored Vanta database has been counted and a logical dump has been restored into a scratch database with matching counts. The migration in `supabase/migrations/20261102220958_clerk_application_identity.sql` is forward-only and does not delete rows. It has been applied only to the disposable local database. It has not been applied to the live production project.

## Application identity

Vanta sign-in is Clerk. Password sign-in and password reset no longer call Supabase Auth. The shared Development issuer is `https://outgoing-mite-62.clerk.accounts.dev`, the same Development instance used by Athlete Houze. Houze production was not changed. The local Houze `sk_test_` values were already rejected by Clerk and were not copied.

A verified session maps `issuer + clerk subject` to a new Vanta profile UUID in `vanta_identity.clerk_links`. Roles live in `vanta_identity.role_grants`. `role: authenticated` remains only the Postgres role. Clerk public metadata is not copied into the session. A revoked link resolves to no profile. A legacy Supabase Auth issuer is not an allowed issuer.

`NEXT_PUBLIC_DEMO_MODE` does not bypass protected routes unless `VANTA_ALLOW_DEMO_MODE=true`, the process is not production, and the Supabase URL is not the Vanta production project.

## Local acceptance

`docs/identity-migration/live-provider-evidence.json` separates local real Clerk JWTs, hosted preview, simulated tokens, blocked checks, and checks that were not run. Hosted preview acceptance is not run because no hosted preview exists. The authorization matrix is `docs/identity-migration/authorization-matrix.md`.
