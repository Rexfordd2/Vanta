# Vanta Arena — Master Implementation Plan

> **Phase:** Prompt 0 — repository audit + plan only. No Arena features implemented in this document.  
> **Date:** 2026-09-14  
> **Repository:** `Rexfordd2/Vanta`  
> **Constraint:** Arena is a competitive product surface inside the existing Vanta app. Do not rebuild the product. Do not duplicate canonical analysis, scoring, identity, session, auth, Supabase, music, challenge-attempt, or progression logic.

---

## 1. Product intention

Vanta Arena lets athletes compete using Vanta **in their own gyms with friends** before any physical Athlete Houze facility exists.

The same software must later power:

1. Personal gym use (solo attempts, personal records)
2. Friend / group competition (async duels, same-room party)
3. Hosted physical events (rented gym + DJ + TV/projector, then pop-ups, then permanent Athlete Houze arenas)

All three environments share one match domain, one game contract, and one measurement-class system. Physical venues are a **display and session mode**, not a second product.

Arena is **not**:

- a social-media feed
- DMs or a friend graph
- paid challenges, wagering, cash pools, or prize-payment infrastructure
- a replacement for Grade, History, coach workflows, or Athlete Houze Passport

---

## 2. Current architecture map

Vanta is already a functioning coach-first movement-correction product. Game mode is an optional, flag-gated layer on top of that core.

### 2.1 Athlete product spine (canonical, do not fork)

| Surface | Location | Role |
|---------|----------|------|
| Auth / roles | `src/app/(auth)/*`, `src/lib/auth/*` | Coach + athlete sessions, enrollment invites |
| Athlete shell | `src/app/app/layout.tsx`, `src/components/nav/athlete-nav.tsx` | Bottom nav + header |
| Today | `/app` | Daily focus |
| Grade | `/app/grade`, `/app/capture` | Upload-first capture (live camera off by default) |
| Processing | `/app/processing/[repId]` | Analysis wait; already uses Supabase Realtime for one capture |
| Result | `/app/result/[repId]`, `/app/result/[repId]/breakdown` | Canonical result + replay |
| Compare | `/app/compare/[repId]` | Rep comparison |
| History | `/app/progress` | Analytics / trends (not Arena) |
| Settings | `/app/settings` | `display_name`, trust settings |
| Coach OS | coach app shell | Roster, review queue, override |

### 2.2 Feature flags

`src/config/feature-flags.ts`:

| Flag | Default | Arena implication |
|------|---------|-------------------|
| `FLAGS.gameMode` (`NEXT_PUBLIC_ENABLE_GAME_MODE`) | `false` | Gates Trials/game-mode nav and routes. Arena must stay behind this flag until production hardening. |
| `FLAGS.liveCamera` | `false` | Arena “record” is still upload-first unless a later phase explicitly opts in. |
| `FLAGS.manualReviewFallback` | `true` | Low-confidence clips go to coach review. Arena must not invent a competition score from those reps. |
| `FLAGS.demoMode` | `false` | Demo estimates must never qualify for Arena records. |
| `FLAGS.billingEnabled` | `false` | Do not tie Arena to paid challenges. |
| `FLAGS.clientPoseExtraction` | `true` | Camera scores depend on client MediaPipe + sidecar. |

Closed-beta readiness does **not** currently require game mode. Arena must not change that unless Prompt 10 explicitly re-evaluates it.

### 2.3 Current game-mode navigation and routes

Bottom nav (`AthleteNav`), when `FLAGS.gameMode` is on:

`Today` · `Grade` · **`Trials`** (`/app/game-modes`) · `History`

Header also shows a Metronome shortcut to `/app/metronome`.

Existing routes (keep; do not delete in early phases):

| Route | Behavior today |
|-------|----------------|
| `/app/trials` | Redirects to `/app/game-modes/just-lift` when flag on; `/app` when off |
| `/app/metronome` | Adjustable metronome + Music Bank |
| `/app/game-modes` | Hub listing Just Lift, Apocalyptic Training, Athletic Trials |
| `/app/game-modes/just-lift` | Working Just Lift challenge list |
| `/app/game-modes/[modeId]/[challengeId]` | Start a training-game attempt |
| `/app/game-modes/attempt/[attemptId]` | Capture launcher into Grade |
| `/app/game-modes/result/[attemptId]` | Finalize + personal board + screenshot CTA |
| `/app/session/[sessionId]` | Session summary (nav-active under trials hub) |

Route-active logic: `src/components/nav/athlete-route-active.ts` maps `/app/trials`, `/app/game-modes`, `/app/session`, `/app/metronome` to the `trials` hub. Tests: `src/tests/athlete-route-active.test.ts`.

