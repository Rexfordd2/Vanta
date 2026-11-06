# Release checkpoint — 2026-11-06

**VANTA PRODUCTION: NO-GO**

**LEGACY RESET: NOT EXECUTED**

This checkpoint is evidence. It is not cutover approval and it does not request the deletion phrase.

**Prior accepted candidate:** `7feef642c82f59c603222a7caf10ece746beac6b`

**Execution checkout and approval SHA:** `7cd81655084ce46cf886063a26b26208294acb5c`

That commit adds `scripts/identity/legacy-write-freeze.mjs`. This documentation branch records it. It is not a replacement checkout. `origin/release/vanta-clerk-clean-slate` stays on that SHA.

Do not check out `ee965454307a63020bcf9fc1fba54b8cb2d76f1a` or treat `7feef642c82f59c603222a7caf10ece746beac6b` as the execution checkout. Both remain accepted evidence for the builds they name. Cutover and freeze commands use the execution SHA as `$sha`. The cutover phrase does not activate the freeze. The freeze phrase is `APPROVE VANTA LEGACY WRITE FREEZE puwjpnmlfwaxtrjtxxsj <execution SHA>`. Neither phrase is requested while retention is unresolved.

No production rows, Storage objects, Auth users, schema migrations, Clerk keys, Vercel Production variables, DNS records, domains, or project routes were changed. The launch-hold route was read and left in place.

## Candidate

| Item | Value |
| --- | --- |
| Branch | `release/vanta-clerk-clean-slate` |
| Execution commit | `7cd81655084ce46cf886063a26b26208294acb5c` |
| Execution preview | `dpl_Aknwj4KqVHCVw58PYtqxCY1jTVcm` at `https://vanta-jziaz38cf-athleteledger.vercel.app` |
| Execution preview health | HTTP 200, `appVersion` equals `7cd81655084ce46cf886063a26b26208294acb5c`, `dataBinding.binding` is `isolated-preview`, violations 0. An unprotected request returned 302. |
| Execution hosted suite | 13 passed, 0 failed, 0 skipped, 4.3m. Evidence: `evidence/7cd8165/`. Mobile overflow was 0px. |
| Prior accepted repair commit | `7feef642c82f59c603222a7caf10ece746beac6b` |
| Push status | `origin/release/vanta-clerk-clean-slate` is `7cd81655084ce46cf886063a26b26208294acb5c`. `main` was not pushed. |
| Prior protected Preview deployment | `dpl_55oCsvn7xi5vYGXDKAduJvS3E8Sb` |
| Preview URL | `https://vanta-gcvv6bihv-athleteledger.vercel.app` |
| Repair preview health | HTTP 200, `appVersion` equals `7feef642c82f59c603222a7caf10ece746beac6b`, `dataBinding.binding` is `isolated-preview`, violations empty. An unprotected request returned 302 and did not serve that version. |
| Previous accepted application SHA | `ee965454307a63020bcf9fc1fba54b8cb2d76f1a` |
| Previous preview deployment | `dpl_6yuHw5fUUuWm5BhTaqg4t2yTK9YV` at `https://vanta-l8yinexky-athleteledger.vercel.app` |
| Previous preview health | HTTP 200, `appVersion` equals `ee965454307a63020bcf9fc1fba54b8cb2d76f1a`, `dataBinding.binding` is `isolated-preview`, violations empty |
| Preview database | `nbwzzvqxrfsmoyzpkzua`, migration head `20261105194917`, 0 `auth.users`, 0 public buckets |
| Preview Clerk | Development `ins_3GYAK6bsIe9UcGNKQcTJZyABKox`, issuer `outgoing-mite-62.clerk.accounts.dev` |
| Production app | `https://vanta-beta.vercel.app`, HTTP 200, SHA `f5e2b4029c9c1fa4429239edc3fd42442601a602`, deployment `dpl_4AWgAyrEJipaM4N7WdXkmkbcVeiv`, no preview binding |
| Production project | `puwjpnmlfwaxtrjtxxsj`, name Vanta, `us-east-2` |

`ee965454` is the earlier tooling commit that was fast-forwarded onto this branch. It makes the cutover CLIs executable on Linux and counts only the two enabled `storage.protect_delete()` triggers. It is not the execution checkout.

## Hosted acceptance

