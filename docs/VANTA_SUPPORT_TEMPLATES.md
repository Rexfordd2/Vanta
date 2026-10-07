# Vanta Support Message Templates

Operator-facing templates for the approved support channel
(`docs/VANTA_SUPPORT_OPERATIONS.md`). Adapt greeting and channel signature only.
Do not add medical, force/power, recruiting, scholarship, or guaranteed-performance claims.

**Rules for every template**

- Do not request passwords, MFA codes, recovery codes, or raw session tokens.
- Do not include capture IDs, storage paths, signed URLs, or internal database jargon.
- Do not attach private athlete media unless a separate, documented secure path requires it.
- Do not imply deletion when the action is a status correction.
- Do not bundle marketing or new onboarding asks into support threads.
- Prefer the participant’s account contact method; verify before authorizing state changes.
- Do not disclose whether an account exists to unverified senders.

Replace `{{CASE_REF}}` with a non-sensitive case reference (for example `SUP-2026-0001`
or `HQ-QUEUED-001`). Replace `{{PRODUCT}}` with `Vanta` when needed.

**From / Reply-To (required):** send support threads via Resend with **From** and
**Reply-To** set to the same organization-domain support alias. The organization
apex domain must be Verified in Resend and the server-side sending key must be
authorized for that domain (least privilege). Never use a personal operator
address. Never use the Auth SMTP transactional `no-reply` sender for interactive
support. Inbound replies must route through Cloudflare Email Routing to the
monitored destination inbox.

**Controlled delivery-test subject (operators only):**
`Vanta support channel proof — SUP-CHANNEL-PROOF-001`  
Body may be minimal; include the case reference; no credentials, IDs, signed URLs,
storage paths, or private media.

**Unverified-sender reply (no account-existence disclosure):**

```
Hello,

We could not verify this message against an authenticated {{PRODUCT}} account contact method for case {{CASE_REF}}.

Please sign in and use in-product Settings support / privacy paths, or complete account recovery from the sign-in page, then contact us again from the address on the account.

We will not confirm whether any email address is registered.

Thank you,
{{PRODUCT}} Support
```

---

## Invitation recovery

Subject: `{{PRODUCT}} invitation help — {{CASE_REF}}`

```
Hello,

We received your note that a {{PRODUCT}} invitation did not arrive or could not be completed (case {{CASE_REF}}).

Please confirm the email address on the invitation (the one your coach used) by replying from that same address. We will not ask for your password.

Next steps we may take after verification:
- ask your coach to resend the invitation, or
- issue a fresh invite through the supported coach workflow

If the message is in spam/junk, please check there first and reply to let us know what you find.

Thank you,
{{PRODUCT}} Support
```

---

## Account recovery

Subject: `{{PRODUCT}} account recovery — {{CASE_REF}}`

```
Hello,

For case {{CASE_REF}}, the supported way to regain access is the in-product password reset:

1. Open the {{PRODUCT}} sign-in page
2. Choose forgot password
3. Follow the email instructions using the address on your account

We will never ask you to send a password, MFA code, or reset link back to us in email.

If you cannot access that email inbox, reply to this message and we will start a separate identity-verification process.

Thank you,
{{PRODUCT}} Support
```

---

## Abandoned-upload confirmation

Subject: `{{PRODUCT}} account review — unfinished upload — {{CASE_REF}}`

```
Hello,

During a routine {{PRODUCT}} account review, we found one older video upload attempt that never finished. No video, analysis, score, or coach review was saved for that attempt, but it is still marked as pending.

May we update only that abandoned attempt from ‘Queued’ to ‘Failed’ so it no longer appears as unfinished?

This will not delete or change your successful uploads, videos, results, account, or coach access.

Please reply with one of the following:

YES — close the abandoned upload

NO — leave it unchanged

You do not need to upload anything or share account credentials.

Case reference: {{CASE_REF}}

Thank you,
{{PRODUCT}} Support
```

---

## Upload retry

Subject: `{{PRODUCT}} upload help — {{CASE_REF}}`

```
Hello,

Thanks for contacting us about an upload issue (case {{CASE_REF}}).

Please try again with:
- a supported file type (MP4, MOV, or WebM)
- a stable side-angle view of a single athlete when possible
- a shorter clip if the previous file was very large

You do not need to send the video file to this mailbox. Upload inside the {{PRODUCT}} app after signing in.

Reply YES if you want us to keep this case open while you retry, or tell us what error text you see (copy the on-screen message only — no passwords or links).

Thank you,
{{PRODUCT}} Support
```

---

## Needs-review explanation

Subject: `{{PRODUCT}} result under coach review — {{CASE_REF}}`

```
Hello,

Your recent submission may show as needing coach review (case {{CASE_REF}}). That means the automated pass was not confident enough to publish a score on its own.

This is expected for some clips. A related coach can review the attempt in {{PRODUCT}}. We will not invent a score by email.

Reply if you cannot see the submission in your activity history, or if your coach cannot open it.

Thank you,
{{PRODUCT}} Support
```

---

## Movement-category confirmation

Subject: `{{PRODUCT}} movement category — {{CASE_REF}}`

```
Hello,

For case {{CASE_REF}}, please confirm which movement you intended to submit (for example first-step acceleration, sprint mechanics, jump takeoff, or landing mechanics).

If the wrong category was selected, the safest fix is usually a new upload with the correct category selected in the app. We will not change successful past results unless you ask for a separate, verified correction.

Thank you,
{{PRODUCT}} Support
```

---

## Playback troubleshooting

Subject: `{{PRODUCT}} playback help — {{CASE_REF}}`

```
Hello,

We are looking into a playback issue (case {{CASE_REF}}).

Please try:
1. Sign in again
2. Open the result from your {{PRODUCT}} activity history
3. Confirm you are using a current desktop or mobile browser (not an embedded in-app browser if playback fails there)

Do not forward video links from email or chat into this thread. Playback links are short-lived and must stay inside the signed-in app.

Reply with the on-screen error text only if the problem continues.

Thank you,
{{PRODUCT}} Support
```

---

## Privacy / deletion acknowledgment

Subject: `{{PRODUCT}} privacy request received — {{CASE_REF}}`

```
Hello,

We received your privacy or data request (case {{CASE_REF}}).

If you can sign in, the preferred path is Settings → Privacy & data so the request is tied to your account. If you already submitted there, this email confirms operator review is queued.

Requests are not instant automatic wipes. Access may continue until an operator completes the request.

We will not ask for your password. If this request was not made by you, reply immediately so we can treat it as a security concern.

Thank you,
{{PRODUCT}} Support
```

---

## Unauthorized-access acknowledgment

Subject: `{{PRODUCT}} security report — {{CASE_REF}}`

```
Hello,

We received your report about possible unauthorized access (case {{CASE_REF}}). We are treating this as a priority security matter.

Please:
- change your password using the in-product reset flow if you can
- avoid sharing passwords, codes, or magic links in email
- tell us the approximate time you noticed the issue and what you saw (no video attachments unless we request a secure path)

Our incident process will contain and investigate. We will follow up with next steps.

Thank you,
{{PRODUCT}} Support
```
