# Clerk-only Vanta — implementation report

Branch: `release/vanta-clerk-clean-slate`

This is the application implementation for Task 2. It is not a production cutover. Hosted Clerk acceptance and the production database reset remain Task 3.

## What landed

Clerk is the only user-facing sign-in. Supabase remains Postgres, Storage, and the Data API. The browser and server Supabase clients pass the Clerk session token through `accessToken()`. A Clerk subject (`user_…`) is mapped to a new Vanta profile UUID by `provision_clerk_profile`. Roles come from `vanta_identity.role_grants`, not from Clerk public metadata and not from `user_metadata`.

The identity SQL is the tested Clerk-branch migration, landed as a new file after the applied role lock:

`supabase/migrations/20261105163538_clerk_application_identity.sql`

It was not pushed to the Vanta production project. The three applied role-lock migrations were not rewritten.

## Files changed

Brought forward from `feature/clerk-only-auth-20261102`, then patched on this branch:

- Session and clients: `src/middleware.ts`, `src/lib/auth/request-user.ts`, `src/lib/auth/demo-mode.ts`, `src/lib/supabase/client.ts`, `src/lib/supabase/ssr.ts`, `src/lib/supabase/upload-client.ts`, `src/lib/identity/clerk-supabase-client.ts`
- Sign-in and enrollment: `src/app/(auth)/login/page.tsx`, `src/app/(auth)/signup/page.tsx`, `src/app/(auth)/actions.ts`, `src/app/auth/clerk/continue/route.ts`, `src/app/auth/callback/route.ts`, `src/app/api/invite/route.ts`, `src/app/api/internal/enrollment-invite/route.ts`
- Protected server actions and athlete/coach screens that now call `readSupabaseUser`
- Packages: `@clerk/nextjs`, `@clerk/testing`, and the current `@supabase/ssr` / `@supabase/supabase-js` pins in `package.json` and `package-lock.json`
- Local Supabase Clerk config and Development-only issuer seed: `supabase/config.toml`, `supabase/seed.sql`

Added on this branch:

- `src/lib/identity/clerk-issuer.ts` and `src/tests/clerk-issuer.test.ts`
- `src/lib/auth/clerk-invite-delivery.ts`
- `scripts/identity/prove-local-clerk-rls.sql`
- `supabase/migrations/20261105163538_clerk_application_identity.sql`

Password settings, invite acceptance, reset pages, and the auth callback were changed so they no longer call `signInWithPassword`, `resetPasswordForEmail`, `updateUser({ password })`, or `inviteUserByEmail`.

## Database migration

`20261105163538_clerk_application_identity.sql`

- Creates `vanta_identity.allowed_issuers`, `clerk_links`, and `role_grants` with forced RLS and no anon or authenticated table privileges.
- `profile_id()` resolves only an allowed issuer plus an active Clerk subject.
- `app_role()` reads grants in the order administrator, coach, athlete.
- `provision_clerk_profile` is service-role only. It creates a new profile UUID and an athlete grant. It does not accept a browser profile id or role.
- Drops the `profiles` foreign key to `auth.users`.
- Rewrites `current_user_role()` and the public/storage policies that used `auth.uid()` so ownership is `vanta_identity.profile_id()`.
- Does not insert an issuer. `supabase/seed.sql` inserts only `https://outgoing-mite-62.clerk.accounts.dev` as `development`, and it refuses to run inside a request. Production must insert its own production issuer in a separate reviewed statement.
- Patches `finalize_enrollment_invitation_acceptance` to read `profiles.email` and to write the invitation role into `role_grants`. Email is not the link key.
- Re-revokes browser execution of `consume_enrollment_invitation` when that function exists.
- Adds `protect_profile_email` so an end-user session cannot change `profiles.email`.
- Adds `vanta_identity.grant_application_role`, executable by `service_role` only, and only for a profile with an active Clerk link.
- Refuses to leave `team_coaches_insert_team_coach` in place. It does not require `protect_team_owner` on a database that has no `teams` table.

The applied role-lock files `20261102194500`, `20261104173739`, and `20261104173740` were not edited.

## Removed legacy dependencies

User-facing password login, public registration, password reset, and GoTrue invite delivery are gone from the pages and actions:

- `/login` renders Clerk `SignIn` when a `pk_test_` or `pk_live_` key is present. Otherwise it says sign-in is not configured. There is no password field.
- `/signup` is invite-only and posts to a server action that denies public signup.
- `/forgot-password`, `/login/reset-password`, `/login/reset-password/complete`, and `/invite/complete` redirect to `/login?error=password-login-retired`.
- `/auth/callback` does not exchange a code or verify an OTP. It redirects to the retired-login error.
- Athlete and coach settings no longer offer a password change.
- Coach and operator invites call Clerk `invitations.createInvitation` with empty `publicMetadata`. An existing shared Clerk account is left in place. The role is stored only on `enrollment_invitations`.
- Invite acceptance requires a verified session email, loads the pending invitation by that email, and calls `finalizeEnrollmentInvitationAcceptance`. The form cannot choose the role.

`src/tests/session-role-supabase-live.test.ts` is still a skipped GoTrue proof used by the disposable role-proof workflow. It does not run in the unit suite unless `VANTA_LOCAL_SUPABASE_PROOF=true`. It is not a user-facing login.

## Security model