Command, after the health and binding checks above:

```text
npx playwright test --config playwright.clerk-hosted.config.ts
```

Fixtures already on this machine, unchanged: `tmp/e2e-no-person.mp4` (2.0s, 640x360, synthetic) and `tmp/e2e-human-movement.mp4` (4.0s, 640x360, trimmed from the Wikimedia Commons Burpee clip). Preview env and bypass files were the existing temp files. No production credential was used.

| Run | Result |
| --- | --- |
| First full run | 10 passed, 1 failed, 2 did not run, 0 skipped. The failure was `net::ERR_NETWORK_IO_SUSPENDED` during navigation, before an assertion. This is not acceptance. |
| Second full run | **13 passed, 0 failed, 0 blocked, 0 skipped** (3.9m). Exit 0. |

The second run is the preserved 13/13 acceptance record for `ee965454`. Journey files: `evidence/journeys-chromium.json`, `evidence/journeys-mobile.json`. Mobile overflow was 0px. The first run stays in this table so it is not collapsed into the pass.

The repair commit received its own complete run, once, against `https://vanta-gcvv6bihv-athleteledger.vercel.app`:

| Run | Result |
| --- | --- |
| `7feef642` full hosted suite | **13 passed, 0 failed, 0 skipped** (3.6m). Exit 0. |

Evidence: `evidence/7feef642/journeys-chromium.json`, `evidence/7feef642/journeys-mobile.json`, `evidence/7feef642/candidate.json`. Mobile overflow was 0px. That run was not repeated after the background jobs finished.

## Clerk

| Check | Result |
| --- | --- |
| Dedicated `CLERK_SECRET_KEY` in Vanta Production | Absent. Production env has no Clerk variable. |
| Instance secret-key API | `GET /v1/api_keys` returned `feature_not_enabled`. There is no API create-and-pipe path. No key was created. |
| Athlete Houze key | Fingerprint `cb156b2308`. Not installed in Vanta. |
| Production session JWT | Newly issued token was not printed. `iss` is `https://clerk.athletehouze.com`. `role` is `authenticated`. Claim names: `exp`, `fva`, `iat`, `iss`, `nbf`, `role`, `sid`, `sts`, `sub`, `v`. |
| Supabase third-party auth on `puwjpnmlfwaxtrjtxxsj` | 0 providers. The issuer is not registered. |
| Athlete Houze authenticated continuity | Not executed. Public `https://athletehouze.com` and `https://athlete-houze.vercel.app` returned HTTP 200. Current Athlete Houze source has no `sessionClaims` read. Shared Clerk settings were not modified in this session. |

The role claim was read from a token. An enabled integration switch was not treated as proof.

## Retention

Fresh read-only recount: `evidence/production-recount-2026-11-06.json`, SHA-256 `ADD7AF3EB63D48E81F5E08234B105A53DB3BA532327D667F7C3C323C7217A0B1`.

Approved manifest: `evidence/production-manifest.json`, SHA-256 `FF321797939F70B27BBBE467AC04C40DA32249C81CE71302383AA0431E30D616`. Every manifest table count still matches, including the two drift tables (`analytics_events` 432, `auth_abuse_limits` 17).

Verified:

- 126 Auth users, 92 profiles (5 admin, 65 athlete, 22 coach), 66 athlete profiles, 110 private `rep-videos` objects (655,192,985 bytes).
- 0 stored dates of birth, 0 guardian emails, and 0 age bands. Missing age does not establish that an account belongs to an adult.
- 90 users signed in within 12 months, 36 have never signed in, and 0 have a last sign-in older than 12 months. The 12-month inactive-account review does not clear this set.
- Classification uses one explicit pattern and nothing else. The count query was `email ~* '(\+clerk_test@|@(example\.(com|org|net)|mailinator\.com|users\.vanta\.invalid|vanta\.invalid|test\.com)$)'` on `auth.users` and again on `public.profiles`. Both counts were 0. The exception query was every `auth.users.id` whose email does not match that pattern. That is all 126 accounts. They are unresolved. They are not synthetic. Missing `date_of_birth`, a missing age band, or inactivity was not a synthetic classification: 0 dates of birth and 36 never-signed-in users stayed inside the unresolved set. The earlier "54 outside the pattern" figure used a pattern list that is not in this repository, so it was not reused. Role counts used `select role::text, count(*) from public.profiles group by 1` after `coalesce(role, 'null')` failed because `role` is the `user_role` enum. That failure was not a second population.
- `privacy_requests`, `billing_customers`, and `beta_leads` are 0. An empty queue is not an external legal hold.
- `docs/VANTA_DATA_MAP.md` keeps active media while the account is active, reviews inactive beta accounts after 12 months, and marks legal retention attorney-dependent. `docs/VANTA_ATTORNEY_REVIEW.md` still lists retention and youth fields as open.

