# Provider compatibility

Reviewed from the Clerk identity architecture canvas and from `prototypes/clerk-identity` at `6e55f0190ab238a2c49ad8a1c23be3af7533bae0`. The integration branch replays those three prototype files onto the security baseline. It does not merge PR #17.

## What each system is today

| Application | Sign-in | Record identity | Authorization that must stay local |
| --- | --- | --- | --- |
| Athlete Houze | Clerk | UUID primary key plus a separate `clerk_subject` | App roles and guardian consent in the Houze database |
| Secrets of Athleticism | Not verified in the audited trees | Houze pairing code | Learning-completion handoff only |
| Vanta | Supabase Auth | `auth.users.id` equals `profiles.id` | `app_metadata.role` of athlete, coach, or admin, plus team membership |
| GameSpeed | Supabase Auth OTP | Profile id equals the Auth user UUID | No shared coach or admin role in the Auth client |
| NIL Roster | Supabase Auth | `user_id = auth.uid()` | Account owner, not a shared organization role |
| NIL Base | Clerk | UUID primary key plus `clerkUserId` | Organization role on memberships |

## Rules the isolated proof established

The proof used a throwaway PostgreSQL 18 cluster on `127.0.0.1:55432`, RS256 tokens, issuer `https://proof.clerk.accounts.dev`, and audience `isolated-vanta-preview`. It was not the Vanta production project and not a Clerk dashboard.

Re-run on 2 Nov 2026 after the nonproduction guard: 17 passed, 0 failed.

| Check | Result |
| --- | --- |
| Clerk subject is not `auth.uid()` | Pass |
| Bad signature and wrong audience | HTTP 401 |
| Unlinked subject | No rows |
| Pairing-code link | Existing athlete UUID kept |
| Athlete, coach North, and coach South storage | Isolated |
| Forged `public_metadata.role = admin` | Stays athlete |
| Self-written role grant | Denied |
| Administrator video access | None |
| Revoked coach consent | Video hidden |
| Houze delivery, replay, identity mismatch, revoked consent, expired grant | Accepted once, then rejected |

Clerk may own the subject, the session, MFA, and the Postgres role claim `authenticated`. That claim only means the connection is an end user. Athlete, coach, guardian, and admin remain application data.

The compatible link is a server-owned row from `clerk_sub` to the existing UUID, created from a pairing code or an explicit confirmation. Email is not the link key. A Clerk user id cannot replace `auth.uid()` because it is not a UUID. The current `vercel.app` and `athletehouze.com` hosts do not share a browser session without a separate satellite-domain setup.

## What is not compatible yet

- Vanta policies still call `auth.uid()` and read Supabase `app_metadata` until a preview dual-read is proven.
- `finalize_enrollment_invitation_acceptance` matches the Auth user's email to an invitation. That stays inside Supabase Auth. It must not become the Clerk mapping.
- Production cutover is NO-GO. No production identity was migrated. PR #17 stays unmerged until Issue #18 is reconciled by an operator.
