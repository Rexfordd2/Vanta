# Coach notes draft migrations (not applied)

These files are proposals for review. They sit outside `supabase/migrations/`
and end in `.sql.draft`, so neither the Supabase CLI nor any deploy step picks
them up. Nothing here has been run against any database.

| File | What it is |
| --- | --- |
| `20270116000000_rep_analysis_coach_notes.sql.draft` | Table `rep_analysis_coach_notes` for coach notes, agree and override decisions on a saved rep capture, with row level security |
| `20270116000000_rep_analysis_coach_notes.rollback.sql.draft` | Undo, which refuses to run if any note exists |

Design notes:

- Only coach words and decisions are stored. AI findings are worked out again
  from the existing analysis, so the table holds no scores beyond the small
  verdict snapshot an agree or override needs.
- No video, frames, pose points or audio go in this table.
- Notes attach to an existing `rep_captures` row. Rep Analysis of a clip that
  was only read on the device has no row, so its notes stay on the screen and
  are not saved, as they are today.
- Policies follow `coach_comments`: a coach writes only for athletes on their
  teams, the athlete reads their own, and a coach edits or deletes only
  their own notes.

Before any of this moves into `supabase/migrations/`:

1. The owner approves this design and the Rep Analysis screen.
2. The repo's migrations are brought level with the live database (the repo
   was three migrations behind on 2026-12-28).
3. The timestamp is renamed to the real apply date, after the newest migration.
4. It is applied to a Supabase staging branch, never the shared production
   project, and the rollback is tried there too.
5. A separate pull request wires the screen to save notes, and a person
   applies the migration. This change does not apply it.
