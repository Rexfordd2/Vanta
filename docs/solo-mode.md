# Solo mode

Status: preview testing only. Switch `NEXT_PUBLIC_ENABLE_SOLO_MODE`, off by
default. Nothing changes for coaches. Athletes on a team keep their team Today
screen and get a "Train on my own" card under it (see below).

## Who gets it

A signed-in athlete with no active `team_athletes` row. A coach is only ever
linked through a team, so no team means nobody will review their reps. The
check is one read (`getSoloStatusAction`); any error, a coach or admin role,
demo mode or the switch being off all fall back to the existing flow.

## What changes for them

- **Today** swaps its hero for a solo hub. With nothing saved it shows
  "Set up in 3 taps". Then it shows the sport and goal and these doors, each
  only when its own switch is on: Grade a movement (Movement Lab, adults
  only), Train to music (`/app/metronome`, game mode), Play (Arcade, game
  mode), and Upload a clip (always).
- **`/app/start`** asks sport, goal and music, then opens a first session for
  that sport (a Movement Lab idea, or upload when Movement Lab is off).
  Sports: Football, Basketball, Volleyball, Baseball, Softball, Track, Soccer,
  Strength, Just fitness.
- **Results and breakdown** never say "awaiting coach review" and stop polling
  for a coach. A low-confidence rep reads as a provisional grade with a retry
  cue. History rows say "Provisional grade" or "Couldn't grade".
- **Settings** drops the coach wording and links to the setup.

## Train on my own (athletes on a team)

With the same switch on, an athlete with an active team sees a "Train on my own"
card under the team hero on Today. It offers the same 3-tap setup at
`/app/start` and the same doors (grade a movement, music, play, upload), with
the same Movement Lab adult check. Their results keep the coach review copy,
since they still have a coach.

## What is saved

Sport, goal and music stay in the browser (`localStorage`,
`vanta.solo.profile.v1`). No database writes, no migrations, no new
dependencies. Movement Lab clips stay on the device as before.

## Phone test (preview)

Set these for **Preview** in Vercel, then redeploy the preview:

- `NEXT_PUBLIC_ENABLE_SOLO_MODE=true`
- `NEXT_PUBLIC_ENABLE_MOVEMENT_LAB=true` (Grade a movement door)
- `NEXT_PUBLIC_ENABLE_GAME_MODE=true` (Train to music and Play doors)

Use an adult athlete account that is not on any team.

1. Open Today. The solo hub shows with "Set up in 3 taps".
2. Tap it, pick a sport (try Volleyball), a goal and a music vibe.
3. The first session shows that sport's drill. Tap "Film it and get graded",
   film a few reps, and check you get a grade and one fix.
4. Back on Today, the hub shows your sport and the doors.
5. Upload a clip from Grade. On the result, there is no coach review wording,
   and a shaky clip says "Provisional grade".
6. Open Settings. There is no coach wording and a "Set up" link.
7. Sign in with an athlete on a team: Today looks as it did, with a "Train on
   my own" card under the hero. Its Set up in 3 taps opens `/app/start`.
