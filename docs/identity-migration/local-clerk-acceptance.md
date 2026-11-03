# Local Clerk acceptance

Checked at `2026-11-03T04:06:22.223Z` against commit `69dc3280e56e5fabc6c4855a78e871ce02ac4f83` before the migration repair was committed. The machine-readable record is [local-clerk-acceptance.json](./local-clerk-acceptance.json). Categories are in [live-provider-evidence.json](./live-provider-evidence.json).

Evidence class: LOCAL WITH REAL CLERK JWT. Hosted preview: NOT RUN. Simulated tokens: NOT RUN.

Environment: disposable local Supabase, project id `vanta`, API `http://127.0.0.1:54321`. Clerk `environment_type` is `development`. Issuer host `outgoing-mite-62.clerk.accounts.dev`. Fresh session tokens were RS256, had a key id, and contained `role: null`. No simulated token was used. This is not a hosted preview and it is not production readiness.

The local API trusts the Clerk Development JWKS. The explicit identity migration and local seed were applied by `supabase db reset` on this database only. The inactive production project was not changed.

| Check | Result | What happened |
| --- | --- | --- |
| 1. Clerk token accepted | BLOCKED | Create returned HTTP 401. The token has no `role` claim, so PostgREST did not enter `authenticated`. |
| 2. Missing or invalid token denied | PASS | Missing user token: HTTP 200, 0 rows. Invalid signature: HTTP 401. |
| 3. Athlete self-read and self-write allowed | BLOCKED | Write HTTP 401. Read HTTP 200, 0 rows, including through the application Supabase client. |
| 4. Cross-athlete access denied | BLOCKED | HTTP 200, 0 rows. Authenticated isolation was not reached. |
| 5. Cross-team coach access denied | BLOCKED | Assigned and unrelated reads both returned 0 rows. |
| 6. Coach self-membership insertion denied | PASS | HTTP 401, Postgres `42501`. |
| 7. Administrator self-elevation denied | PASS | Profile role stayed `athlete`. Identity grant insert returned HTTP 406. |
| 8. Unlinked identity denied | BLOCKED | HTTP 200, 0 rows. The unlinked mapping was not proven inside `authenticated`. |
| 9. Revoked identity denied | BLOCKED | Before and after revocation both returned HTTP 200, 0 rows. |
| 10. Legacy Supabase Auth token denied | PASS | A real local Supabase Auth token received HTTP 200 and 0 rows. |
| 11. Private video upload and retrieval work | BLOCKED | Upload and read HTTP 400, Storage `AccessDenied`. |
| 12. Unrelated athlete cannot download private video | BLOCKED | HTTP 400. Authenticated storage isolation was not reached. |
| 13. Privileged service keys never reach browser code | PASS | No client component references a service-role key. |
| Expired Clerk token denied | BLOCKED | After 65 seconds the role-less token still received HTTP 200 and 0 rows. Expiry for `role=authenticated` was not proven. |
| Authorized Vanta result reaches Athlete Houze | BLOCKED | No nonproduction report URL or HMAC secret is configured. `athletehouze.com` was not called. |
| Cross-family Houze delivery | NOT RUN | The signed Houze delivery endpoint was not called. |
| Hosted preview acceptance | NOT RUN | No hosted preview exists. |
| Simulated token acceptance | NOT RUN | No mock, template, or locally signed token was used. |

## The one missing dashboard action

The instance is Development and unclaimed. `clerk config schema` requires `clerk auth login` before the session document can be read. That login was not run. The Backend API ignores `instance_settings.session.claims.role`.

In the Clerk Dashboard, open only the Development instance whose Frontend API is `outgoing-mite-62.clerk.accounts.dev`. Do not open the Production instance. In Sessions, under Customize session token, add the claim `{"role":"authenticated"}` and save. If the Supabase integration panel is available there, activate that instead. Do not create a Supabase JWT template and do not paste a Supabase JWT secret. Do not add athlete, coach, or administrator to the token.
