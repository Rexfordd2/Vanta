# Vanta Arena — Production Readiness

> **Prompt 10 audit.** 15 September 2026.  
> **Scope:** Prompts 1–9 only. No new product features.  
> **Flag:** Arena remains behind `NEXT_PUBLIC_ENABLE_GAME_MODE` (`FLAGS.gameMode`, default **false**). Closed-beta Vanta does not require this flag.

**Recommendation: GO WITH WARNINGS**

Use this for a **flag-gated, invite-only gym proof** with enrolled athletes. Do **not** treat Arena as an unrestricted public competition product, and do not claim hardware-verified or official times.

Turn this into **NO-GO** if any of the following are true:

- `FLAGS.gameMode` would ship **on** in default production without an explicit operator decision
- Arena migrations `20260915041607` through `20260915190012` are not applied on the target database
- Operators need public self-serve signup, a 10+ person synthetic event drill, or live two-athlete RLS proof before first gym night
- Athletes will treat phone scores as official jump height, 10-yard time, or lab-verified results

---

## 1. Implemented

| Area | What shipped |
|------|----------------|
| Arena shell | Bottom-nav slot renamed Arena. Home: Play / Challenge / Event, plus Crews and Season. Legacy `/app/trials` and `/app/game-modes/*` remain. |
| Solo play | `/app/arena/play` → pack games. Just Lift: start, capture via Grade, finalize, PR banner, rematch, challenge CTA. |
| Game pack | Just Lift, Perfect Rep, Flight, Launch, React, Beat Drop marked `live`. |
| Match domain | `arena_matches`, players, results, invites. `challenge_attempts` stays the attempt row. Scores written through `arena_finalize_match_result`. |
| Friend challenge | Result → share link/QR → `/challenge/[secret]` → login → redeem → play → WIN/LOSS/TIE → “Run it back” issues a new invite. |
| Same-gym party | Create room, QR/`/party/[code]`, Score Attack (2–12), poll + optional Realtime, ranked board, chrome-free `/display`. |
| Event mode | Host event, QR/`/event/[code]`, open board or qualifier/final, flag/DQ without score rewrite, spectator display, champion/podium. No cash prizes. |
| Rankings | Opponents you actually competed with, event boards, personal records. **No public global leaderboard.** |
| Crews | Max 8, hashed invite, one active membership, leave/disband. Fair contribution: two scorers, best four, 40% cap. |
| Seasons | 84-day platform season, eligible games, individual + crew standings, athletic achievements only. |
| Identity | Display label uses `display_name` only when 18+ and `profile_sharing_enabled`. Otherwise **Athlete**. Legal names and videos stay off boards. |
| Measurement | Phone analysis launches as `camera_estimated`. Manual and unavailable do not rank. Comparable keys include game, rules, scoring, class, extras. |

---

## 2. Not implemented

| Item | Status |
|------|--------|
| Public self-serve signup | Closed. Invitation required. Journey “sign up” is operator invite + enrollment. |
| 10+ synthetic event participants | No seeder, bots, or dummy members. Capacity allows 10–48 **real** accounts. |
| Live two-athlete / two-coach Postgres RLS smoke for Arena tables | Contract tests only. Live matrix in `docs/RLS_AND_DATA_ACCESS_SMOKE.md` was not executed in this audit (no multi-account credentials). |
| Arena-specific rate limits on preview/join RPCs | Enrollment invites are limited. Arena `arena_preview_*` is granted to `anon` with **no** durable rate limit. |
| Server-derived match scores | Finalize checks attempt **ownership**, then stores **client-supplied** `p_score` / class after `buildValidArenaResult`. Athletes cannot rewrite others’ rows; they can inflate their own. |
| Instant rematch with the same opponent | Rematch shares a **new** challenge. No auto-requeue. |
| Connected hardware | Flight/Launch adapters exist with `available: false`. No force plate, jump mat, or timing gate. |
| `camera_verified` launch path | Reserved. Phone pose is not promoted to verified. |
| Athlete Houze venues, passports, prize payouts | Explicitly out of scope. |
| Social feed, DMs, friend graph, wagering, battle pass, fantasy | Not built. |
| Arena Playwright E2E | None. Proof journeys are unit/SQL-contract + limited public-browser checks. |
| Failed analysis → `unavailable` match row | Failed attempts stay unpublished and often **do not** finalize a match result. Party/event “everyone scored” can stall. |
| Default production `gameMode=true` | Must stay **false** unless an operator turns it on. |

---

## 3. Validated games

All six pack games are `availability: "live"` and phone-playable. “Validated” here means **wired through the Arena contract with honest limitations**, not lab-validated output.

