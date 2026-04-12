# Vanta — Product Constitution

> This document is the single source of truth for what Vanta is, who it serves, and what it must never become. All product decisions must be consistent with it. If a feature prompt conflicts with this document, the constitution wins.

---

## 1. What Vanta Is

Vanta is a **coach-first movement correction platform** for football speed-power athletes.

Coaches record athlete reps. Vanta analyzes each rep and returns an immediate, actionable correction. Coaches review, override, and send feedback. Athletes retry and improve. Every session generates proof of progress.

**Core line:** Every rep has direction.

**The problem Vanta kills:** Guesswork, delayed feedback, and wasted reps.

---

## 2. Who It Serves

| Role | Person | Primary Surface | Emotional need |
|------|--------|-----------------|----------------|
| **Buyer** | Coach | Desktop / tablet | Certainty |
| **Daily user** | Athlete | Mobile | Confidence |

Coaches feel **amplified**, not replaced.  
Athletes feel **seen and improving**, not judged.

### Wedge Market

Phase 1 target: **football speed-power athletes** — wide receivers, defensive backs, running backs, linebackers, safeties at high school, JUCO, and D2/D3 collegiate level.

---

## 3. What Vanta Is Not

- Not a generic AI fitness app
- Not a consumer wellness tracker
- Not a gamified arcade experience
- Not a replacement for the coach
- Not a platform that produces fake "athleticism scores"
- Not built around vibes-based feedback ("Great job!")

These are anti-patterns. Any feature that drifts toward them must be rejected.

---

## 4. Brand Identity

