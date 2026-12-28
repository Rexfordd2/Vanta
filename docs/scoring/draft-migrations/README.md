# Draft migrations (not applied)

These files are proposals for review. They are deliberately outside
`supabase/migrations/`, and they end in `.sql.draft`, so neither the
Supabase CLI nor any deploy step will pick them up. Nothing here has been
run against any database.

| File | What it is |
| --- | --- |
| `20270115000000_ranked_competition_pools.sql.draft` | Forward change: nullable taxonomy columns, a closed ranked camera switch, a guard trigger, a read-only view |
| `20270115000000_ranked_competition_pools.rollback.sql.draft` | Undo, which refuses to run if any row already uses the new columns |
| `20270115000000_ranked_competition_pools.staging-tests.sql.draft` | Integrity and authorization checks to run on a staging branch inside a transaction that is rolled back |

Before any of this moves into `supabase/migrations/`:

1. The owner approves the design in `docs/scoring/ranked-camera-competition.md`.
2. The timestamp is renamed to the real apply date, after the newest migration.
3. It is applied to a Supabase staging branch, never the shared production
   project, and the staging tests pass there.
4. The rollback is run on that staging branch and the forward change is
   applied again, to prove both directions.
5. Only then is a pull request opened that moves the file, and a person
   applies it. This design does not apply migrations.

Applying it still ranks nothing. The ranked camera switch starts false, and
`arena_finalize_match_result` is not changed, so no camera result can reach a
match or a board until a second, separately approved change.
