# Release checkpoint — 2026-11-06

**VANTA PRODUCTION: NO-GO**

**LEGACY RESET: NOT EXECUTED**

This checkpoint is evidence. It is not cutover approval. The execution checkout for any later approval remains `ee965454307a63020bcf9fc1fba54b8cb2d76f1a`. A documentation commit after that SHA does not replace it, and it was not deployed.

No production rows, Storage objects, Auth users, schema migrations, Clerk keys, Vercel Production variables, DNS records, or domains were changed.

## Candidate

| Item | Value |
| --- | --- |
| Branch | `release/vanta-clerk-clean-slate` |
| Accepted application SHA | `ee965454307a63020bcf9fc1fba54b8cb2d76f1a` |
| Preview deployment | `dpl_6yuHw5fUUuWm5BhTaqg4t2yTK9YV` |
| Preview URL | `https://vanta-l8yinexky-athleteledger.vercel.app` |
| Health | HTTP 200, `appVersion` equals that SHA, `dataBinding.binding` is `isolated-preview`, violations empty |
| Preview database | `nbwzzvqxrfsmoyzpkzua`, migration head `20261105194917`, 0 `auth.users`, 0 public buckets |
| Preview Clerk | Development `ins_3GYAK6bsIe9UcGNKQcTJZyABKox`, issuer `outgoing-mite-62.clerk.accounts.dev` |
| Production app | `https://vanta-beta.vercel.app`, HTTP 200, SHA `f5e2b4029c9c1fa4429239edc3fd42442601a602`, deployment `dpl_4AWgAyrEJipaM4N7WdXkmkbcVeiv`, no preview binding |
| Production project | `puwjpnmlfwaxtrjtxxsj`, name Vanta, `us-east-2` |

The local branch was one commit behind origin. It was fast-forwarded to `ee965454`. That commit makes the cutover CLIs executable on Linux and counts only the two enabled `storage.protect_delete()` triggers. It does not change application source.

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

The second run is the full-suite result for `ee965454`. Journey files: `evidence/journeys-chromium.json`, `evidence/journeys-mobile.json`. Mobile overflow was 0px.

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
- 0 Auth emails match the explicit pattern checked here: `+clerk_test@`, or the domains `example.com`, `example.org`, `example.net`, `mailinator.com`, `test.com`, `users.vanta.invalid`, and `vanta.invalid`. A non-matching email is not proof of a genuine athlete. The earlier "54 outside the pattern" figure used a pattern list that is not in this repository, so it was not reused.
- `privacy_requests`, `billing_customers`, and `beta_leads` are 0. An empty queue is not an external legal hold.
- `docs/VANTA_DATA_MAP.md` keeps active media while the account is active, reviews inactive beta accounts after 12 months, and marks legal retention attorney-dependent. `docs/VANTA_ATTORNEY_REVIEW.md` still lists retention and youth fields as open.

Exception list: `evidence/retention-exceptions.json`, SHA-256 `4584F1E79A586BBA7E86F7377C11BDA184D8D3D945472CAE6D68DDE2E7495EB1`. It contains 126 internal Auth user IDs and one reason: the account is not an explicit synthetic pattern, and age, contract, and legal-hold status are unverified. No email address is in that file. None of these IDs is approved for deletion.

## Cutover packet

Do not send the deletion approval phrase. These facts are the packet.

