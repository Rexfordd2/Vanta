# Rexford — Production Beta Capture Pipeline QA

**Environment:** https://vanta-beta.vercel.app  
**Deploy:** `54706e9` (Capture Manifest migration applied)  
**Owner:** Rexford (real device required)

## Before you start

- Use your beta athlete account (not coach/admin).
- Film in a well-lit space with full body visible (head to ankles).
- Each clip should be under 30 seconds.

## 1. Grade — live capture

1. Open `/app/grade`.
2. Select **Side** camera angle.
3. Tap **Record live video**.
4. Confirm:
   - Full-screen capture opens.
   - Capture tag is visible (starts with `VANTA-GRADE-`).
   - Joint map / setup indicators appear once camera is live.
   - Quality checklist can be opened.
5. Record a short rep and submit.
6. Confirm: processing → **Rep Result** at `/app/result/[repId]`.
7. On the result page, confirm the capture tag matches the movement you graded.

## 2. Grade — upload

1. Open `/app/grade`, pick camera angle.
2. Upload a short MP4/MOV from camera roll.
3. Confirm upload progress → processing → result.
4. Note the capture tag on the result screen.

## 3. Game Mode — Just Lift

1. Open `/app/game-modes` → **Just Lift** → **Squat Tempo Control**.
2. Tap **Start Attempt**.
3. Tap **Launch Capture**.
4. Confirm capture tag includes:
   - `JUSTLIFT`
   - squat challenge token (not jump/acceleration)
   - `60BPM`
   - `SIDE` (or your angle)
5. Record or upload, submit.
6. Confirm result route: `/app/game-modes/result/[attemptId]` (not Grade result).

## 4. Metadata sanity checks

| Challenge | Movement on screen | Tag must NOT contain |
|-----------|-------------------|----------------------|
| Squat Tempo Control | landing mechanics profile | `FIRSTSTEPACC`, `BASICJUMPTAK` |
| First Step Explosion (Trials) | first-step acceleration | `SQUATTEMPO`, squat tokens |
| Explosive Jump Timing | basic jump takeoff | `FIRSTSTEPACC` |

## 5. Poor setup / low confidence

Try one intentionally bad clip (partial body, dark room, or bad angle):

- Quality warning should appear **before** submit when possible.
- Low-confidence Grade result must **not** show fake numeric scores.
- Low-confidence Game attempt must show failed/invalid state and **not** appear on leaderboard or update PB.

## 6. Old rep compatibility

1. Open **History** and open any rep from before this deploy.
2. Confirm `/app/result/[repId]` loads without error even if capture tag is missing.

## Report back

For each flow: **PASS / FAIL**, rep or attempt ID, screenshot if failed, and the capture tag string shown in UI.