Exception list: `evidence/retention-exceptions.json`, SHA-256 `4584F1E79A586BBA7E86F7377C11BDA184D8D3D945472CAE6D68DDE2E7495EB1`. It contains 126 internal Auth user IDs and one reason: the account is not an explicit synthetic pattern, and age, contract, and legal-hold status are unverified. No email address is in that file. None of these IDs is approved for deletion.

## Cutover packet

Do not send the deletion approval phrase. These facts are the packet.

1. **Project.** `puwjpnmlfwaxtrjtxxsj` only.
2. **Release SHA.** `7feef642c82f59c603222a7caf10ece746beac6b`, deployment `dpl_55oCsvn7xi5vYGXDKAduJvS3E8Sb`, 13/13. The previous accepted application remains `ee965454307a63020bcf9fc1fba54b8cb2d76f1a`, deployment `dpl_6yuHw5fUUuWm5BhTaqg4t2yTK9YV`, second full run 13/13. Its first full run (10 passed, 1 network failure, 2 not run) is not acceptance.
3. **Manifest.** The file and hash above. The 2026-11-06 recount matches it. The reset stops unless a fresh recount still matches, except the two drift tables.
4. **Retention.** Unresolved. The exception file is the whole Auth population.
5. **Recovery.** Point-in-time recovery is off. The backup list is empty. WAL-G is enabled. Supabase CLI on this machine is 2.75.0. The encrypted copy at `%LOCALAPPDATA%\VantaSecurityBackup` was not opened and must not be restored. An application rollback does not restore deleted rows, objects, or Auth users.
6. **Irreversible operations, not performed.** Storage API removal of the 110 videos, ordered SQL deletion of the manifest tables, and Auth Admin deletion of the 126 users. Schema, migration history, catalogs, private bucket definitions, role-lock triggers, and `storage.protect_delete()` stay.
7. **Sequence the scripts actually implement.**
   - Census is read-only and refuses a non-empty review table or a public bucket.
   - Freeze removes `public` from PostgREST only. It does not freeze Storage or Supabase Auth. Restore is not data recovery. Production is not frozen: exposed schemas are `public,graphql_public`.
   - Execute requires the approval phrase, the gate SHA at `HEAD`, project name Vanta and `ACTIVE_HEALTHY`, the freeze, migration head `20261104173740`, no `vanta_identity`, and a recount matching the manifest. It then removes bucket objects through the Storage API, deletes rows in `DELETE_ORDER` in one transaction, and deletes Auth users through the Admin API. Direct SQL deletion of `storage.objects` remains blocked by the two enabled `protect_delete()` triggers. Three additional enabled bucket-control triggers stay in place.
   - Migrations, only after a clean dataset, and only through `apply-clerk-migrations.mjs`: `20261105163538`, `20261105192723`, `20261105194917`. None is applied. The runner refuses a plain manual push.
   - Issuer registration inserts `https://clerk.athletehouze.com` and one native third-party provider. Zero providers exist today. This step is not authorized yet.
   - `store-vercel` also writes the publishable key, issuer, and app URL, and removes `SUPABASE_JWT_SECRET`. That is broader than the dedicated secret and still requires the approval phrase.
   - `--mode canary-dry-run` and `--mode canary-cleanup` return before census, `removeStorage`, `resetBlock`, and `removeAuthUsers`. They require `--canary-inventory`. The inventory must name issuer `https://clerk.athletehouze.com`, the exact Clerk subjects, the created profile ids, the dependent row ids, and the exact storage keys. The planner deletes only rows and keys it can prove belong to that run. It stops when a link, foreign key, or storage prefix cannot be proved, and when the live set is larger than the inventory. It does not delete shared Clerk accounts, `auth.users`, catalogs, issuers, or migration history. A partial failure stops. A retry uses the same inventory. `--canary-subs none` is not a cleanup mode.