Brand copy still says **Vanta Trials** (`BRAND.gameMode`, `BRAND.nav.athlete.trials`). Arena will rename the nav item, not the coaching trial concept.

### 2.4 Canonical analysis and scoring

Do **not** duplicate these.

| System | Location | What it owns |
|--------|----------|--------------|
| Phase-1 movements | `src/modules/movements/*` | first-step-acceleration, sprint-mechanics, basic-jump-takeoff, landing-mechanics |
| Scoring engine | `src/modules/scoring/*` | Weighted quality/output/consistency, bands, next action |
| Scoring models | `src/modules/scoring-models` | Per-movement weights and trial pass thresholds |
| Confidence | `src/modules/confidence-calculations` | high / medium / low; `requiresReview` at low |
| Faults + cues | `src/modules/faults`, `src/modules/cues` | Primary leak + one cue |
| Result contract | `applyAutomatedResultContract` | Unpublished low-confidence results |
| CV honesty | `docs/VANTA_CV_VALIDATION_MATRIX.md` | No synthetic metrics when pose is insufficient |
| Velocity | `src/lib/analysis/velocity-provider.ts` | pose / bar_path / heuristic / demo / unavailable |
| Athlete state | `src/lib/supabase/repositories/athlete-state-reader.ts` | Sessions, captures, analyses, missions → existing UI shape |
| Rep access | `src/lib/server/athlete-rep-access.ts` | Private video/result authorization |

Phase-1 movement truth is **mechanics quality**, not hardware-verified output:

- Jump takeoff scores loading, arm timing, extension, trunk — **not force-plate height**.
- Landing scores absorption and control — **not verified drop height**.
- First-step / sprint score projection, shin angle, posture, rhythm — **not official 10-yard or laser times**.

### 2.5 Challenge attempts (existing persistence)

Table `public.challenge_attempts` (migrations `20260429181000`, hardened `20260601173000`):

- One row per athlete attempt
- Optional `rep_analysis_id` FK (analysis truth stays in `rep_analyses`)
- Rhythm / tempo / movement / velocity / fatigue columns
- `source`: `pose | velocity | heuristic | demo | unavailable`
- `confidence` 0–1
- `raw_output` jsonb — training games store `schema: training_game_attempt_v1` here (mode, challenge, capture ids, status, totalScore)

RLS today:

- SELECT: owner or assigned coach (`is_assigned_athlete`)
- INSERT/UPDATE: owner only
- **Gap for Arena:** UPDATE is allowed from the authenticated client. Scores can be overwritten by the row owner. Prompt 2 must not rely on this for match results.

Repositories / actions:

- `src/lib/supabase/repositories/challenge-attempts.ts`
- `src/lib/game/challenge-attempts.ts` (normalize)
- `src/app/app/game-mode-actions.ts` (create / get / finalize / personal leaderboard)

This table is the right **attempt/result linkage**. It is the wrong place to store multi-player matches, invites, rooms, or events.

### 2.6 Current game / Just Lift layer

Working and reusable:

| Piece | Location | Reuse for Arena |
|-------|----------|-----------------|
| Training game catalog | `src/lib/game/training-game-config.ts` | Just Lift challenges as the first game pack |
| Challenge templates | `src/lib/game/challenge-templates.ts` | Tempo squat, push-up, lunge, jump, deadlift, metronome-free |
| Rhythm scoring | `src/lib/game/rhythm-scoring.ts`, `beat-sync.ts` | Just Lift + Beat Drop |
| Metronome | `src/lib/game/metronome.ts`, `/app/metronome` | Music / beat training |
| Music Bank | `music_tracks` + `music_bank_tracks`, Music Bank UI | Rhythm attempts; venue audio stays external |
| Personal leaderboard | `src/lib/game/personal-leaderboard.ts` | Private PRs only |
| Replay breakdown | `src/lib/game/replay-breakdown.ts` | Result deltas; no video required |
| Game UI | `src/components/game-modes/*` | Patterns + empty/loading/error states |
| Score adapter | `src/lib/scoring/training-game-score-adapter.ts` | Refuses low-confidence / insufficient video |
| Capture tagging | `src/lib/capture/capture-session-manifest.ts` | Links Grade clips to game attempts |

Honest limitations in the current game layer:

