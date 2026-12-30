# Exercise library and workout builder

Status: on `feat/exercise-library`, behind the Movement Lab switch
(`NEXT_PUBLIC_ENABLE_MOVEMENT_LAB`, off by default). Adults only, never in demo
mode. Nothing is uploaded; saved workouts stay in the browser.

## What it is

- **Exercise library** at `/app/grade/movement-lab/library`: 531 exercises in
  seven categories (Speed, COD and agility, Power, Upper strength, Lower
  strength, Trunk, Mobilization and activation). Search, filter by category,
  level, intent and camera fit, and tap **Grade it** to open the exercise in
  Movement Lab.
- **Workout builder** at `/app/grade/movement-lab/builder`: pick a goal, a
  level, an intent, a time (20, 30, 45 or 60 minutes) and the kit at hand. It
  lays out a session in training order (warm-up, speed and agility, power,
  strength, trunk, mobility, cool-down) with sets and reps, a Swap button on
  each exercise, Shuffle, and Save on this device.
- Every library exercise is a Movement Lab idea with the id `ex-<exercise id>`.
  The lab page takes it as `?idea=ex-...`, so any exercise can be filmed and
  graded by the general grader.

## Where the list came from

The exercise sheet Guy supplied on Dec 30 2026 ("OTA U Ex Database", three
tabs). The newest tab, "Edits Needs", is the source. Its red review notes were
stripped, repeats and a heading row dropped, and typos fixed (for example
"Crossack Squat" was a repeat of Cossack Squat). The sheet's video links and
QA notes are not in the app. The cleaned rows are in
`src/lib/exercise-library/catalog-data.ts`.

## How each exercise is graded

`src/lib/exercise-library/catalog.ts` maps every exercise to one of about 50
grading profiles (sprint start, pogo, broad jump, squat, hinge, plank hold,
rotation, stretch, and so on). A profile sets the lab kind (reps, hold, power,
flow), the camera view, the measure weights and targets, and a one-line
filming tip.

Camera fit says how much the phone can honestly grade:

| Fit | Count | Meaning |
| --- | --- | --- |
| Camera graded | 278 | The movement itself is graded. |
| Partly graded | 224 | The body is graded but not the ball, bar or sled, or the athlete leaves the frame. The tip says which part. |
| Hold timer | 29 | Stretches and neck work: only time held and stillness. |

## Levels, kit and intent are estimates

Level (Beginner, Intermediate, Advanced), equipment and intent come from rules
on each exercise's name and group, not from a coach's rating. They live in one
place in `catalog.ts` so a coach can correct them. Current split: 184
Beginner, 238 Intermediate, 109 Advanced.

## Builder rules

- Kit buckets: bands; dumbbells, kettlebells and plates; med ball; box, bench
  and hurdles; pull-up bar; barbell, trap bar and landmine; cable, Swiss ball
  and gym machines; sled and strongman kit; partner or ball. Bodyweight and a
  wall are always in. "DB/BB" names need either; band or cable work needs one.
- Never above the chosen level. The chosen level comes first, one below next.
- Exercises whose main intent matches come first. Recovery uses mobility only.
- Main exercises by time: 3, 4, 6 or 8. Warm-ups and cool-downs stay at
  Beginner level and match the session's body region. Cool-downs are holds.
- Each exercise appears once. The same choices and seed give the same
  workout; Shuffle picks a new seed.
- Saved workouts: `localStorage` key `vanta.workouts.v1`, up to 20. No tables.

## Not in this slice

- Coach review of levels, kit and intent.
- Specialist graders for the most-used exercises, with validation clips.
- Syncing saved workouts across devices (needs a table: Guy's yes).
- Rankings or rewards for workouts beyond the lab's personal bests (needs
  Guy's yes on any new table or shared board).

## Phone checklist (preview)

With `NEXT_PUBLIC_ENABLE_MOVEMENT_LAB=true` on Preview and an adult account:

1. Movement lab shows **Exercise library** and **Build a workout** cards.
2. Library: search "split squat"; filter Power and Advanced; tap Grade it on
   Back Squat and film a few reps from the side.
3. Builder: Speed, Intermediate, Explosive, 30 min, Box. It starts with a
   warm-up and ends with stretches. Swap one, Save, and it shows under Saved on
   this device.