8. **Canary access.** See the procedure below. The public hostname stays unattached and the 503 route stays enabled.
9. **Promotion.** Production still builds from `main` at `f5e2b402`. `autoAssignCustomDomains` is true. Do not fast-forward `main`.

## Anonymous reads

An anonymous HTTP 200 is not exposure and it is not safety. On 2026-11-06 the anon key was used, without printing the key or any row, against `https://puwjpnmlfwaxtrjtxxsj.supabase.co/rest/v1/{table}?select=id&limit=1` with `Prefer: count=exact`.

| Table | Category | Expected policy | Status | Content-Range | Rows returned |
| --- | --- | --- | --- | --- | --- |
| `movement_profiles` | Catalog | `movement_profiles_read`, SELECT to `authenticated`, `using (true)` | 200 | `*/0` | 0 |
| `fault_definitions` | Catalog | `fault_definitions_read`, SELECT to `authenticated`, `using (true)` | 200 | `*/0` | 0 |
| `profiles` | Private account | `profiles_select`, SELECT to `authenticated`, own profile or assigned athlete | 200 | `*/0` | 0 |
| `athlete_profiles` | Private athlete | `athlete_profiles_select`, SELECT to `authenticated`, own profile or assigned athlete | 200 | `*/0` | 0 |
| `rep_captures` | Private capture | `rep_captures_select`, SELECT to `authenticated`, own athlete or assigned athlete | 200 | `*/0` | 0 |
| `beta_leads` | Lead intake | `beta_leads_insert_public`, INSERT for `anon`, not a read | 200 | `*/0` | 0 |

Each body was `[]`. No unauthorized private row was readable in this probe. PostgREST can return 200 when the anon role has a table privilege and row security yields nothing. That does not certify every other table. Exposed schemas remain `public,graphql_public`, so the Data API freeze is still off.

## Recovery

Re-read on 2026-11-06: point-in-time recovery is off, WAL-G is enabled, and the listed backup count is 0. Backup availability is unverified and absent as observed. The encrypted copy at `%LOCALAPPDATA%\VantaSecurityBackup` was not opened. An application rollback does not restore deleted rows, objects, or Auth users.

## Scoped cleanup proof

`node --test scripts/identity/canary-cleanup.test.mjs`: **2 passed, 0 failed**. Database `canary_proof` on `127.0.0.1:5434` only. Production `puwjpnmlfwaxtrjtxxsj` and preview `nbwzzvqxrfsmoyzpkzua` were not used. The cluster was stopped afterward and its data directory removed. Port 5434 is closed. The Postgres processes still listening are the installed service on port 5433, which these tests did not contact. No canary-test process remains.

The two tests already cover the required assertions. No extra test was added.

| Required assertion | Where it is exercised |
| --- | --- |
| Scoped deletion | The successful plan lists two canary storage keys. After the final apply, canary profile count is 0 and a replan has no remaining row or storage deletions. |
| Unrelated athlete and Storage preservation | Athlete B's profile, session, capture, frame, music row, and Clerk link stay at 1. B's object and the orphan object stay at 1. Apply SQL must not contain B's id or the orphan key. The app music preset stays. |
| Invalid-scope rejection | Subject `none` is rejected. A missing subject is rejected, and applying that plan throws before the remover runs. An extra canary pose frame is rejected while that row is still present; the fingerprint matches the pre-mutation snapshot. A CLI canary cleanup with no inventory exits 2 with `canary inventory is required`. An uncovered foreign key is rejected by `uncoveredForeignKeys`. |
| Retry safety | The first apply deletes one canary object and stops on the second. The canary profile and athlete B remain. The next plan's only storage key is the remaining canary object. A forced pose-frame failure stops with that frame still present. The following plan has no storage deletions and no B ids. The empty replan after success does not grow the scope. |
| Full reset and Auth deletion excluded | `canaryCleanupCallsFullReset()` is false. The canary branch returns before `removeStorage`, and that branch does not mention `removeStorage`, `resetBlock`, or `removeAuthUsers`. Apply SQL does not mention `auth.users`. The Auth user count stays 1. Athlete B's Clerk link stays. |