1. **Exercise → movement mapping is a proxy.** Squats and push-ups score through `landing-mechanics`; lunges through `sprint-mechanics` (`src/lib/game/challenge-movement-map.ts`). Capture tags are squat-specific; **technique truth is not a dedicated squat model**. Arena copy must not claim otherwise.
2. **Apocalyptic Training** and **Athletic Trials** are catalog shells over the same capture pipeline. Athletic Trials at least points at real Phase-1 movements. Apocalyptic is thematic and should **not** appear as an operational Arena game.
3. **`listTrainingGameLeaderboardAction` is personal-only** (filters `athlete_id = user.id`). Keep it that way. The UI label “Leaderboard Preview” is personal history, not a public board.
4. **`derivePercentilePlaceholder` invents percentiles.** Do not reuse for Arena rankings.
5. **`ChallengeFriendCTA` is a screenshot stub:** “share your score screenshot in beta.” No invite, no match, no share card.
6. **`TrainingGameScore.videoUrl` exists on the type.** Playback privacy tests already scrub raw URLs. Arena records must store **IDs only**, never private video URLs.
7. Achievements in `src/modules/achievements/index.ts` are static (`unlocked: false`). Missions/trials are coach-assigned loops, not Arena seasons.

### 2.7 Athlete identity and youth privacy (reuse)

| Capability | Status |
|------------|--------|
| `athlete_profiles.display_name` | Exists; settings can edit it |
| `profiles.full_name` | Legal/account name — **not for public boards** |
| Trust settings in `athlete_profiles.settings` | `age_band`, guardian fields, `profile_sharing_enabled` (default **false**), `video_sharing_enabled` (default **false**) |
| Under-13 self-serve | Blocked |
| Minors 13–17 | Guardian email + attestation required |
| Privacy request queue | `privacy_requests` |

Arena display identity must default to a **non-identifying display name** (or “Athlete”) unless the athlete is 18+ **and** has opted into profile sharing. Never publish legal names, DOB, school, or video URLs to public/event displays.

### 2.8 Share-result functionality today

- Result copy-card in demo athlete screens (`ShareCard`) copies **text**, not a public URL.
- Game result CTA is screenshot-only.
- Enrollment invites already use hashed opaque tokens (`src/lib/auth/invitation-token.ts`) — **the pattern Arena invites should copy**.
- No QR library is in `package.json`.
- `navigator.share` is not a productized Arena flow.

### 2.9 Music / metronome

Operational:

- `/app/metronome` click track, BPM 20–240, subdivisions, save to `challenge_attempts`
- Music Bank: private MP3, Spotify metadata/BPM (no public audio), SoundCloud deferred
- Beat-sync scoring against target BPM
- Processing screen Realtime is for analysis status, not multiplayer

Vanta must **not** become DJ software. Event audio cues need a venue-safe mute. DJ / house music stays outside the app.

### 2.10 Realtime

Supabase Realtime is used for **single-rep processing**. It is not a multiplayer fabric. Party/Event modes should persist server-side and treat Realtime as an optional live hint with polling fallback.

### 2.11 Athlete Houze

`src/lib/athlete-houze-reporter.ts` is the only Houze sender and is synthetic-canary-only. Arena does not report to Houze and must not assume Houze venues, passports, or hardware. Event Mode is a **rented-gym proof** that can later report into Houze without being Houze.

---

## 3. Reuse map

### Reuse as-is (thin shells only)

| Canonical system | Arena consumes via |
|------------------|--------------------|
| Auth / RLS / athlete-coach assignment | Existing session + policies; new Arena tables add policies, do not rewrite old ones |
| Capture + Grade + analyze | Just Lift / Perfect Rep / Flight / Launch / Beat Drop start attempts then route into Grade (or metronome) |
| `scoreRep` + movement profiles | Game score = published analysis metrics + game-specific aggregation |
| Confidence / unpublished low-confidence | No Arena score if analysis is not competition-eligible |
| `challenge_attempts` | Solo attempt row + FK from `arena_match_results` |
| Personal leaderboard / replay breakdown | Private “My Records” and result deltas |
| Metronome + Music Bank | Just Lift MUSIC path + Beat Drop |
| `display_name` + trust settings | Arena public identity |
| Enrollment token hash utilities | Match / room / event invite tokens |
| Design tokens (`src/styles/design-tokens.css`) | Arena visual language — no new palette |
| Empty / loading / error card patterns in game-mode components | Arena shell states |
| Processing Realtime | Optional live scoreboard later; not required for Prompt 1 |

### Reuse with a wrapper (do not copy logic)

