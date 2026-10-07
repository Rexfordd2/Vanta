# Vanta Trust Center

Operational summary of how Vanta protects youth-athlete video and performance data.
**Not legal advice.** Binding privacy/COPPA/terms conclusions require attorney review
(`docs/VANTA_ATTORNEY_REVIEW.md`).

## Defaults (conservative)

| Control | Default |
|---------|---------|
| Athlete videos | Private storage buckets (`public=false`) |
| Public bucket access | Not used for athlete media |
| Playback | Short-lived signed URLs (videos/thumbs ~15 min; music ~60s) |
| Service-role key | Server-only (`SUPABASE_SERVICE_ROLE_KEY`); never `NEXT_PUBLIC_` |
| Profile sharing | Off (`profile_sharing_enabled=false`) |
| Video sharing | Off (`video_sharing_enabled=false`) |
| Coach invite | Roster seat only — no public athlete exposure |
| Under-13 self-service | Blocked until approved compliant flow exists |
| Analytics props | Scrubbed for emails, phones, and URLs |

## Product claim language

- No diagnosis, medical recommendation, injury-prevention guarantee, or recruiting guarantee
- No unsupported accuracy percentages
- Does not replace a qualified coach
- Low-confidence language visible; Automated vs Coach-reviewed labeled

## Legal / help surfaces

| Path | Purpose |
|------|---------|
| `/privacy` | Privacy information |
| `/terms` | Terms |
| `/beta-consent` | Beta acknowledgements |
| `/video-data-use` | Video & performance-data explanation |
| `/support` | Contact / deletion / export path |
| `docs/VANTA_SUPPORT_OPERATIONS.md` | Approved support channel, verification, escalation |
| Settings → Privacy & data | In-app deletion & export **requests** |

## Security controls (app)

- Zod validation on critical API payloads
- Rate limits: auth, invite, analyze, events, checkout, upload-initiation, privacy requests
- Origin checks on mutating cookie-auth API routes
- Safe relative redirect allowlist
- Arena party display uses opt-in adult labels only (`arena_display_label`); minors stay `Athlete`
- Upload MIME + size + duration gates
- No stack traces in public API responses (production)
- Stripe webhook signature verification + idempotent writes
- Security headers via `next.config.ts` (CSP baseline, frame deny, nosniff, referrer)

## Related docs

- Data map & retention targets: `docs/VANTA_DATA_MAP.md`
- Incident response: `docs/VANTA_INCIDENT_RESPONSE.md`
- Attorney review checklist: `docs/VANTA_ATTORNEY_REVIEW.md`
- Storage ops: `docs/supabase-storage-ops.md`
- RLS matrix: `docs/VANTA_RLS_MATRIX.md`

## Verification scripts

```bash
npm run audit:deps
npm run audit:secrets
npm run audit:bundle-secrets
npm run audit:security-headers
npm run test:unit -- src/tests/trust-hardening.test.ts src/tests/upload-abuse.test.ts src/tests/route-authorization.test.ts
npm run test:unit -- src/tests/analytics-ingest-rate-limit.test.ts
# RLS / storage (requires env): see docs/RLS_AND_DATA_ACCESS_SMOKE.md, scripts/verify-storage.mjs
```
