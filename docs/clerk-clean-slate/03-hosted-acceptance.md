# Hosted Clerk acceptance

Decision: **PASS** for the isolated preview.

The prior accepted candidate is `7feef642c82f59c603222a7caf10ece746beac6b`, recorded in [`06-release-checkpoint.md`](06-release-checkpoint.md). The execution checkout is the later commit that adds the legacy write freeze. The sections below are earlier runs. They are not the acceptance result for `7feef642c82f59c603222a7caf10ece746beac6b` or for `ee965454307a63020bcf9fc1fba54b8cb2d76f1a`.

Production was not changed. This result does not authorize a production reset.

## Tested deployment

| Item | Value |
| --- | --- |
| Application SHA | `b7abdda84739e24e49cd1caa50eb6f4f8d16e272` |
| Deployment | `dpl_8uza6dH1QxQqHHpNSdUdNsuDxj9N` |
| URL | `https://vanta-fnxrk4x87-athleteledger.vercel.app` |
| Health | `200`, `appVersion` matches the SHA, `dataBinding.binding = isolated-preview`, no guard violations |
| Database | `nbwzzvqxrfsmoyzpkzua` (`vanta-clerk-preview`, `us-east-1`) |
| Clerk | Development instance only |

### Release candidate reruns

The same suite, unchanged, was rerun on later commits. Each one passed the same health and binding checks first.

| SHA | Deployment | URL | Playwright |
| --- | --- | --- | --- |
| `961a716057a505cd1bb2160853828c5020e7f35b` | `dpl_EPFNmGgU2cME1vGKVY6Vx9jR6tsU` | `https://vanta-2nq55quxt-athleteledger.vercel.app` | 13 passed, 0 skipped |
| `b4660579a6af1434157cd81d575051c892324c69` | `dpl_EWmeHonMky6kQiUzKMvBs8atBSgL` | `https://vanta-kl4ask7pz-athleteledger.vercel.app` | 13 passed, 0 skipped |

The passing run also used two preview-only database functions that were applied before the browser suite: `20261105192723_clerk_profile_email_sync` and `20261105194917_clerk_session_expiry`. Those files are in the release branch. They are not applied to `puwjpnmlfwaxtrjtxxsj`.

## Why the earlier email repair missed

`vanta_identity.provision_clerk_profile` returned the existing profile as soon as the issuer and subject matched. It did not write the verified email. The continue route then sent a separate profile PATCH with `Prefer: return=minimal`. PostgREST reports that request as success when zero rows change. The four profiles created by the first sign-in stayed on `clerk-<user id>@users.vanta.invalid`.

The live function was checked before the repair: `strpos` of `update public.profiles` was 0, and the preview had 4 profiles, 4 placeholder emails, and 0 `@example.com` emails. Clerk Backend did have a verified primary address for each synthetic user.

The repair writes the verified email inside `provision_clerk_profile` for a new or returning subject, rejects placeholder and missing addresses, and refuses a verified address that already belongs to a different profile. The continue route reads the stored row and redirects to `/login?error=profile-provision-failed` unless that row matches. It does not treat an HTTP success code as proof of the write.

## Browser and API results

`npx playwright test --config playwright.clerk-hosted.config.ts` against the deployment above:

**13 passed (4.5m).** No tests were skipped.

| Test | Result |
| --- | --- |
| Anonymous routes and retired password pages | Pass, 7.0s |
| Athlete A sign-in, return, sign-out, sign-in | Pass, 12.8s |
| Athlete A and Athlete B save profiles | Pass, 14.8s |
| Coach and administrator provisioning | Pass, 10.7s |
| Server role grants | Pass, 5.9s |
| Coach and administrator homes | Pass, 14.9s |
| Ownership, guardian families, and role changes | Pass, 12.2s |
| Keyboard, error recovery, and upload cancel | Pass, 8.5s |
| No-person footage stays ungraded | Pass, 32.1s |
| Human movement, private storage, expired playback, cross-athlete 404 | Pass, 1.1m |
| Revoked link and expired token | Pass, 1.0m |
| Stored email matches the verified Clerk address | Pass, 3.1s |
| Mobile athlete home | Pass, 8.0s, overflow 0 |

Screenshots from the run: `docs/clerk-clean-slate/evidence/athlete-a-home.png`, `retired-password.png`, `coach-boundary.png`, `administrator-home.png`, `no-person-ungraded.png`, `human-result.png`, `mobile-home.png`.

The mobile project writes its own journey file. An earlier combined `journeys.json` was overwritten by that project and is not the result record. The Playwright reporter above is the result record.

## Database proof

Read-only aggregates on `nbwzzvqxrfsmoyzpkzua` after the passing run:

| Measure | Value |
| --- | --- |
| Profiles | 4 |
| Placeholder `@users.vanta.invalid` emails | 0 |
| `@example.com` emails | 4 |
| Clerk links | 4 |
| Revoked links | 0 |
| `auth.users` | 0 |
| Active role grants | 4 athlete, 1 coach, 1 administrator |
| Rep captures | 2 `graded` with a score, 2 `needs_review` with no score |
| Storage objects | 6 |
| Public buckets | 0 |

The two graded and two ungraded captures are the earlier acceptance clips plus this run. No capture with `needs_review` has a primary score.

## Other gates on this tree

| Gate | Result |
| --- | --- |
| `npx tsc --noEmit` | Exit 0 |
| `npm run lint` | Exit 0, with the existing unused-variable warnings |
| `npx vitest run` | 165 files passed, 1 skipped; 1505 tests passed, 1 skipped |
| `npm run build` | The local production build stayed at the Next.js banner and was stopped. The Vercel build of `b7abdda` is Ready. |

The skipped unit test is the existing local GoTrue proof, which runs only when `VANTA_LOCAL_SUPABASE_PROOF=true`. It was not changed into a skip to hide a failure.

## Remaining limits

- A playback URL that has already been minted stays valid until its own expiry. The product window is 15 minutes. The acceptance check used a 2-second URL and it failed after 3.5 seconds.
- `current_vanta_session` now returns no profile when the Clerk token `exp` is in the past, including if the data API still accepts the signature. Revoking `clerk_links.revoked_at` also returns no profile while the token is otherwise current. The acceptance test restored Athlete B's link. Revoked links after the run: 0.
- Direct `delete from storage.objects` is rejected by `storage.protect_delete()`. A reset has to use the Storage API.
- Production project `puwjpnmlfwaxtrjtxxsj` was not migrated, deployed, or wiped.
