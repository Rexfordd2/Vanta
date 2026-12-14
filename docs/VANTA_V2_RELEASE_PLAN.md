# Vanta V2 release plan

> Branch `feat/vanta-v2-motion-capture-engine`. Nothing here has been done. Every stage that
> touches production, merges to `main`, applies a migration or spends money needs the founder's
> explicit authorization first.

## Where V2 stands

- All seven engines plus per-game results are built behind `NEXT_PUBLIC_ENABLE_V2_MOTION_CAPTURE`.
- The flag defaults off and is forced off when `VERCEL_ENV=production`
  (`resolveV2MotionCaptureFlag`), so merging alone changes nothing for production users.
- Nothing new is stored. V1 scores, rankings, personal bests, billing, Studio and Arena eligibility
  are unchanged.
- The acceptance report marks accuracy on real athletes BLOCKED (no labeled corpus) and real-device
  testing NOT TESTED. **Recommendation: hold at stage 1 until gates A and B below pass.**

## Gates before any production exposure

| Gate | What it needs | Owner |
|---|---|---|
| A. Labeled corpus | A frozen set of consented clips across the four canonical movements, the 15 challenges and the Arena camera games, labeled independently of Vanta (landmarks or angles on sampled frames, event times, rep counts; timing-gate or jump-mat references for speed and height). Stored only in the private bench repository. | Founder (consent, recording); engineering (harness). Plan: `VANTA_V2_LABELED_CORPUS_PLAN.md` |
| B. Real devices | Capture, Vision, Ghost, correction card, PDF and MP4 export on at least one recent and one older iPhone (Safari) and Android phone (Chrome): frame coverage, model start-up, inference time, memory, battery, export playback. | Founder or testers with devices. Plan: `VANTA_V2_DEVICE_TEST_PLAN.md` |
| C. Accuracy thresholds | Agreed error limits per metric (for example joint angle, event time, rep count) that V2 must meet on the corpus, and must beat or match V1 on. | Founder with engineering |
| D. Storage decision | Whether to store V2 results, correction verdicts and coach assignments (proposed migration in `docs/migrations-proposed/`), and whether rankings and personal bests move to V2 scores. | Founder |
| E. Arena review | Confirmation that V2 results still can't affect prize eligibility or ranked hardware-only games, and a decision on when (if ever) V2 technique scores may rank. | Founder; legal review if prizes are involved |

## Stages

| Stage | Who sees V2 | How | Exit criteria |
|---|---|---|---|
| 0. Branch only (now) | Nobody in production; Vercel preview of the branch | Flag on in preview env only | Done |
| 1. Merge behind the flag | Nobody | Merge to `main` with the flag off everywhere except preview and local | Founder authorization to merge; CI green; no change in production behaviour |
| 2. Internal staging | Founder and staff accounts on staging | Flag on in the staging environment | Gates A and B run; acceptance report updated with measured numbers |
| 3. Coach pilot | A few coaches and their athletes | Needs a per-account flag (today's flag is per deployment; a per-account check is not built yet) | Gate C met; coaches confirm corrections and verdicts read correctly |
| 4. Athlete beta | Beta cohort | Same per-account flag | Error reports and abstention rates within agreed limits |
| 5. General release | Everyone | Remove the production override in `resolveV2MotionCaptureFlag` | Gates A to E met; founder sign-off |

Each stage is a separate founder decision. No stage changes billing, Studio availability or
competition eligibility as a side effect.

## Storage (only if gate D says yes)

1. Copy `docs/migrations-proposed/20261215000000_v2_results_and_movement_history.sql` into
   `supabase/migrations/` on a branch, apply it to a Supabase branch database first, run the row
   level security smoke tests, then to staging, then production.
2. It is additive: three new tables, no changes to existing ones. V1 keeps working with or without
   it.
3. Write V2 results only from the athlete's own device session, behind the flag. Keep computing on
   open as a fallback for attempts without a stored result.
4. Rankings and personal bests stay on V1 scores until a separate decision moves them; V2 scores
   carry their own scoring version and are never mixed with V1 in one leaderboard.

## Rollback

| Situation | Action | Effect |
|---|---|---|
| Any V2 problem after stage 2 or later | Turn the flag off in that environment's variables and redeploy | V2 surfaces disappear; V1 behaviour is untouched because V2 never changed V1 data |
| A bad V2 code change after merge | Revert the commit on `main` | Same; nothing stored depends on it |
| Stored V2 data is wrong (only if the migration was applied) | Turn the flag off, then delete rows by `scoring_version` or `measurement_engine_version`; drop the tables only if storage is abandoned (statements at the end of the migration file) | V1 tables, scores and rankings are never touched |

## Known limits to carry into release notes

- Accuracy on real athletes is unproven until gate A.
- Phone performance is unmeasured until gate B; the one real clip suggests about 1.4 s slower model
  start-up and about 2.5 MB more memory than V1.
- Correction verdicts say "within uncertainty" rather than claim progress when a change is smaller
  than the measurement error, and won't compare captures from different views or versions.
- Movement history describes video observations; it is not a medical diagnosis.
- Coach target and decision picks are for the session only until storage is approved.
- Jump height and sprint time are not measured from a phone camera.