| Game | Contest | Phone measurement | Ranked class |
|------|---------|-------------------|--------------|
| Just Lift | Rhythm and/or movement on a working load | Camera + rhythm | `camera_estimated` |
| Perfect Rep | Canonical `scoreRep` on Phase-1 movements | Camera | `camera_estimated` |
| Flight | Jump **mechanics** quality | Camera | `camera_estimated` |
| Launch | First-step / sprint **mechanics** | Camera | `camera_estimated` |
| React | Five-round median tap time | On-device clock | `local_device` |
| Beat Drop | Rhythm to a beat | Camera + rhythm | `camera_estimated` |

Just Lift copy forbids max-out / 1RM contests. React is explicitly “this phone’s clock,” not a gate.

---

## 4. Measurement limitations

- Phase-1 truth is **mechanics quality**. Jump takeoff is not force-plate height. Sprint is not an official 10-yard. Landing is not verified drop height.
- Squat / push-up / lunge technique still map through **proxy** Phase-1 profiles (landing- or sprint-mechanics). Arena copy must keep saying that.
- Low-confidence and unpublished analysis do not become competition scores. Missing measurements stay `null` / `unavailable` — they are not coerced to 0 and ranked.
- Demo sources are `unavailable` for competition.
- Manual entry does not sit on the same board as camera or hardware.
- Comparable keys split boards when rules, scoring version, movement, load, BPM, or measurement class differ.
- Client MediaPipe + sidecar still feed camera scores. WASM failure routes to review, not invented metrics.

See also `docs/VANTA_CV_VALIDATION_MATRIX.md` and `src/lib/arena/measurement-class.ts`.

---

## 5. Hardware-required future games

**None are required for live play.** Future adapters (all `available: false`):

| Game | Adapter | Would fill | Class |
|------|---------|------------|-------|
| Flight | Force plate, jump mat | `jump_height_cm` | `connected_hardware` |
| Launch | Timing gate | `official_10yd_s` | `connected_hardware` |
| Launch | Validated multi-camera | `official_10yd_s` | `camera_verified` |

Until those exist, Flight and Launch are phone movement contests only.

---

## 6. Journey audit

Cross-cutting: `FLAGS.gameMode` must be on; athletes must already be enrolled; capture/analysis must succeed.

### Journey A — Solo · **READY (code)** / **UNPROVEN live**

Sign in (invite-created account) → Arena → Play → Just Lift → upload/analyze → finalize → PR on result and My Records.

Not executed end-to-end in a browser this audit: no athlete session. Covered by Just Lift domain/shell tests and home snapshot tests.

### Journey B — Friend Challenge · **READY (code)** / **UNPROVEN live**

A: result → challenge → hashed share URL/QR. B: open `/challenge/[secret]` → sign in (signup closed) → accept → play → match resolves → rematch share.

Public invalid-code page verified. Two-account accept/play/resolve **not** executed.

### Journey C — Same Gym · **READY (code)** / **UNPROVEN live**

Host creates Score Attack room; capacity allows host + 3 friends; QR join; attempts complete; board updates via 4s poll; final ranking on phone and `/display`.

Public invalid-code page verified. Four-person live session **not** executed.

### Journey D — Pop-Up Event · **PARTIAL**

Host create, QR, qualifiers, leaderboard, final, spectator display, and champion are implemented. **10+ synthetic participants are not.** A real gym night needs 10+ enrolled athletes or this drill is incomplete.

---

## 7. Security posture

| Check | Verdict | Evidence |
|-------|---------|----------|
| Cross-user match access | **PASS (contract)** | Match/result SELECT is host, participant, or assigned coach. Async duels cannot be joined without an invite hash. |
| Private attempt access | **PASS (contract)** | `challenge_attempts` owner/coach only. Finalize rejects foreign attempts. |
| Private videos | **PASS (contract)** | Arena tables store no video URLs. Display RPCs and `arenaProjectionHasPrivateFields` block video/legal-name/email. Rep video still uses `requireAthleteRepAccessOr404`. |
| Invite-token attacks | **PARTIAL** | Only SHA-256 hashes stored. 8-char Crockford codes. **No Arena preview rate limit.** Anon can call preview RPCs. |
| Host privilege escalation | **PASS (contract)** | Rotate, flag, advance, end, disband are host-only. Event audit forbids score rewrite actions. |
| Score mutation | **PARTIAL** | Clients cannot INSERT/UPDATE `arena_match_results` (trigger + grants). Finalize is security definer and idempotent per athlete. **Score value is still client-supplied.** |
| RLS isolation hygiene | **PASS (contract)** | `auth.uid()`, `search_path = public`, leaderboard view `security_invoker`. No `user_metadata` in Arena SQL. |
| Event isolation | **PASS (contract)** | Event SELECT is host/member. Display RPC returns null otherwise. |
| Season board | **WARNING** | `arena_season_competition_rows` returns eligible scores and **athlete UUIDs** to any authenticated caller. Signed-in season board, not public HTML, but wider than Rankings. |
| Public display privacy / minors | **PASS (contract)** | Minors and non-opt-in adults render as **Athlete**. Event generic display uses `Athlete {seed}`. |
| Live multi-account RLS | **NOT RUN** | `npm run audit:rls` passed **core** privacy/roster/enrollment contracts. Arena live A≠B smoke was not run. |

