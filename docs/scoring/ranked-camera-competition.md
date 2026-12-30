# Ranked camera competition: technical design (ranked-design-v1)

Status: **design for review. Nothing applied, nothing enabled.**
Scope: Vanta and GameSpeed. The same document is in both repositories under
`docs/scoring/`.

What this branch contains:

| Item | Vanta | GameSpeed |
| --- | --- | --- |
| This design | `docs/scoring/ranked-camera-competition.md` | same path |
| Taxonomy, pool key, validator (pure code, imported by nothing in production) | `src/lib/arena/ranked-competition.ts` | `src/scoring/rankedCompetition.ts` (identical copy) |
| Per-game rule proposals | `src/lib/arena/ranked-game-rules.ts` | `src/scoring/rankedGameRules.ts` |
| Tests | `src/tests/ranked-competition-design.test.ts` | `src/tests/rankedCompetitionDesign.test.ts` |
| Draft migration, rollback, staging tests | `docs/scoring/draft-migrations/` | `docs/scoring/draft-migrations/` |

What did not change: no migration applied, no database touched (the live
schema was read with SELECT queries only), no production score formula, no
save path, no switch, no ranked board. Camera games keep saving as practice.

Plausibility is not proof. Every check below asks "is this submission
consistent with the rules, the server's clock and the course the server
built?" None of them shows that a person physically performed the movement.

---

## 0. Architecture decision record

**ADR-0001: Ranked camera results use separate competition pools, a server
reconstruction authority and a closed database switch.**

*Context.* Vanta already has a server-only score pipeline
(`challenge_attempts` written by the service role, `arena_finalize_match_result`
as the only way into a match, immutable results) and ranks two kinds of
evidence: server pose analysis of an uploaded capture, and on-device React
timing. The camera games (Collapse Runner, Move on Cue, Live Beat) keep
frames and landmarks on the phone by rule, so the server only ever sees the
phone's account of what happened. They save as `practice`, which finalize
refuses. GameSpeed has no server scoring at all: the browser inserts its own
rows into `user_rounds`.

*Decision.*
1. Describe every result by a **competition pool**: game, game build, ruleset,
   scoring version, measurement class, input method, difficulty, cue
   modality, movement set, plus game-specific parts. Results are compared
   only inside an identical pool. There is no cross-pool score.
2. Add the minimum to the existing schema: nullable taxonomy columns, a pool
   key, a single-use submission nonce, an expiry, a result tier, and a new
   authority `server_camera_reconstruction` that means "the server rebuilt
   the score from the phone's event log", which is weaker than
   `server_analysis`.
3. Gate that authority behind a one-row database switch that starts false,
   plus a guard trigger. Leave `arena_finalize_match_result` unchanged in the
   first migration, so nothing camera-based reaches a board until a second,
   separately approved change.
4. Camera results are always `camera_estimated`. Nothing produces
   `camera_verified`, and the `verified` tier is reserved and refused.
5. GameSpeed gets a server-written ranked path of its own before anything
   there is ranked. Its client-written `user_rounds` stays practice forever.

*Consequences.* Old rows keep working with nulls. Touch, camera and hardware
can never meet on one board. A cheating client is made harder, not
impossible, and the result screens say so. Prize, money, records and
credentials stay off and need more than this design (section 6).

*Rejected.* A universal "athletic score" across games (different activities,
no shared unit). Promoting pose results to `camera_verified` (no independent
measurement). Ranking GameSpeed rows from `user_rounds` (client authored).
New enum values for camera sources (`alter type ... add value` cannot be
rolled back inside a transaction; a checked text column can).

---

## 1. Score taxonomy

### How each dimension is represented today

Vanta, read from `supabase/migrations/` and checked against the live
database's catalog with SELECT queries. The live database has 39 applied
migrations and the repository has 36. Three applied migrations are not in
any branch of the repository (`lock_profile_role_and_team_membership`,
`revoke_browser_consume_enrollment_invitation`,
`protect_team_owner_coach_id`, applied November 2026), and
`athlete_houze_links` has a different timestamp live than in the repository.
Going by their names, none of the four is about scoring, but the repository should be
brought back in line before any new migration is applied (risk 8).

