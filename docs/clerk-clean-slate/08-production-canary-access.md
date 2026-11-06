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

## Access control on this account

Read on 2026-11-06 from team `team_3afvMrd9BHXAk9ULFIuSRIfo`, project `prj_Qd449WdKWObCAZZlOScQgmzeIFGl`. Nothing was changed.

| Fact | Live value |
| --- | --- |
| Team plan | `pro` |
| `ssoProtection.deploymentType` | `all_except_custom_domains` |
| `passwordProtection` | absent |
| Attached domains | `vanta-beta.vercel.app` only |
| `autoAssignCustomDomains` | true |

Vercel Authentication is already enabled. [Deployment Protection](https://vercel.com/docs/deployment-protection) says All Deployments (`ssoProtection.deploymentType` `all`) is available on every plan, including this Pro team, and that it covers preview URLs, production domains, custom domains, and generated deployment URLs. Password Protection is a separate paid add-on and is not installed. Passport and Trusted IPs are Enterprise and are not available on this account. The canary proposal uses the `all` value of the protection that is already on the project. That value was not sent.

Current `all_except_custom_domains` protects `*.vercel.app` deployment URLs and branch aliases. It leaves production domains public. The only attached production domain is `vanta-beta.vercel.app`, so that alias stays public. A custom domain attached while this scope remains would also be public.

## Protected-canary configuration, not activated

Set `ssoProtection.deploymentType` to `all` before attaching `vanta-canary.athletehouze.com`. Set `NEXT_PUBLIC_APP_URL` to `https://vanta-canary.athletehouze.com` on that deployment only. Leave route `vanta-launch-hold` enabled.

While `all` is selected, Vercel Authentication denies unauthorized requests before Next.js on:

| Surface | Effect |
| --- | --- |
| `vanta-canary.athletehouze.com` pages, static assets, and `/api/*` | Vercel login required. The middleware matcher does not cover static files, `auth/callback`, or `api/`; this scope does. |
| `vanta.athletehouze.com` | Still the 503 hold if the route remains. The protection wall applies as well once the domain is attached. The hold is not removed. |
| `vanta-beta.vercel.app` | Stops being public. Visitors need a Vercel team login. This is a traffic change and is why the scope stays unapplied. |
| Branch aliases such as `vanta-git-release-vanta-clerk-clean-slate-athleteledger.vercel.app` | Remain behind Vercel Authentication. |
| Direct deployment URLs such as `vanta-jziaz38cf-athleteledger.vercel.app` | Remain behind Vercel Authentication. The tested preview already returned 302 without the protection bypass. |

An authorized Vercel team member passes that wall in the browser. Clerk sign-in, the callback, uploads, and playback are then same-origin browser requests.

## Eventual public-launch configuration, not activated

Public launch is a later decision. It is not the canary setting.

**Launch gate.** Before changing Vercel Authentication from `all` back to `all_except_custom_domains`, detach `vanta-canary.athletehouze.com` or verify a separate control that still denies the public. `all_except_custom_domains` leaves custom domains public. Do not leave the production canary publicly accessible.

Return `ssoProtection.deploymentType` to `all_except_custom_domains` only after that gate passes, and before the public hostname is served. Under that scope:

- `vanta-beta.vercel.app` and any attached custom domain are public again.
- Branch aliases and direct `*.vercel.app` deployment URLs stay behind Vercel Authentication.
- `vanta.athletehouze.com` still returns 503 from route `vanta-launch-hold` until a separate decision changes that route. Removing the hold is not part of the protection change.
- `NEXT_PUBLIC_APP_URL` for that later public deployment is the public origin, not `vanta-canary.athletehouze.com`.

Do not leave All Deployments in place for the public launch. Visitors would otherwise need a Vercel team login. Do not publish with `vercel --prod` while `autoAssignCustomDomains` is true unless that public alias change is the intended launch.

## Clerk and canonical redirects

Clerk's [production deployment](https://clerk.com/docs/deployments/overview) document says that after a root domain is set, authentication works across subdomains of that domain, and that satellite domains are the mechanism for two different registrable domains. The production instance `ins_3HYmt6ZkQLTZKxfI33I50KzFc66` uses issuer `https://clerk.athletehouze.com`, primary domain `athletehouze.com`, and no satellites. `vanta-canary.athletehouze.com` is a subdomain of that primary domain. No satellite configuration is required. The application does not set `isSatellite`.

`src/app/(auth)/login/page.tsx` sets `forceRedirectUrl` to the relative path `/auth/clerk/continue?next=...`. The browser stays on the origin that served `/login`. `authorizedParties` is not set. Clerk recommends it as a later allowlist. Adding it is not required for this subdomain and is not part of this change. A `*.vercel.app` host is still not a subdomain of `athletehouze.com`, so a production Clerk key is not proposed for a `vercel.app` canary.

`shouldEnforceCanonicalHost` redirects other hosts to `NEXT_PUBLIC_APP_URL` on a production deployment. The middleware matcher excludes `_next/static`, `_next/image`, static files, `auth/callback`, and `api/`. Those excluded paths are covered by All Deployments, not by the redirect. The future canary deployment, and only that deployment, needs `NEXT_PUBLIC_APP_URL=https://vanta-canary.athletehouze.com` so the redirect does not send the browser to the 503 host. Preview deployments skip the redirect because `VERCEL_ENV` is `preview`.

Do not publish with `vercel --prod` or a production deployment target. `autoAssignCustomDomains` is true, and a production deployment replaces the alias that serves `vanta-beta.vercel.app`.

## What remains untouched

- Route `vanta-launch-hold` stays enabled and unstaged.
- No DNS change, domain attachment, shared Clerk change, public exposure, paid upgrade, or production deployment.
- The 13/13 preview result is not production canary acceptance.
