# MVP 3 Coach Layer Audit

## Scope Reviewed

- `src/lib/coach/coaching-note-generator.ts`
- `src/components/athlete/result-screen.tsx`
- `src/components/athlete/demo-screens.tsx`
- `src/components/coach/coach-screens.tsx`
- `src/app/app/actions.ts`
- `src/app/coach/actions.ts`
- `src/lib/supabase/repositories/coach-state-reader.ts`

## Where Coaching Notes Are Generated

Primary generation now happens in `src/app/app/actions.ts` inside `runAnalysisForCaptureId()` by calling `normalizeCoachingNote(...)` with deterministic inputs:

- exercise type
- movement score + label
- feedback items + top issue
- velocity metrics
- load input
- short prior-history summary (when available)

Generator logic source remains `src/lib/coach/coaching-note-generator.ts`.

## Persisted vs Read-Time Generation

### Current behavior (after this pass)

- **Persist on write:** generated note is saved to `rep_analyses.raw_output.coachingNote`.
- **Deterministic fallback on read:** if `raw_output.coachingNote` is missing or invalid, reads regenerate from stored analysis fields using `normalizeCoachingNote(...)`.

Read-time fallback is currently active in:

- `getRepResultForAthleteAction()` in `src/app/app/actions.ts`
- `listAthleteHistoryAction()` in `src/app/app/actions.ts`
- `readCoachStateFromDb()` in `src/lib/supabase/repositories/coach-state-reader.ts`

### Recommendation

Keep **persist + deterministic fallback**:

- Persisting prevents drift as logic evolves.
- Deterministic fallback keeps legacy rows and partially-populated rows usable.
- This avoids hard schema coupling while still allowing migration later if needed.

## Data Inputs Currently Available

Available at generation/read time:

- `exerciseType`
- `movementScore.total` and `movementScore.label`
- feedback stack (`issueTitle`, `correctionCue`, `severity`)
- `topIssue`
- velocity metrics (`source`, speed values, fatigue)
- load metadata (`isBodyweight`, value/unit/notes)
- short history summary (score trend/average) at write-time for recent prior reps

## Athlete UI Gaps

Before this pass:

- athlete result screens did not surface deterministic coaching summary/drill/progression note
- history list only showed issue/score/load; no next-session coaching guidance

Addressed in this pass:

- `src/components/athlete/result-screen.tsx` now renders coaching summary, top priority, correction drill, and next-session focus
- `src/components/athlete/demo-screens.tsx` history list now shows top coaching priority when available

Remaining MVP3 gap:

- breakdown screen does not yet show full coaching note metadata (`generatedFrom` provenance details).

## Coach UI Gaps

Before this pass:

- coach review view had score/fault/cue/velocity context, but no explicit deterministic coaching note block

Addressed in this pass:

- `src/components/coach/coach-screens.tsx` now shows coaching summary, correction drill, and next-session focus on review screen

Remaining MVP4-oriented gap:

- no separate coach comment thread model yet (only per-review note and athlete-level coach note)
- review queue ranking still lacks urgency scoring (age + confidence + athlete-blocked weighting)

## Schema Needs

No immediate migration is required because notes are persisted in `rep_analyses.raw_output`.

Optional future schema hardening (MVP4+):

- add first-class JSON column (e.g. `rep_analyses.coaching_note`) for indexed querying and stronger contracts
- add `coach_comments` table for threaded, time-ordered coach discussion tied to rep and/or athlete
- add queue metadata fields for prioritization (`review_priority`, `blocked_since`)

## Safety Language Rules

Coaching note content must remain performance/technique guidance only:

- no diagnosis language (injury, pathology, rehab prescription)
- no fake certainty when velocity is unavailable or low-confidence
- no paid-LLM phrasing implying external expert review
- keep notes actionable and bounded to movement execution cues/drills/progression
- preserve caution messaging when data quality is limited

## Files Touched In This Pass

- `docs/MVP3_COACH_LAYER_AUDIT.md`
- `src/lib/coach/coaching-note-types.ts`
- `src/lib/coach/coaching-note-normalizer.ts`
- `src/lib/coach/coaching-note-generator.ts`
- `src/app/app/actions.ts`
- `src/lib/supabase/repositories/coach-state-reader.ts`
- `src/lib/coach-workspace.ts`
- `src/components/athlete/result-screen.tsx`
- `src/components/athlete/demo-screens.tsx`
- `src/components/coach/coach-screens.tsx`
- `src/tests/coaching-note-generator.test.ts`
