# Local Clerk acceptance

The machine-readable record is [local-clerk-acceptance.json](./local-clerk-acceptance.json). Categories are in [live-provider-evidence.json](./live-provider-evidence.json).

Evidence class: LOCAL WITH REAL CLERK JWT. Hosted preview: NOT RUN. Simulated tokens: NOT RUN.

Environment: disposable local Supabase, project id `vanta`, API `http://127.0.0.1:54321`. Clerk environment is `development`. Issuer host `outgoing-mite-62.clerk.accounts.dev`. Fresh session tokens were RS256, had a key id, were unexpired at issue, and contained `role: authenticated`. No simulated token was used. This is not a hosted preview and it is not production readiness.

The Development secret is read from `CLERK_SECRET_KEY` or `VANTA_CLERK_DEVELOPMENT_ENV_FILE`. The runner does not contain another application's credential path.

| Check | Result | What happened |
| --- | --- | --- |
| 1. Clerk token accepted | PASS | Every Development session had `role: authenticated`. Athlete A read the seeded rep. |
| Athlete profile creation | PASS | Athlete A created the athlete profile, HTTP 201. |
| Coach membership revocation | PASS | Coach A read the assigned athlete, then the membership row was removed and the read returned 0. |
| 2. Missing or invalid token denied | PASS | Missing user token: HTTP 200, 0 rows. Invalid signature: HTTP 401. |
| 3. Athlete self-read and self-write allowed | PASS | The seeded rep was visible through PostgREST and the application client. The self-write returned HTTP 201. |
| 4. Cross-athlete access denied | PASS | Athlete B did not receive Athlete A's rep. |
| 5. Cross-team coach access denied | PASS | Coach A saw the assigned athlete and not the other team's athlete. |
| 6. Coach self-membership insertion denied | PASS | The membership insert was denied. |
| 7. Administrator self-elevation denied | PASS | The stored profile role stayed `athlete` and the role-grant insert was denied. |
| 8. Unlinked identity denied | PASS | An authenticated Clerk user with no link saw no reps. |
| 9. Revoked identity denied | PASS | The same session saw the rep, then saw 0 rows after the link was revoked. |
| 10. Legacy Supabase Auth token denied | PASS | A real local Supabase Auth token saw no application rows. |
| 11. Private video upload and retrieval work | PASS | Athlete A uploaded and read the private object. |
| 12. Unrelated athlete cannot download private video | PASS | Athlete B was denied. |
| 13. Privileged service keys never reach browser code | PASS | No client component references a service-role key. |
| Expired Clerk token denied | PASS | After the 30-second PostgREST skew, the expired token returned HTTP 401, `PGRST303`. A fresh session had just read the same rep. |
| Role grant revocation | PASS | Profile creation was HTTP 201 while the athlete grant existed, then HTTP 401 after the grant was removed. |
| Wrong issuer denied | NOT RUN | No second real Clerk issuer was available. A locally signed token was not created. |
| Authorized Vanta result reaches Athlete Houze | BLOCKED | No nonproduction report URL or HMAC secret is configured. `athletehouze.com` was not called. |
| Cross-family Houze delivery | NOT RUN | The signed Houze delivery endpoint was not called. |
| Hosted preview acceptance | NOT RUN | No hosted preview exists. |
| Simulated token acceptance | NOT RUN | No mock, template, or locally signed token was used. |

The dashboard control that supplies `role: authenticated` is the Clerk Development Supabase integration, or Sessions → Customize session token with `{"role":"authenticated"}`. That claim is present on newly issued Development tokens. Do not add athlete, coach, or administrator to the token.