| Existing | Wrapper needed |
|----------|----------------|
| `ChallengeAttemptSource` | Map into Arena `measurement_class` (see §5) |
| Training game catalog | Replace hub presentation with Arena game contract + availability state |
| `finalizeTrainingGameAttemptAction` | Keep for Just Lift; Arena match completion must write scores **server-side**, not via client UPDATE |
| Coach certified / review | Input to `camera_verified` — do not invent a second certification |
| ShareCard text copy | Later: signed result card with allowed display fields only |

### Do not reuse as competition truth

| Existing | Why |
|----------|-----|
| `derivePercentilePlaceholder` | Fabricated rank percentile |
| Apocalyptic Training catalog | Theme + proxy movements; not an honest Arena game |
| Athletic Trials as a separate product | Overlay on Phase-1 movements; Arena games should name the real mechanic (Flight, Launch, Perfect Rep) |
| Static achievements module | Later seasons use athletic event-backed achievements |
| `challenge_attempts` UPDATE-self | Insufficient integrity for match scores |
| `TrainingGameScore.videoUrl` | Private playback must stay behind existing signed access |
| Teams table | Coach roster teams ≠ Arena crews (Prompt 9 only, and still not orgs) |

### Keep running in parallel until Arena is proven

- `/app/trials` and `/app/game-modes/*` stay live.
- `/app/metronome` stays live.
- Arena home **links** to Just Lift and Metronome; it does not absorb them in Prompt 1.
- After Just Lift Arena (Prompt 3) is proven, deep-link `/app/arena/games/just-lift` → existing capture/result path. Only then consider redirects from `/app/game-modes/just-lift`.

---

## 4. Arena product architecture

### 4.1 Primary experience (one tap, three verbs)

**PLAY** — choose a game, record an attempt, get a score.  
**CHALLENGE** — compete with someone (async first, same-room later).  
**EVENT** — join or host a local Arena.

A new user should understand this in ten seconds. No onboarding wizard.

### 4.2 Secondary surfaces

| Surface | When | Notes |
|---------|------|-------|
| Games | Prompt 1+ | Cards with availability state. Never show unfinished games as live. |
| Rankings | Prompt 7 | Friends/recent opponents + local event. **No unrestricted global public board.** |
| My Records | Prompt 1 snapshot; Prompt 7 full | Comparable-key PRs only |
| Recent Matches | Prompt 1 empty; Prompt 4+ real | Compact W/L, not a feed |
| Seasons | Prompt 9 | After Event Mode works |
| Crews | Prompt 9 | Max 8; invite-only; not a friend graph |

### 4.3 Loop

`score → result → improvement cue → rematch`

Gameplay screens: large actions, minimal text, mobile-first. Graphs stay in History/Progress.

### 4.4 Visual

Reuse Vanta tokens (canvas, depth, signal red/green/amber, mono scores). Arena may be slightly more energetic via type, score presentation, countdown, and short record states. Not neon gamer UI. Not childish. Spectator/event displays strip athlete chrome.

---

## 5. Measurement classes

Existing `challenge_attempts.source` describes **how a number was derived**. Arena competition needs a stricter **evidence class**. Do not collapse them.

### 5.1 Canonical Arena classes

| Class | Meaning | Qualifies for |
|-------|---------|----------------|
| `camera_verified` | Camera analysis **published** at high confidence **or** coach-certified. Still camera evidence, not lab hardware. | Comparable camera-verified boards |
| `camera_estimated` | Usable camera/pose/velocity estimate, published, not certified. Includes typical Just Lift pose scores. | Estimated boards only |
| `connected_hardware` | Timing gate, jump mat, force plate, validated machine. **None exist today.** | Hardware boards only |
| `manual` | Athlete- or host-entered number. Never called verified. | Manual boards only, or excluded from ranked play |
| `unavailable` | Missing, failed, low-confidence unpublished, demo, or insufficient video | Shown as unscorable; **no invented score** |

### 5.2 Mapping from current sources

| Current signal | Default Arena class |
|----------------|---------------------|
| Pose analysis, `publishedToAthlete`, confidence high, or coach certified | `camera_verified` **only if** a later explicit verification rule is met; until then treat published pose as `camera_estimated` |
| Pose / velocity published, medium confidence | `camera_estimated` |
| `heuristic` rhythm (metronome taps, weak timing) | `camera_estimated` if timing is local and honest; otherwise `unavailable` |
| `demo` | `unavailable` for competition |
| `unavailable`, failed analysis, `requiresReview` unpublished | `unavailable` |
| Host typed a score | `manual` |
| Future gate / plate / mat adapter | `connected_hardware` |

**Launch rule (Prompt 2–7):** do **not** label phone-only scores `camera_verified`. Ship `camera_estimated` for automated camera results. Reserve `camera_verified` for a defined later contract (coach certify and/or hardware). This avoids fabricating precision.

