# Vanta Support Operations

Operational runbook for the approved participant-support channel. Complements
`docs/VANTA_INCIDENT_RESPONSE.md`, `docs/VANTA_EMAIL_DELIVERY_CHECKLIST.md`,
`docs/BETA_ROLLBACK_PLAN.md`, and Settings privacy/export flows.

> **Status (2026-08-04):** Controlled two-way proof `SUP-CHANNEL-PROOF-001` PASS.
> Channel classification: `VERIFIED_ACCOUNT_EMAIL_CHANNEL`. Support address is
> still not published on `/support` until owner approval. Cohort 1 onboarding
> remains paused. HQ-QUEUED-001 confirmation is the next authorized action only
> when explicitly requested — do not auto-send.

---

## 1. Approved channel

| Field | Value |
|-------|-------|
| Classification | `VERIFIED_ACCOUNT_EMAIL_CHANNEL` only after delivery proof; otherwise `NONE` |
| Path priority | A — org alias + Cloudflare routing + Resend outbound (required) → B — helpdesk on verified mailbox → C — authenticated in-app (product change; requires explicit authorization) |
| Organization alias | Single organization-domain support alias (private operator sheet only) |
| Outbound | Resend — **From** = organization support alias; **Reply-To** = same alias |
| Inbound | Controlled recipient replies to alias → Cloudflare Email Routing → monitored destination inbox |
| Destination inbox | Operator-controlled; never published in product UI, docs evidence, or marketing |
| Account verification | Compare inbound From with the contact method currently associated with the participant account |
| Not approved | Social DMs, unmonitored aliases, send-only transactional sender, coach proxy approval alone, public anonymous forms, unrelated personal inboxes, scraped public addresses, presumed consent |

Operator configuration may mirror the alias as `VANTA_SUPPORT_INBOX` in private
env only. Publish prominently on `/support` only after two-way delivery proof and
program-owner approval. Do **not** put the address or destination inbox into
redacted `tmp/` evidence JSON.

Transactional Auth email (invite / password reset) uses Supabase Auth SMTP
(Resend) with a brand From on the verified sending subdomain. That path is
**send-only** for product mail and is **not** the support channel. Support mail
must remain distinguishable (subject prefix / case reference / Reply-To alias).

### Delivery-proof gate (required)

Before any genuine-participant support mail:

1. Cloudflare Email Routing enabled; public MX answers for the organization domain
2. Exactly one custom route: organization support alias → destination inbox (no catch-all unless explicitly approved)
3. Destination inbox verified; can receive forwarded internet mail
4. Primary + backup operators can sign in; MFA on; recovery owner documented
5. Controlled outbound via Resend From/Reply-To the organization alias reaches an operator-owned test inbox
6. Controlled reply returns to the alias, is routed to the destination inbox, case reference retained
7. Unrelated sender is treated as unverified
8. Record pass/fail only in redacted evidence (no addresses, no bodies, no DNS tokens)

---

## 2. Inbound routing architecture (Cloudflare Email Routing)

Operator checklist (complete in Cloudflare Dashboard; do not paste credentials or MFA into chat):

1. Open **Email → Email Routing** for the organization domain.
2. Enable Email Routing; allow Cloudflare to propose required inbound MX records.
3. Verify the monitored destination inbox (provider verification email).
4. Create **exactly one** custom address / routing rule: organization support alias → destination inbox.
5. Do **not** enable catch-all unless program owner explicitly approves.
6. Confirm routing status becomes **Active**.
7. Confirm the destination inbox receives a Cloudflare verification / test forward.
8. Preserve existing Resend SPF and DKIM records on the verified sending subdomain.
9. Review apex SPF after any Cloudflare-suggested TXT changes — avoid multiple SPF TXT records.
10. Preserve or add DMARC without unexpectedly raising enforcement (prefer `p=none` until monitoring is in place).

Do not remove or replace unrelated DNS records. Do not move the beta app alias.
Do not submit DNS changes from automation in this phase — operator applies them
directly, then confirms: **MX live — routing active — destination verified**.

---

## 3. Outbound Resend architecture

