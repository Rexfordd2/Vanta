# Velox → Vanta Decisions

> Decision log for what the original Velox / early-platform vision retained, deferred, or rejected for **Vanta V1**.  
> Pair with `docs/VANTA_V1_SCOPE.md` and `docs/product-constitution.md`.

---

## Origin vision retained

These ideas remain part of Vanta’s identity and V1 intent:

| Theme | How it shows up in V1 |
|-------|------------------------|
| **Rhythm** | Optional metronome / beat-sync training utilities; not the primary correction path |
| **Movement awareness** | Per-rep fault + cue so athletes know what changed |
| **Biomechanics** | Movement-specific scoring profiles and fault libraries for the four Phase-1 movements |
| **Athlete motivation** | Immediate direction, retry loops, visible proof of improvement |
| **Adaptive training** | Next action + coach-assigned Trials based on leaks and confidence |
| **Proof of progress** | History/trends, Trials completion, coach-certified overrides |

---

## Deferred (not V1)

Kept as possible later phases; **not** part of the V1 production promise:

| Deferred item | Why deferred |
|---------------|--------------|
| **Global leaderboards** | Competes with coach-first correction; invites arcade/social drift |
| **Social feed** | Out of wedge; privacy and coaching-control risk |
| **Broad consumer wellness** | Dilutes football speed-power coaching wedge |
| **Unrestricted exercise catalog** | V1 is four movements with real biomechanical contracts |
| **Full gamified fitness platform** | Just Lift / training games stay optional and gated |
| **Community identity system** | Team/coach graph is enough for V1; no public athlete network |

---

## Rejected for V1

Hard rejects — do not ship, market, or imply:

| Rejected claim / behavior | Reason |
|---------------------------|--------|
| **Fake precision** | Scores and cues must reflect confidence and available observations |
| **Unsourced body-type claims** | No anthropometric or body-type prescriptions without validated input |
| **Unsupported market claims** | No “AI automatically analyzes every video” without pose + valid result |
| **Coach replacement** | Coach review and override are mandatory product authority |
| **Automated results without valid input** | Seeded/synthetic analysis only in explicit demo mode; production requires upload (and usable signal for honest grading) |

---

## Naming decisions

| Term | Decision |
|------|----------|
| **Vanta** | Product name |
| **Vanta Trials** | Canonical skill / proof loop name |
| **Just Lift** | Optional gated training-game surface; must not lead marketing or primary nav story when game mode is off |
| **Music Bank** | Optional utility; subordinate to correction workflow |
| **Coach OS** | Coach dashboard framing (review, roster, trends) |

---

## Capture path decision

| Path | V1 decision |
|------|-------------|
| **Upload-first** | Required production path |
| **Live camera** | Disabled by default until separately verified; may exist in code but is not the V1 default promise |
| **Demo / seed analysis** | `NEXT_PUBLIC_DEMO_MODE=true` only; must be labeled |

---

## Reconciliation notes (constitution ↔ code)

From the production baseline audit:

- Constitution architecture sketch (`(athlete)/(coach)/trials`) differs from App Router (`app/`, `coach/`, `app/game-modes/*`) — **product meaning wins**; folder names are implementation detail.
- Live capture is implemented in code while README previously denied it — **V1 contract** sets upload-first + live off-by-default; remaining code enablement is a known gap until a later verification phase.
- Brand/marketing “readiness” / wellness-adjacent copy is **aligned away** from V1 positioning (movement correction, not wellness tracker).
- Personal / in-mode leaderboard previews inside gated games are **not** a global leaderboard product and must not be marketed as one.

---

*Use this file when a feature prompt resurrects Velox-era scope. If it is listed under Deferred or Rejected, do not implement it as V1.*