Never rank `manual` against `camera_estimated` or `connected_hardware` as the same evidence.

### 5.3 Result validity fields (every Arena result)

Required:

- score (or null if unavailable — **do not coerce to 0 and call it a result**)
- `game_slug`
- `rules_version`
- `scoring_version`
- `measurement_class`
- attempt source (`challenge_attempt_id` and/or `rep_analysis_id`)
- `completed_at`

If required data is missing: no score, no PR, no ranked placement.

---

## 6. Game architecture

Games are **product shells**. They do not own analysis.

```
Arena game definition
  → match (solo | async_duel | live_duel | group | event)
    → player slot
      → challenge_attempt (existing)
        → rep_capture / rep_analysis (existing)
          → scoreRep / rhythm / local react timer
```

### 6.1 Game definition contract (Prompt 6; stub in Prompt 1)

Each game declares:

- `slug`, `name`, `description`, `instructions`
- `equipmentRequirement`
- `scoringModel` (references canonical scorer, not a fork)
- `measurementRequirements`
- `comparableResultKey` factory
- `safetyConstraints`
- `supportedMatchTypes`
- `availability`: `live` | `labeled_future` | `hidden`

Prompt 1 may hardcode two live cards (Just Lift, Metronome) and labeled futures. Do not present Apocalyptic Training as live Arena.

### 6.2 Comparable-result key

Records only compare when all of these match:

`game_slug + rules_version + scoring_version + movement_id + exercise_type + objective + load_class + measurement_class`

Example: Just Lift squat rhythm at 60 BPM, bodyweight, camera_estimated, scoring v1 is **not** comparable to a loaded squat or a manual score.

### 6.3 How each planned game consumes canonical systems

See §9. None of them copy `scoreRep`.

### 6.4 Safety

Just Lift must not default to max-load or 1RM contests. Competition is clean, repeatable movement and performance. Copy and objectives must reinforce that.

---

## 7. Routing proposal

Prefer these routes. Add them incrementally. Do not delete `/app/trials` or `/app/metronome`.

| Route | Phase | Purpose |
|-------|-------|---------|
| `/app/arena` | 1 | Home: PLAY / CHALLENGE / EVENT |
| `/app/arena/play` | 1 | Game picker (or home section deep-link) |
| `/app/arena/challenge` | 1 shell; 4+ real | Challenge entry; later async + party |
| `/app/arena/event` | 1 shell; 8 real | Join/host copy until Event Mode |
| `/app/arena/games/[gameSlug]` | 1 cards; 3 Just Lift | Game home |
| `/app/arena/match/[matchId]` | 2 domain; 4+ UI | Active match |
| `/app/arena/result/[matchId]` | 3+ | Score / PR / rematch |
| `/app/arena/rankings` | 7 | Friends / event / my records |
| `/app/arena/join/[token]` | 4 | Invite redemption |
| `/app/arena/room/[roomId]` | 5 | Party host/participant |
| `/app/arena/room/[roomId]/display` | 5 | TV / projector, no chrome |
| `/app/arena/event/[eventId]` | 8 | Event hub |
| `/app/arena/event/[eventId]/display` | 8 | Event spectator display |

Nav change (Prompt 1 only):

- Replace the current game-mode tab label **Trials** with **Arena**.
- Same slot. Same `FLAGS.gameMode` gate. No extra tab.
- `href`: `/app/arena`.
- Extend `getAthleteTabHub` so `/app/arena*` is the arena/trials hub, **and** keep `/app/game-modes`, `/app/trials`, `/app/metronome` active on that same tab.

Legacy links from Arena Featured Games:

- Just Lift → `/app/game-modes/just-lift` until Prompt 3 ships `/app/arena/games/just-lift`
- Metronome → `/app/metronome`

---

## 8. Database additions required

Prompt 1: **no migration** unless a blocker appears (none identified).

Prompt 2: first Arena migration. Create tables only where `challenge_attempts` cannot represent the concept.

### 8.1 Do not overload `challenge_attempts`

Keep it as the attempt/analysis linkage. Add match tables beside it.

### 8.2 Suggested schema (minimum)

**`arena_matches`**

- `id`
- `game_slug`
- `match_type`: `solo | async_duel | live_duel | group | event`
- `status`: `draft | open | active | complete | cancelled`
- `created_by` → `profiles.id`
- `created_at`, `starts_at` null, `completed_at` null
- `visibility`: `private | participants | event_display` (default `private`)
- `event_id` null
- `room_id` null (Prompt 5)
- `rules_version`, `scoring_version`
- `invite_code_hash` null (short join codes hashed, same as enrollment tokens)
- no video URLs, no legal names, no analysis blobs