| Dimension | Where it lives today | Gap |
| --- | --- | --- |
| Game identity | `challenge_attempts.challenge_slug`, `raw_output.arena.gameSlug`, `arena_matches.game_slug` | None |
| Game version | Not a column. Some games put it in the comparable key extras (`course=collapse-v1`, `cues=move-cue-v2`) | Not uniform; not checked on finalize |
| Input method | Not a column. Move on Cue puts `input=body` in its key; React is tap by convention | Collapse Runner's key has no input part, so a future touch Collapse would join the camera board |
| Measurement class | Enum `arena_measurement_class` on results and players, chosen in finalize (React gives `local_device`, everything else `camera_estimated`) | Chosen by game slug, not by evidence |
| Device timing | `local_device` class, `server_local_device` authority, React only | None for React |
| Camera estimate | `camera_estimated` class; `source` in pose, heuristic | Ranked set includes `camera_estimated`, so any future server authority for camera games would become leaderboard eligible at once |
| Connected hardware | Enum value `connected_hardware`, `meta.hardwareAdapterId`; never assigned | Unused |
| Practice result | `score_authority = 'practice'`, finalized; refused by finalize | Works |
| Ranked result | Finalized with `server_analysis`, `server_local_device` or `server_copy`, then generated `leaderboard_eligible` | Works for those three |
| Verified result | Enum value `camera_verified` exists; code says never assign it. `prize-integrity.ts` makes `prizeEligible` always false | Correctly unreachable |
| Difficulty | Partly in option extras (load class, objective, bpm) | Not a dimension |
| Ruleset version | `rules_version` and `scoring_version` columns, global defaults `arena-rules-v1`, `arena-scoring-v1` | Global, not per game |

GameSpeed (`supabase/user_rounds.sql`, `src/utils/roundSync.ts`; its
Supabase project is paused, so only the repository was read):

| Dimension | Where it lives | Gap |
| --- | --- | --- |
| Game identity | `user_rounds.mode` | None |
| Game version | `meta.metricsVersion`, `meta.bodyTrial` version | Partial |
| Input method | `meta.inputMethod` (absent means touch) | jsonb, client written |
| Measurement class | None | Missing |
| Practice, ranked, verified | None. Everything is the player's own history | Everything is practice in effect |
| Difficulty, cue | `meta.cueStyle`, `meta.crowdNoise`, `meta.bodyTrial.kind` | jsonb, client written |
| Who wrote the score | The browser, through an RLS insert policy | Cannot be ranked |

### Minimum backward-compatible extension

New, all nullable, no backfill (Vanta `challenge_attempts`):
`input_method`, `game_build`, `ruleset_id`, `difficulty`, `cue_modality`,
`competition_pool_key`, `submission_nonce`, `nonce_spent_at`, `expires_at`,
`result_tier`, `validation_reasons`, `validation_flags`. Plus
`input_method` and `competition_pool_key` on `arena_match_results`, one new
authority value, a one-row settings table and a guard trigger. Section 4 has
the draft.

Vocabulary (code: `ranked-competition.ts`):

- Input method: `touch`, `body_camera`, `head_camera`, `voice_level`, `connected_hardware`.
- Measurement class: unchanged enum. Fixed mapping from input: touch gives
  `local_device`, both camera inputs give `camera_estimated`, hardware gives
  `connected_hardware`, voice level has no ranked class.
- Cue modality: `visual`, `audio`, `visual_audio`, `none`.
- Result tier: `practice`, `ranked`, `verified` (reserved, refused by the database).

---

## 2. Competitive separation

A result's pool key is built from ten dimensions
(`pool-v1|g=…|b=…|r=…|s=…|c=…|i=…|d=…|q=…|m=…|x=…`, at most 240
characters, the existing column limit). Two results share a board only when
their keys are equal. The tests cover each case below.