`npx vitest run src/tests/clean-slate-reset-plan.test.ts` passed 7 tests and was not rerun for the freeze tooling. `node --test scripts/identity/legacy-write-freeze.test.mjs` passed 14 tests. `node --test scripts/identity/cutover-entrypoints.test.mjs` passed 10 tests. The disposable freeze rehearsal passed 17 of 17 checks. Details are in [`07-legacy-write-freeze.md`](07-legacy-write-freeze.md).

## Canary access

Configured route, found on the project routes API and left unchanged:

- `GET /v1/projects/prj_Qd449WdKWObCAZZlOScQgmzeIFGl/routes?teamId=team_3afvMrd9BHXAk9ULFIuSRIfo` returned route id `vanta-launch-hold`.
- `enabled: true`, `staged: false`, `src: ^/.*$`, host condition type `host` and value `vanta.athletehouze.com`.
- Status 503, `Cache-Control: no-store`, `Retry-After: 3600`.
- Route version `9eb6a48c-9355-48a0-bc8e-088b91c1d3ef`.
- `routing-rules`, `routing`, `security/config`, and `protection` returned 404. The firewall active config is not this hold.

Live domain protection is unverified. `vanta.athletehouze.com` does not resolve, it is not an attached project domain, and no DNS, TLS, or routed request to that hostname was tested. The Vercel firewall active-config request remains 404. SSO is `all_except_custom_domains`, so deployment protection would not cover that custom domain after it is attached.

Procedure, without exposing the application:

1. Leave `vanta-launch-hold` enabled and unstaged. Do not patch or delete it.
2. Do not add `vanta.athletehouze.com` to the project and do not change Cloudflare DNS.
3. Engineering and acceptance use the protected Preview deployment URL. Deployment protection stays on.
4. A later production canary still does not disable this route. If a separate approval attaches the domain, every path on that host continues to receive 503 until a distinct decision changes the route. This checkpoint does not attach the domain.

## Verified execution candidate

Checked against GitHub and the Vercel API on 2026-11-06. No deployment was created for this documentation commit.

| Item | Value |
| --- | --- |
| Tested execution SHA | `7cd81655084ce46cf886063a26b26208294acb5c` |
| Branch | `release/vanta-clerk-clean-slate` |
| Remote | `origin/release/vanta-clerk-clean-slate` is that SHA. `main` was not pushed. |
| Documentation commit | `docs/vanta-7cd8165-evidence` records this page. It is not the execution checkout. |
| Preview deployment | `dpl_Aknwj4KqVHCVw58PYtqxCY1jTVcm` |
| Preview URL | `https://vanta-jziaz38cf-athleteledger.vercel.app` |
| Deployment check | Ready, target unset, `githubCommitSha` equals the tested SHA. Branch alias `vanta-git-release-vanta-clerk-clean-slate-athleteledger.vercel.app`. |
| Prior accepted candidate | `7feef642c82f59c603222a7caf10ece746beac6b`, `dpl_55oCsvn7xi5vYGXDKAduJvS3E8Sb`, 13 passed, 0 failed, 0 skipped, 3.6m |
| Earlier accepted application | `ee965454307a63020bcf9fc1fba54b8cb2d76f1a`, `dpl_6yuHw5fUUuWm5BhTaqg4t2yTK9YV`, second full run 13/13 |

## Test evidence kept with this record

| Check | Result | Run |
| --- | --- | --- |
| `node --test scripts/identity/legacy-write-freeze.test.mjs` | 14 passed | With `7cd81655084ce46cf886063a26b26208294acb5c`. Not rerun for this page. |
| `node --test scripts/identity/cutover-entrypoints.test.mjs` | 10 passed | Same commit. Not rerun. |
| Disposable rehearsal | 17 passed, `sessionsRestored` false | `127.0.0.1:54421`. Not rerun. |
| Hosted suite | 13 passed, 0 failed, 0 skipped, 4.3m | `dpl_Aknwj4KqVHCVw58PYtqxCY1jTVcm`. Files in `evidence/7cd8165/`. |
| `clean-slate-reset-plan.test.ts` | 7 passed | Earlier run. Not rerun. |
| Canary cleanup | 2 passed | Disposable `canary_proof` for `7feef642`. Not rerun. |

The earlier Studio health-check failure did not invalidate the later rehearsal. Docker and the suite were not started again for this record.

