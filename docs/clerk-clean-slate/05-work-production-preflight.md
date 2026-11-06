# Vanta production preflight — 2026-11-05

Status: NO-GO. The later checkpoint is [`06-release-checkpoint.md`](06-release-checkpoint.md). No production data, migrations, Clerk configuration, environment variables, DNS, domains, or public deployment changed during this review.

This addendum governs the release order where it differs from 04-production-cutover.md. It does not authorize a reset.

## Verified live

- Production application: https://vanta-beta.vercel.app, health HTTP 200, release f5e2b4029c9c1fa4429239edc3fd42442601a602.
- Production deployment: dpl_4AWgAyrEJipaM4N7WdXkmkbcVeiv; Vercel project prj_Qd449WdKWObCAZZlOScQgmzeIFGl; team team_3afvMrd9BHXAk9ULFIuSRIfo.
- Supplied candidate b4660579a6af1434157cd81d575051c892324c69 has been superseded on the release branch by 105f92fb1083c1bb38e5614d31ad5318b8fffb34 before this review. That intervening commit adds operator tooling and documentation. The corrective commit containing this addendum requires its own release approval.
- Supabase puwjpnmlfwaxtrjtxxsj is Vanta, ACTIVE_HEALTHY, us-east-2. Read-only SQL executes as postgres; database and owner are postgres. This proves SQL access, not authentication for the standalone CLI or Storage/Admin deletion APIs.
- All 38 migrations remain at 20261104173740. vanta_identity is absent. None of the three Clerk migrations is applied.
- Fresh aggregate SQL census matches production-manifest.json: 92 profiles, 66 athlete profiles, 19 coach profiles, 14 teams, 85 sessions, 123 captures, 113 analyses, 597 pose frames, 126 auth users. Other listed counts match, including 432 analytics events and 17 abuse counters.
- Storage: 110 rep-videos objects, 655192985 bytes. rep-thumbnails and music-tracks empty. All three buckets private.
- Preserved catalogs: movements 5, faults 45, cues 51, music bank 3, app music presets 3, scoring models 0, arena seasons 0.
- privacy_requests, billing_customers, beta_leads and review-required arena tables are empty. This is not proof that no contractual or legal hold exists outside the database.
- Three role-lock triggers remain. The two enabled storage.protect_delete() triggers remain. Three additional protect_* bucket-control triggers exist and must also be preserved.
- Clerk dashboard opens the exact production instance ins_3HYmt6ZkQLTZKxfI33I50KzFc66. Frontend API is https://clerk.athletehouze.com. Public OIDC discovery returns that issuer.
- Clerk requires email and verification at sign-up. Its Supabase integration switch is OFF. No vanta-production secret key appears in the standard-key inventory.
- Vercel has only vanta-beta.vercel.app attached as a project domain. Exact recommended CNAME for vanta.athletehouze.com: bf20fcbfc91dc5da.vercel-dns-016.com. Cloudflare nameservers: naomi.ns.cloudflare.com and keenan.ns.cloudflare.com. Vercel reports the domain misconfigured with no A/CNAME values.
- Release-branch Preview overrides are scoped to release/vanta-clerk-clean-slate. Secret values were not read.
- Cloudflare browser session is signed out. Zone records, wildcard/Worker routes and redirects are not freshly verified.
- Athlete Houze health request from the engineering runtime returned HTTP 403; authenticated continuity has not been proven. Do not label it an outage based on that response alone.

## Repairs and validation

1. Three operator scripts constructed their executable file URL using a Windows-only expression. On Linux, invalid CLI input exited 0 with no output because main() never ran. Use node:url pathToFileURL instead. All six subprocess tests pass: direct invocation reaches fail-closed validation, and import does not execute the CLI.
2. The migration postcheck matched every protect_* Storage trigger and expected exactly two. Production now has five such triggers, including three unrelated bucket controls. Count only the two enabled deletion triggers backed by storage.protect_delete(), at their exact tables. The revised live read returns two.
3. Run targeted regression command: node --test scripts/identity/cutover-entrypoints.test.mjs.
4. These repairs do not rerun or replace the historical 13-test hosted acceptance or full unit suite. No current production end-to-end acceptance has run.

## Remaining release gates

