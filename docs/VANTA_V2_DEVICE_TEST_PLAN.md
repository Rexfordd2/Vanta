# Vanta V2 real-phone test plan

> Plan only; nothing here has been run. It unblocks the rows marked NOT TESTED or BLOCKED in
> `VANTA_V2_ACCEPTANCE_REPORT.md` section 4 (devices and performance) and gate B of
> `VANTA_V2_RELEASE_PLAN.md`. Emulation alone doesn't establish camera reliability, so every row
> here is on a physical phone.

## 1. Where to test

- The Vercel preview of `feat/vanta-v2-motion-capture-engine`, never production.
- V2 needs `NEXT_PUBLIC_ENABLE_V2_MOTION_CAPTURE=true` and the game screens need
  `NEXT_PUBLIC_ENABLE_GAME_MODE=true`, set for the **Preview** environment only. Setting them is a
  Vercel settings change: **Founder decision.** Production ignores the V2 flag either way.
- A test athlete account and a test coach account assigned to that athlete, on the preview's
  database. No real athletes' data.
- Each test is run twice: once with the V2 flag on and once with it off, to confirm V1 behaviour
  is unchanged when it's off.

## 2. Phones

| Slot | Example | Browser | Why |
|---|---|---|---|
| iPhone, recent | iPhone 15 or 16 | Safari | Main iOS target |
| iPhone, older | iPhone 11 or 12, iOS 17 | Safari | Slower GPU, older WebCodecs support |
| Android, recent | Pixel 8 or Galaxy S23 | Chrome | Main Android target |
| Android, mid-range | Galaxy A-series or Pixel 6a | Chrome | Typical athlete phone, less memory |

Record for each: model, OS version, browser version, free storage, battery level at start.

## 3. Tests and pass criteria

### Capture

| # | Test | Pass |
|---|---|---|
| C1 | Upload a 10 s, 60 fps side-view squat from the camera roll on `/app/grade` | Analysis finishes; V2 tracks ≥ 90% of frames with the whole body in frame; no error screen |
| C2 | Same with a 20 s clip and a 4K clip | Finishes or abstains with a plain reason; no crash or frozen tab |
| C3 | A clip with the athlete partly out of frame | Partial frames set aside and labelled; no invented values |
| C4 | Portrait and landscape versions of the same movement | Same depth verdict both ways |
| C5 | Live camera record (only if the live camera flag is on for preview) | Records, then analyses as C1; camera permission prompt behaves |
| C6 | Lock the phone or switch apps during analysis, then come back | Resumes or fails with a retry option; nothing half-saved |
| C7 | Airplane mode during upload | Clear error; retry works once back online |

### Performance (on C1's clip, three runs each)

| # | Measure | Record | Proposed pass |
|---|---|---|---|
| P1 | Model start-up time | seconds, V1 and V2 | V2 ≤ V1 + 2 s |
| P2 | Time from upload to result | seconds, V1 and V2 | ≤ 1.5 × clip length on the recent phones |
| P3 | Peak tab memory | Safari Web Inspector or Chrome remote debugging | No reload or crash on the mid-range phone |
| P4 | Battery used for 10 analyses | % | ≤ 5% on the recent phones |
| P5 | Phone temperature | warm or hot after 10 analyses | No thermal warning |

### Result screens (V2 flag on)

| # | Test | Pass |
|---|---|---|
| R1 | Vanta Vision: play at 1×, ½×, ¼×; step frames; toggle each overlay | Overlays stay on the athlete; gaps drawn gray; no stutter that hides the overlay |
| R2 | Vanta Ghost: personal best, previous attempt, correction illustration | Reference lines up at rep start and bottom; opacity slider works |
| R3 | Correction card after a retry of the same movement and view | Shows the check, before and now with ±, and an outcome; seek buttons jump to the miss |
| R4 | Correction card after a retry from a different view | Says the attempts can't be compared |
| R5 | Coach view of the athlete's rep | Coach can pick a target and a decision; both say session only |
| R6 | Each Arcade camera game result and each Arena camera result | Shows that game's result, metrics and proof; no number for anything unmeasured |
| R7 | A Beat Drop clip recorded with the metronome audible | Beat markers line up with the clicks within about one frame |

### Exports

| # | Test | Pass |
|---|---|---|
| E1 | Export the annotated MP4 at each of the three sizes | Saves to Photos or Files; plays in the phone's own player with overlays |
| E2 | Share the MP4 to a messaging app the tester uses | Plays on the receiving phone |
| E3 | Download each PDF report (one-page, coach, before and after, weekly, Arena) | Opens in the phone's viewer; one-page report fits one page |
| E4 | Print one PDF | Print theme readable on paper |

### Boundaries

| # | Test | Pass |
|---|---|---|
| B1 | V2 flag off on preview | No V2 card, export or result appears; V1 result unchanged |
| B2 | Signed out, open a result link | Sent to sign-in; nothing shown |
| B3 | Signed in as another athlete, open the test athlete's result link | Not shown |
| B4 | Arena result with V2 on | Ranked value and prize eligibility the same as with V2 off |

## 4. Recording the results

One row per phone per test, kept in the private bench repository next to the corpus results:

| Phone | OS / browser | Test | Flag | Result (PASS, FAIL, BLOCKED) | Numbers | Notes | Screen recording |
|---|---|---|---|---|---|---|---|

Screen recordings of failures go in the private repository only. Results then replace the NOT
TESTED rows in `VANTA_V2_ACCEPTANCE_REPORT.md` section 4.

## 5. What this needs from the founder

1. A yes to set the two flags for the Vercel Preview environment only.
2. Access to the four phone slots (own phones, testers' phones or a device lab; a paid device lab
   is a **Founder decision**).
3. About 2 hours per phone for one tester, or about 1 hour once the Tier 1 recording session is
   happening, since the same phones record the corpus.
