# Production canary access — proposed, not provisioned

**Not provisioned.** Do not attach a domain, change DNS, change Clerk, change deployment protection, deploy production, or edit route `vanta-launch-hold`. Preview acceptance is not production canary acceptance.

The prior accepted candidate remains `7feef642c82f59c603222a7caf10ece746beac6b`, deployment `dpl_55oCsvn7xi5vYGXDKAduJvS3E8Sb`. That preview uses the isolated database `nbwzzvqxrfsmoyzpkzua` and the Clerk development instance.

## Proposed hostname

`https://vanta-canary.athletehouze.com`

This is not `vanta.athletehouze.com` and not `vanta-beta.vercel.app`.

| Address | Decision |
| --- | --- |
| `https://vanta-canary.athletehouze.com` | Proposed private canary. Not attached. No DNS record is created by this change. |
| `https://vanta.athletehouze.com` | Stays unattached. Route `vanta-launch-hold` stays enabled, unstaged, host `vanta.athletehouze.com`, path `^/.*$`, status 503, version `9eb6a48c-9355-48a0-bc8e-088b91c1d3ef`. |
| `https://vanta-beta.vercel.app` | Stays the public production alias for `f5e2b4029c9c1fa4429239edc3fd42442601a602`, deployment `dpl_4AWgAyrEJipaM4N7WdXkmkbcVeiv`. |
| `https://vanta-gcvv6bihv-athleteledger.vercel.app` | Prior protected preview. Development Clerk. Not the production canary. |

## Access control available on the current plan

The project now has `ssoProtection.deploymentType` `all_except_custom_domains`. Vercel's current documentation calls that family Standard Protection: preview URLs and generated deployment URLs require Vercel Authentication, and production domains stay public. A custom domain attached under the current setting would be public. That setting is not the canary control, and it is not changed here.

The supported mechanism is Vercel Authentication with All Deployments, `ssoProtection.deploymentType` `all`. The [Vercel Authentication](https://vercel.com/docs/deployment-protection/methods-to-protect-deployments/vercel-authentication) and [Deployment Protection](https://vercel.com/docs/deployment-protection) documents say this scope is available on every plan and covers preview, production, custom domains, and generated deployment URLs. Password Protection is a paid per-project add-on. Passport and Trusted IPs are Enterprise. Neither is proposed.

All Deployments also covers `vanta-beta.vercel.app`. Applying it now would change public production traffic, so it stays unapplied. A later approval has to accept that effect, or stop serving the public alias first. This document does not do either.

When that scope is on, an unauthorized request is denied by Vercel Authentication before Next.js for:

- pages on `vanta-canary.athletehouze.com`
- static assets, including paths the middleware matcher skips
- `/api/*`
- any other alias of that deployment
- direct `*.vercel.app` deployment URLs

An authorized Vercel team member passes that wall in the browser. Clerk sign-in, the callback, uploads, and playback are then same-origin browser requests and are not a second public entry.

## Clerk and canonical redirects

Clerk's [production deployment](https://clerk.com/docs/deployments/overview) document says that after a root domain is set, authentication works across subdomains of that domain, and that satellite domains are the mechanism for two different registrable domains. The production instance `ins_3HYmt6ZkQLTZKxfI33I50KzFc66` uses issuer `https://clerk.athletehouze.com`, primary domain `athletehouze.com`, and no satellites. `vanta-canary.athletehouze.com` is a subdomain of that primary domain. No satellite configuration is required. The application does not set `isSatellite`.

`src/app/(auth)/login/page.tsx` sets `forceRedirectUrl` to the relative path `/auth/clerk/continue?next=...`. The browser stays on the origin that served `/login`. `authorizedParties` is not set. Clerk recommends it as a later allowlist. Adding it is not required for this subdomain and is not part of this change. A `*.vercel.app` host is still not a subdomain of `athletehouze.com`, so a production Clerk key is not proposed for a `vercel.app` canary.

`shouldEnforceCanonicalHost` redirects other hosts to `NEXT_PUBLIC_APP_URL` on a production deployment. The middleware matcher excludes `_next/static`, `_next/image`, static files, `auth/callback`, and `api/`. Those excluded paths are covered by All Deployments, not by the redirect. The future canary deployment, and only that deployment, needs `NEXT_PUBLIC_APP_URL=https://vanta-canary.athletehouze.com` so the redirect does not send the browser to the 503 host. Preview deployments skip the redirect because `VERCEL_ENV` is `preview`.

Do not publish with `vercel --prod` or a production deployment target. `autoAssignCustomDomains` is true, and a production deployment replaces the alias that serves `vanta-beta.vercel.app`.

## What remains untouched

- Route `vanta-launch-hold` stays enabled and unstaged.
- No DNS change, domain attachment, shared Clerk change, public exposure, paid upgrade, or production deployment.
- The 13/13 preview result is not production canary acceptance.