| Must not be compared | Separated by |
| --- | --- |
| Touch and camera | input method and measurement class |
| Camera and connected hardware | input method and measurement class |
| Different game rules | ruleset id |
| Different difficulty | difficulty |
| Different cue modality | cue modality (Move on Cue visual and visual with sound are already apart today) |
| Different movement requirements | movement set |
| Different scoring algorithms | scoring version |
| Different game logic (a new course generator) | game build |
| Different run length, rounds, bpm | game-specific extras |

Further rules:
- A pool is refused when the class does not match the input, when it claims
  `camera_verified`, or when the input has no ranked class (voice level).
- Body Move on Cue uses React's 1000 minus median scale, but it is never on
  the React board: input, class and movement set all differ.
- No combined or "overall" score across pools. Seasons and crews that sum
  points must sum within a pool or show pools side by side.
- Any change to a formula, threshold or course generator is a new scoring
  version or build, which starts a new board. Old boards stay readable.

---

## 3. Server validation

The validator is `validateRankedSubmission()` in `ranked-competition.ts`. It
is pure, so the same checks can run in a server action today and in a
database function later. It collects every failing reason for the audit
trail, and it always scores from the server's own reconstruction.

### What the server holds before the run starts

Written by the server when the attempt starts, never by the client: owner,
game, build, ruleset, difficulty, cue modality, input method, start time,
expiry (longest allowed run plus a 2 minute grace, a product choice needing
sign-off), a single-use nonce, and the course seed.

### Checks, in order

| Check | Rule | Reason code |
| --- | --- | --- |
| Authorized user | Session user exists and owns the attempt | `unauthenticated`, `not_owner` |
| Age | Adult confirmed by the server | `not_adult` |
| Authorized session | Game, build and ruleset match what the server stored | `wrong_game`, `build_mismatch`, `ruleset_mismatch` |
| Allowed measurement class | Input allowed by the game's rules and unchanged since start; input has a ranked class | `input_not_allowed`, `input_mismatch`, `input_has_no_ranked_class` |
| Session expiration | Submitted before `expires_at` | `expired` |
| Attempt uniqueness | Attempt still pending | `not_pending` |
| Duplicate submissions | Nonce matches and was never spent (unique index, spent-once trigger, and the existing "finalized is immutable" trigger) | `nonce_mismatch`, `duplicate_submission` |
| Event shape | Finite times, whole indexes, a kind, under the event cap | `bad_event`, `too_many_events` |
| Plausible event ordering | Times never go backwards; no event after the server received the run | `events_out_of_order`, `event_after_submission` |
| Valid run duration | Rebuilt duration within the game's bounds, and not longer than the server's own elapsed time | `too_short`, `too_long`, `server_clock_too_short` |
| Valid obstacle counts | Rebuilt from the seed; one outcome per obstacle, in order, ending where the rules end it | `reconstruction_failed` |
| Score reconstruction | Score comes only from the permitted events and today's formula. A different client score is flagged, not used | flag `client_score_mismatch` |
| Incomplete tracking | Camera runs must report tracked and lost time. With no approved threshold the run cannot pass | `tracking_missing`, `tracking_threshold_unapproved`, `tracking_incomplete` |
| Invalid attempts | Any reason above: the attempt is closed as `failed`, kept for audit, never retried in place | |

A valid camera run still comes back as **practice** while
`RANKED_CAMERA_APPROVED` is false or the game's rules are design-only. In
the database the same rule is enforced by the guard trigger and the
settings row.

### What client-reported data cannot show

Returned with every camera result as `unverifiable`:

1. That a person made the movements at all.
2. That the signed-in athlete is the person on camera.
3. That the events came from the camera and not from a script. The course
   must be drawn on the phone, so the phone knows it; a program can answer
   it perfectly.
4. That the phone's clock and frame times are honest.
5. That camera delay was small or steady. No delay is subtracted anywhere.
6. That nobody helped, stood in, or played a recording to the camera.

Hiding the seed until the run starts only stops answers prepared in advance;
it does not stop a live script. These limits are why camera results can be
ranked for fun boards at most, and why section 6 is a separate gate.

---

## 4. Database proposal

### Read from the live Vanta database (SELECT only)