- Unknown or unlinked Clerk subjects get no profile and no rows.
- A revoked `clerk_links` row resolves to no profile.
- Postgres role stays `authenticated`. Application privilege is `vanta_identity.app_role()`.
- Clerk `public_metadata.role` is not copied onto the session.
- `getSessionRole` still ignores `user_metadata`.
- Browser-supplied `athlete_id`, `coach_id`, `role`, and `user_id` are not ownership proof. Server actions use `readSupabaseUser`, which in production calls `current_vanta_session` with the Clerk token.
- Missing Clerk configuration fails closed outside Vitest. Vitest still uses the mocked Supabase user so existing route fixtures stay pinned to a profile UUID.
- `authenticated` cannot insert `role_grants` and cannot execute `grant_application_role`.
- `anon` and `authenticated` cannot execute `consume_enrollment_invitation`. `service_role` can.
- A coach session cannot self-insert `team_coaches`.
- Production runtime, or a Supabase URL for project `puwjpnmlfwaxtrjtxxsj`, rejects the Development issuer. A production issuer is accepted only when the runtime is production and the host is not a Clerk Development host.
- The browser client rejects `sb_secret` and service-role JWTs.
- Demo bypass still requires `VANTA_ALLOW_DEMO_MODE=true`, a non-production runtime, and a non-production Supabase URL.
- Guardian consent stays on the existing age-band and guardian attestation fields. Clerk metadata does not create a guardian privilege.
- The first administrator is an operator service-role call to `grant_application_role`. There is no browser path that creates an administrator.

## Tests performed

- `npx tsc --noEmit` passed.
- `npx next lint` passed with the repository's existing unused-variable warnings. No new warnings were left in the auth files.
- `npm run build` passed. Static generation completed 61 pages. The build did not receive a service-role key. `npm_lifecycle_event=build` is what skips the hard server-env assertion; a bare `npx next build` without that lifecycle and without public env fails closed, which is the intended missing-env behavior.
- `npx vitest run`: 163 files passed, 1 skipped, 1494 tests passed, 1 skipped. The skipped test is the disposable GoTrue proof.
- Local database: Docker was started, then `supabase db reset --local --version 20260731031344 --yes` and `supabase migration up --local` applied `20261105163538_clerk_application_identity.sql` to `127.0.0.1` only. `supabase/seed.sql` then inserted the Development issuer. No command used `--linked`.
- `scripts/identity/prove-local-clerk-rls.sql` passed against that local database and rolled back its fixture. Athlete B could not read athlete A's profile, session, capture, analysis, coaching comment, arena match, or `rep-videos` object. An unlinked subject read nothing. An athlete could not insert an administrator grant. Clerk public metadata did not change `app_role()`. A coach could not self-insert `team_coaches`. `auth.uid()` remains in no public or storage policy. Consume and `grant_application_role` privileges matched the model above.
- Browser, local dev server, no Clerk key configured: `/login` has no password field and says sign-in is not configured. `/signup` is invitation-only. `/forgot-password`, `/login/reset-password`, and `/auth/callback?token_hash=abc&type=recovery` land on `/login?error=password-login-retired`. `/app` with no session redirects to `/login?next=%2Fapp`. `/invite` without a session does not show a password field.

## Real failures and fixes

- The copied finalize function loaded email from `auth.users` with the new profile UUID. It now reads `profiles.email`, and acceptance writes the invitation role into `role_grants`.
- The copied continue route treated the Development issuer as always allowed. `allowedClerkIssuer` now rejects it for a production runtime and for the production Supabase project.
- Invite routes still called `inviteUserByEmail` and stamped `app_metadata`. They now deliver a Clerk invitation with empty public metadata.
- Settings, invite acceptance, and the auth callback still had password paths after the Clerk checkout. Those paths now return the retired-login result, and the unit tests that expected GoTrue password calls were rewritten to expect that.
- `supabase db reset --local` stopped on the already-applied seed `20260731064328_seed_analysis_fault_cue_catalog.sql` because a fresh database has no `movement_profiles` rows. That seed was not rewritten. The four catalog movements were inserted on the local database only, and `migration up` then applied the rest, including the Clerk migration.
- `supabase/seed.sql` cannot run before the Clerk migration because `vanta_identity` does not exist yet. A full reset must either skip seed until the Clerk migration is applied, or the historical catalog seed has to be made runnable without editing its already-applied checksum. That second option was not taken.
- The first `npx next build` failed closed because `NEXT_PUBLIC_SUPABASE_URL` was absent and the command was not `npm run build`. `npm run build` completed.

## Remaining blockers

- Not production ready. Task 3 hosted acceptance has not been run.
- The production database was not reset and this migration was not applied there. The deployed app is still the pre-Clerk build.
- No production Clerk issuer has been chosen or inserted. Production must not use the Development issuer.
- A fresh `supabase db reset` is not unattended until movement profiles exist before `20260731064328`. The applied seed file was left unchanged.
- The first administrator still requires an operator with the service role. There is no in-app bootstrap.
- Signed URLs issued before a link is revoked remain valid until they expire. Cutover has to delete legacy objects. That was not done.
- `session-role-supabase-live.test.ts` can still create GoTrue users if the disposable proof workflow sets `VANTA_LOCAL_SUPABASE_PROOF=true`. The default unit suite skips it.
- This local proof used catalog rows and synthetic Clerk subjects. It did not import production athletes or media, and it did not exercise a live Clerk browser session.
