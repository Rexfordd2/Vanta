# P3A F1 — Vanta pre-push safety gate

Cross-app gate: Athlete Houze `docs/release/p3a-f1-pre-push-safety-gate.md`.

Status: **STOP BEFORE PUSH.** Root `vercel.json` disables automatic Git deployments only for branch `cursor/p3a-zero-cost-preparation-1fd1`. Live suppression is not proven from this environment (no Vercel API token; GitHub Deployments API 403).

Local commits ahead of PR #22 `6f87298a50984d378008602b1e83fef23625c733`:

| SHA | Subject |
| --- | --- |
| `e007fedb0c07f432adfcf2cfd64faf411820725a` | test(p3): isolate the Vanta preview from production Supabase and keep reporting off |
| `9a6bd5871c09052b23a9228a0d55059471115f3d` | docs(p3a): Vanta preview preparation and Supabase quota decision |
| `c5e8b42955ddb811c74af0a548541fa92fd4aee3` | docs(p3a): F1 pre-push safety gate with branch-only Vercel deploy suppression |
| `57a05283e6f0a20814c00cf9b59bee9d949f0b1d` | docs(p3a): list F1 tip SHAs for founder review |

After founder F1 only: push to `cursor/p3a-zero-cost-preparation-1fd1`. Do not update `cursor/p3-authenticated-acceptance-b303` or `main`. Verify no unauthorized Preview deployment and that the remote SHA matches the reviewed HEAD. Exact tip SHAs are recorded in `/opt/cursor/artifacts/p3a-f1-reviewed-commits.log` at approval time.