- RLS is on for `challenge_attempts` and `arena_match_results`. Browsers may
  only SELECT their own or their assigned athletes' rows. There is no insert
  or update policy; the integrity trigger also refuses `authenticated` and `anon`.
- `challenge_attempts` checks: `score_authority` in six values,
  `score_status` in four, `source` in five.
- `arena_match_results`: generated `leaderboard_eligible` (score present and
  class in the four ranked classes), immutable and protected by triggers.
- `arena_match_players` scores are protected by a trigger on update.
- Data today: 54 attempts, all `legacy`. No practice, pending or ranked
  camera rows exist in production yet.

### Proposed change

`docs/scoring/draft-migrations/20270115000000_ranked_competition_pools.sql.draft`.
It is outside `supabase/migrations/` and named `.sql.draft`, so no tool will
apply it.

1. Nullable taxonomy columns with check constraints (above).
2. Unique index on `submission_nonce`; partial index for ranked pool reads.
3. `score_authority` check widened by one value, `server_camera_reconstruction`.
4. `arena_ranked_settings`, one row, `ranked_camera_approved = false`, service role only.
5. `tg_challenge_attempts_ranked_guard`, which runs after the existing
   integrity trigger and only adds refusals:
   - ranked needs a server authority;
   - ranked camera needs `server_camera_reconstruction`;
   - voice level can never be ranked;
   - camera reconstruction needs a complete pool and session, cannot be
     finalized while the switch is off, must be submitted before expiry and
     must keep its event log;
   - a spent nonce stays spent.
6. `input_method` and `competition_pool_key` on `arena_match_results`.
7. `arena_attempt_taxonomy_v`, a `security_invoker` view that labels older
   rows (React with device scoring as touch, Collapse Runner and Move on Cue
   as body camera) and says the label is inferred.

### Existing records

Nothing is rewritten. Legacy and practice rows keep null taxonomy columns.
The view gives them inferred labels for display only. Existing comparable
keys and boards are untouched, so current React and Just Lift rankings do
not move.

### Rollback

`…rollback.sql.draft` drops the view, trigger, function, settings table,
indexes and columns and restores the old authority check. It refuses to run
if any row already uses the new authority or tier, so results are never lost
silently.

### Staging validation plan

1. Create a Supabase branch (not the shared production project; Vanta
   previews also use production today, so they are not a staging target).
2. Apply the draft; run `…staging-tests.sql.draft` with a throwaway athlete
   id, inside a transaction that ends in ROLLBACK.
3. Run the existing Vanta test suite against the branch's types.
4. Run the rollback, apply again, run the tests again.
5. Record the results in the pull request that would move the file.

### Data integrity tests (staging SQL)

A switch starts false and is hidden from browsers. B no existing row is
written. C a camera reconstruction cannot be finalized while off.
D camera rows cannot be ranked under practice. E `verified` is refused.
F a nonce works once. H finalize still refuses the new authority.
I the view runs with the caller's rights.

### Authorization tests (staging SQL)

A2/A3 browser roles cannot read or change the switch. G `authenticated`
still cannot insert attempts. The existing finalize checks (owner, joined
participant, turn order, slug compatibility) are unchanged and keep their
current tests.

---

## 5. Game-specific scoring proposals

Production scoring is unchanged for every game. Each ranked proposal reuses
today's formula, versioned, so a ranked board starts from the numbers players
already see. No proposal claims scientific accuracy; all camera times are
"camera-estimated" and include camera delay.

### Collapse Runner (Vanta)

- Today: 60 second course built from the attempt id; `cleared × 10`, plus
  `100 + 25 per life left` on escape; server rebuilds the course and checks
  the shield rule and the server clock; saved as practice.
- Pool: `collapse-runner`, build `collapse-v1`, ruleset `collapse-runner/r1`,
  scoring `collapse-score-v1`, `camera_estimated`, `body_camera`, standard,
  visual, `lane-jump-squat`, `{seconds: 60, lives: 3}`.
- Events: one `obstacle` event per obstacle, in order, with its outcome and
  the time it was judged. Proposed plausibility window: within 1.5 s of that
  obstacle's arrival on the course (a product rule, needs phone data).