- Authenticate Cloudflare, inspect all relevant DNS/route/redirect records, then configure only vanta after its access hold is active.
- Establish a restricted canary path on the owned hostname without exposing the unfinished app. Vercel active firewall GET and single-rule PATCH returned configuration-not-found. Automatic approval review rejected full-config PUT because it could replace protections. No firewall mutation occurred. Resolve the configuration state or obtain approval for the exact initialization before retrying; do not bypass this refusal.
- Obtain action-time authorization for Clerk integration enablement and a dedicated vanta-production backend secret. The key is separate for rotation but still has instance-wide backend privileges, including access to shared Athlete Houze accounts. It is not user-scoped to Vanta.
- Transfer the new secret directly into the Vanta Production secret field through an approved secure flow. Never expose it in chat, output, files committed to git, or browser screenshots.
- Verify an actual production token has issuer https://clerk.athletehouze.com and role authenticated. Verify Athlete Houze signed-in continuity and cross-subdomain session behavior.
- Verify Supabase native third-party provider state; register only after approved schema cutover. Current provider state was not reread through an authenticated management endpoint in this review.
- Revalidate CLI temporary-role access in this execution environment. CLI v3 changed hosted-target defaults on 2026-11-04; inspect installed help and pin a rehearsed version. Historical CLI evidence on another machine is insufficient.
- Review security-advisor findings: mutable search paths, callable security-definer functions, and legacy password settings. A warning is not automatically an exploit; review each function's authorization and permissions before disposition.
- Resolve retention clearance. docs/VANTA_DATA_MAP.md retains active account media while active, reviews inactive beta accounts after 12 months, and leaves legal minima attorney-dependent. An empty privacy queue does not authorize a blanket reset. Founder must confirm affected accounts are disposable or confirm the required exception, notices, and any holds before approval.
- Decide and document treatment of existing encrypted backup copies; this review did not access or destroy them. Application rollback cannot restore deleted records, objects or identities.
- Verify all Production bindings, billing disabled, reporting inert/disabled, and no live cross-app transfer before building.
- Rehearse a complete freeze: PostgREST public-schema removal does not freeze Storage or Supabase Auth. Prevent legacy Storage writes and legacy authentication before destructive work; establish stable recount and privileged canary access. Do not rely only on a post-migration sweep.
- Prepare the final SHA-bound approval packet only after blockers are resolved and exact migration, cleanup and deployment procedures are executable.

## Required cutover sequence

1. Approve exact corrected SHA, project and deletion manifest after retention and recovery review.
2. Establish maintenance and freeze legacy app, Data API, Storage and Auth writes using verified controls. Recount.
3. Execute only reviewed legacy deletion scope with Storage API and Auth Admin API; preserve schema/catalogs/controls. Any partial failure requires a new census and revised approval, not blind retry.
4. Apply only 20261105163538, 20261105192723, 20261105194917 in that order and verify schema/security.
5. Register the production issuer and native provider, verify Production bindings, stage a production-environment build of the approved SHA without automatic domain assignment.
6. Run the complete canary matrix on an owned hostname behind verified operator-only access. Do not promote a Preview deployment; use the tested Production build.
7. Cleanup only explicitly identified synthetic Vanta records before real enrollment. Existing broad canary-cleanup refuses non-canary links, but that guard is not a substitute for an effective enrollment freeze.
8. Promote only after every acceptance gate passes. Open the hostname and verify legacy-host redirect, TLS, logs, account creation, isolation, mobile behavior and monitoring.
9. Recount and preserve evidence. Payments and automatic reporting remain off. Recovery after deletion is forward-only unless a separately reviewed, valid recovery mechanism is approved.

Do not use the older main-branch fast-forward procedure to auto-publish before canaries.

## Acceptance still outstanding

Fresh verified-email sign-in; persistent profile across sign-out/return; movement upload and honest graded/ungraded analysis; private playback; mobile layout; A/B isolation; unassigned coach denial; server-only administrator grants; expired/revoked session denial; retired password entry points; Athlete Houze authentication continuity; synthetic cleanup; operational monitoring and forward-recovery verification.

## Follow-on task draft (inactive)

After Vanta acceptance passes, scope consented assessment delivery to Athlete Houze. Require per-athlete/per-provider consent saved before pairing, verified issuer/subject binding, minimal approved assessment payload, no private videos or health concerns by default, signed delivery, replay/idempotency protection, tenant isolation, transactional revocation, quarantine on mismatches, explicit permission for each data type and an auditable end-to-end round trip. No connector, payment, report sender, schedule or automatic transfer is enabled by this draft.

VANTA PRODUCTION: NO-GO
CLERK SHARED IDENTITY: NO-GO
LEGACY RESET: NOT EXECUTED
READY FOR REAL ATHLETES: NO

