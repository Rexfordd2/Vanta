# Auth roles and onboarding (Vanta)

This document is the **in-repo source of truth** for how coach, athlete, and admin access work. It matches `src/middleware.ts` and `src/lib/auth/session-role.ts`.

## Single rule for “who am I?” in the app

**Route gates use only the Supabase Auth trusted role:** `app_metadata.role`.

Allowed values: `athlete` | `coach` | `admin`.

- There is **no** middleware lookup of `profiles.role` for `/app`, `/coach`, or `/internal`.
- Keeping `profiles.role` aligned with Auth metadata is still useful for SQL, reporting, and RLS that key off `profiles`, but **access to UI routes is JWT-only**.

## Athlete

1. **Sign-up** (self-serve) or **invite** from a coach (`POST /api/invite`).
2. On invite, the trusted server assigns `app_metadata.role` to `athlete` and links the coach in metadata (see `src/app/api/invite/route.ts`).
3. After sign-in, middleware allows `/app/*` only when trusted `app_metadata.role === "athlete"`.

If an athlete lands on `/coach` or is bounced at `/app`, verify the account and server-managed `app_metadata.role` against a trusted invitation (and refresh the session after fixes).

## Coach

1. **Sign-up** as coach (`src/app/(auth)/signup` with role coach) or provision via your ops process.
2. Middleware allows `/coach/*` only when trusted `app_metadata.role === "coach"`.

Coaches use `POST /api/invite` (requires coach JWT) to invite athletes.

## Admin (internal tools)

**Internal routes** (`/internal/*`, e.g. KPI dashboard and HTML readiness) require:

```text
app_metadata.role === "admin"
```

Set this only through the **Supabase Admin API** (`auth.admin.updateUserById` with reviewed, server-owned `app_metadata`) after a specific founder or operator approval for that account. Do not edit raw user metadata.

**Do not** rely on `profiles.role = admin` alone — it will **not** open `/internal/*` until the JWT carries `app_metadata.role: "admin"`. After changing metadata, have the user **sign out and sign in** (or refresh tokens) so the new claim appears on the session.

Programmatic JSON readiness (`GET /api/internal/readiness`) uses `INTERNAL_READINESS_SECRET` when set; that is separate from user role (see `.env.local.example`).

## Demo mode

When `NEXT_PUBLIC_DEMO_MODE=true`, middleware **does not** enforce roles (and must not call Supabase). Do not use demo mode on production with real data.

## Automated check before invites (optional)

Set **Supabase Auth user UUIDs** in your **operator shell** (not `NEXT_PUBLIC_*`):

- `LAUNCH_VERIFY_ROLE_COACH_ID`
- `LAUNCH_VERIFY_ROLE_ATHLETE_ID`
- `LAUNCH_VERIFY_ROLE_ADMIN_ID`

Then run `npm run preflight:closed-beta` (or `npm run verify:launch-roles`). Each configured user must have `app_metadata.role` exactly `coach`, `athlete`, or `admin` respectively. Omit the vars to **SKIP** — you must still verify sign-in and route gates in the browser.

## Related files

| Concern | Location |
|--------|----------|
| Route guards | `src/middleware.ts` |
| JWT role helpers | `src/lib/auth/session-role.ts` |
| Invite flow | `src/app/api/invite/route.ts`, `src/app/(auth)/invite/page.tsx` |
| Internal DB analytics gate | `src/app/internal/dashboard/actions.ts` |
| Env reference | `.env.local.example` |
| Role probe script | `scripts/verify-launch-roles.mjs` |


## Security and reconciliation restriction

User-controlled `user_metadata.role` is never an authorization source. Legacy accounts lacking independently verified trusted roles (Vanta issue #18) require **individual** private review of invitation, account ownership, team assignment and guardian authorization where applicable. Never bulk-copy user metadata into app metadata, and do not apply production mutations without explicit approval. The verified-role preflight must fail closed when its required test fixtures are absent. Test account role verification alone does not close issue #18.
