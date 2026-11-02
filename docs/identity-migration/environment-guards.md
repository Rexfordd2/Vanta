# Environment guards

`src/lib/identity/nonproduction-environment-guard.mjs` rejects an integration shell before it can use production targets. Reports contain variable names and reason codes. They do not contain values.

`node scripts/identity/assert-nonproduction-environment.mjs` checks the process environment. Optional `--env-file` and `--athlete-fixture` add more inputs. `prototypes/clerk-identity/run-proof.mjs` calls the same guard before it starts the throwaway database.

## What is rejected

| Signal | Code |
| --- | --- |
| Project ref `puwjpnmlfwaxtrjtxxsj` in a URL, host, or other variable | `production_supabase_project` |
| The same ref in a database URL or `POSTGRES_*` variable | `production_database` |
| The same ref inside a JWT payload, including a Supabase anon or service-role key | `production_supabase_project` |
| `sk_live_` or `pk_live_` on a Clerk variable | `production_clerk_key` |
| `sk_live_`, `rk_live_`, or `pk_live_` on a Stripe or billing variable | `live_billing_credential` |
| Those live prefixes on any other variable | `live_credential` |
| An athlete record marked `production` or `vanta-production`, carrying the production project ref, or an explicit production-athlete flag | `production_athlete_record` |

Test-mode Clerk and Stripe keys (`sk_test_`, `pk_test_`) and synthetic proof UUIDs are accepted. `NODE_ENV=production` is not a database target and is not rejected by itself.

## Check already run

Against the gitignored local file that points at project `puwjpnmlfwaxtrjtxxsj`, the command exited 1 and named only:

- `production_supabase_project NEXT_PUBLIC_SUPABASE_URL`
- `production_supabase_project NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `production_supabase_project SUPABASE_SERVICE_ROLE_KEY`

The current shell, with no production variables exported, was accepted. The isolated proof then ran on `127.0.0.1` and passed 17 checks.

The same project ref is also present in the gitignored preview and production env files. Do not load those files for the Clerk preview. Demo mode in those files is `false`, so the middleware demo bypass is not enabled by them.

## Live project selection

The hosted proof uses `collectClerkPreviewViolations()`. It rejects these project refs wherever they appear:

| Ref | Project |
| --- | --- |
| `puwjpnmlfwaxtrjtxxsj` | Vanta production, the linked CLI project |
| `lmcngclletjzukksyszp` | Velox.1 |
| `duuvyyvfqbzozuhzlbek` | Athlete Ledger |
| `juyggnkcwfwdbhguzdgn` | Gamespeed.v1 |

`scripts/identity/apply-clerk-preview.mjs` refuses `supabase db push --linked`. A preview database URL has to contain `VANTA_PREVIEW_SUPABASE_PROJECT_REF` and none of the refs above. The Clerk issuer host must be a `*.clerk.accounts.dev` development host. `proof.clerk.accounts.dev` and a copied `SUPABASE_JWT_SECRET` are rejected.
