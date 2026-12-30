# Vanta navigation map

Status: proposal plus the first changes (branch `feat/analysis-studio`, 2026-12-29).
Nothing here removes a route. Every move below is a link change, not a URL change.

## How it works today

Bottom tabs (athlete shell, fixed, max 430px wide):

| Tab | Route | What it holds |
| --- | --- | --- |
| Today | `/app` | Focus card, last result, open session, quick grade by movement |
| Grade | `/app/grade` | Record or upload a clip, angle, then processing and result |
| Arcade (when game modes are on) | `/app/game-modes` | Game modes, Just Lift, events; Arena lives inside |
| History | `/app/progress` | Rep history and trends |

Header: back link, Metronome (`/app/metronome`), Settings (`/app/settings`).

Solo mode (`NEXT_PUBLIC_ENABLE_SOLO_MODE`, off by default): for an athlete with
no team, Today swaps its hero for a solo hub (Grade a movement, Train to music,
Play, Upload a clip) and `/app/start` sets sport, goal and music in 3 taps. See
[docs/solo-mode.md](../solo-mode.md).

Flow after a clip: Grade → `/app/processing/[captureId]` → `/app/result/[repId]` →
Full breakdown (`/app/result/[repId]/breakdown`) or Compare (`/app/compare/[repId]`).

Coach area: `/coach` with Athletes, Insights, Review and Settings.

## What was hard to find

- Rep Analysis (`/app/grade/rep-analysis`) was one small underlined line inside the Grade form.
- Its grade sat about 1.5 screens below the top on a phone, under the setup and a full-height video.
- Breakdown showed a bare "—" when a clip couldn't be graded.
- Pages with no link in: `/app/voice-lab`, `/app/audio-test`, `/app/synthetic-canary`.
  (`/app/history`, `/app/trials` and `/app/capture` are redirects kept for old links, which is fine.)
- Athletic Trials and Apocalyptic Training are mode cards on the Arcade hub, but the Arcade tab
  only shows when `NEXT_PUBLIC_ENABLE_GAME_MODE=true`. With that off, nothing reaches them.
- The whole athlete frame was capped at 430px even on a laptop, so wide layouts never had room.

## Proposed structure

Keep four tabs. Each tab answers one question.

1. **Today**: what should I do now? Focus, last result, the one fix to carry into the next set.
2. **Grade**: how did that rep go? One hub with two clear doors:
   - *Grade a clip* (record or upload, saved to History).
   - *Rep analysis* (on this device, nothing uploaded): the studio with lines on the video,
     a grade per rep, the live graph and the verdict.
   - *Movement lab* (on this device, nothing uploaded): an ideas deck by sport, then any
     movement graded with a letter, a tier, one fix and a personal best
     ([docs/camera/movement-lab.md](../camera/movement-lab.md)). From the lab, the
     *Exercise library* (531 exercises, each one tap from a grade) and *Build a workout*
     ([docs/camera/exercise-library.md](../camera/exercise-library.md)).
   Results, Breakdown and Compare stay as steps under Grade, each with a back link to the step before.
3. **Arcade**: play. Game modes, Just Lift, events, and Arena (Party, Challenge, Crews, Rankings).
4. **History**: how am I trending? Reps, sessions, compare.

Header on every athlete page: back, Metronome, Settings. Settings has a "Labs" group for the
test pages: Audio test always, Voice lab when its switch is on and the account is an adult.
Both pages link back to Settings. The synthetic canary stays internal and unlinked.

Rules for new screens:

- The grade and the one fix are visible without scrolling on a 390 × 844 phone.
- The video stays pinned while the numbers scroll under it.
- Every page deeper than a tab has a back link that names where it goes.
- No new bottom tab; a new area goes inside an existing tab.

## Done on this branch

- Rep Analysis has its own card at the top of Grade (when its switch is on).
- The studio pins the video with the grade on it, and folds the setup into one summary line.
- On a tablet or laptop, the frame widens for the studio only, with the video and panel side by side.
- Settings > Labs links Audio test, and Voice lab when it is on (adults only).
- A test checks that the Arcade hub links Athletic Trials and Apocalyptic Training.
- Breakdown says "Not graded" with a pointer to the reason, instead of "—".
- Sticky headers work again: the athlete frame used `overflow-x: hidden`, which stops sticky
  positioning; it now uses `overflow-x: clip`.

## Left for later (needs Guy's call)

- Turn on `NEXT_PUBLIC_ENABLE_GAME_MODE` wherever the Arcade tab, and with it Athletic Trials and
  Apocalyptic Training, should show.
- Whether Today should show the last Rep Analysis verdict (it is not saved today, by design).