**`arena_match_players`**

- `match_id`, `athlete_id`
- `join_status`: `invited | joined | declined | forfeited`
- `seed_order` null
- `final_score` null — **written only by trusted server path**
- `final_rank` null
- `measurement_class` null
- `completed_at` null
- unique `(match_id, athlete_id)`

**`arena_match_results`** (linkage, not a copy of analysis)

- `id`, `match_id`, `athlete_id`
- `challenge_attempt_id` FK → `challenge_attempts` (nullable for React-only later)
- `rep_analysis_id` FK nullable (denormalized convenience; attempt remains source of join)
- `score` nullable
- `measurement_class`
- `scoring_version`, `rules_version`
- `comparable_key`
- `completed_at`
- **never** `video_url` / storage paths / pose JSON

**`arena_invites`** (Prompt 2 if async is in the same migration; otherwise Prompt 4)

- `id`, `match_id`
- `token_hash` (SHA-256, 64 hex; raw token only in URL)
- `short_code_hash` optional
- `created_by`, `expires_at`, `redeemed_at`, `redeemed_by`
- `status`: `pending | redeemed | expired | revoked`
- single-use redemption; replay attacks fail

**Prompt 5 rooms** (not in Prompt 2 unless cheap to reserve FKs)

- `arena_rooms`: host, code hash, format `score_attack | head_to_head`, status, game_slug, capacity (2–12)
- `arena_room_members`
- display route reads a **projection** that strips PII

**Prompt 7–9** (do not create now)

- ranking projections / materialized views
- `arena_events`, host audit log for DQ
- `arena_crews`, `arena_seasons`

### 8.3 Score integrity

- No client UPDATE on `final_score` / `arena_match_results.score`.
- Prefer `security definer` functions in a **non-exposed schema** (Supabase skill: do not put definer functions in `public`) called from server actions with `auth.uid()` checks.
- Idempotent finalize: duplicate submit does not change a completed result.
- Failed / low-confidence analysis → `unavailable`, score null.

### 8.4 Generated types

Update `src/lib/supabase/database.types.ts` in the same Prompt 2 PR as the migration.

---

## 9. Initial game roadmap

### READY / NEAR READY (camera + existing scoring)

| Game | Ready because | Honest limitation |
|------|----------------|-------------------|
| **Just Lift** | Challenges, rhythm, metronome, Music Bank, attempts, personal board, replay | Technique for squat/push-up/lunge is **proxy** Phase-1 scoring; velocity only when present; no 1RM |
| **Perfect Rep** | `scoreRep` + four Phase-1 movements | Launch only on those movements. Do not sell “perfect squat” until a squat profile exists |
| **Flight / Jump** | `basic-jump-takeoff` + `landing-mechanics` | Score takeoff + landing mechanics + repeatability. **Do not show estimated vertical as force-plate height** |
| **Launch / Acceleration** | `first-step-acceleration` + `sprint-mechanics` | Score first-step and sprint mechanics. **Do not claim official 10-yard time** |

### EASY SOFTWARE ADDITIONS

| Game | Approach |
|------|----------|
| **React** | Local visual reaction test: random delay, false-start, multi-round, **median** RT, no network in timing path, persist final result only |
| **Beat Drop** | Bodyweight + existing rhythm/metronome/Music Bank; squat/push-up/lunge/jump **as rhythm contests**, technique only where a real profile exists |
| Other bodyweight/rhythm | Same as Beat Drop; do not invent new analysis |

### HARDWARE-ASSISTED FUTURE (adapters later, do not fake)

- Precision sprint timing (gates)
- Cut / COD (constitution Phase-2+; not Phase-1)
- Cannon
- Force-plate competitions
- Connected cardio machines

Architecture: game definition stays; a future `connected_hardware` adapter fills measurement class without rewriting the game.

### Availability labels for Prompt 1 Featured Games

**Live:** Just Lift, Metronome / Beat training.  
**Labeled future (not operational):** Perfect Rep, Flight, Launch, React, Beat Drop.  
**Hidden from Arena:** Apocalyptic Training.

---

## 10. Social competition model (design only — do not build in Prompt 0–1)

No followers. No DMs. No friend graph. Private by default.

