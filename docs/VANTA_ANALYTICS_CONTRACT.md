# Vanta Analytics Contract

> **Purpose:** Persist only approved, non-PII commercial funnel events.  
> **Ingest:** `POST /api/events` via client queue (`NEXT_PUBLIC_ANALYTICS_ENDPOINT=/api/events`).  
> **Schema:** `supabase/migrations/20260407130000_analytics_events.sql` (+ trust comment in `20260730182034_trust_privacy_youth_safeguards.sql`).  
> **Code:** `src/lib/analytics.ts` · `src/lib/server/analytics-sanitize.ts` · `src/app/api/events/route.ts`

---

## 1. Privacy rules (hard)

Persisted props must **never** include:

- Emails, phones, names, guardian fields
- Auth tokens / cookies
- Raw video, signed storage, or playback URLs
- Free-text that embeds PII or `https://` links (redacted to `[redacted]`)

Server sanitization (`sanitizeAnalyticsEvents`) drops blocked keys and redacts matching string values before insert. Client must still avoid sending PII.

Allowed identifiers: opaque UUIDs (`repId`, `athleteId`, `sessionId`), movement IDs, scores, booleans, enums, `env`, `eventId`.

---

## 2. Environment separation

Every queued event includes `props.env`:

| Value | When |
|-------|------|
| `demo` | `NEXT_PUBLIC_DEMO_MODE=true` |
| `staging` | Preview / local / `NEXT_PUBLIC_ANALYTICS_ENV=staging` |
| `production` | `VERCEL_ENV=production` or `NEXT_PUBLIC_ANALYTICS_ENV=production` |

Operational separation also relies on **separate Supabase projects** per demo / staging / production. Never point production `NEXT_PUBLIC_ANALYTICS_ENDPOINT` at a shared demo database.

Query examples:

```sql
-- Production funnel only
SELECT name, count(*) FROM analytics_events
WHERE props->>'env' = 'production'
GROUP BY 1 ORDER BY 2 DESC;

-- Exclude demo noise
SELECT * FROM analytics_events
WHERE coalesce(props->>'env', 'staging') <> 'demo'
ORDER BY ts DESC LIMIT 100;
```

---

## 3. Required commercial funnel

Canonical list (`REQUIRED_FUNNEL_EVENTS` in `src/lib/analytics.ts`):

| Event | When | Key props (non-PII) |
|-------|------|---------------------|
| `landing_viewed` | Marketing home mount | `path` |
| `beta_cta_clicked` | Beta CTA click / lead submit | `source`, `href` |
| `coach_signup` | Coach signup form submit | `role: "coach"` |
| `athlete_invited` | Coach invite API success | `source` |
| `athlete_invite_accepted` | Invite accept submit | `hasCoachParam` |
| `session_started` | New capture session created | `movementId` |
| `rep_upload_started` | Upload pipeline begins | `movementId`, `sessionId`, `source` |
| `rep_uploaded` | Upload + analyze handoff success | `movementId`, `sessionId`, `source`, `cameraAngle` |
| `analysis_completed` | Client handoff / grade complete | `repId`, `movementId`, `score`, `confidenceLevel`, `requiresReview`, `provider` |
| `manual_review_required` | Low confidence / insufficient pose | `movementId`, `reason` |
| `coach_review_completed` | Coach approve / override | `repId`, `athleteId`, `decision`, `hadScoreCorrection` |
| `trial_assigned` | Trial assignment (game mode) | `movementId`, `source` |
| `trial_completed` | Trial finished | `movementId`, `finalScore`, `passed`, `targetScore`, `sessionCount` |
| `checkout_started` | Checkout button click | `planKey`, `planName`, `source` |
| `checkout_completed` | `/checkout/success` beacon, rendered only after the server retrieves the Stripe session and it is a complete, paid subscription checkout for a known plan. Stored by `/api/events` as `checkout_completed_client_reported` (unverified); see §5 Revenue authority | `planKey`, `stripeSessionId` |

Legacy aliases still accepted for continuity: `clip_upload` (≈ `rep_uploaded`), `routed_to_manual_review` (≈ `manual_review_required`), `signup`, `coach_beta_request`.

### Private-video playback diagnostics

Non-PII diagnostics for secure rep replay (`SecureRepVideoPlayer` / `logPlaybackDiagnostic`). **Never** include signed URLs, capture IDs, emails, or storage paths.

