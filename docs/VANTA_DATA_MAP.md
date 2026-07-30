# Vanta Data Map

Inventory of personal / athlete data processed by the product.
**Operator documentation — not a legal data-processing agreement.**

## Systems

| System | Data | Access |
|--------|------|--------|
| Supabase Auth | Email, password hash, `app_metadata.role` | Auth service; app JWT |
| `profiles` | Name, email, role, onboarding | RLS + service role (admin paths) |
| `athlete_profiles` | Display name, optional DOB, `settings` (age_band, guardian_email, sharing flags, consent timestamps) | Owner + assigned coaches (RLS) |
| `coach_profiles` / teams / roster | Program structure, seats | Coach RLS |
| `sessions` / `rep_captures` | Session metadata, private storage paths, upload metadata | Owner athlete + roster coaches |
| Storage `rep-videos`, `rep-thumbnails`, `music-tracks` | Media bytes | Private buckets; signed URL read |
| `rep_analyses` / scores / comments | Performance metrics, coach notes | RLS |
| `analytics_events` | Event name + scrubbed props | Service-role ingest |
| `privacy_requests` | Deletion / export / video-deletion queue | Requester read/insert; operators via service role |
| `beta_leads` | Coach lead PII (email, program) | Marketing insert |
| Stripe | Customer / subscription ids, billing email | Webhook + dashboard |

## Flows

1. **Signup** — age band (athletes), guardian attestation (13–17), terms + video/data acknowledgement; under-13 blocked.
2. **Invite** — coach emails athlete; private seat; sharing stays off.
3. **Upload** — validated MIME/size; private path `{athleteId}/…`; signed playback.
4. **Analyze** — pose/metrics → scores; low-confidence / coach-reviewed labels.
5. **Delete video** — athlete clears storage objects for owned captures; audit row in `privacy_requests`.
6. **Session video clear** — athlete clears videos for owned session captures.
7. **Account deletion / export** — queued in `privacy_requests` for operator fulfillment (not auto-wipe).

## Retention targets (operator — pending attorney confirmation)

| Category | Target | Notes |
|----------|--------|-------|
| Active account media | Retain while account active | Private storage |
| Deleted video objects | Remove promptly on athlete delete action | Metadata may remain until account deletion fulfilled |
| `privacy_requests` | Retain ≥ 24 months after completion | Audit |
| `analytics_events` | 90-day rolling target | Scrubbed props only; confirm with counsel |
| Auth / billing records | Per provider + legal minimum | Stripe / Supabase |
| Inactive beta accounts | Review after 12 months inactivity | Operator policy |

Exact legal retention, deletion SLAs, and cross-border transfer terms are **attorney-dependent**.

## What we intentionally do not store in analytics

- Emails, phones, guardian names
- Raw or signed video/thumbnail URLs
- Free-text that looks like PII/URLs (redacted server-side)