- Status: design only. Needs an approved tracking-loss threshold.

### Move on Cue (Vanta)

- Today: 6 rounds rebuilt from the attempt id; shared reaction-trial-v1
  judging; existing 180 ms floor and 2 s window; ranking value is React's
  1000 minus median of valid rounds; saved as practice.
- Pool: build `move-cue-v2`, ruleset per cue mode (`r1-visual`,
  `r1-visual_sound`), scoring `react-ranking-v1`, `camera_estimated`,
  `body_camera`, `step-left-right-jump`, `{rounds: 6, trial: choice}`.
- Events: one `trial` event per round with its outcome. The phone's own
  timeline must be at least as long as the waits and responses it reports;
  the server clock is checked separately.
- Never compared with tap React.
- Status: design only.

### Body Reaction Benchmark (GameSpeed)

- Today: 8 rounds, simple or choice, existing 180 ms floor and 1.8 s window,
  reaction-trial-v1; result shows valid count and median; stored in the
  player's own history, kept apart from touch bests.
- Gap: cue waits come from `Math.random` on the phone, so a server cannot
  rebuild them. A ranked version needs a server-issued seed first.
- Pool: build `body-trial-v1`, ruleset `body-reaction/r1-{simple|choice}`,
  `camera_estimated`, `body_camera`, cue modality from cue style, `{rounds: 8}`.
- Status: design only; blocked on a server path in GameSpeed.

### Live Beat (Vanta)

- Today: squat, jump or side step to a synthesized click; live-beat-judge-v1
  (on-time window 8% of a beat, credit falling to zero over the next 22%);
  nothing saved.
- A ranked version would need the beat grid from a server seed (bpm and
  start), one event per rep with its anchor time, and reconstruction of the
  mean accuracy. Each movement and bpm is its own pool.
- Status: written down only; there is no save path to extend.

### Scan Check (GameSpeed)

- Today: head-scan-v1, 10 rounds plus 3 practice, coarse left or right from
  existing pose points, results on screen only.
- Recommendation: do not rank. Head direction from nose and ears is coarse,
  and its reliability on a real phone at 2 m is unknown. Keep it a training
  drill until phone evidence exists. If ranked later: `head_camera` input,
  its own pool, accuracy and median per side, never mixed with body trials.

### Body Swipe Strike (GameSpeed)

- Today: the existing Swipe Strike mode with camera body input, its own
  personal bests apart from touch.
- A ranked version needs a server-seeded target sequence and one event per
  target. It is a `body_camera` pool of its own and never shares a board
  with touch Swipe Strike.
- Status: design only; blocked on a server path in GameSpeed.

### GameSpeed's missing server path

GameSpeed's `user_rounds` is written by the browser. Before any GameSpeed
game can be ranked, it needs: a server function (Supabase Edge Function or a
security definer RPC) that issues attempts with seed, nonce and expiry; a
server-written `ranked_attempts` table with no browser insert policy; and the
same validator. `user_rounds` stays as the player's practice history. A draft
for that is in GameSpeed's `docs/scoring/draft-migrations/`.

---

## 6. Future competitions: extra verification needed

None of these are allowed by this design. Each needs its own approval.

| Use | Additional verification before it is allowed |
| --- | --- |
| Prize competitions | Identity verification; independent review of the top results (video kept with consent, reviewed by a person); written rules; eligibility and age checks; legal review by location |
| Sponsored challenges | Everything above, plus sponsor terms, disclosure, and data-sharing consent |
| Monetary rewards | Everything above, plus payment and tax handling, anti-fraud review, appeals process |
| Official records | A measurement independent of the player's phone (supervised session, calibrated hardware, or reviewed video), a published protocol per record, and a review trail |
| Cross-device leaderboards | Per-device timing studies, or separate boards per device class; camera delay measured, not assumed |
| Athlete performance credentials | Supervised testing with a stated protocol and error range; never issued from camera estimates; wording reviewed so nothing implies lab accuracy |

`prize-integrity.ts` already lists the blockers that keep `prizeEligible`
false; this design adds `client_reported_events` and
`no_independent_measurement` to that thinking (`VERIFIED_BLOCKERS`).