---

## 8. Scoring integrity

| Check | Verdict |
|-------|---------|
| Game versioning | **PASS** — `arena-rules-v1` / `arena-scoring-v1` on matches and results |
| Measurement source | **PASS** — phone → `camera_estimated`; local clock → `local_device`; demo/fail → `unavailable` |
| Comparison compatibility | **PASS** — comparable key includes class and extras |
| Manual vs verified mixed | **PASS** — `canRankArenaResults` / `isLeaderboardEligible` |
| Missing measurements | **PASS** — no invented ranked 0 |
| Low-confidence | **PASS** — adapter `failed`; Arena finalize does not rank |
| Failed analysis | **PARTIAL** — honest unpublished result; may stall match completion |
| Ties | **PASS** — SQL `rank()`; party leaderboard shares rank |
| Duplicate / replayed finalize | **PARTIAL** — match result unique per athlete (replay returns existing). Just Lift can rewrite its **attempt** row on repeat finalize. |
| Duplicate submissions | **PASS** at match-result unique index on `challenge_attempt_id` |

---

## 9. Performance

- Arena home loads **50 personal `challenge_attempts` rows** (scores/metadata, `select *` on that table) plus recent matches. It does **not** load `rep_captures` video blobs or History analytics datasets.
- Rankings separately load up to 80 attempts for personal records.
- Spectator room/event screens poll every **4s**. Realtime is optional; comments state polling is the source of truth. Reconnect should recover on the next poll. **Not live-tested** under packet loss.

---

## 10. QA evidence (this audit)

| Gate | Result |
|------|--------|
| `npm test` | **1308 passed** (133 files), including new `arena-production-hardening.test.ts` |
| `npx tsc --noEmit` | Pass |
| `npm run lint` | Pass (pre-existing unused-var warnings only; none in Arena) |
| `npm run build` | **Pass** (59 pages; Arena crew/season/event/party/challenge routes present) |
| `npm run audit:rls` | Pass (privacy_requests, storage, roster, enrollment). **Not** an Arena live RLS smoke |
| Multi-account browser | **Not executed** — no second enrolled athlete session |
| Desktop public pages | Login, `/signup` (invitation required), invalid `/challenge`, `/party`, `/event`, `/crew` codes render expected closed/invalid copy |
| Mobile viewport (390×844 emulation) | Marketing “More pages” control appears on join pages; invalid-code states still render |
| Keyboard | Login exposes “Skip to main content”, labeled required email/password, Sign In |
| Camera permission denial | **N/A for default Arena** — `FLAGS.liveCamera` is false; capture is upload-first. Live-camera denial was not tested |
| Slow connection | **Not throttled** |
| Refresh / resume | Design: 4s poll. Live reconnect after kill/refresh **not** executed |
| Authenticated Play / Just Lift / room / event host | **Not executed** (login wall) |

Public join pages correctly refuse garbage codes without leaking emails, videos, or legal names.

---

## 11. Known risks

1. **Client-trusted finalize scores** — highest integrity risk for “real” competition. Mitigate before treating boards as official.
2. **No Arena invite rate limits** — preview RPCs are anon-callable. Practical brute-force of 8-char codes is hard; abuse/DoS hygiene is weak.
3. **Season RPC UUID/score fan-out** to every signed-in athlete.
4. **Failed analysis can stall** party/event completion.
5. **Just Lift repeat finalize** can rewrite attempt rows (match row stays idempotent).
6. **Migrations must be applied** on the target Supabase project before any gym night.
7. **Proof journeys A–D were not run with real athletes** in this audit.
8. **Phone scores will be over-read** as hardware numbers unless copy stays in front of athletes and hosts.

---

## 12. Production recommendation

### GO WITH WARNINGS

**Allowed:** closed-beta, invite-only athletes, `FLAGS.gameMode` explicitly enabled in that environment, rented-gym or friend proof, operators who accept camera-estimated / local-device honesty.

**Required before that gym night:**

1. Apply Arena migrations through `20260915190012_arena_crews_seasons.sql`.
2. Keep default production `NEXT_PUBLIC_ENABLE_GAME_MODE` **unset/false** except on the intended Arena host.
3. Keep `NEXT_PUBLIC_DEMO_MODE=false` and live camera off unless separately signed off.
4. Brief hosts: no cash prizes, no official times, qualifier/final is host-driven, spectator display is labels + scores only.

**Do before calling Arena “production-ready” without warnings:**

1. Two-athlete live RLS + challenge redeem + rematch.
2. Four-person Score Attack including `/display` refresh.
3. Hosted event with ≥10 real joiners, qualifier → final → champion on a TV.
4. Server-side score bind to owned `challenge_attempts` metrics.
5. Rate-limit Arena preview/join.
6. Failed-analysis match completion path.

**NO-GO** for public, unrestricted, or hardware-claiming launch on this evidence.
