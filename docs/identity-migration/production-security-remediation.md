# Production security remediation proposal

This proposal is not authorized to run. No production SQL was applied while it was written.

## What production does today

Read on 2 Nov 2026 against project `puwjpnmlfwaxtrjtxxsj`, which was `ACTIVE_HEALTHY`:

`public.current_user_role()` is a security-definer function that selects `role` from `public.profiles` where `id = auth.uid()`. An authenticated user who can change `profiles.role` can change the role the rest of the application trusts.

`public.protect_profile_role()` and its trigger are absent. `public.prevent_team_coaches_membership_mutation()` and its trigger are absent. Policy `team_coaches_insert_team_coach` is present, so a coach can insert a membership for themselves. Schema `vanta_identity` is absent.

## Change that would close it

Apply only `supabase/migrations/20261102194500_lock_profile_role_and_team_membership.sql`, the lock already reviewed on PR #17. Do not apply `20261102220958_clerk_application_identity.sql` to production as part of this remediation. That file is the Clerk cutover and belongs on an isolated database first.

The lock migration:

- makes `current_user_role()` read `app_metadata.role` and ignore `profiles.role` and `user_metadata`
- blocks end-user changes to `profiles.role`
- removes the coach self-insert policy and blocks end-user membership inserts and membership-field updates

## Why it must wait

Of 92 profiles, 88 already match `app_metadata.role`. Four profiles have no trusted app role and do have an editable metadata role. Switching the function now would change those four sessions from the profile role to no role. Thirty-four Auth users have no profile. Issue #18 remains open and its eleven-account list was not re-identified person by person.

A logical backup has not been restored to a scratch database. Point-in-time recovery was off when last listed, and an empty backup list is not a successful restore test.

## Required authorization

1. Founder approval that names this lock migration and excludes the Clerk identity migration.
2. A fresh logical dump of `puwjpnmlfwaxtrjtxxsj` and a restore to an isolated local database with the same counts.
3. A reviewed disposition for the four mismatched profiles and for Issue #18 before the function stops reading `profiles.role`.
4. Confirmation that enrollment finalization, which writes profiles as the function owner, still has a path to set the initial role.

Until that approval, production stays as it is.