## Freeze recovery

Restoring configuration does not restore revoked sessions. Users must authenticate again. Rolling the application back does not recover deleted rows, Storage objects, or Auth users. Direct Postgres, through the `postgres` role and the operator's Supabase access token, and `vanta_internal.operator_storage_remove`, limited to `postgres` and `supabase_admin`, remain privileged. The details and the controls that stop every other writer are in [`07-legacy-write-freeze.md`](07-legacy-write-freeze.md).

## Canary protection

Prepared and not activated. The live project is Pro, `ssoProtection.deploymentType` is `all_except_custom_domains`, and `passwordProtection` is absent. All Deployments is the proposed later scope and was not applied. Its effect on `vanta-beta.vercel.app`, custom domains, aliases, and direct deployment URLs, and the separate public-launch scope, are in [`08-production-canary-access.md`](08-production-canary-access.md).

**Launch gate.** Before changing Vercel Authentication from `all` back to `all_except_custom_domains`, detach `vanta-canary.athletehouze.com` or verify independent protection. Do not leave the production canary publicly accessible. The approval packet waits on the four owner-gate results. No production mutation is authorized by this record.

## Cloudflare

Public DNS was read from `naomi.ns.cloudflare.com` and `keenan.ns.cloudflare.com`. No record was written.

| Name | Authoritative answer |
| --- | --- |
| `athletehouze.com` | A records present. Nameservers are the two Cloudflare hosts above. |
| `vanta.athletehouze.com` | No A, AAAA, CNAME, MX, or NS data (`NODATA`). It does not resolve to an address. |
| `vanta-canary.athletehouze.com` | `SERVFAIL` |
| `zz-vanta-absent.athletehouze.com` | `SERVFAIL` |

`www.athletehouze.com` and `clerk.athletehouze.com` answer. Unmatched names do not return `NXDOMAIN`. The zone contents, wildcard, Worker routes, and redirect rules were not opened. That dashboard read remains an owner action.

## Owner actions

1. **Clerk secret.** The dedicated Production `CLERK_SECRET_KEY` is still absent. In Clerk Dashboard → Athlete Houze → Production → API keys, create one new secret key named `vanta-production`. In Vercel → team `athleteledger` → project `vanta` → Environment Variables, add `CLERK_SECRET_KEY`, environment Production only, type Sensitive. Do not paste the value into chat, a file, or a screenshot. Do not use the key whose fingerprint is `cb156b2308`. The role claim already passed on a token from the existing Athlete Houze key. After this field is saved, engineering checks the new fingerprint and repeats the claim check with the dedicated key. Public HTTP 200 is not that check.
2. **Athlete Houze continuity.** No authorized production session was available. While signed in to production Athlete Houze, open the existing account and report only whether it still loads. Do not send a token. Shared users and roles were not changed.
3. **Cloudflare evidence.** In the authenticated dashboard, record DNS for `vanta`, `vanta-canary`, and any wildcard. Include matching Worker routes and custom domains, Redirect Rules, Bulk Redirects and their list entries, and Page Rules. Include pattern, target, enabled state, proxy status, and the inspection time. Public DNS already shows `NODATA` for `vanta.athletehouze.com` and `SERVFAIL` for `vanta-canary.athletehouze.com` and for an unrelated absent name. Explain that `SERVFAIL` from the zone records. Change nothing.
4. **Retention.** All 126 Auth accounts are unresolved under the pattern above. State whether any of those accounts, the 5 admin profiles, or the 110 videos is under a contract, notice, privacy request, or legal hold, and whether missing age data blocks deletion. Do not certify the set from email shape, missing age, or inactivity.

The deletion approval phrase is not requested. It waits on this cleanup proof, acceptance of the gate SHA, the dedicated key and continuity check, verified domain protection, resolved retention exceptions, and a fresh deletion manifest.

The legacy write freeze is implemented in `scripts/identity/legacy-write-freeze.mjs` and rehearsed on the disposable stack. It is not activated on production or the acceptance Preview. The proposed private canary is `https://vanta-canary.athletehouze.com`, documented in [`08-production-canary-access.md`](08-production-canary-access.md). No domain, DNS record, Clerk setting, deployment-protection scope, or production deployment was changed. Route `vanta-launch-hold` stays in place.
