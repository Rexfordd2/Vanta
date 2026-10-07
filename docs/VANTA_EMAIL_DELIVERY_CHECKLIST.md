# Vanta Email Delivery Checklist

> **Audit date:** 2026-07-30  
> **Provider model:** Supabase Auth email (optional custom SMTP in Supabase Dashboard).  
> **No in-repo Resend/SendGrid client** — delivery is entirely Auth/SMTP ops.

Use this checklist before relying on invite or password-reset email in closed beta.

---

## Production sender

| Check | Owner | Status | Notes |
|-------|-------|--------|-------|
| Custom SMTP enabled in Supabase Auth (or confirmed hosted sender) | Ops | ☐ | Dashboard → Authentication → Emails / SMTP |
| From address is brand-appropriate (e.g. `noreply@…`) | Ops | ☐ | Avoid raw `mail.app.supabase.io` for customer-facing beta if possible |
| SPF / DKIM / DMARC pass for sending domain | Ops | ☐ | DNS for the SMTP domain |
| Reply-to / bounce handling documented | Ops | ☐ | Auth transactional mail may use no-reply; **participant support** must Reply-To a monitored org mailbox — see `VANTA_SUPPORT_OPERATIONS.md` |

---

## Production domain in links

| Check | Owner | Status | Notes |
|-------|-------|--------|-------|
| `NEXT_PUBLIC_APP_URL` on deploy = canonical beta/prod host | Eng/Ops | ☐ | Used for invite + reset `redirectTo` |
| Supabase Auth redirect allow-list includes `{APP_URL}/auth/callback` | Ops | ☐ | Also invite complete paths as configured |
| Generated invite/recovery links redirect to production host (not localhost, not stale preview) | Eng | ☑ code | Playwright Admin `generateLink` host checks in `e2e/role-workflow.spec.ts` |
| Canonical host middleware does not break email landings | Eng | ☑ code | `src/lib/server/canonical-app-origin.ts` |

---

## Invite delivery

| Check | Owner | Status | Notes |
|-------|-------|--------|-------|
| Coach can send invite from UI / `POST /api/invite` | Eng | ☑ | Role-gated to coach |
| Email arrives in athlete inbox | Ops | ☐ | **Unproven in automation** — requires live mailbox |
| Link opens session via `/auth/callback` or hash → `/invite/complete` | Eng | ☑ code | Historically flaky hash path — retest after SMTP |
| Athlete sets password and joins coach team | Eng | ☑ code | `acceptInviteAction` |
| Duplicate invite returns safe `409` (no second mail storm) | Eng | ☑ | Playwright `invite_duplicate` |
| Resend path documented (re-invite after expiry; blocked if already invited) | Eng/Ops | ☑ code | No separate resend API — coach re-sends or ops generates link |
| Rate limit: Auth email send limits observed (local config `email_sent` / hour) | Ops | ☐ | Confirm project Auth rate limits |

---

## Password-reset delivery

| Check | Owner | Status | Notes |
|-------|-------|--------|-------|
| `/forgot-password` always lands on `/login?message=check-email` | Eng | ☑ | No account-existence leak |
| Reset email arrives | Ops | ☐ | **Unproven in automation** |
| Link → `/auth/callback?…&next=/login/reset-password` → set password | Eng | ☑ code | |
| Admin `generateLink` recovery redirect uses `NEXT_PUBLIC_APP_URL` host | Eng | ☑ e2e | `password_reset_link_origin` |

---

## Safety

| Check | Owner | Status | Notes |
|-------|-------|--------|-------|
| No `service_role` / JWT secrets in email bodies or action links | Eng | ☑ e2e scan | |
| No internal-only URLs (`/internal`, readiness secrets) in Auth emails | Eng/Ops | ☐ | Spot-check one invite + one reset email |
| Templates do not include storage signed URLs | Eng/Ops | ☐ | Auth templates only |

---

## Resend & rate-limit behavior

| Behavior | Expected | Status |
|----------|----------|--------|
| Signup email throttle | Maps to `/signup?error=email-rate-limit` | ☑ code + unit |
| Password reset request | Always generic check-email | ☑ |
| Duplicate invite | HTTP 409, no silent success | ☑ |
| Expired invite session | `/invite?error=session-expired` + ask coach to resend | ☑ |
| Auth project rate limits | Confirm in Supabase Dashboard | ☐ ops |

---

## How to prove delivery (manual, 15 min)

1. Confirm SMTP + `NEXT_PUBLIC_APP_URL` on the target deploy.
2. As coach, invite a **fresh** inbox you control.
3. Open the message: verify From, subject, link host, no secrets.
4. Complete `/invite` accept; confirm athlete appears on roster.
5. Request password reset for that athlete; open email; reset; login.
6. Paste **only** pass/fail + timestamps into `docs/STAGING_SMOKE_RESULTS.md` (never paste magic links).

---

## Unresolved provider work

1. Confirm production/custom SMTP sender and DNS auth (SPF/DKIM).
2. Capture one invite + one reset delivery screenshot/log in staging results.
3. Decide whether default Supabase sender is acceptable for closed beta.
4. Optionally add Auth email templates under `supabase/templates/` once SMTP is locked.