| Mode | Shape | Phase |
|------|-------|-------|
| Solo attempt | `match_type=solo`, one player, attempt linked | 2–3 |
| Async friend challenge | Share link + short code + QR; recipient signs in and returns; W/L/TIE | 4 |
| Same-room / party | Host room, 2–12, QR/code, Score Attack or H2H, big-screen display | 5 |
| Event competition | Temporary host event, open board or qualifier+final | 8 |

Invite UX copy uses **display name** only when sharing is allowed; otherwise first initial or “Athlete”.

Rematch: clone rules, new match id, reverse challenger if useful.

---

## 11. Event mode (design only)

Proof: founder rents a gym, hires a DJ, points a projector at `/app/arena/event/[id]/display`, runs a night with existing Vanta accounts.

Host creates: name, location label, time window, games, capacity, format (`open_leaderboard` | `qualifier_final`), display-privacy defaults.

Join: QR, event code, share link. No pre-existing friends required.

Host dashboard (simple): participants, current game, attempt queue, board, explicit flag/DQ (audited — **cannot silently rewrite canonical analysis**), start/close game, advance finalists, end event.

Spectator display: event name, game, current athlete display name, live score, top board, record alert, up next, optional sponsor slot **in data/UI only**. No nav chrome. No private video. No legal names. Venue-safe audio toggle.

DJ/lighting remain external.

---

## 12. RLS strategy

Follow existing matrix (`docs/VANTA_RLS_MATRIX.md`) and Supabase rules: RLS on every exposed table; `auth.uid()` not `user_metadata`; views `security_invoker`; no definer functions in `public`.

### 12.1 Match access

| Actor | `arena_matches` | players / results | videos / analyses |
|-------|-----------------|-------------------|-------------------|
| Participant | read own match | read own + co-players’ **scores and display identity**, not videos | existing rep RLS only |
| Invitee with valid token | read invitation projection only | cannot read other matches | none |
| Unrelated user | no rows | no rows | none |
| Event host | read/manage own event matches | DQ/flag via audited RPC, not raw score rewrite | none extra |
| Anon spectator display | **no table read**; server or invoker view of public projection | display names + scores only | none |
| Assigned coach | optional read of athlete’s Arena results (align with `challenge_attempts_select`) | no host powers | existing |

### 12.2 Mutations

- Participant may join/forfeit self, not others.
- Host may start/cancel room/event, not write opponent scores.
- Score writes: security-definer / server-only.
- Invite redeem: one-time, hashed token, expiry, athlete must be authenticated.

### 12.3 Public / display projection

A dedicated view or server mapper:

- `display_name` if adult + `profile_sharing_enabled`, else generic label
- score, game, measurement_class, rank
- **never** `full_name`, email, storage paths, `rep_capture_id` leakage into client payloads for display routes

### 12.4 Tests required (Prompt 2+)

Extend patterns from `scripts/challenge-attempts-rls-smoke.mjs`, `src/tests/roster-isolation-rls.test.ts`, `src/tests/invitation-token.test.ts`:

- participant read isolation
- invite redeem + replay attack
- unrelated user 0 rows
- client cannot UPDATE score
- event host cannot rewrite analysis
- minor display defaults
- display route payload has no video URL

---

## 13. Migration strategy

1. **Prompt 1:** zero SQL. Flag-gated routes + nav.
2. **Prompt 2:** `supabase migration new arena_competition_domain` (CLI; do not hand-name timestamps). Local iterate with `db query`, then `db pull` when stable. Advisors + RLS smoke before remote apply.
3. **Do not apply Arena migrations to staging/production** until Prompt 2 tests pass and an operator approves — same bar as the original `challenge_attempts` local-only note.
4. Additive only. No rewrite of `challenge_attempts` CHECK constraints except **adding** measurement-class if we choose a dedicated column on results (preferred on `arena_match_results`, not on attempts).
5. Generate types in the same change.
6. Prompt 5/8 migrations add rooms/events; they FK to `arena_matches`.
7. Forward-only. No drops of game-mode tables.

---

## 14. Phased implementation order

Do not start a later prompt automatically.

| Prompt | Deliverable | Migration? | Stop when |
|--------|-------------|------------|-----------|
| **0** | This plan | No | Plan committed / reviewed |
| **1** | Arena shell + nav rename + home | No | Arena is one tap; Just Lift + Metronome still work |
| **2** | Domain + RLS + repositories | Yes | Match lifecycle + isolation tests |
| **3** | Just Lift as first Arena game | Unlikely | Play → score → PR → rematch path |
| **4** | Async challenge a friend | Maybe invites if not in 2 | Two accounts, two devices |
| **5** | Party mode + display | Yes rooms | Four users Score Attack |
| **6** | Game pack + contract | Unlikely | Honest games, persistent results |
| **7** | Rankings + records + display identity | Maybe projection | No global unrestricted board |
| **8** | Event mode | Yes events + audit | Pop-up gym night is realistic |
| **9** | Crews + seasons | Yes | After 8 works |
| **10** | Production hardening + readiness doc | No features | GO / GO WITH WARNINGS / NO-GO |

