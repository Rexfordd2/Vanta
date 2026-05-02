# Auth roles and onboarding (Vanta)

This document is the **in-repo source of truth** for how coach, athlete, and admin access work. It matches `src/middleware.ts` and `src/lib/auth/session-role.ts`.

## Single rule for "who am I?" in the app

**Route gates use only the Supabase session JWT:** `app_metadata.role`.

Allowed values: `athlete` | `coach` | `admin`.

- There is **no** middleware lookup of `profiles.role` for `/app`, `/coach`, or `/internal`.
- Keeping `profiles.role` aligned with Auth metadata is still useful for SQL, reporting, and RLS that key off `profiles`, but **access to UI routes is JWT-only**.
- **`app_metadata` is admin-controlled** — it cannot be modified by the user themselves, making it the safe location for authorization claims. `user_metadata` is user-editable and must **not** be used for access decisions.

## Athlete

1. **Sign-up** (self-serve) or **invite** from a coach (`POST /api/invite`).
2. On sign-up or invite, the server writes `app_metadata.role = "athlete"` via the Admin API (see `src/app/(auth)/actions.ts`, `src/app/api/invite/route.ts`).
3. After sign-in, middleware allows `/app/*` only when `app_metadata.role === "athlete"`.

If an athlete lands on `/coach` or is bounced at `/app`, check in Supabase **Authentication → Users** that `app_metadata.role` is `"athlete"` (and refresh the session after fixes).

## Coach

1. **Sign-up** as coach (`src/app/(auth)/signup` with role coach) or provision via your ops process.
2. On sign-up, the server writes `app_metadata.role = "coach"` via the Admin API.
3. Middleware allows `/coach/*` only when `app_metadata.role === "coach"`.

Coaches use `POST /api/invite` (requires coach JWT) to invite athletes.

## Admin (internal tools)

**Internal routes** (`/internal/*`, e.g. KPI dashboard and HTML readiness) require:

```text
app_metadata.role === "admin"
```

Set this via **Supabase Admin API**:
```js
admin.auth.admin.updateUserById(userId, { app_metadata: { role: "admin" } })
```
or via **Supabase Dashboard → Authentication → Users → Edit → app_metadata**.

> **Important:** Do NOT set `user_metadata.role` for access control. Only `app_metadata.role` is read by middleware and server actions. `user_metadata` is user-editable and is not trusted for authorization.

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
