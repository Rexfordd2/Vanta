# Test matrix

Commands ran on `integration/clerk-identity-nonproduction-20261102` with the diagnostic fix and the nonproduction guard in the tree. Failing results are kept as evidence. Dependencies were not force-upgraded to hide them.

| Command | Result |
| --- | --- |
| `npm run typecheck` | Pass. `tsc --noEmit` exited 0. |
| `npm test` | Pass. 158 files passed, 1 skipped. 1499 tests passed, 1 skipped (`session-role-supabase-live.test.ts`). |
| `npm run lint` | Exit 0. Pre-existing unused-variable warnings remain. `readiness.ts` is not among them. |
| `npm run build` | Pass. Next.js build exited 0. |
| `node prototypes/clerk-identity/run-proof.mjs` | Pass. 17 passed, 0 failed, on the local throwaway cluster. |
| `npm run audit:deps` | Fail, exit 1. npm reported 29 vulnerabilities (17 moderate, 9 high, 3 critical). The repo allowlist covers brace-expansion, next, and sharp. Blocking and not allowlisted: browserslist, js-yaml, nanoid, source-map-js, tinypool, vite, vitest, and zod. Not modified. |
| `npm run audit:secrets` | Pass. `secret-scan: clean`. |
| `npm run audit:bundle-secrets` | Pass. `bundle-secret-scan: clean` against the build output. |
| `npm run audit:rls` | Pass. Privacy, roster isolation, enrollment finalizer, and the profile-role membership lock are present in migrations. |
| `npm run audit:trust` | Pass. 4 files, 22 tests. |
| `node scripts/audit-security-headers.mjs http://127.0.0.1:3000` | Fail, exit 2. Nothing was listening on that local origin. The production host was not used. |

Focused regressions inside the full Vitest run:

- `src/tests/internal-diagnostic-routes.test.ts` (6)
- `src/tests/nonproduction-environment-guard.test.ts` (4)
- `src/tests/profile-role-membership-rls.test.ts` (5)

The skipped live Supabase role test is the existing opt-in test. It was not pointed at production.