| Requirement | Rule |
|-------------|------|
| Provider | Resend (Auth SMTP remains on the verified sending subdomain for invites/resets) |
| Apex domain | Organization apex must be **Verified** in Resend for support From (separate from Auth subdomain) |
| From | Organization support alias on the apex domain |
| Reply-To | Same organization support alias (never a personal inbox; never Auth `no-reply` for support threads) |
| API key | Server-only; least privilege — prefer a support-send key scoped to the apex domain; keep Auth SMTP key unchanged |
| Key storage | Credential Manager or ignored local secret only — never Git, never `NEXT_PUBLIC_*`, never client bundle |
| Key rotation | Rotate/revoke support-send keys after compromise or operator offboarding; do not break Auth SMTP |
| Distinguishability | Support subjects include case references; Auth invite/reset templates stay separate |
| Product code | Do not change production Auth email behavior during channel proof |
| DNS | Add only Resend sending-verification records (DKIM + return-path SPF). **Never** replace Cloudflare Email Routing apex MX |

If Resend returns 403 for the org-alias From, treat as domain/key authorization failure — complete apex verification and key scope before retrying. Prefer provider/DNS fixes over deployment. Private operator card: `tmp/vanta-resend-apex-verification-operator-card.md`.

---

## 4. Channel ownership

| Role | Responsibility |
|------|----------------|
| Monitoring owner | Cohort operator / incident lead — primary destination-inbox triage |
| Backup owner | Privacy operator (or designated second operator) — coverage when primary unavailable |
| Recovery owner | Program owner — mailbox recovery codes, DNS/admin, provider account recovery |
| Engineering on-call | Escalation for defects, RLS/storage, deploy/rollback |
| Counsel | Notification and privacy-law questions for SEV-1/2 and DSAR disputes |

Organization must control the alias and destination. Access is limited to approved
operators. Personal social accounts are not acceptable as the system of record.

---

## 5. Monitoring schedule

| Item | Expectation |
|------|-------------|
| Support hours | Business days, local cohort timezone (document the timezone in the private operator sheet) |
| First-cohort target | Same business day for first human acknowledgment |
| Inbox check cadence | At least twice per business day during active cohort windows |
| After-hours P0 | Page incident lead per `VANTA_INCIDENT_RESPONSE.md` |
| Vacation / off-coverage | Backup owner named before primary goes offline |

---

## 6. Account-verification rules

A participant response may authorize a narrow account-state correction **only** when:

1. it comes from the contact method currently associated with the participant account, **or**
2. it comes from an authenticated in-app support / privacy request bound to that account, **or**
3. support completes a separately documented identity-verification process (recovery proof + operator attestation)

**Matching sender classification:** `VERIFIED_ACCOUNT_SENDER`  
**Non-matching / unrelated sender classification:** `UNVERIFIED_SENDER`

**Not sufficient:** coach confirmation alone; teammate confirmation; forwarded
mail without verification; public social reply; no response; automatic reply;
unrelated address; operator assumption; inactivity; later successful uploads.

### Unverified sender / email mismatch

- Do not reject publicly in a way that confirms or denies account existence.
- Do not disclose whether an address is registered.
- Do not approve a state correction.
- Direct the sender to authenticated support (signed-in Settings) or account recovery.
- Retain only minimal audit information (case ref, classification, timestamps, role).

---

## 7. Support categories

| Category | Notes |
|----------|-------|
| invitation not received | Check Auth delivery, spam, rate limits; prefer coach re-invite or ops-generated link |
| invitation expired | Re-invite via supported coach workflow |
| password/account recovery | Use Auth reset; never ask for passwords or MFA codes in chat |
| incorrect team or roster relationship | Roster repair under eng + operator dual control |
| upload rejected | MIME/size/angle guidance; no fabricated scores |
| upload stuck | Queued/processing triage; no silent status inventing |
| historical abandoned upload | See §12 — confirmation required for genuine participants |
| needs-review result | Explain coach-review path; no invented metrics |
| incorrect movement category | Confirm category; re-upload if needed |
| coach cannot see athlete | Membership / invite / RLS checks |
| athlete cannot see coach guidance | Review publish / visibility checks |
| playback denied | AuthZ first; never paste signed URLs into email |
| deletion/export request | Prefer Settings → `privacy_requests`; operator fulfillment |
| privacy concern | Privacy operator + counsel path |
| unauthorized access report | Incident response SEV-1/2 |
| incorrect or fabricated analysis report | Immediate pause authority; eng + incident lead |
| account offboarding | Privacy deletion queue + access revoke |

