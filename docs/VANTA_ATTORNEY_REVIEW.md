# Vanta Attorney Review List

Items that need qualified counsel before treating product copy or controls as
legal compliance. **Engineering must not invent legal conclusions.**

## Priority review

1. **COPPA / under-13** — Self-service is blocked; confirm whether any under-13 processing is permitted via school/coach pathways, and what “verifiable parental consent” would require if pursued.
2. **Minors 13–17** — Guardian email + checkbox attestation is a product control only. Confirm whether it is adequate for target jurisdictions or if a verified consent flow is required.
3. **Biometric / likeness / student-athlete media** — Training video + pose landmark processing: classify under applicable biometric, student privacy (e.g. FERPA if schools), and state privacy laws.
4. **Privacy Policy & Terms** — Marketing pages are operational summaries. Confirm enforceable versions, governing law, arbitration, limitation of liability, and beta disclaimers.
5. **Beta consent** — `/beta-consent` acknowledgements vs. signed BAA/DPA/coach program agreements.
6. **Retention & deletion SLAs** — Confirm targets in `VANTA_DATA_MAP.md` (analytics 90 days, request audit retention, inactive account review).
7. **DSAR fulfillment** — Operator-handled export/deletion queue: timelines, identity verification, and what must be deleted vs. retained for fraud/billing.
8. **International transfers** — Supabase/Stripe/hosting regions; SCCs or equivalent if serving EU/UK/etc.
9. **Subprocessors list** — Publish and keep current (hosting, auth, payments, email, analytics storage).
10. **Product claims** — Confirm medical/device, recruiting, accuracy, and “not a coach replacement” language for advertising law in target markets.
11. **Coach as data controller / processor** — Role of school/club vs Vanta when coach uploads athlete media.
12. **Incident notification** — Statutory breach clocks and content for youth data (align with `VANTA_INCIDENT_RESPONSE.md`).
13. **Public support contact** — Confirm email/phone and response commitments before marketing them.
14. **Cookie / tracking disclosures** — First-party analytics queue + session cookies; confirm notice/consent needs.
15. **Webhook & billing tax language** — Stripe subscription terms for founding coach plan.

## Already implemented (for counsel awareness)

- Private-by-default media + signed URLs
- No service-role in client bundles
- Analytics scrubbing
- Under-13 self-service block
- Age-band + guardian fields for minors
- Privacy request queue (deletion/export)
- Athlete-owned video deletion
- Claim-guard copy constants + legal page cross-links
- Security headers, rate limits, origin checks on key routes

## Do not claim without counsel sign-off

- “COPPA compliant”
- “GDPR compliant” / “CCPA compliant” as blanket statements
- Specific deletion turnaround guarantees
- Medical device / clinical accuracy claims
- Recruiting outcome claims
