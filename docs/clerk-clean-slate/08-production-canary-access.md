# Production canary access — specified, not provisioned

**Not provisioned.** Do not attach `vanta.athletehouze.com`, do not edit route `vanta-launch-hold`, and do not promote traffic. Preview acceptance is not production canary acceptance.

Execution candidate `7feef642c82f59c603222a7caf10ece746beac6b` stays the checkout. Its preview deployment `dpl_55oCsvn7xi5vYGXDKAduJvS3E8Sb` uses the isolated preview database `nbwzzvqxrfsmoyzpkzua` and the Clerk development instance. That run does not prove a production Clerk sign-in.

## Addresses that are not the production canary

| Address | Why it is not the canary |
| --- | --- |
| `https://vanta-gcvv6bihv-athleteledger.vercel.app` | Protected preview of `7feef642`. Development Clerk key, development issuer, preview database. |
| `https://vanta-beta.vercel.app` | Public production alias. Serves `f5e2b402`, deployment `dpl_4AWgAyrEJipaM4N7WdXkmkbcVeiv`. |
| `https://vanta.athletehouze.com` | Not attached and not resolving. Project route `vanta-launch-hold` returns 503 for `^/.*$` when the host is exactly `vanta.athletehouze.com`. The route has no operator exception. |

## Clerk origin and redirect

The production Clerk instance `ins_3HYmt6ZkQLTZKxfI33I50KzFc66` uses issuer `https://clerk.athletehouze.com`, primary domain `athletehouze.com`, and no satellite domains. The instance accepts subdomains of that primary domain. A `*.vercel.app` host is not one of those subdomains, and a production Clerk key does not sign in on a `vercel.app` host.

`src/app/(auth)/login/page.tsx` sends Clerk `forceRedirectUrl` to the relative path `/auth/clerk/continue`. The browser stays on the origin that served `/login`. `authorizedParties` is not set. That does not add `vercel.app` to the Clerk production allowlist.

On a production deployment, `shouldEnforceCanonicalHost` redirects a `vanta-*.vercel.app` host to `NEXT_PUBLIC_APP_URL` when that variable is `https://vanta.athletehouze.com`. The redirect target is the hostname covered by the 503 route. Preview deployments skip that redirect because `VERCEL_ENV` is `preview`.

## The canary that preserves the hold

No private production canary address exists yet. Creating one would require a hostname Clerk accepts that is not `vanta.athletehouze.com` and is not a public production alias. The current route cannot express that exception without being changed, and changing it is not authorized.

When a later approval creates that hostname, the canary deployment is a production-environment deployment of `7feef642c82f59c603222a7caf10ece746beac6b` with:

- Production Supabase `puwjpnmlfwaxtrjtxxsj` only after the freeze and reset are separately approved. Until then it must not be pointed at production data.
- The dedicated Vanta production Clerk secret, not the Athlete Houze key `cb156b2308`.
- `NEXT_PUBLIC_APP_URL` set to the private canary hostname, so canonical redirects do not send the browser to the held public host.
- Clerk `forceRedirectUrl` remaining `/auth/clerk/continue` on that private hostname.
- No alias on `vanta-beta.vercel.app` and no attachment of `vanta.athletehouze.com`.
- Route `vanta-launch-hold` still enabled and unstaged.

Until that hostname is chosen, production canary acceptance has not started.

## Code change

No application change is required to keep this boundary. A private hostname and a Clerk origin entry for it are configuration, and they are not authorized now. Adding `authorizedParties` would be a later code change and would need its own SHA and acceptance run.