1. **Project.** `puwjpnmlfwaxtrjtxxsj` only.
2. **Release SHA.** `ee965454307a63020bcf9fc1fba54b8cb2d76f1a`, deployment `dpl_6yuHw5fUUuWm5BhTaqg4t2yTK9YV`.
3. **Manifest.** The file and hash above. The 2026-11-06 recount matches it. The reset stops unless a fresh recount still matches, except the two drift tables.
4. **Retention.** Unresolved. The exception file is the whole Auth population.
5. **Recovery.** Point-in-time recovery is off. The backup list is empty. WAL-G is enabled. Supabase CLI on this machine is 2.75.0. The encrypted copy at `%LOCALAPPDATA%\VantaSecurityBackup` was not opened and must not be restored. An application rollback does not restore deleted rows, objects, or Auth users.
6. **Irreversible operations, not performed.** Storage API removal of the 110 videos, ordered SQL deletion of the manifest tables, and Auth Admin deletion of the 126 users. Schema, migration history, catalogs, private bucket definitions, role-lock triggers, and `storage.protect_delete()` stay.
7. **Sequence the scripts actually implement.**
   - Census is read-only and refuses a non-empty review table or a public bucket.
   - Freeze removes `public` from PostgREST only. It does not freeze Storage or Supabase Auth. Restore is the pre-deletion rollback. Production is not frozen: exposed schemas are `public,graphql_public`, and an anonymous table read returned 200.
   - Execute requires the approval phrase, this SHA at `HEAD`, project name Vanta and `ACTIVE_HEALTHY`, the freeze, migration head `20261104173740`, no `vanta_identity`, and a recount matching the manifest. It then removes bucket objects through the Storage API, deletes rows in `DELETE_ORDER` in one transaction, and deletes Auth users through the Admin API. Direct SQL deletion of `storage.objects` remains blocked by the two enabled `protect_delete()` triggers. Three additional enabled bucket-control triggers stay in place.
   - Migrations, only after a clean dataset, and only through `apply-clerk-migrations.mjs`: `20261105163538`, `20261105192723`, `20261105194917`. None is applied. The runner refuses a plain manual push.
   - Issuer registration inserts `https://clerk.athletehouze.com` and one native third-party provider. Zero providers exist today. This step is not authorized yet.
   - `store-vercel` also writes the publishable key, issuer, and app URL, and removes `SUPABASE_JWT_SECRET`. That is broader than the dedicated secret and still requires the approval phrase.
   - `--mode canary-cleanup` is not limited to the supplied Clerk subject IDs. After a gate that every Clerk link is in that list, it uses the same full Storage, row, and Auth deletion path as execute. `--canary-subs none` is safe only on an already empty dataset. This is a remaining gate, not a repaired delete.
8. **Canary access.** Vanta SSO protection is `all_except_custom_domains`, so it does not protect `vanta.athletehouze.com`. The Vercel firewall active-config request returned 404. The project domain list contains only `vanta-beta.vercel.app`. `vanta.athletehouze.com` does not resolve, and Vercel reports it misconfigured with no A or CNAME values. A previously described exact-host 503 hold is not visible here. It was not disabled. Do not attach the domain or change DNS until a hold is shown and the Cloudflare evidence below is reviewed.
9. **Promotion.** Production still builds from `main` at `f5e2b402`. `autoAssignCustomDomains` is true. Do not fast-forward `main`.

## Cloudflare

Owner action. Public DNS was read only. `athletehouze.com` is served by `naomi.ns.cloudflare.com` and `keenan.ns.cloudflare.com`. `vanta.athletehouze.com` has no resolvable A or CNAME. Zone records, wildcard and Worker routes, Redirect Rules, Bulk Redirects, and Page Rules were not opened. No DNS record was written. Athlete Houze, Clerk, and email routing were not changed.

## Owner actions

1. **Clerk secret.** In Clerk Dashboard → Athlete Houze → Production → API keys, create one new secret key named `vanta-production`. In Vercel → team `athleteledger` → project `vanta` (`prj_Qd449WdKWObCAZZlOScQgmzeIFGl`) → Environment Variables, add `CLERK_SECRET_KEY`, environment Production only, type Sensitive. Do not paste the value into chat, a file, or a screenshot. Do not use the key whose fingerprint is `cb156b2308`. Reply when the field is saved. The next engineering step is the non-secret fingerprint check and a second token claim check with that key.
2. **Athlete Houze continuity.** While signed in to production Athlete Houze, open the existing account and report only whether it still loads. Shared Clerk users and roles were not changed here. Do not send a token.
3. **Cloudflare evidence.** In the authenticated dashboard, record DNS for `vanta` and any wildcard, matching Worker routes and custom domains, Redirect Rules, Bulk Redirects and their list entries, and Page Rules. Include pattern, target, enabled state, proxy status, and the inspection time. Change nothing.
4. **Retention decision.** State whether any of the 126 accounts, 5 admin profiles, or 110 videos is under a contract, notice, privacy request, or legal hold, and whether missing age data blocks deletion. A preference for a clean slate is not that decision.
5. **Canary hold.** Show where the exact-host 503 control for `vanta.athletehouze.com` lives, or confirm it is absent. The Vercel firewall API currently has no config. Do not attach the hostname until that control is visible.

After those five, engineering can fingerprint the new key, rerun the claim check with it, compare the Cloudflare evidence, and only then return for a SHA-specific deletion decision. The approval phrase is not requested now.
