# Blockers

No production deployment, metadata write, membership revoke, or merge was done.

| Blocker | State |
| --- | --- |
| PR #17 | Open. Head remains `b7606390087d4034f059f0178c5ba204b55a12e1` on `security/trusted-role-metadata-proof-sprint-20261008`. Not merged. |
| Issue #18 | Open. Eleven legacy accounts stay unresolved. Editable metadata was not treated as a role. |
| Lock migration | Present on this branch. Not applied to production. Production still lets `current_user_role()` read `profiles.role`, has no role or membership protection triggers, and still has the coach self-insert policy. |
| Live inventory | Read-only counts were taken on 2 Nov 2026 while the project was `ACTIVE_HEALTHY`. Nothing was deleted or migrated. The rows are not disposable. |
| Diagnostic route fix | On `security/internal-diagnostic-fail-closed-20261102`. Not pushed onto the PR #17 branch. |
| Clerk Development role claim | Present on `outgoing-mite-62.clerk.accounts.dev`. Fresh session tokens include `role: authenticated`. |
| Local acceptance | Authenticated data, storage, revocation, and expiry checks passed on disposable local Supabase. Hosted preview was not created. |
| Clerk production cutover | NO-GO. Production data stays in place. A hosted preview, satellite-domain decision, and per-account confirmation are still required. |
| Production credentials in local files | Gitignored preview and production env files still name project `puwjpnmlfwaxtrjtxxsj`. The nonproduction guard rejects them. They were not loaded into the proof. |

## Operator steps that remain human decisions

1. Review each of the eleven Issue #18 accounts in a restricted console. Do not bulk-copy `user_metadata.role`.
2. When the production project is reachable again, run a read-only `team_coaches` classification. Accepted coach invitations, or a billing-customer row plus trusted `app_metadata.role`, are evidence. A bootstrap metadata label alone is not.
3. Apply the lock migration only with explicit authorization, on a nonproduction project first.
4. Create a Clerk development instance. Do not edit the live Houze or NIL Base instances.
5. Add the identity link table in a Supabase preview only. Keep `auth.uid()` policies until dual-read is proven.
6. Register that preview as a Clerk third-party issuer. Do not paste the Supabase JWT secret into Clerk.
7. Repeat the two-family storage proof on that preview, then decide satellite domains.

Stripe webhook secrets use the `whsec_` prefix for both test and live mode. The guard treats `sk_live_`, `rk_live_`, and `pk_live_` as live billing or production Clerk material. A `whsec_` value alone is not enough to prove livemode.
