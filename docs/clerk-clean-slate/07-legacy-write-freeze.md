# Legacy write freeze — design only

**Not activated.** Do not run `data-api-freeze.mjs` against production, and do not apply the controls below, until a separate approval. This document does not change execution candidate `7feef642c82f59c603222a7caf10ece746beac6b`.

No rehearsal was run. The acceptance Preview `nbwzzvqxrfsmoyzpkzua` and production `puwjpnmlfwaxtrjtxxsj` are not disposable targets for a freeze.

## What the current script does

`scripts/identity/data-api-freeze.mjs` `freeze` patches PostgREST `db_schema` from `public,graphql_public` to `graphql_public`. Anon and authenticated PostgREST calls then lose the `public` schema. The script checks that an anonymous read of `movement_profiles` returns a status of 400 or higher.

It does not freeze Storage, GoTrue, existing sessions, service-role jobs, or old deployment URLs. SQL, the Storage API, and the Auth Admin API keep working, including for ordinary clients that call those APIs directly.

## Writers that remain

| Writer | What still works after the PostgREST patch | Scoped control, not activated |
| --- | --- | --- |
| Browser and legacy-app table writes | Stopped for `public` once the patch is confirmed. `graphql_public` stays exposed. | Confirm an anonymous GraphQL mutation cannot insert or update a `public` row. If it can, remove `graphql_public` from the exposed schemas in the same window. |
| Direct Storage uploads | `storage.objects` policies `rep_videos_insert`, `rep_videos_update`, `rep_videos_delete`, and the matching thumbnail and music policies, are `TO authenticated` and use `auth.uid()` today (`20260513130000_rep_video_rls_storage_hardening.sql`). The browser upload in `src/lib/supabase/upload-client.ts` calls `storage.from(bucket).upload` with the user session, not PostgREST. | For `rep-videos`, `rep-thumbnails`, and `music-tracks`, revoke insert, update, and delete from `anon` and `authenticated`. Leave `service_role`. Do not delete objects and do not change `protect_delete()`. |
| Auth signup | GoTrue `/auth/v1/signup` and the password grant do not read `db_schema`. The live legacy deployment can still create users even where the current source marks public signup closed. | Disable new signups in the Auth configuration. A probe signup must be rejected. Do not delete the 126 existing users. |
| Existing sessions | `auth.sessions` were 186 at the last census. A session can refresh and call Storage until it expires or is revoked. Access tokens can remain valid for up to 3600 seconds. | Revoke refresh sessions for the legacy project. Afterward, `auth.sessions` stays flat at the post-revocation count. Operator work uses the service role and the management API, not a user session. |
| Service-role jobs | Server routes on the deployed app use `SUPABASE_SERVICE_ROLE_KEY` and bypass row security. `POST /api/internal/rep-video-pipeline` runs only with `INTERNAL_REP_VIDEO_PIPELINE_SECRET`. No `vercel.json` cron and no `pg_cron` jobs were found. | Confirm the secret is unset or that nothing calls the route. Do not rotate the service role in this design. Keep it for the operator. |
| Old deployment URLs | `https://vanta-beta.vercel.app` is the public production alias for `f5e2b4029c9c1fa4429239edc3fd42442601a602` (`dpl_4AWgAyrEJipaM4N7WdXkmkbcVeiv`). Its client bundle holds the anon key and talks to Supabase directly. Historical `*.vercel.app` deployment URLs for that project can do the same. | Stop serving the writable legacy app from those URLs for the window. This is a traffic control and is not part of the PostgREST patch. Do not do it now. |

Operator access that must remain: Supabase management SQL, the service role for a later approved Storage and Auth Admin call, and the approval-gated cutover scripts. A user JWT is not an operator credential.

## Verification, when a later approval activates the freeze

Run these reads only. Do not treat a single HTTP 200 as success or failure.

1. PostgREST `db_schema` is `graphql_public` and does not list `public`.
2. Anonymous `GET /rest/v1/movement_profiles?select=id&limit=1` is 400 or higher.
3. An authenticated Storage upload to `rep-videos` fails, and the object count stays at 110.
4. `POST /auth/v1/signup` is rejected. `auth.users` stays 126.
5. `auth.sessions` does not increase after revocation.
6. The service role can still list bucket names. It is not used to delete objects in this check.
7. `https://vanta-beta.vercel.app` is not serving the writable legacy application.
8. An anonymous GraphQL mutation does not change a `public` count.

Restore is the reverse of the PostgREST schema change only. It does not restore sessions, signup settings, or storage grants, and it is not data recovery.

## Implementation still required before the freeze is activated

`7feef642` does not contain controls for Storage, GoTrue, sessions, or legacy URLs. Those controls need a later commit, reviewed and accepted on its own, before anyone runs the freeze. That commit is not authorized now, and it is not this candidate.
