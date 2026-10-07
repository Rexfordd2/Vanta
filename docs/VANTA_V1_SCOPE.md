# Vanta V1 — Production Scope Contract

> **Status:** Frozen production contract  
> **Authority chain:** `docs/product-constitution.md` remains the product principle source. This document freezes the **exact V1 shippable contract**, reconciled against verified code capabilities in `docs/VANTA_PRODUCTION_BASELINE_2026-07-29.md`.  
> **Phase rule:** Scope and copy only. No new product features are authorized by this freeze.

---

## Canonical product

**Vanta** is a **coach-first movement-correction platform** for football speed-power athletes.

| Role | Who |
|------|-----|
| Buyer | Coach |
| Daily user | Athlete |

**Core promise:** Every rep has direction.

**Problem killed:** Guesswork, delayed feedback, and wasted reps.

---

## Supported V1 movements

Only these four movements are in V1 production scope:

| ID | Name |
|----|------|
| `first-step-acceleration` | First-step acceleration |
| `sprint-mechanics` | Sprint mechanics |
| `basic-jump-takeoff` | Basic jump takeoff |
| `landing-mechanics` | Landing mechanics |

Each movement must keep its own scoring profile, fault set, cue map, and confidence threshold. Scores are **not** cross-movement comparable.

---

## Required result contract

Every analyzed rep that is presented as a valid product result **must** expose:

| Field | Meaning |
|-------|---------|
| Movement-specific score | 0–100 against that movement’s biomechanical profile |
| Confidence | `high` \| `medium` \| `low` |
| Biggest mechanical leak | Primary detected fault |
| One primary coaching cue | Single most important correction |
| Next action | `retry` \| `review` \| `advance` \| `override` |
| Analyzed timestamp | ISO timestamp |
| Optional coach override | Coach can replace/annotate the automated result |

**Code mapping (current domain shape):** `MovementScoringResult` in `src/types/analysis.ts` — `totalScore`, `confidenceRating`, `primaryFault`, `primaryCue`, `nextAction`, `analyzedAt`, plus coach review/override flows.

Low-confidence results **must** be visibly labeled to coach and athlete. Coaches remain the final authority.

---

## Vanta Trials

**Vanta Trials** is the structured **retry and proof-of-improvement** loop.

It is:

- coach-assignable correction cycles against a movement target
- retry until the cue sticks or the session ends
- proof-of-improvement when a target is met

It is **not**:

- an arcade
- a points-for-fun game
- a global leaderboard product

Optional gated surfaces (Just Lift, metronome, Music Bank, other training games) may exist behind `NEXT_PUBLIC_ENABLE_GAME_MODE` / related flags, but **must not obscure** the primary upload → analyze → correct → retry workflow.

---

## V1 product rules (non-negotiable)

1. **Upload-first** is the required production path.
2. **Live camera capture** remains **disabled by default** until separately verified and explicitly enabled.
3. **Rhythm and metronome** tools may remain as optional training utilities.
4. **Just Lift** and **Music Bank** must not obscure the primary correction workflow.
5. **No global leaderboard.**
6. **No generic social feed.**
7. **No universal athleticism score.**
8. **No generic wellness positioning** (recovery/wellness tracker framing is out of V1 positioning).
9. **No claim of automatic AI video analysis** unless uploaded video actually produces pose observations and a valid result.
10. **Coaches remain the final authority** (review + override).
11. **Low-confidence results must be visibly labeled.**
12. **Synthetic or seeded analysis** may exist only in **explicit demo mode** (`NEXT_PUBLIC_DEMO_MODE=true`).

---

## Production path (required)

```
Athlete uploads clip
  → optional client pose extraction (when enabled and successful)
  → hybrid scoring / confidence routing
  → result with required fields
  → low confidence → visible label + coach review queue (when MANUAL_REVIEW_FALLBACK on)
  → coach may override
  → athlete retries (Trials / next action)
```

### Analysis honesty rule

| Condition | Allowed product claim |
|-----------|------------------------|
| Upload + pose observations + valid scored result | Graded / analyzed rep |
| Upload without usable pose / low confidence | Low-confidence / needs coach review — never “precise AI analysis” |
| No video / seeded demo payload | Demo mode only — must be labeled |
| Model-only / stub without real capture | Not a production analysis claim |

---

## In V1 vs out of V1

### In scope (production)

- Coach OS: roster, review queue, override, trends
- Athlete: upload grade path, result, breakdown, compare, progress/history
- Four Phase-1 movements + movement-specific scoring
- Confidence labeling + manual review fallback
- Vanta Trials as correction / proof loop (missions/trials domain)
- Optional rhythm/metronome utilities when flagged
- Billing gated behind flags (not required for core correction loop)

### Explicitly out of V1 positioning / claims

- Global leaderboards and social feed
- Universal athleticism / wellness scores
- Unrestricted exercise catalog as the core product
- Arcade / full gamified fitness platform as the primary surface
- Live camera as the default production capture path (until separately verified)
- Automatic “AI analyzed your video” language without pose + valid result

### Present in codebase but subordinate / gated

Documented so operators do not confuse existence with V1 promise:

| Surface | V1 treatment |
|---------|--------------|
| Live capture UI (`/app/grade` recorder) | Code exists; **contract default = off** until verified |
| Just Lift / training games | Optional; must not lead the product story |
| Music Bank / Spotify / SoundCloud | Optional training utilities |
| Personal attempt history inside Arcade | Private same-challenge history only; not a global social leaderboard or population percentile |
| `/demo` + seeded localStorage | Demo mode only |

---

## Feature-flag defaults (production-safe)

| Flag | Default | V1 intent |
|------|---------|-----------|
| `NEXT_PUBLIC_DEMO_MODE` | `false` | No seeded/synthetic production claims |
| `NEXT_PUBLIC_MANUAL_REVIEW_FALLBACK` | `true` | Coach authority for uncertain reps |
| `NEXT_PUBLIC_BILLING_ENABLED` | `false` | Billing optional |
| `NEXT_PUBLIC_ENABLE_GAME_MODE` | `false` | Optional Arcade / Just Lift not required for core Vanta Trials loop |
| `NEXT_PUBLIC_CLIENT_POSE` | `true` | Prefer pose from upload path when available |

---

## Acceptance checklist

Before calling a build “Vanta V1 production”:

- [ ] README and marketing match this contract (upload-first, coach-first, four movements, no wellness/athleticism/global leaderboard claims)
- [ ] Demo mode is off on the deploy (`deployment.demoModeSetting === "false"`)
- [ ] Every published result shows score, confidence, leak, cue, next action, timestamp
- [ ] Low confidence is visible
- [ ] Coach override path works
- [ ] No navigation to a global leaderboard
- [ ] Live camera is not marketed or default-enabled until verification is complete

---

*Frozen with commit message target: `docs: freeze Vanta V1 production contract`*
