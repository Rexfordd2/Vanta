# Issue #18 — restricted operator checklist

Eleven legacy Vanta accounts still need individual role reconciliation. This checklist does not name them. GitHub issue #18 was not readable from this environment (`gh issue view 18` could not resolve the issue, and issue listing is blocked for the integration). The count of 11 comes from the acceptance brief. The operator must take the account list from the protected Auth export, not from this file.

No bulk promotion. No production mutation. No copy of `user_metadata.role` into `app_metadata`.

Deployed production `f5e2b4029c9c1fa4429239edc3fd42442601a602` still falls back to `user_metadata`. The candidate `9954235071abf66140753a85d99d915853b726eb` reads only `app_metadata.role` (`src/lib/auth/session-role.ts`). Shipping that candidate before this checklist is finished will lock out any legacy account that has no trusted role.

`docs/auth-roles-onboarding.md` previously told operators that middleware allowed `/app` and `/coach` from `user_metadata.role`. Those two sentences now match `getSessionRole`. Follow `app_metadata.role` only.

## Before any account is touched

1. Work in a non-production Supabase project first. Practice the per-account update and the sign-out/sign-in refresh there.
2. Export aggregate counts only: users with `app_metadata.role`, users with only `user_metadata.role`, and `profiles.role`. Do not export emails, JWTs, passwords, or health data into a ticket or a chat.
3. Confirm the protected list contains the 11 legacy accounts and no one else will be updated in the same change.
4. Record a founder approval for the later production change. This checklist does not grant that approval.

## One account at a time

For each of the 11, in order, stop if the evidence is incomplete:

1. Identify the Auth user id from the protected list.
2. Read the current `app_metadata.role`, `user_metadata.role`, and `profiles.role`. Record the three values in the private operator log. The user-editable value is evidence of what the account claimed, and it is not the role you will write.
3. Choose the trusted role only from a server-controlled source: an invitation row, a team assignment, a coach approval, or an explicit founder approval for `admin`.
4. If those sources disagree, leave `app_metadata.role` unset and leave the account out of the release. Do not guess.
5. For an athlete who is a minor, require a recorded guardian authorization before assigning `athlete`.
6. Write `app_metadata.role` for that one user through the Supabase Auth Admin API or the dashboard. Do not run an `UPDATE` across `auth.users`.
7. Align `profiles.role` to the same trusted value for RLS. Route access still comes from the JWT.
8. Force a new session: the user signs out and signs in. An old JWT can keep the previous claim.
9. Sign in as that user and open only the route for the trusted role (`/app`, `/coach`, or `/internal`).
10. Sign in as that user and open one route that belongs to another athlete. The response must hide the other athlete's reports and notes.
11. Record the operator, the time, the user id, the trusted source, and the route results in the private log.

Repeat until all 11 are either reconciled or explicitly deferred. A deferred account is not promoted.

## Never

- One SQL statement that sets `app_metadata` from `user_metadata` for many users.
- Setting `admin` because `user_metadata.role` says `admin`.
- Treating a green role-proof workflow, or a synthetic disposable user, as closure of issue #18.
- Merging the trusted-role branch into production as part of this sprint.

## Done when

Each of the 11 has a private log entry with a trusted source and a refreshed-session check, or a recorded decision to leave that account unchanged. Aggregate counts after the change match the log. Production is still unchanged until a separate founder release decision.
