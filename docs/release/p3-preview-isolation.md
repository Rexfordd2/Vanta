# P3 Vanta preview isolation

Hosted authenticated acceptance is stopped. The Vercel preview for `cursor/p2-vanta-movement-proof-b303` is treated as unsafe until a founder-approved isolated project replaces it.

Independent read on 2026-10-13T17:16:00Z:

`GET https://vanta-git-cursor-p2-vanta-movement-proof-b303-athleteledger.vercel.app/api/launch/status` returned HTTP 302 to Vercel SSO. This environment could not re-read `supabaseProjectHost`. The last operator observation remains in force: the preview reports production Supabase project `puwjpnmlfwaxtrjtxxsj`.

Candidate SHA: `9954235071abf66140753a85d99d915853b726eb`. Production Vanta SHA `f5e2b4029c9c1fa4429239edc3fd42442601a602` is unchanged and still falls back to `user_metadata` until the trusted-role branch is released by a separate decision.

## Fail closed

Refuse the preview when any of these are true:

- `deployment.supabaseProjectHost` is `puwjpnmlfwaxtrjtxxsj.supabase.co`
- the host is GameSpeed `juyggnkcwfwdbhguzdgn.supabase.co`
- `NEXT_PUBLIC_DEMO_MODE` is true or unset
- `billing.status` is anything other than `disabled`
- `NEXT_PUBLIC_ENABLE_LIVE_CAMERA` is true
- `ATHLETE_HOUZE_REPORTING_MODE` is `canary` while `ATHLETE_HOUZE_REPORT_URL` points at production Athlete Houze
- the HMAC secret equals the production Houze secret
- the anon key or service role belongs to a different project than `NEXT_PUBLIC_SUPABASE_URL`

## Founder action

Create one new Supabase project in the founder account. Confirm the current free-project quota or paid plan price before creating it. Apply the Vanta migrations there, including trusted `app_metadata.role` and the coach-publish guard. Put that project's URL, anon key, and service role only in Vercel Preview for project `athleteledger/vanta`, scoped to the acceptance branch.

Generate a new preview HMAC. Set `ATHLETE_HOUZE_REPORTING_MODE=off` until the isolated Houze preview exists and the founder approves a preview-only sender. Keep billing off and live camera off.

`GET /api/launch/status` is the public check. It returns the host, a boolean for the anon key, demo mode, billing status, and the configured origin. It does not return key material.

Exact variable names and the matching Houze requirements are in Athlete Houze `docs/release/p3-preview-isolation-and-founder-action.md`.
