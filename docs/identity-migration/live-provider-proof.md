# Live Clerk and Supabase provider proof

Hosted status: **NOT RUN**. No isolated Supabase preview exists, and none was created. The linked production project remains `puwjpnmlfwaxtrjtxxsj`. Do not treat that project as a preview.

Local status, using real Clerk Development tokens against the local API, is recorded in [local-clerk-acceptance.md](./local-clerk-acceptance.md). That local run is not production readiness. The earlier hosted matrix below was written at `2026-11-02T21:57:43.944Z` from commit `99f893b70618a2f75cd4dc5059c25f67a5e94694` and is kept as the historical blocked attempt. Its "Clerk Development instance missing" reason is stale: the shared Development issuer `outgoing-mite-62.clerk.accounts.dev` is reachable, but its session tokens still omit `role: authenticated`.

No hosted request was sent. The local 17-test prototype is not acceptance evidence. `simulatedTokensUsed` is false.

| Check | Endpoint | Result |
| --- | --- | --- |
| Genuine Clerk session token accepted | PostgREST | BLOCKED |
| Missing token denied | PostgREST | BLOCKED |
| Invalid signature denied | PostgREST | BLOCKED |
| Wrong issuer denied | PostgREST | BLOCKED |
| Expired token denied | PostgREST | BLOCKED |
| Postgres role `authenticated` is not an app privilege | PostgREST | BLOCKED |
| Unlinked Clerk identity cannot read Vanta data | PostgREST | BLOCKED |
| Athlete A sees only Team North | PostgREST | BLOCKED |
| Administrator cannot read athlete rows | PostgREST | BLOCKED |
| Private `rep-videos` upload and read | Storage API | BLOCKED |
| Service-role key absent from client code | Client source | BLOCKED in this hosted matrix |

The client-source rule is also covered by `src/tests/clerk-supabase-client.test.ts`, which passes locally. That local pass does not change the hosted matrix.

## Why it is blocked

The Supabase CLI is linked to production project `puwjpnmlfwaxtrjtxxsj`. The same organization also contains Velox.1, Athlete Ledger, and Gamespeed.v1. None of those is a Vanta preview, and a branch of production would copy athlete data. There is no Clerk Development application for Vanta in this checkout. `.env.development.local` and `.env.field.local` point at expired tunnel hostnames, not a managed preview.

`scripts/identity/apply-clerk-preview.mjs` exits before `supabase db push`. It refuses the linked-project default.

## Dashboard actions

These are the only actions that can unblock the hosted proof.

1. In the Clerk dashboard, create a new Development application for the Vanta preview. Do not open or edit Athlete Houze or NIL Base. Activate the official Supabase integration so session tokens include `role: authenticated`. Copy the Development issuer host, the `sk_test_` secret, and the `pk_test_` publishable key.

2. In the Supabase organization that already contains Vanta, create a new project named `vanta-clerk-preview` and confirm its plan cost before creating it. Do not select Vanta, Velox.1, Athlete Ledger, or Gamespeed.v1, and do not branch the production project. Under Authentication → Sign In / Providers, add Clerk and paste only the Development issuer domain.

3. Put the values in gitignored `.env.clerk-preview.local`:

```text
VANTA_PREVIEW_SUPABASE_PROJECT_REF=<new 20-character ref>
NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=<preview publishable key>
PREVIEW_DB_URL=<preview database URL>
CLERK_SECRET_KEY=sk_test_...
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=pk_test_...
CLERK_ISSUER_DOMAIN=<slug>.clerk.accounts.dev
```

Do not set `SUPABASE_JWT_SECRET`. Do not use `sk_live_` or `pk_live_`.

4. Apply and prove:

```text
node scripts/identity/apply-clerk-preview.mjs --env-file .env.clerk-preview.local --apply
node scripts/identity/run-live-provider-proof.mjs --env-file .env.clerk-preview.local
```

The wrong-issuer check stays blocked unless `CLERK_FOREIGN_DEVELOPMENT_JWT` contains a real token from a second Clerk Development instance. The runner does not sign one.
