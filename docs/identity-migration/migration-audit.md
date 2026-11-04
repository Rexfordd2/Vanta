# Clerk identity migration audit

Audited locally on 3 Nov 2026 after `supabase/migrations/20261102220958_clerk_application_identity.sql` had been applied to the disposable local database only. Production was not changed.

## Explicit SQL

The identity migration contains one `execute format`, and it drops the named `profiles` foreign key to `auth.users`. The other function and policy statements are explicit `create or replace` and `drop policy` / `create policy` statements. `auth.uid()` remains only inside the final assertion that raises if a public or storage policy, or a normal public function, still contains it.

Local catalog after the acceptance fixture:

- Public and storage policies containing `auth.uid()`: 0
- Policies containing `vanta_identity.profile_id()`: 78
- Normal public functions containing `auth.uid()`: 0
- Public tables without row level security: 0

Fourteen foreign keys still reference `public.profiles`. That is the intended mapping: Clerk subjects stay in `vanta_identity.clerk_links`, and product rows keep the profile UUID.

## Privileges

`vanta_identity.provision_clerk_profile` is security definer and its execute grant is postgres and service_role. `profile_id()` and `app_role()` are security definer and executable by `authenticated` because row level security has to resolve the caller. They read the JWT and the link table.

`public.consume_enrollment_invitation` is security definer and takes the invitation id, user id, and email from the caller. The application calls it only through the service-role client. Its local privileges had been reopened to `anon` and `authenticated`. `20261103095000_revoke_browser_enrollment_consume.sql` revokes those browser roles and leaves service_role. That revoke was applied to the local database and is not applied to production.

Arena and enrollment security-definer functions that the browser can execute bind the caller with `vanta_identity.profile_id()` or call a core function that does. `finalize_enrollment_invitation_acceptance` now uses `profile_id()`, then still looks up `auth.users`. A Clerk session therefore cannot complete that legacy invitation path. The password invitation flow was left in place.

Role grants are not writable by the acceptance athlete session. The local run recorded the grant insert as denied, and the stored profile role stayed `athlete`.

## What the local run proved

A real Development token with `role: authenticated` could read and write its own seeded rep, create its own athlete profile, upload and read its own private video, and be denied the other athlete's rep and video. Coach A could read the assigned athlete and, after the membership row was removed, could not. Revoking the Clerk link changed the same session from one visible rep to zero. Removing the athlete role grant changed profile creation from HTTP 201 to HTTP 401. An expired token was rejected with HTTP 401, `PGRST303`, after PostgREST's 30-second skew. A legacy Supabase Auth token saw no application rows. An invalid signature was rejected.

A token from a second issuer was not available, so wrong-issuer denial was not run. No locally signed token was substituted.
