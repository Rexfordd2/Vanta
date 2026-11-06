# Legacy write freeze — implemented, not activated

**Not activated.** Production `puwjpnmlfwaxtrjtxxsj` and the acceptance Preview `nbwzzvqxrfsmoyzpkzua` were not frozen. Preparing and testing this code is authorized. Running it against either hosted project is not.

The prior accepted candidate remains `7feef642c82f59c603222a7caf10ece746beac6b`. The execution checkout is the commit that adds `scripts/identity/legacy-write-freeze.mjs`. This file does not contain that commit's own SHA.

`scripts/identity/data-api-freeze.mjs` is retired. Invoking it exits 2 and names `legacy-write-freeze.mjs`. A PostgREST schema change by itself is not the freeze.

## Controls

The tool refuses the acceptance Preview and any project ref other than `puwjpnmlfwaxtrjtxxsj`. Hosted `inspect` and `dry-run` print `activation: not performed` and do not call Supabase. Hosted `freeze` and `restore` run only when `HEAD` equals `--sha` and `VANTA_FREEZE_APPROVAL` is `APPROVE VANTA LEGACY WRITE FREEZE puwjpnmlfwaxtrjtxxsj <sha>`. The clean-slate cutover phrase does not activate this tool.

| Writer | Control | Proof that is accepted |
| --- | --- | --- |
| PostgREST | `authenticator` exposes only `vanta_freeze`. Hosted activation sends `PATCH /v1/projects/puwjpnmlfwaxtrjtxxsj/postgrest` with `db_schema` `vanta_freeze`. Prior `db_schema` and `db_extra_search_path` are captured. | After the schema reload, a write returns `PGRST205` or `PGRST106`. That marker proves the schema control. It is not the access-token proof. |
| Still-valid access tokens | `REVOKE` insert, update, delete, and truncate from `anon`, `authenticated`, and `service_role`, plus `BEFORE` trigger `vanta_legacy_write_freeze`. | `42501`, `permission denied`, `legacy write freeze`, or `row-level security`, and the row count is unchanged. `PGRST301`, `invalid JWT`, and an expired token are not proof. |
| Anonymous and authenticated GraphQL | The same revoke. pg_graphql then has no `Mutation` type. | `Unknown type Mutation` with an unchanged count. A generic HTTP status is not proof. |
| Storage insert, update, and delete | Drop existing insert, update, delete, and all policies on `storage.objects` and `storage.buckets`. Recreate only `vanta_legacy_write_freeze_delete` (`FOR DELETE TO public USING (true)`) so a delete reaches the trigger. Insert and update have no policy, so they fail row security. | Upload, overwrite, and delete return `legacy write freeze` or another permission marker above. Storage's generic `Access denied` is not proof. |
| Signup | `disable_signup` true. | `signup_disabled`. This does not block password sign-in. |
| Password sign-in | `external_email_enabled`, phone, anonymous, and every other captured `external_*_enabled` provider set false. The auth patch contains only those booleans. | `email_provider_disabled` or the matching provider marker. |
| Refresh | Delete `auth.refresh_tokens` and `auth.sessions`. Do not delete `auth.users`. | `refresh_token_not_found` or `invalid_grant`, and the session count does not increase. |
| Service-role routes and jobs | The revoke and trigger cover `src/lib/supabase/admin.ts`, `src/lib/supabase/server-writer.ts`, `POST /api/internal/rep-video-pipeline`, `POST /api/webhooks/stripe`, `POST /api/events`, `POST /api/invite`, and `POST /api/internal/enrollment-invite`. `pg_cron` jobs are unscheduled only after the catalog query returns rows. An event-log `supabase_functions.hooks` table is state `log` and is allowed. An unknown hook shape is `error` and fails closed. An empty cron result counts only after a successful catalog query. Hosted edge functions must be a successful list; an empty list is then acceptable. | The service-role token receives the same permission marker as a user token. Absence of a `vercel.json` cron is not evidence. |
| Legacy deployment URLs | Data-plane controls above, plus `PUT /v1/projects/puwjpnmlfwaxtrjtxxsj/api-keys/legacy?enabled=false` for `https://vanta-beta.vercel.app`. | A disabled legacy key does not prove an already issued user access token is dead. Removing a Vercel environment variable is not a control. |

The plan fails closed if any required writer is uncontrolled. `approvedFrozenTarget` in `clean-slate-reset.mjs` requires the frozen schema, signup disabled, password providers disabled, legacy keys disabled, the trigger, no `service_role` insert grants, no storage write policies other than the delete-reach policy, that delete-reach policy, and no privileged jobs.

## Operator access and restoration

These remain available for the separately approved cutover:

- `postgres` and `supabase_admin` SQL. The trigger returns the row for those roles.
- `vanta_internal.operator_storage_remove(text, text)`, executable only by those roles. It sets `storage.allow_delete_query` for its own delete.
- The Supabase management API.

Restore replays the captured grants, policies, default privileges of the acting role, cron jobs, authenticator role settings, auth provider booleans, PostgREST schema, and legacy-key flag. It drops the freeze trigger and `vanta_legacy_write_freeze_delete` before restoring the captured policies.

**Irreversible:** deleted `auth.sessions` and `auth.refresh_tokens` are not recreated. Restore does not delete `auth.users`. An access token that was already issued stays valid until it expires; the grant and trigger cover that interval, which is up to 3600 seconds.

**Residual:** the local and hosted database role used by this tool cannot `ALTER DEFAULT PRIVILEGES` for `supabase_admin`. The planner records that residual and does not invent a superuser statement. Existing tables are still covered by the revoke and the trigger. A table created by `supabase_admin` during the window can inherit that role's default grants.

## Disposable rehearsal

The rehearsal ran on a separate local Supabase stack at `127.0.0.1:54421` (API) and `127.0.0.1:54422` (database), project directory `vanta-freeze-stack`. It used GoTrue, Storage, PostgREST, and pg_graphql. It did not target either hosted project. All 17 checks passed, and `sessionsRestored` was false:

- Signup disable rejected a new account (`signup_disabled`) and left password sign-in working.
- Disabling the email provider rejected password sign-in (`email_provider_disabled`).
- A still-valid access token could not insert (`42501`), upload, overwrite, or delete an object (`legacy write freeze`).
- The service role could not insert (`42501`) or upload (`legacy write freeze`).
- The revoked refresh token could not mint a session (`refresh_token_not_found`).
- Anonymous and authenticated GraphQL could not insert (`Unknown type Mutation`).
- After the schema hide, the same access token could not insert (`PGRST205`).
- `postgres` could insert, and `operator_storage_remove` could delete.
- After restore and an auth reopen, a new signup, insert, and upload succeeded. The old refresh token was still rejected.

`node --test scripts/identity/legacy-write-freeze.test.mjs` passed 14 tests after the restore-request coverage. Hosted freeze and hosted restore were not executed.