---

## 8. Severity rules

### P0

- private-data exposure
- unauthorized playback
- fabricated result
- secret exposure
- real-user data corruption

### P1

- onboarding blocked
- roster relationship incorrect
- upload permanently stuck
- coach review inaccessible
- account recovery unavailable
- approved support channel unavailable during active cohort

### P2

- copy, discoverability, timestamp, or non-blocking usability issue

---

## 9. Response targets

| Severity | First acknowledgment | Triage |
|----------|----------------------|--------|
| P0 | Immediate (incident path) | Contain → preserve evidence → eradicate |
| P1 | Same business day | Same-day triage; pause invites if stop condition met |
| P2 | Tracked follow-up | Schedule; do not block cohort solely for P2 |

First cohort: **same-business-day** target for ordinary support mail.

---

## 10. Escalation routes

| Topic | Escalate to |
|-------|-------------|
| Privacy / DSAR / deletion dispute | Privacy operator → counsel as needed |
| Security / unauthorized media access | Incident lead + eng on-call (`VANTA_INCIDENT_RESPONSE.md`) |
| Product defect / analysis truthfulness | Engineering on-call |
| Invitation pause | Cohort operator / incident lead (authority to pause all invites) |
| Beta rollback | Incident lead + eng per `BETA_ROLLBACK_PLAN.md` |
| Mailbox / DNS / provider outage | Recovery owner + eng |

---

## 11. Privacy and deletion requests

1. Prefer authenticated Settings → Privacy & data (`privacy_requests`).
2. If the participant cannot sign in, accept mail only after account-verification rules (§6).
3. Queue for operator fulfillment — not instant automatic wipe.
4. Do not fulfill deletion requests inside a marketing or onboarding thread.
5. Retain minimum audit fields only (see § minimum record below).
6. Cross-check `docs/VANTA_DATA_MAP.md` for retention.

---

## 12. Historical abandoned-upload corrections

Applies to cases such as HQ-QUEUED-001:

### Contact prerequisites

1. Channel classification is `VERIFIED_ACCOUNT_EMAIL_CHANNEL` after two-way proof.
2. Release identity still matches the approved beta SHA/deployment.
3. Capture remains video-less, analysis-less, result-less, review-less, and conclusively abandoned.
4. Controlled accounts only were used for channel proof — no genuine-participant contact during infrastructure phase.
5. Operator uses the abandoned-upload template (`VANTA_SUPPORT_TEMPLATES.md`).

### Authorization scope

1. Obtain **explicit** participant confirmation through the approved channel.
2. Authorization covers **only** queued → failed with failure category `stale_queued_without_video`, preserving the row and audit history.
3. Does **not** authorize deletion of successful media/results, score changes, membership changes, credential changes, marketing contact, or onboarding resume.
4. Execute finalization in a **separate** remediation phase via the supported stale-capture path — not ad hoc SQL in the confirmation phase.
5. If the participant declines: leave the row unchanged; keep the exception open.
6. If the participant requests deletion or raises a broader privacy concern: stop and route to §11.

---

## 13. Invitation and account recovery

- Invitations: coach UI / `POST /api/invite`; ops may use approved invite-link generation when SMTP delivery fails.
- Password recovery: `/forgot-password` — always generic check-email response (no account-existence leak).
- Support mail must never include magic links copied into chat logs, evidence JSON, or tickets beyond operator private notes.
- Signup remains invite-only for closed beta.

---

## 14. Roster repair

- Dual control: operator + eng when correcting memberships.
- Prefer supported repair scripts/procedures already reviewed for the cohort.
- Never invent roster links to “fix” visibility.
- Pause invitations if relationship integrity is uncertain.

---

