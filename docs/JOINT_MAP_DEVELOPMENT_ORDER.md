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

**Implemented as non-scoring video-derived proxies on this branch.**

Vanta now derives timestamped phase events for every Phase-1 movement. These events carry confidence, source frame/timestamp, method, and evidence notes. They are intentionally **not** treated as force-platform events and do **not** yet change the legacy metric scoring windows.

Current phase events:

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

**Implemented as a provenance/context spine on this branch.**

Current behavior:
- capture series is observed evidence;
- phase events and temporal features are derived evidence;
- every current Phase-1 metric has an extractor-exact landmark/chain contract;
- metric nodes cite the capture series as their source because the current formulas still use legacy full-clip/fixed windows;
- phase IDs are retained as **interpretive context**, not falsely presented as metric inputs;
- force-like video metrics carry explicit claim guards;
- the graph exposes minimum and optional precision measurement tiers.

The long-term graph can expand to:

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

**Implemented as non-scoring diagnostics/features on this branch.**

Current outputs:
- phase-to-phase interval proxies in milliseconds;
- frame count and temporal span;
- median frame interval;
- approximate sampling rate;
- maximum frame gap;
- timestamp jitter classification;
- usable / review / insufficient temporal quality.

These values are attached to evidence provenance, but they do **not** affect athlete scores yet. Contact/takeoff intervals remain video-derived proxies.

Next P3 validation work:
- compare proxy event timestamps with human-labeled frame events;
- where available, compare contact/takeoff events with timing/force instrumentation;
- establish movement/device-specific timing error distributions;
- only then migrate selected metric formulas to validated phase-aware windows.

No temporal score should publish when timestamp coverage is inadequate.

### P4 — Validation corpus, then repeatability and personal baseline

Before changing scores, build a labeled validation corpus for camera angle, phase-event error, landmark visibility, and metric repeatability. Then reuse Vanta's existing session/trend infrastructure to build athlete-specific distributions from comparable captures:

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


## Current implementation boundary

As of this branch:

- **Live scoring changed:** capture observability can cap confidence or refuse automated scoring when evidence is inadequate.
- **Live scoring not changed:** phase events, evidence-graph context, temporal intervals, and precision-tier recommendations do not alter metric formulas or weights.
- **Current metric provenance:** exact landmark dependencies were audited against `landmark-extractor.ts`; phase events are context until a metric is explicitly migrated and validated.
- **Cost planner:** Vanta can choose score now, coach review, same-tier recapture, or a higher precision tier. A bad phone capture is retried cheaply before hardware escalation.
- **Arcade rule:** shared evidence contracts should mature before adding more movement-specific scoring logic.
