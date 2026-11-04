# Athlete Houze Development regression

Checked 3 Nov 2026 against the shared Development instance `outgoing-mite-62.clerk.accounts.dev`. No Houze production key was used and no Houze file was changed.

A fresh Vanta Development session token carries the normal Clerk claims plus `role: authenticated`. Houze `src/middleware.ts` does not read `sessionClaims` or a JWT `role` claim. Houze sign-in uses the Clerk session cookie. The added claim is the Postgres role name, not an Athlete Houze administrator privilege.

Vanta authorization still requires a row in `vanta_identity.clerk_links` for this issuer and subject. A Houze Clerk user without that link is the unlinked case in the local acceptance run: the session role is `authenticated`, and the seeded Vanta rep is not returned.

A live browser sign-in of the Athlete Houze application was not run in this pass. The signed Vanta-to-Houze report delivery remains BLOCKED because no nonproduction report URL or HMAC secret is configured.
