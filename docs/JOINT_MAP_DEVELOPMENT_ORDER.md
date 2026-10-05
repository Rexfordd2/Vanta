# Vanta Joint Map — Evidence-First Development Order

## Goal

Grow the movement arcade without letting feature count outrun measurement truth.

The joint map should work as an evidence engine:

```
capture quality
  -> observability
  -> movement phase
  -> joint-chain relationships
  -> deterministic metrics
  -> confidence
  -> coaching interpretation
  -> progression / next capture
```

The system must spend the least amount of compute, hardware, and operator time required to answer the coaching question accurately enough.

## Source note

The supplied Science2SportsLab Instagram URLs were not retrievable through the current web/browser environment, so this document does **not** claim to reproduce the posts verbatim. The architecture below is grounded in the current Vanta capture/scoring implementation and in measurement-governance principles that can be enforced directly in code. Exact post-specific terminology should be added only after the source captions/slides can be read directly.

## Evidence classes

### Observed

Directly present in the capture or capture metadata:

- keypoint coordinates
- landmark visibility
- camera angle
- frame count
- timestamps
- clip duration
- view support for the movement

### Derived

Deterministic calculations from observed evidence:

- segment orientation
- joint angles
- bilateral differences
- relative displacement
- phase timing
- sequencing
- movement-specific metrics

### Inferred

Coaching interpretation that is not directly measured:

- likely force leak
- likely coordination constraint
- movement strategy classification
- cue selection
- training recommendation

Inferred values must keep provenance back to the observed/derived evidence that caused them.

## Required operating principles

1. **Observe before infer**
   - Unsupported views do not receive normal auto-grades.
   - Poor visibility or insufficient time coverage caps confidence.

2. **Task and phase first**
   - A joint angle is not graded in isolation.
   - Every metric must belong to a movement goal and movement phase.

3. **Chain over joint**
   - Foot-knee-hip-pelvis-trunk and arm-leg relationships carry more meaning than an isolated keypoint.
   - Faults should identify which chain relationship produced the conclusion.

4. **Time series over keyframe**
   - Sequencing requires enough frames and time span.
   - A single attractive frame cannot stand in for timing evidence.

5. **Repeatability before personalization**
   - One rep is an observation.
   - Stable athlete baselines require repeated comparable reps and capture conditions.

6. **Kinematics are not kinetics**
   - Video measures motion proxies.
   - Ground reaction force, joint moments, impulse, RFD, and tissue loading are not directly measured from the current phone-video path.
   - Proxy language must remain explicit.

7. **Progressive precision**
   - Use the cheapest measurement tier that supports the decision.
   - Escalate only when the question cannot be answered adequately at the lower tier.

## Precision ladder

| Tier | Relative cost | Use |
|---|---|---|
| Single-view 2D | Lowest | Planar screening, repeated athlete reps, low-cost arcade |
| Dual-view 2D | Low | Multi-planar questions, occlusion reduction, stronger symmetry checks |
| Multi-camera 3D | Moderate | Decision-critical 3D kinematics |
| Kinetic instrumentation | High | Ground reaction force / joint kinetics / force-time questions |

## Development order

### P0 — Capture observability gate

**Implemented on this branch.**

Before metric extraction, Vanta evaluates:

- movement-specific camera support
- landmark visibility
- frame count
- temporal span

Outcomes:

- **score** — evidence is strong enough for normal scoring
- **review** — metrics may be calculated, but confidence is capped below auto-publish
- **recapture** — automated metric scoring is refused

### P1 — Phase segmentation

Define deterministic phase events for each Phase-1 movement.

First-step acceleration:

- set
- first movement
- launch/toe-off
- first contact

Sprint mechanics:

- contact
- stance
- toe-off
- swing/frontside
- next contact

Basic jump takeoff:

- countermovement
- reversal
- propulsion
- takeoff

Landing mechanics:

- pre-contact
- initial contact
- peak absorption
- stabilization

### P2 — Joint-chain evidence graph

Add provenance-aware nodes:

- landmark observation
- segment vector
- joint angle
- phase event
- temporal relationship
- bilateral comparison
- movement metric
- fault hypothesis
- coaching cue

Every derived or inferred node should be traceable to its inputs.

### P3 — Temporal mechanics

Add only when capture sampling supports them:

- angular velocity
- event timing
- segment sequencing
- contact/flight proxies
- rate-of-change features

No temporal score should publish when timestamp coverage is inadequate.

### P4 — Repeatability and personal baseline

Build athlete-specific distributions from comparable captures:

- normal range
- variability
- left/right stability
- session-to-session trend confidence
- response to cue/intervention

Population targets remain reference ranges, not a replacement for personal baselines.

### P5 — Dual-view precision mode

Add side + front/rear-45 capture for metrics that are weak in a single plane.

This should come **before** expensive 3D infrastructure.

### P6 — Calibrated 3D

Add only when a product question requires true 3D kinematics and a validation dataset is available.

Do not market the current single-camera engine as lab-grade 3D biomechanics.

### P7 — Kinetic instrumentation

Integrate force plates, timing systems, or load sensors only when the required variable is genuinely kinetic.

Examples:

- measured force
- impulse
- rate of force development
- force-time asymmetry
- joint kinetics

### P8 — Arcade expansion

A new movement does not ship until it has:

- preferred/fallback/unsupported views
- phase definitions
- required landmark set
- observability rules
- metric provenance
- confidence/no-score conditions
- linked fault/cue logic
- validation fixtures
- repeatability test plan

## Cost-control rules

- Reuse stored pose sidecars instead of rerunning pose inference.
- Cache derived evidence by video hash + model/version.
- Keep the screening pass deterministic and local where possible.
- Run expensive precision analysis only after a cheaper pass identifies a question that needs it.
- Version thresholds and scoring models so old captures can be reprocessed when the engine improves.
- Spend validation budget before adding decorative AI layers.
- Grow the arcade only after the shared evidence infrastructure is reusable.

## Non-goals

- Medical diagnosis.
- Injury prediction from unsupported video proxies.
- Lab-grade force claims from video-only capture.
- Universal “perfect” joint angles independent of task, phase, athlete, and camera view.
