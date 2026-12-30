# Release gates and device tests (Vanta live games)

A live game moves to the next stage only when every gate for that stage is met.
Each gate is checked by a person and written down with the date.

## Gate 1: ready for a preview test

- [ ] The branch passes `npm run type-check`, `npm run test`, `npm run lint` and
      `npm run build`.
- [ ] The movement contract fixtures pass (`src/tests/movement-contract.test.ts`).
- [ ] The Vercel preview for the commit built.
- [ ] The Preview environment has `NEXT_PUBLIC_ENABLE_GAME_MODE`,
      `NEXT_PUBLIC_ENABLE_LIVE_CAMERA` and `NEXT_PUBLIC_ENABLE_LIVE_MOVEMENT_GAMES`
      set to `true`, then the preview was rebuilt.

## Gate 2: phone test on the preview

Test with an adult account whose age band is 18 or over, and once with an
account under 18.

| Check | iPhone Safari | Android Chrome | Laptop Chrome |
| --- | --- | --- | --- |
| The camera prompt asks for the camera only, never the microphone | | | |
| Under-18 account sees touch play and no camera prompt | | | |
| Still reading finishes standing 6 to 8 feet back | | | |
| Lean left and right each register once, without flicker | | | |
| Jump registers as up; a dip before the jump does not register as down | | | |
| Squat registers as down after a short hold | | | |
| A second person walking behind does not take over | | | |
| Walking out of view pauses or restarts the round, with no extra move on return | | | |
| Locking the phone or switching apps turns the camera light off | | | |
| Leaving the screen turns the camera light off | | | |
| Collapse Runner: 60 s run, lives and score look right, practice board only | | | |
| Move on Cue: 6 rounds, false start and wrong move show, practice board only | | | |
| React page: Tap plays as before; Body shows only for an adult account | | | |
| Body: step left, step right and jump each register as the cue's direction | | | |
| Body: moving during the wait, or leaning into the cue, shows Too early | | | |
| Body: stepping out of view after the cue shows Lost you; the round is not timed | | | |
| Body: Visual + tone plays the tone with the cue | | | |
| Body: pause, resume, exit and screen lock leave the camera light off when stopped | | | |
| Body results card shows every count and the camera-estimated label | | | |
| Body times feel plausible next to a stopwatch video (no accuracy claim) | | | |
| Live Beat: click track plays in time, reps counted, nothing saved | | | |
| The phone stays smooth (no long freezes) for a full game | | | |
| Form coach (Grade live camera, side view): shows only for an adult account | | | |
| Form coach: under-18 or no age group shows no coach text | | | |
| Form coach: cues are short, readable mid-set, and not every second | | | |
| Form coach: a front view says it needs a clearer view instead of cueing | | | |
| Form coach: stepping out of view clears the cue | | | |
| Form coach: the camera prompt still asks for the camera only | | | |
| Form coach: the recorded clip grades the same with the coach on or off | | | |
| Form coach: no freezes while recording a full set | | | |
| Live Beat v2: under-18 account sees the blocked message, no camera prompt | | | |
| Live Beat v2: clicks heard in time (also with Bluetooth headphones) | | | |
| Live Beat v2: squat, jump, side step each count once per rep at 2 to 3 m | | | |
| Live Beat v2: on-beat reps read as on time next to a side video with the click | | | |
| Live Beat v2: partial squat and same-side step are not counted | | | |
| Live Beat v2: a call or other app's sound pauses; Resume counts in again | | | |
| Live Beat v2: walking out of view drops the rep; locking the phone turns the camera off | | | |
| Live Beat v2: readable at 2 to 3 m; reduced motion stops the ring moving | | | |
| Live coach (both coach switches on): jump, side view, one cue at a time, not every rep | | | |
| Live coach: jump from the front says it needs the side view, with no cue | | | |
| Live coach: landing, front 45 view, cues only after a full landing | | | |
| Live coach: stepping out of view or a second person behind gives no cue | | | |
| Live coach: with the experimental switch off, jump and landing say still being tested | | | |
| Live coach: sprint and first step say live feedback isn't available | | | |
| Live coach: Speak cues talks, stops on lock or camera stop, no microphone prompt | | | |
| Live coach: Vibrate pulses on Android; the choice is hidden where unsupported | | | |
| Live coach: Silent shows no cues; the summary still shows after the set | | | |
| Live coach: the summary's reps read match a side video count (20 reps) | | | |
| Live coach: the recorded clip grades the same with the coach on or off | | | |
| Live Beat v2: Just Lift home shows the Live Beat card only for adults with the switch on | | | |
| Voice lab (lab switch on): opens for adults only; never shows a microphone prompt | | | |
| Voice lab: every command has a tap button; Stop and Cancel ask for a tap on Confirm | | | |
| Live voice: not testable until Guy approves it (voice-commands.md section 10) | | | |

## Gate 3: merge

- [ ] Gate 2 passed on both phones.
- [ ] The pull requests are reviewed and merged in branch order.
- [ ] CI passed on `main` after each merge.

## Gate 4: production

- [ ] Guy's yes to turn `NEXT_PUBLIC_ENABLE_LIVE_MOVEMENT_GAMES` on for
      Production, and a redeploy.
- [ ] One live game played on the production site on a phone.
- [ ] The adults-only rule still holds. Before a public launch, the database
      lock on the age band (see the blockers in [README.md](README.md)) is in
      place or Guy has accepted the risk in writing.