---

## 15. Risks

| Risk | Why it matters | Mitigation |
|------|----------------|------------|
| Proxy movement scoring | Users think squat technique is a real squat model | Honest copy; Perfect Rep limited to Phase-1 movements |
| Calling camera scores “verified” | Fabricated precision | Launch as `camera_estimated` |
| Client-updatable `challenge_attempts` | Score tampering | Server-only match result writes |
| Invented percentiles | Already in game result mapper | Do not port |
| Private video leakage on share/display | Trust + youth | IDs only; existing playback auth; scrub tests |
| Minor PII on boards | Legal/trust defaults | Sharing off; no legal names |
| Game mode flag off in production | Arena invisible | Keep gated until Prompt 10 |
| Live camera off | “Record” may mean upload | Match current Grade behavior; don’t promise live |
| Realtime fragility in party mode | Dropped live updates | Persist first; poll; Realtime optional |
| Scope creep (feed, DMs, betting, Houze venue) | Constitution + this plan | Explicit non-goals |
| Dual hubs (`/game-modes` vs `/arena`) | Confusion | Link, don’t delete; prove Arena first |
| Constitution vs Arena | Product is coach-first, not arcade | Arena stays athletic, restrained, secondary to Grade |
| React timing on slow devices | Unfair scores | Local clock only; document device variance as estimated |
| Event host rewriting scores | Integrity | Audited DQ only |

---

## 16. Files expected to change (by phase)

### Prompt 0 (this phase)

- `docs/VANTA_ARENA_MASTER_PLAN.md` (this file)

### Prompt 1 — shell

- `src/config/brand.ts` (nav label Arena)
- `src/components/nav/athlete-nav.tsx`
- `src/components/nav/athlete-route-active.ts`
- `src/tests/athlete-route-active.test.ts`
- `src/tests/foundation.test.ts` / `vanta-v1-production-contract.test.ts` if they assert “Trials” nav
- `src/app/app/arena/page.tsx` (+ optional `play` / `challenge` / `event` stubs)
- `src/components/arena/*` (home UI)
- Possibly `src/lib/arena/game-availability.ts` (live vs labeled future)

**Do not change:** scoring, migrations, Grade, metronome internals, `/app/trials` beyond remaining functional.

### Prompt 2 — domain

- `supabase/migrations/<timestamp>_arena_competition_domain.sql`
- `src/lib/supabase/database.types.ts`
- `src/lib/arena/*` repositories + measurement mapping + lifecycle
- `src/app/app/arena-actions.ts` (server)
- RLS smoke script + vitest
- `docs/VANTA_RLS_MATRIX.md` (update in Prompt 2, not now)

### Prompt 3 — Just Lift Arena

- `src/app/app/arena/games/just-lift/page.tsx`
- Result presentation wrapping existing finalize + replay
- Comparable-key helper
- Links into existing Grade / metronome / challenge templates

### Prompt 4+

- Invite redeem routes, QR (new dependency only if needed), room/event pages, rankings, production readiness doc

---

## 17. Prompt 0 gates

This phase is documentation only.

| Gate | Result |
|------|--------|
| Existing tests / new tests / type-check / lint / build | **Not run** — no implementation |
| RLS implications | Documented; **no schema change** |
| Files changed | `docs/VANTA_ARENA_MASTER_PLAN.md` |
| Migrations created | **None** |
| Test totals | Unchanged |
| Unresolved limitations | See §15 and the honesty notes in §2.6 / §9 |

---

## 18. Unresolved limitations (honest)

- Phone-only Vanta **cannot** produce force-plate jump height, official sprint times, or verified 1RM. Arena games that need those wait on hardware adapters.
- Just Lift bodyweight lifts do not have dedicated movement models; rhythm is the honest competition core today.
- Automated camera analysis depends on client MediaPipe; insufficient clips must remain unscorable.
- There is no social graph, no QR stack, no Arena match table, and no event host role yet.
- `FLAGS.gameMode` defaults off; Arena will not appear in closed-beta unless the flag is on.
- Coach-first constitution still applies: Arena must not become an arcade or a fake athleticism score.

---

*Stop here. Prompt 1 (Arena shell) is the next implementation phase and must be started explicitly.*