## 15. Upload and playback support

- Guide MIME/size/angle and retry; do not ask participants to paste storage paths.
- Playback issues: verify authorization first; regenerate signed URLs only inside the app — **never email signed URLs or storage paths**.
- Stuck uploads: inspect status bands only in redacted ops notes; no fabricated graded results.

---

## 16. Bounce / failure procedure

1. Record case reference, failure class (bounce / soft-fail / provider reject), and timestamp only.
2. Do not retry-blast genuine participants.
3. Check Resend/Auth delivery logs privately; do not paste message bodies into evidence.
4. If organization alias bounces inbound routing, treat as P1 channel outage — pause genuine-participant support mail.
5. Escalate DNS/routing to recovery owner; do not auto-edit MX/SPF/DKIM/DMARC.

---

## 17. Security incidents

Follow `docs/VANTA_INCIDENT_RESPONSE.md`. Support channel is for intake and
acknowledgment; containment and rotation stay on the incident path. Do not
attach private athlete media to routine support replies.

---

## 18. Support-channel offboarding

1. Revoke destination-inbox / Cloudflare routing / Resend / provider access the same day.
2. Rotate shared recovery codes; transfer recovery owner if needed.
3. Remove operator from escalation roster and private env sheets.
4. Confirm backup owner can still monitor the destination inbox.
5. If no backup remains, **pause invitations** and pause genuine-participant support outbound until coverage is restored.
6. Do not leave catch-all routes enabled after offboarding.

---

## 19. Controlled delivery-test procedure

Case reference: `SUP-CHANNEL-PROOF-001` (operators only).

1. Confirm public MX for Cloudflare Email Routing via at least two resolvers.
2. Send exactly one outbound support message via Resend From/Reply-To the organization alias to a controlled recipient. Include the case reference and a brief non-sensitive test statement only.
3. Verify outbound accepted and delivered; From and Reply-To show the organization alias; no personal sender identity.
4. Reply from the controlled recipient; confirm Cloudflare routes to the destination inbox; case reference retained; no loop/bounce/duplicate; no catch-all leakage.
5. Optionally send from a second unrelated controlled address and classify `UNVERIFIED_SENDER`.
6. Record YES/NO / PASS/FAIL only in redacted evidence.

---

## 20. Evidence-redaction rules

Support evidence and `tmp/` artifacts may retain only:

- case reference
- category
- created / resolution timestamps
- channel classification
- account-verification status (PASS/FAIL/PENDING — not the address)
- status / severity
- responsible operator **role**
- redacted action summary
- participant decision when relevant (YES/NO/DECLINED/PRIVACY)
- audit/reference link when required (internal path class only)

**Never retain in evidence:** passwords, MFA codes, reset links, cookies, JWTs,
signed URLs, storage paths, private video, raw landmarks, full message bodies,
participant names, emails, account IDs, team names, DNS ownership tokens,
destination inbox identifiers, or unrelated participant details.

---

## Minimum support record

| Field | Required |
|-------|----------|
| case reference | yes |
| category | yes |
| created timestamp | yes |
| channel classification | yes |
| account-verification status | yes |
| status | yes |
| severity | yes |
| responsible operator role | yes |
| redacted action summary | yes |
| participant decision | when relevant |
| resolution timestamp | when closed |
| audit/reference link | when required |

---

## Setup gate (before first outbound genuine-participant mail)

- [x] Cloudflare Email Routing enabled; MX live; routing active
- [x] Destination inbox verified (operator-attested)
- [x] Exactly one custom route; catch-all off unless approved
- [x] Organization apex Resend sending DNS present (DKIM + `send.` SPF)
- [x] Resend support-send key authorized for org-alias From; Reply-To identical
- [x] MFA enabled where supported (operator-attested)
- [x] Primary + backup operators can sign in (operator-attested)
- [x] Recovery path documented privately
- [x] Controlled two-way delivery test PASS (`SUP-CHANNEL-PROOF-001`)
- [ ] Spam folder checked for test reply
- [x] Product `/support` does **not** publish the address until proof + owner approval
- [x] This runbook + templates reviewed for target architecture