| Attribute | Value |
|-----------|-------|
| **Name** | Vanta |
| **Game Mode** | Vanta Trials |
| **Core Line** | Every rep has direction. |
| **Brand Feel** | Weapon first. Lab second. Movement third. |
| **Tone** | Precise, direct, credible. No hype. No fluff. |
| **Palette** | Near-black (#0A0A0A base), signal red (#E63946), signal green (#2A9D8F) |
| **Typography** | Clean sans-serif, mono for data/scores |

The visual identity should feel like **military-grade precision software**, not a consumer fitness app.

---

## 5. Movement Domain

### Phase 1 Movements (required)

| ID | Name | Category |
|----|------|----------|
| `first-step-acceleration` | First-Step Acceleration | Speed/Power |
| `sprint-mechanics` | Sprint Mechanics | Speed |
| `basic-jump-takeoff` | Basic Jump Takeoff | Power |
| `landing-mechanics` | Landing Mechanics | Power/Stability |

Each movement must have:
- A **movement-specific scoring profile** (not a generic score)
- A defined set of **biomechanical fault patterns**
- A defined set of **coaching cues** mapped to each fault
- A defined **confidence threshold** below which analysis is visibly flagged as uncertain

### Phase 2+ Movements (planned, not yet built)

- Change of Direction (COD) — lateral cut, 45° plant
- Hip hinge — loaded and unloaded
- Broad jump
- Resisted acceleration (sled/band)
- Reactive start (stimulus-triggered)

---

## 6. Rep Analysis Contract

Every analyzed rep **must** return exactly these fields. No exceptions.

```typescript
interface RepAnalysisResult {
  repId: string;
  movementId: MovementId;
  score: number;             // 0–100, movement-specific meaning
  confidence: ConfidenceLevel; // "high" | "medium" | "low"
  biggestLeak: FaultId;       // primary detected fault
  primaryCue: CueId;          // single most important correction cue
  nextAction: NextAction;     // "retry" | "review" | "advance" | "override"
  analyzedAt: string;         // ISO timestamp
  coachOverride?: CoachOverride;
}
```

### Confidence Labeling Rules

- `"low"` confidence: **always visible to both coach and athlete**. Never suppress low-confidence results silently.
- `"medium"` confidence: flag with a subtle visual indicator.
- `"high"` confidence: no special labeling needed.

Low-confidence reps enter the **manual review queue** when `MANUAL_REVIEW_FALLBACK` is enabled.

---

## 7. Coach Experience Principles

1. Coach sees the full rep data — score, fault, cue, confidence.
2. Coach can **override** any analysis result with a reason.
3. Coach-created cue or fault notes are stored and fed back into future session summaries.
4. Coach dashboard is **desktop-first** but responsive.
5. Coach is never "replaced" — they are the final arbiter of every correction.

---

## 8. Athlete Experience Principles

1. Athlete sees their score, the single biggest leak, and the primary cue.
2. Interface is **mobile-first**. Assume portrait orientation on a phone during sessions.
3. Feedback is immediate (< 5 seconds from upload to result display target).
4. Low-confidence results are shown, not hidden — but framed as "still being reviewed."
5. Progress proof: athletes must be able to see score trend across sessions.

---

## 9. Vanta Trials

Vanta Trials is the **skill loop** inside the product — a structured retry cycle that reinforces the correction.

It is **not** a childish arcade mode. It is not points-for-fun. It is not a leaderboard.

Trials are missions where an athlete must hit a target score on a specific movement within a session window. Completion generates a "Proof of Improvement" artifact.

### Trial Structure

- Each trial targets one movement
- Trial has a target score threshold
- Athlete submits reps until threshold is met or session ends
- Coach can assign, modify, or cancel a trial
- Completion state: `pending` → `in-progress` → `complete` | `expired`

---

## 10. Scoring Philosophy

- Scores are **movement-specific**, not cross-movement comparable
- A 78 on First-Step Acceleration means something different than a 78 on Landing Mechanics
- Scores reflect **execution quality against biomechanical standards**, not effort
- No composite "athleticism score" is ever shown
- Score breakdown must show which biomechanical components contributed

---

## 11. Feature Flags

| Flag | Purpose | Default |
|------|---------|---------|
| `DEMO_MODE` | Bypasses auth/data; surfaces seed reps and demo coach view | `false` |
| `MANUAL_REVIEW_FALLBACK` | Routes low-confidence reps to manual coach review queue | `true` |
| `BILLING_ENABLED` | Gates paid plan features | `false` |

Flags are typed in `src/config/feature-flags.ts` and overridable via environment variables.

---

## 12. Technical Architecture

```
src/
├── app/                    # Next.js App Router — route segments only
│   ├── (athlete)/          # Mobile-first athlete experience
│   ├── (coach)/            # Desktop-first coach experience
│   ├── trials/             # Vanta Trials skill loop
│   └── api/                # Route handlers
├── config/
│   ├── brand.ts            # Brand constants (single source of truth)
│   └── feature-flags.ts    # Feature flag config
├── modules/                # Domain modules (pure product logic)
│   ├── movements/          # Movement registry, IDs, metadata
│   ├── scoring/            # Scoring profiles per movement
│   ├── faults/             # Fault definitions per movement
│   ├── cues/               # Cue library mapped to faults
│   ├── missions/           # Vanta Trials mission definitions
│   └── analysis-adapters/  # Adapters between AI output and domain types
├── types/                  # Shared domain type contracts
├── lib/                    # Framework concerns (Supabase, utils)
└── tests/                  # Test setup and shared test utilities
```

### Technology Stack

| Concern | Choice |
|---------|--------|
| Framework | Next.js 15 App Router |
| Language | TypeScript (strict) |
| Styles | Tailwind CSS + shadcn/ui |
| Auth / DB / Storage | Supabase |
| Validation | Zod |
| Charts | Recharts |
| Tests | Vitest + Testing Library |

---

## 13. Non-Negotiables (Checklist)

Before any feature ships, verify:

- [ ] No generic "athleticism score" surfaces anywhere
- [ ] Every movement uses its own scoring profile
- [ ] Every rep result includes: score, confidence, biggest leak, primary cue, next action
- [ ] Low-confidence analyses have visible UI labels
- [ ] Coaches can review and override every result
- [ ] Vanta Trials is framed as a skill loop, not a game
- [ ] All new UI is mobile-first for athletes and desktop-friendly for coaches
- [ ] Feature flags gate demo mode, manual review, and billing

---

*Last updated: 2026-04-06 | Phase: Foundation*