| Event | When | Key props (non-PII) |
|-------|------|---------------------|
| `playback_request_succeeded` | Signed URL minted after authorization | — |
| `playback_request_denied` | Auth rejected (`forbidden`, `unauthenticated`) | `reason` |
| `playback_asset_missing` | No stored clip / not found | optional `reason` |
| `playback_url_refreshed` | One-time refresh after expiry | `refreshed: true` |
| `playback_failed` | Storage, rate limit, unsupported, or post-refresh failure | `reason` |

Server sanitization drops `signedUrl` / `playbackUrl` / `videoUrl` keys and redacts URL-shaped strings if they ever reach ingest.

**Trial note:** `trial_assigned` / `trial_completed` are catalogue-defined; wire call sites when game-mode trial assignment ships. Aggregates already count them when present.

---

## 4. Browser queue contract

| Behavior | Detail |
|----------|--------|
| Storage | `localStorage` key `vanta.analytics.queue.v1` (max 200) |
| Session | `sessionStorage` `vanta.analytics.sid` |
| Flush | Debounced **3s** after `track()`; `keepalive` POST |
| No endpoint | Queue retained locally; debug log in development |
| Network / non-OK | Queue retained → retry on next `track` / `flush` |
| Success | Queue cleared; `eventId`s recorded in `vanta.analytics.flushed.v1` |
| Duplicate protection | Each event has `eventId` (UUID); flushed IDs skipped on retry; top-level + `props.eventId` sent to API |

```ts
import { track, flush, REQUIRED_FUNNEL_EVENTS } from "@/lib/analytics";
track("session_started", { movementId: "sprint-mechanics" });
await flush();
```

---

## 5. `/api/events` contract

- Method: `POST`
- Body: `{ events: [{ name, props, ts, sessionId?, eventId? }] }` (1–50)
- Auth: none (anonymous by design)
- Rate limit: 120 req / 60s / IP
- Requires service-role env or **503**
- Invalid JSON → **400**; schema fail → **422**; insert fail → **500**
- Response: `{ ok: true, ingested: N }`

Migration verification:

```sql
SELECT to_regclass('public.analytics_events') IS NOT NULL AS exists;
SELECT indexname FROM pg_indexes WHERE tablename = 'analytics_events';
```

RLS enabled; no end-user policies — only service role writes.

### Revenue authority

Anything posted to `/api/events` is browser-reported, so it is never proof of payment.

- Names in `SERVER_AUTHORITATIVE_EVENT_NAMES` (`src/lib/analytics-trust.ts`), currently `checkout_completed`, are stored as `<name>_client_reported` with `verified: false` and `reportedName`. The success-page beacon keeps working as a funnel signal.
- Dashboards show those rows, and any historical `checkout_completed` rows, as **Checkout success views (unverified)**.
- **Paid subscriptions (Stripe-verified)** come only from `billing_customers` rows with `provider = 'stripe'`, `subscription_status = 'active'`, and an `external_customer_id`. Only the signature-verified Stripe webhook (`/api/webhooks/stripe`) writes them, using the service role.
- Do not compute revenue, paid conversions or MRR from `analytics_events`.

---

## 6. Smoke verification

```bash
npm run smoke:analytics
# core unit coverage:
npx vitest run src/tests/api-events.test.ts src/tests/analytics-ingest-rate-limit.test.ts src/tests/trust-hardening.test.ts
```

Live persistence (dev server + service role):

```bash
# with NEXT_PUBLIC_ANALYTICS_ENDPOINT=/api/events and SUPABASE_SERVICE_ROLE_KEY set
npm run smoke:analytics -- --live http://localhost:3000
```

Pass criteria:

1. Unit ingest happy path + sanitize + rate limit green  
2. Live POST returns `ingested ≥ 1`  
3. Row visible in `analytics_events` with `props.env` and `props.eventId`  
4. Retry after simulated failure does not explode duplicates for the same `eventId` (client flushed-id set)

---

## 7. Ownership

| Concern | Owner |
|---------|-------|
| Event catalogue / funnel definitions | Product + engineering |
| PII scrub regressions | Trust / security |
| Dashboard aggregates | Internal KPI (`/internal/dashboard`) |
| Env separation | Deploy owner per environment |
