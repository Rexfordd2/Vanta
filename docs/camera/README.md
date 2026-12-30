# Camera integration status (Vanta)

Last checked: 2026-12-28. Read this first before working on live camera games.
Related: [movement engine v2](movement-contract-v2.md), [movement contract v1](movement-contract-v1.md),
[decisions](decisions.md), [release gates and device tests](release-gates.md).
GameSpeed keeps the same set of documents in `docs/camera/`.

## How to read the status columns

Each level is separate. A later level is never claimed from an earlier one.

1. **Code**: the code is on the branch named.
2. **Tests**: the full automated checks passed (`npm run type-check`,
   `npm run test`, `npm run lint`, `npm run build`).
3. **Preview built**: Vercel reported a successful preview build for that commit.
   This does not say which switches the preview has on.
4. **Preview checked**: someone opened the preview with the switches on and the
   game played.
5. **Phone checked**: played on a real phone (iPhone Safari and Android Chrome).
   Browser emulation does not count.
6. **Production**: on main, released, and checked live.

## Status

| Work | Branch (commit) | Code | Tests | Preview built | Preview checked | Phone checked | Production |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Live camera capture fixes (PR #32) | `main` (9be3474) | yes | yes | yes | reported by Guy 12-26 | reported by Guy 12-26 | flag reported on by Guy 12-26; not checked here |
| Collapse Runner (adults beta, practice) | `feat/collapse-runner` (65c2d1c) | yes | yes, 1,560 tests | yes | no | no | no |
| Move on Cue (adults beta, practice) and Live Beat (nothing saved) | `feat/move-on-cue` (74b7bb4) | yes | yes, 1,577 tests | yes | no | no | no |
| Movement contract v1, closest-person pick, flaky test fix, these docs | `feat/movement-contract-v1` (edc369d) | yes | yes, 1,592 tests | yes | no | no | no |
| Movement engine v2: one camera hook for all live games, joint map loop fix, tracker retry, local diagnostics | `feat/movement-engine-hardening` (69c9ce3) | yes | yes, 1,647 tests | yes | no | no | no |
| React Tap or Body, body reaction trials, shared timing judge ([body-reaction-trials.md](body-reaction-trials.md)) | `feat/body-reaction-trials` (9dc43be) | yes | yes, 1,727 tests | yes | no | no | no |
| Live form coach on the Grade live camera, adults only, text only ([live-form-coach.md](live-form-coach.md)) | `feat/live-form-coach` | yes | yes, 1,748 tests, made-up frames only | after push | no | no | no |
| Live Beat v2 for Beat Drop and Just Lift: squat, jump, side step to a click, adults only, nothing saved ([live-beat.md](live-beat.md)) | `feat/live-beat-arena` | yes | yes, 1,793 tests, made-up frames only | after push | no | no | no |
| Live coach engine on the Grade live camera: rep-aware cues, optional speech or vibration, set summary; jump and landing experimental only ([live-coach-engine.md](live-coach-engine.md)) | `feat/live-coach-engine` | yes | yes, 1,839 tests, made-up frames only | after push | no | no | no |
| Voice commands (roadmap step 7): shared voice interface, fake adapter, tap alternatives, voice lab; microphone off ([voice-commands.md](voice-commands.md)) | `feat/voice-commands` | yes, live microphone disabled | yes, synthetic commands only | after push | no | no | no |
| Ranked camera competition design: taxonomy, pool key, validator, draft migration (not applied) ([../scoring/ranked-camera-competition.md](../scoring/ranked-camera-competition.md)) | `feat/ranked-scoring-design` | design code only, imported by nothing | yes, synthetic data only | after push | no | no | no |
| Rep Analysis: rep-by-rep read of a clip on the device, panel beside the video, coach and AI notes; adults only, nothing uploaded ([rep-analysis.md](rep-analysis.md)) | `feat/rep-analysis` | yes | yes, synthetic pose only | after push | no | no | no |
| Movement Lab: ideas deck and a provisional grade, tier and personal best for any movement, on the device; adults only, nothing uploaded ([movement-lab.md](movement-lab.md)) | `feat/movement-lab` | yes | yes, synthetic pose only | after push | no | no | no |
| Exercise library (531 exercises, each a lab idea) and workout builder by goal, level and intent; saved workouts in the browser only ([exercise-library.md](exercise-library.md)) | `feat/exercise-library` | yes, under the Movement Lab switch | yes, synthetic pose only | after push | no | no | no |

## Branch map

```
main (9be3474)
└── feat/collapse-runner (65c2d1c)      Collapse Runner, shared live movement reader
    └── feat/move-on-cue (74b7bb4)      Move on Cue, Live Beat, use-live-movement-camera hook
        └── feat/movement-contract-v1   contract v1, shared fixtures, these docs
            └── feat/movement-engine-hardening   engine v2, lifecycle fixes, diagnostics
                └── feat/body-reaction-trials    React Tap or Body, timing judge
                    └── feat/live-form-coach     on-screen form cues on Grade
                        └── feat/live-beat-arena  Live Beat v2 in Beat Drop and Just Lift
                            └── feat/diagnostics-report  Copy report on the diagnostics panel
                                └── feat/live-coach-engine  live coach engine on Grade
                                    └── feat/voice-commands  voice interface, fake adapter, voice lab (mic off)
                                        └── feat/ranked-scoring-design  ranked design, draft migration (not applied)
                                            └── fix/release-audit  release audit fixes
                                                └── feat/rep-analysis  Rep Analysis view (off)
                                                    └── feat/analysis-studio  analysis studio layout (PR 48)
                                                        └── feat/movement-lab  Movement Lab (off)
```

Each branch holds the one before it. Merge in this order. CI
(`.github/workflows/ci.yml`) runs only on pushes to `main` and pull requests
into `main`, so only the bottom pull request of the stack gets CI. The others
get a Vercel preview build only. Run the full checks locally on each branch, or
retarget each pull request to `main` after the one below it merges.

Other open pull requests: #28 (Next.js security update) and #27 (stacked on
#28) touch `package.json` and the lockfile. None of the camera branches change
either file. #12 edits the same two capture docs that PR #32 changed.

## Switch inventory

All are build-time `NEXT_PUBLIC_` values, read in `src/config/feature-flags.ts`.
`"true"` or `"1"` turns a switch on. Changing one needs a new build.

| Switch | Default | Gates |
| --- | --- | --- |
| `NEXT_PUBLIC_ENABLE_GAME_MODE` | off | the whole Arena (`/app/arena`) |
| `NEXT_PUBLIC_ENABLE_LIVE_CAMERA` | off | live camera capture on the grade screen; needed for live games |
| `NEXT_PUBLIC_ENABLE_LIVE_MOVEMENT_GAMES` | off (added on `feat/collapse-runner`) | Collapse Runner, Move on Cue, Live Beat. On only when live camera is also on (`liveMovementGamesEnabled()`) |
| `NEXT_PUBLIC_ENABLE_REACT_BODY_INPUT` | off (added on `feat/body-reaction-trials`) | the Body choice on the React game page; also needs live movement games |
| `NEXT_PUBLIC_ENABLE_LIVE_FORM_COACH` | off (added on `feat/live-form-coach`) | on-screen form cues on the Grade live camera, adults only; also needs live camera (`liveFormCoachEnabled()`) |
| `NEXT_PUBLIC_ENABLE_LIVE_BEAT` | off (added on `feat/live-beat-arena`) | Live Beat v2 in Beat Drop and Just Lift; also needs live movement games (`liveBeatEnabled()`) |
| `NEXT_PUBLIC_ENABLE_LIVE_COACH_ENGINE` | off (added on `feat/live-coach-engine`) | the live coach engine in place of the v1 form coach; also needs the form coach and live camera (`liveCoachEngineEnabled()`) |
| `NEXT_PUBLIC_ENABLE_LIVE_COACH_EXPERIMENTAL` | off (added on `feat/live-coach-engine`) | lets unvalidated exercises (jump, landing) give live feedback; preview testing only |
| `NEXT_PUBLIC_ENABLE_VOICE_LAB` | off (added on `feat/voice-commands`) | the preview voice lab at `/app/voice-lab`, adults only; fake adapter, never the microphone |
| `NEXT_PUBLIC_ENABLE_VOICE_COMMANDS` | off (added on `feat/voice-commands`) | reserved for live voice; does nothing while `LIVE_MICROPHONE_APPROVED` is false |
| `NEXT_PUBLIC_ENABLE_REP_ANALYSIS` | off (added on `feat/rep-analysis`) | Rep Analysis at `/app/grade/rep-analysis` and its Grade link, adults only; experimental exercises also need `NEXT_PUBLIC_ENABLE_LIVE_COACH_EXPERIMENTAL` |
| `NEXT_PUBLIC_ENABLE_MOVEMENT_LAB` | off (added on `feat/movement-lab`) | Movement Lab at `/app/grade/movement-lab`, its library and builder pages, and its Grade card, adults only; bests and saved workouts kept in the browser only |
| `NEXT_PUBLIC_CLIENT_POSE` | on | pose tracking in the browser for capture |
| `NEXT_PUBLIC_DEMO_MODE` | off | demo data; live games stay hidden in demo mode |

A preview needs all three of game mode, live camera and live movement games set
for the Preview environment to show the live games.

## Where the camera rules live

- **Microphone and camera policy:** `next.config.ts` sends
  `Permissions-Policy: camera=(self), microphone=(), geolocation=(), payment=(self)`.
  The microphone is blocked for the whole site. Live games ask for the camera
  with `audio: false`.
- **Adults only:** `src/lib/arena/adult-beta-access.ts`. A live game opens only
  when the athlete's `settings.age_band` is `18_plus`. Unknown or under 18 sees
  touch play instead. The server checks again before saving
  (`loadAdultBetaAccess` in `src/app/app/arena-pack-actions.ts`).
- **Scores:** live games save with `score_authority = 'practice'`. The database
  check `challenge_attempts_score_authority_check` allows `legacy`, `pending`,
  `server_analysis`, `server_local_device`, `server_copy` and `practice`, and
  only `server_*` scores can enter Arena results (migration
  `20261007200000_arena_prize_integrity.sql`, confirmed on the live database
  2026-12-27). Live Beat saves nothing.
- **Camera life:** `src/components/arena/use-live-movement-camera.ts` is the one
  camera loop for Collapse Runner, Move on Cue and Live Beat (engine v2 branch).
  It stops the camera on stop, screen hidden, page left, camera ended and
  unmount, and closes the tracker. See [movement engine v2](movement-contract-v2.md).

## What contract v1 changed in the live games

- **Move on Cue** now reads moves through the contract's event detector: a squat
  counts after a 200 ms hold but is timed from when it started, a dip before a
  jump no longer counts as down, and moves are 250 ms apart at least. Before,
  any squat counted on its first frame, so a dip before a jump could be judged a
  wrong move. Move on Cue is practice only, so no official score changed.
- **All live games** read the closest person when the tracker finds two, and a
  moment out of view no longer leaves an old lean behind.
- **The tracker loader** imports MediaPipe once for every load. This also fixed
  a test (`live-camera-signoff`) that failed now and then when two loads ran at
  once in the test runner.
- **Collapse Runner** keeps its own 0.25 s duck rule, and **Live Beat** keeps
  counting a rep each time the squat starts, because both are game rules, not
  move events.

## Known blockers

| Blocker | Why it matters | Who can clear it |
| --- | --- | --- |
| Age band is self-set | `athlete_profiles.settings` can be updated by the athlete (policy `athlete_profiles_update_self`, no column limit, no trigger), so `age_band` can be changed by the athlete. The adults-only gate trusts it. A database lock needs a migration. | Guy (deferred on 12-22) |
| No phone test of the live games | Collapse Runner, Move on Cue and Live Beat have only automated tests | Guy, on a preview with the three switches on |
| Preview switches unknown | The Vercel environment can't be read from here | Guy |
| Production not checked from here | The production site can't be reached from the build environment | Guy |
| Live form coach not phone checked | Built on made-up frames at Guy's ask of 12-27; cue rate and timing need an adult phone test | Guy, on a preview with live camera and form coach switches on |
| Live coach engine not validated | No exercise has phone evidence for live form feedback; jump and landing stay experimental behind their own switch | Guy, on a preview with both coach switches on (see live-coach-engine.md) |
| Live voice not approved | Guy picked sound level only on 12-28. Shout on Cue is built on fake levels in the voice lab; the microphone stays off until he reviews it and approves the header change and LIVE_MICROPHONE_APPROVED in writing (voice-commands.md, last section). | Guy |

## Remaining queue, in order

1. Movement contract v1 in both apps, with shared fixtures (done), then
   movement engine v2 and lifecycle hardening (done, draft pull request).
2. Draft pull requests for the passing branches, bottom first.
3. Guy's phone test of Collapse Runner, Move on Cue and Live Beat on a preview.
4. Merge in branch order after review, then turn the live games switch on for
   Preview, then Production, one step at a time.
5. Live form coach: built (draft pull request); phone test with an adult account next.
   Live coach engine: built on top (draft pull request); per-exercise validation in live-coach-engine.md.
6. A slow-phone guard for live games: engine v2 reads less often when the
   tracker is slow; check on a low-end phone with diagnostics on.
7. Database lock on the age band (needs Guy's yes and a migration).
8. Voice commands: built with the microphone off (draft pull request). Live
   voice only after Guy's written decision in voice-commands.md section 10.
   Guy picked sound level only (12-28); the loudness drill comes next, mic still off.
9. Ranked camera competition: design and draft migration ready for review
   (docs/scoring/). Camera games stay practice until it is approved, applied on
   staging and checked. The repository is three migrations behind the live
   database; fix that first.
10. Shout on Cue (sound level only): built on fake levels on branch
    feat/loudness-drill; microphone off. Next is Guy's review in the voice lab.