---

## 7. Automated test plan

Done on this branch (synthetic data only, so they show the rules work, not
that real phones produce good data):

- Taxonomy: camera inputs are always estimates; `camera_verified` refused;
  class must match input; voice level has no ranked class.
- Separation: one test per pair in section 2; identical pools match.
- Reconstruction: Collapse Runner and Move on Cue rebuild today's scores;
  off-course timing, wrong obstacle counts and impossible timelines refused.
- Validation: 14 rejection cases (user, owner, age, status, expiry, nonce,
  reuse, input, ruleset, build, tracking missing, tracking lost, server clock),
  plus ordering, late events, malformed events, event floods, unapproved
  threshold, all-reasons audit, client score ignored.
- Guards: ranked camera not approved; all game rules design-only; production
  code imports none of the design files; Collapse Runner and Move on Cue
  still save as practice; the draft migration is not in `supabase/migrations`.

Later, after approval:

- Staging SQL tests above, on a branch database.
- Integration tests for the start and submit server actions with a staging
  service role: concurrent double submit, expiry at the boundary, replayed nonce.
- Property tests: random event logs never produce a score the formula could
  not give.
- Phone sessions to choose the tracking-loss threshold and the event window,
  recorded as numbers only (no frames, landmarks or audio leave the phone).

---

## 8. Risks and unresolved decisions

Risks:
1. **A scripted client can win a camera board.** Not fixable from phone data.
   Keep camera boards for fun and label every camera result as estimated.
2. **`leaderboard_eligible` already treats `camera_estimated` as ranked.**
   Any future change that finalizes a camera game under a server authority
   would put it on a board at once. The guard trigger and the unchanged
   finalize function are the two locks.
3. **Collapse Runner's current key has no input part.** Fine today (camera
   only), wrong the day a touch version appears. The pool key fixes it.
4. **Vanta previews use the production database.** A preview cannot be a
   staging target for this migration.
5. **GameSpeed body cue waits are not seeded.** A server cannot check them.
6. **Thresholds without evidence.** The event window, tracking-loss share,
   submit grace and the existing response floors are product rules, not
   physiology. They need phone data and sign-off.
7. **Camera delay** differs by phone and is never subtracted. Cross-device
   boards would favour faster phones.
8. **The repository is behind the live database.** Three applied migrations
   are missing from the repository and one has another timestamp. A new
   migration written against the repository could conflict with what is
   live. Pull the live definitions into the repository first.

Decisions for the owner:
1. Approve the pool dimensions and the input vocabulary.
2. Approve the new authority name and the closed switch approach.
3. Choose the tracking-loss threshold and event window after phone tests.
4. Choose the submit grace (proposed 2 minutes).
5. Decide whether camera boards are per device class from the start.
6. Decide whether GameSpeed gets ranked play at all, and if so, which
   server path (Edge Function or RPC).
7. Decide what the result screen says about the six unverifiable claims.

---

## 9. Recommended implementation sequence

Each step is its own pull request and stops for approval.

1. **This design** (now): review only.
2. **Write the taxonomy, practice only.** Start writing `input_method`,
   `game_build`, `ruleset_id`, `difficulty`, `cue_modality` and the pool key
   on new practice rows. Needs the migration applied on staging, then
   production, by a person. Scores unchanged.
3. **Event logs and nonces, practice only.** Camera games send the event log
   and the nonce; the server runs the validator and stores reasons and flags.
   Still practice. Gives real data on how often honest runs fail.
4. **Phone evidence.** Pick the tracking threshold and event window from
   step 3's numbers.
5. **Finalize learns pools.** A second migration lets
   `arena_finalize_match_result` accept `server_camera_reconstruction`
   results into matches whose pool matches, with the switch still off.
6. **Turn on fun ranked boards for one game** (likely Move on Cue, whose
   server checks are the strongest), adults only, with the estimate wording.
7. **GameSpeed server path,** then its first ranked drill, if wanted.
8. **Section 6 items** only with identity, review and legal work in place.

Camera games stay practice-only until steps 2 to 6 are approved and checked.
