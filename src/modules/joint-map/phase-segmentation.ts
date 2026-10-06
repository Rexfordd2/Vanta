import type { LandmarkFrame, LandmarkPoint } from "@/modules/analysis-adapters/types";
import type { AnalysisCameraAngle } from "@/types/analysis";
import type { MovementId } from "@/types/movements";
import { getJointMapMovementContract } from "./movement-contracts";
import { jointMapViewConfidenceMultiplier } from "./observability";
import type {
  JointMapCaptureInput,
  JointMapPhaseEvent,
  JointMapPhaseSegmentationResult,
} from "./types";

type NullableSeries = Array<number | null>;

function clamp(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function point(frame: LandmarkFrame, name: string): LandmarkPoint | undefined {
  return frame.landmarks[name];
}

function midpoint(
  a: LandmarkPoint | undefined,
  b: LandmarkPoint | undefined
): LandmarkPoint | null {
  if (!a || !b) return null;
  return {
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    visibility: ((a.visibility ?? 0.5) + (b.visibility ?? 0.5)) / 2,
  };
}

function jointAngle(
  a: LandmarkPoint | undefined,
  b: LandmarkPoint | undefined,
  c: LandmarkPoint | undefined
): number | null {
  if (!a || !b || !c) return null;
  const baX = a.x - b.x;
  const baY = a.y - b.y;
  const bcX = c.x - b.x;
  const bcY = c.y - b.y;
  const dot = baX * bcX + baY * bcY;
  const magnitude = Math.sqrt(
    (baX * baX + baY * baY) * (bcX * bcX + bcY * bcY)
  );
  if (magnitude === 0) return null;
  return (
    Math.acos(Math.max(-1, Math.min(1, dot / magnitude))) *
    (180 / Math.PI)
  );
}

function meanKneeAngle(frame: LandmarkFrame): number | null {
  const left = jointAngle(
    point(frame, "left_hip"),
    point(frame, "left_knee"),
    point(frame, "left_ankle")
  );
  const right = jointAngle(
    point(frame, "right_hip"),
    point(frame, "right_knee"),
    point(frame, "right_ankle")
  );
  if (left == null && right == null) return null;
  if (left == null) return right;
  if (right == null) return left;
  return (left + right) / 2;
}

function midpointSeries(
  frames: LandmarkFrame[],
  leftName: string,
  rightName: string,
  axis: "x" | "y"
): NullableSeries {
  return frames.map((frame) => {
    const mid = midpoint(point(frame, leftName), point(frame, rightName));
    return mid ? mid[axis] : null;
  });
}

function frameVisibility(
  frame: LandmarkFrame,
  landmarkNames: string[]
): number {
  if (landmarkNames.length === 0) return 0;
  const total = landmarkNames.reduce(
    (sum, name) => sum + (point(frame, name)?.visibility ?? 0),
    0
  );
  return total / landmarkNames.length;
}

function eventConfidence(
  movementId: MovementId,
  frame: LandmarkFrame,
  landmarkNames: string[],
  cameraAngle: AnalysisCameraAngle | undefined,
  baseConfidence: number
): number {
  return clamp(
    baseConfidence *
      frameVisibility(frame, landmarkNames) *
      jointMapViewConfidenceMultiplier(movementId, cameraAngle)
  );
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1]! + sorted[middle]!) / 2
    : sorted[middle]!;
}

function finiteValues(series: NullableSeries): number[] {
  return series.filter((value): value is number => value != null && Number.isFinite(value));
}

function rangeOf(series: NullableSeries): number {
  const values = finiteValues(series);
  if (values.length === 0) return 0;
  return Math.max(...values) - Math.min(...values);
}

function argMax(
  series: NullableSeries,
  start = 0,
  end = series.length
): number | null {
  let bestIndex: number | null = null;
  let bestValue = -Infinity;
  for (let index = Math.max(0, start); index < Math.min(end, series.length); index += 1) {
    const value = series[index];
    if (value != null && Number.isFinite(value) && value > bestValue) {
      bestValue = value;
      bestIndex = index;
    }
  }
  return bestIndex;
}

function argMin(
  series: NullableSeries,
  start = 0,
  end = series.length
): number | null {
  let bestIndex: number | null = null;
  let bestValue = Infinity;
  for (let index = Math.max(0, start); index < Math.min(end, series.length); index += 1) {
    const value = series[index];
    if (value != null && Number.isFinite(value) && value < bestValue) {
      bestValue = value;
      bestIndex = index;
    }
  }
  return bestIndex;
}

function derivative(series: NullableSeries, frames: LandmarkFrame[]): NullableSeries {
  return series.map((value, index) => {
    if (index === 0 || value == null) return null;
    const previous = series[index - 1];
    if (previous == null) return null;
    const deltaMs = frames[index]!.timestampMs - frames[index - 1]!.timestampMs;
    if (!Number.isFinite(deltaMs) || deltaMs <= 0) return null;
    return ((value - previous) / deltaMs) * 1000;
  });
}

function speed2d(
  xSeries: NullableSeries,
  ySeries: NullableSeries,
  frames: LandmarkFrame[]
): NullableSeries {
  const xVelocity = derivative(xSeries, frames);
  const yVelocity = derivative(ySeries, frames);
  return xVelocity.map((xValue, index) => {
    const yValue = yVelocity[index];
    if (xValue == null || yValue == null) return null;
    return Math.sqrt(xValue * xValue + yValue * yValue);
  });
}

function smooth3(series: NullableSeries): NullableSeries {
  return series.map((value, index) => {
    if (value == null) return null;
    const neighborhood = [series[index - 1], value, series[index + 1]].filter(
      (candidate): candidate is number =>
        candidate != null && Number.isFinite(candidate)
    );
    return (
      neighborhood.reduce((sum, candidate) => sum + candidate, 0) /
      neighborhood.length
    );
  });
}

function localMaxima(
  series: NullableSeries,
  minimumProminence: number,
  minimumSpacingFrames = 2
): number[] {
  const peaks: number[] = [];
  for (let index = 1; index < series.length - 1; index += 1) {
    const previous = series[index - 1];
    const current = series[index];
    const next = series[index + 1];
    if (previous == null || current == null || next == null) continue;
    const prominence = current - Math.max(previous, next);
    if (current >= previous && current >= next && prominence >= minimumProminence) {
      const previousPeak = peaks[peaks.length - 1];
      if (previousPeak == null || index - previousPeak >= minimumSpacingFrames) {
        peaks.push(index);
      } else if ((series[previousPeak] ?? -Infinity) < current) {
        peaks[peaks.length - 1] = index;
      }
    }
  }
  return peaks;
}

function orderedFrames(frames: LandmarkFrame[]): LandmarkFrame[] {
  return [...frames]
    .filter(
      (frame) =>
        Number.isFinite(frame.frameIndex) && Number.isFinite(frame.timestampMs)
    )
    .sort(
      (a, b) =>
        a.timestampMs - b.timestampMs || a.frameIndex - b.frameIndex
    );
}

function buildEvent(
  movementId: MovementId,
  frames: LandmarkFrame[],
  phaseId: string,
  index: number | null,
  confidenceScore: number,
  method: string,
  evidence: string[]
): JointMapPhaseEvent | null {
  if (index == null || index < 0 || index >= frames.length) return null;
  const definition = getJointMapMovementContract(movementId).phases.find(
    (phase) => phase.id === phaseId
  );
  if (!definition) return null;

  const frame = frames[index]!;
  return {
    phaseId,
    label: definition.label,
    frameIndex: frame.frameIndex,
    timestampMs: frame.timestampMs,
    confidenceScore: clamp(confidenceScore),
    evidenceClass: "derived",
    proxy: true,
    method,
    evidence,
  };
}

function finalize(
  movementId: MovementId,
  events: Array<JointMapPhaseEvent | null>,
  extraNotes: string[] = []
): JointMapPhaseSegmentationResult {
  const contract = getJointMapMovementContract(movementId);
  const present = events.filter(
    (event): event is JointMapPhaseEvent => event !== null
  );
  const phaseOrder = new Map(
    contract.phases.map((phase, index) => [phase.id, index])
  );
  present.sort(
    (a, b) =>
      (phaseOrder.get(a.phaseId) ?? 999) - (phaseOrder.get(b.phaseId) ?? 999)
  );

  const timestampsOrdered = present.every(
    (event, index) =>
      index === 0 || event.timestampMs >= present[index - 1]!.timestampMs
  );
  const complete =
    timestampsOrdered &&
    contract.phases.every((phase) =>
      present.some((event) => event.phaseId === phase.id)
    );
  const meanConfidence =
    present.length > 0
      ? present.reduce((sum, event) => sum + event.confidenceScore, 0) /
        present.length
      : 0;

  return {
    movementId,
    events: present,
    confidenceScore: clamp(meanConfidence * (complete ? 1 : 0.75)),
    complete,
    proxy: true,
    notes: [
      "Phase events are video-derived kinematic proxies; Vanta is not claiming force-platform or instrumented ground-contact timing.",
      ...(timestampsOrdered
        ? []
        : ["Detected phase events were not temporally ordered, so segmentation is incomplete."]),
      ...(complete
        ? []
        : ["One or more declared movement phases could not be resolved from the available pose trajectory."]),
      ...extraNotes,
    ],
  };
}

function segmentJumpTakeoff(
  movementId: MovementId,
  frames: LandmarkFrame[],
  cameraAngle?: AnalysisCameraAngle
): JointMapPhaseSegmentationResult {
  const hipY = midpointSeries(frames, "left_hip", "right_hip", "y");
  const hipVelocity = derivative(hipY, frames);
  const kneeAngles: NullableSeries = frames.map(meanKneeAngle);
  const validHip = finiteValues(hipY);

  if (validHip.length < 3) {
    return finalize(movementId, [], ["Pelvis trajectory was not observable enough to resolve jump phases."]);
  }

  const baselineCount = Math.min(3, Math.max(1, Math.floor(frames.length * 0.2)));
  const baseline = median(
    hipY.slice(0, baselineCount).filter((value): value is number => value != null)
  );
  const movementThreshold = Math.max(0.002, rangeOf(hipY) * 0.08);

  let countermovementIndex: number | null = null;
  for (let index = 1; index < hipY.length; index += 1) {
    const value = hipY[index];
    if (value != null && value >= baseline + movementThreshold) {
      countermovementIndex = index;
      break;
    }
  }

  const reversalIndex =
    countermovementIndex == null
      ? null
      : argMax(hipY, countermovementIndex, hipY.length);

  const upwardSpeeds = hipVelocity
    .filter((value): value is number => value != null && value < 0)
    .map((value) => Math.abs(value));
  const upwardThreshold = Math.max(0.03, (Math.max(...upwardSpeeds, 0) || 0) * 0.2);

  let propulsionIndex: number | null = null;
  if (reversalIndex != null) {
    for (let index = reversalIndex + 1; index < hipVelocity.length; index += 1) {
      const velocity = hipVelocity[index];
      if (velocity != null && velocity <= -upwardThreshold) {
        propulsionIndex = index;
        break;
      }
    }
  }

  let takeoffIndex: number | null = null;
  if (propulsionIndex != null) {
    for (let index = propulsionIndex + 1; index < frames.length; index += 1) {
      const kneeAngle = kneeAngles[index];
      const velocity = hipVelocity[index];
      if (kneeAngle != null && kneeAngle >= 150 && velocity != null && velocity < 0) {
        takeoffIndex = index;
        break;
      }
    }
    if (takeoffIndex == null) {
      const upwardMagnitude = hipVelocity.map((velocity) =>
        velocity != null && velocity < 0 ? Math.abs(velocity) : null
      );
      takeoffIndex = argMax(upwardMagnitude, propulsionIndex + 1, frames.length);
    }
  }

  const pelvisLandmarks = ["left_hip", "right_hip"];
  const legLandmarks = [
    "left_hip",
    "right_hip",
    "left_knee",
    "right_knee",
    "left_ankle",
    "right_ankle",
  ];

  return finalize(movementId, [
    buildEvent(
      movementId,
      frames,
      "countermovement",
      countermovementIndex,
      countermovementIndex == null
        ? 0
        : eventConfidence(movementId, frames[countermovementIndex]!, pelvisLandmarks, cameraAngle, 88),
      "pelvis_downward_displacement_onset",
      ["pelvis midpoint moved downward beyond an adaptive within-rep threshold"]
    ),
    buildEvent(
      movementId,
      frames,
      "reversal",
      reversalIndex,
      reversalIndex == null
        ? 0
        : eventConfidence(movementId, frames[reversalIndex]!, pelvisLandmarks, cameraAngle, 92),
      "lowest_pelvis_position",
      ["pelvis midpoint reached its maximum image-y position before upward motion"]
    ),
    buildEvent(
      movementId,
      frames,
      "propulsion",
      propulsionIndex,
      propulsionIndex == null
        ? 0
        : eventConfidence(movementId, frames[propulsionIndex]!, pelvisLandmarks, cameraAngle, 86),
      "upward_pelvis_velocity_onset",
      ["pelvis midpoint changed from loading/reversal into sustained upward velocity"]
    ),
    buildEvent(
      movementId,
      frames,
      "takeoff",
      takeoffIndex,
      takeoffIndex == null
        ? 0
        : eventConfidence(movementId, frames[takeoffIndex]!, legLandmarks, cameraAngle, 72),
      "extension_plus_upward_motion_proxy",
      [
        "video-only takeoff proxy combines continued upward pelvis motion with lower-limb extension",
        "exact foot-off requires ground-contact instrumentation or validated contact detection",
      ]
    ),
  ]);
}

function segmentLanding(
  movementId: MovementId,
  frames: LandmarkFrame[],
  cameraAngle?: AnalysisCameraAngle
): JointMapPhaseSegmentationResult {
  const kneeAngles: NullableSeries = frames.map(meanKneeAngle);
  const kneeVelocity = derivative(kneeAngles, frames);
  const hipX = midpointSeries(frames, "left_hip", "right_hip", "x");
  const hipY = midpointSeries(frames, "left_hip", "right_hip", "y");
  const hipSpeed = speed2d(hipX, hipY, frames);

  const flexionRates = kneeVelocity
    .filter((value): value is number => value != null && value < 0)
    .map((value) => Math.abs(value));
  const flexionThreshold = Math.max(
    20,
    (Math.max(...flexionRates, 0) || 0) * 0.25
  );

  let initialContactIndex: number | null = null;
  for (let index = 1; index < kneeVelocity.length; index += 1) {
    const angularVelocity = kneeVelocity[index];
    if (angularVelocity != null && angularVelocity <= -flexionThreshold) {
      initialContactIndex = index;
      break;
    }
  }

  const preContactIndex =
    initialContactIndex != null ? Math.max(0, initialContactIndex - 1) : null;
  const peakAbsorptionIndex =
    initialContactIndex == null
      ? null
      : argMin(kneeAngles, initialContactIndex, kneeAngles.length);

  let stabilizationIndex: number | null = null;
  if (peakAbsorptionIndex != null) {
    for (let index = peakAbsorptionIndex + 1; index < frames.length - 1; index += 1) {
      const currentSpeed = hipSpeed[index];
      const nextSpeed = hipSpeed[index + 1];
      const currentKneeRate = kneeVelocity[index];
      const nextKneeRate = kneeVelocity[index + 1];
      if (
        currentSpeed != null &&
        nextSpeed != null &&
        currentKneeRate != null &&
        nextKneeRate != null &&
        currentSpeed <= 0.15 &&
        nextSpeed <= 0.15 &&
        Math.abs(currentKneeRate) <= 35 &&
        Math.abs(nextKneeRate) <= 35
      ) {
        stabilizationIndex = index;
        break;
      }
    }
  }

  const legLandmarks = [
    "left_hip",
    "right_hip",
    "left_knee",
    "right_knee",
    "left_ankle",
    "right_ankle",
  ];
  const pelvisLandmarks = ["left_hip", "right_hip"];

  return finalize(movementId, [
    buildEvent(
      movementId,
      frames,
      "pre_contact",
      preContactIndex,
      preContactIndex == null
        ? 0
        : eventConfidence(movementId, frames[preContactIndex]!, legLandmarks, cameraAngle, 68),
      "frame_before_flexion_onset_proxy",
      ["last observable frame before rapid knee-flexion onset"]
    ),
    buildEvent(
      movementId,
      frames,
      "initial_contact",
      initialContactIndex,
      initialContactIndex == null
        ? 0
        : eventConfidence(movementId, frames[initialContactIndex]!, legLandmarks, cameraAngle, 70),
      "rapid_knee_flexion_onset_proxy",
      [
        "initial-contact timing is inferred from rapid lower-limb flexion onset",
        "exact ground contact is not directly observed without a validated floor/contact signal",
      ]
    ),
    buildEvent(
      movementId,
      frames,
      "peak_absorption",
      peakAbsorptionIndex,
      peakAbsorptionIndex == null
        ? 0
        : eventConfidence(movementId, frames[peakAbsorptionIndex]!, legLandmarks, cameraAngle, 88),
      "maximum_knee_flexion_proxy",
      ["mean bilateral knee angle reached its minimum after the contact proxy"]
    ),
    buildEvent(
      movementId,
      frames,
      "stabilization",
      stabilizationIndex,
      stabilizationIndex == null
        ? 0
        : eventConfidence(movementId, frames[stabilizationIndex]!, pelvisLandmarks, cameraAngle, 78),
      "low_pelvis_speed_and_knee_rate",
      ["pelvis speed and knee angular-rate remained low across consecutive frames"]
    ),
  ]);
}

function segmentFirstStep(
  movementId: MovementId,
  frames: LandmarkFrame[],
  cameraAngle?: AnalysisCameraAngle
): JointMapPhaseSegmentationResult {
  const hipX = midpointSeries(frames, "left_hip", "right_hip", "x");
  const hipVelocity = derivative(hipX, frames);
  const validX = finiteValues(hipX);
  if (validX.length < 3) {
    return finalize(movementId, [], ["Pelvis trajectory was not observable enough to resolve first-step phases."]);
  }

  const firstX = validX[0]!;
  const lastX = validX[validX.length - 1]!;
  const direction = lastX >= firstX ? 1 : -1;
  const signedVelocity = hipVelocity.map((value) =>
    value == null ? null : value * direction
  );
  const baselineCount = Math.min(3, Math.max(1, Math.floor(frames.length * 0.2)));
  const baseline = median(
    hipX.slice(0, baselineCount).filter((value): value is number => value != null)
  );
  const displacementThreshold = Math.max(0.003, rangeOf(hipX) * 0.08);

  let firstMovementIndex: number | null = null;
  for (let index = 1; index < frames.length; index += 1) {
    const value = hipX[index];
    const velocity = signedVelocity[index];
    if (
      value != null &&
      velocity != null &&
      (value - baseline) * direction >= displacementThreshold &&
      velocity > 0
    ) {
      firstMovementIndex = index;
      break;
    }
  }

  const setIndex = firstMovementIndex != null ? 0 : null;
  const launchIndex =
    firstMovementIndex == null
      ? null
      : argMax(
          signedVelocity,
          firstMovementIndex,
          Math.max(firstMovementIndex + 1, frames.length - 1)
        );

  const leadingAnkleY: NullableSeries = frames.map((frame) => {
    const hipMid = midpoint(point(frame, "left_hip"), point(frame, "right_hip"));
    const leftAnkle = point(frame, "left_ankle");
    const rightAnkle = point(frame, "right_ankle");
    if (!hipMid || (!leftAnkle && !rightAnkle)) return null;
    if (!leftAnkle) return rightAnkle!.y;
    if (!rightAnkle) return leftAnkle.y;
    const leftLead = (leftAnkle.x - hipMid.x) * direction;
    const rightLead = (rightAnkle.x - hipMid.x) * direction;
    return leftLead >= rightLead ? leftAnkle.y : rightAnkle.y;
  });

  let firstContactIndex: number | null = null;
  if (launchIndex != null) {
    const start = Math.min(frames.length - 1, launchIndex + 1);
    const smoothed = smooth3(leadingAnkleY);
    const peaks = localMaxima(smoothed, Math.max(0.001, rangeOf(smoothed) * 0.03), 2).filter(
      (index) => index >= start
    );
    firstContactIndex = peaks[0] ?? argMax(smoothed, start, frames.length);
  }

  const pelvisLandmarks = ["left_hip", "right_hip"];
  const contactLandmarks = [
    "left_hip",
    "right_hip",
    "left_ankle",
    "right_ankle",
  ];

  return finalize(movementId, [
    buildEvent(
      movementId,
      frames,
      "set",
      setIndex,
      setIndex == null
        ? 0
        : eventConfidence(movementId, frames[setIndex]!, pelvisLandmarks, cameraAngle, 80),
      "capture_start_before_displacement",
      ["first frame retained as the pre-movement set reference"]
    ),
    buildEvent(
      movementId,
      frames,
      "first_movement",
      firstMovementIndex,
      firstMovementIndex == null
        ? 0
        : eventConfidence(movementId, frames[firstMovementIndex]!, pelvisLandmarks, cameraAngle, 88),
      "horizontal_pelvis_displacement_onset",
      ["pelvis crossed an adaptive horizontal displacement threshold in the net travel direction"]
    ),
    buildEvent(
      movementId,
      frames,
      "launch",
      launchIndex,
      launchIndex == null
        ? 0
        : eventConfidence(movementId, frames[launchIndex]!, pelvisLandmarks, cameraAngle, 74),
      "peak_horizontal_pelvis_velocity_proxy",
      [
        "launch/toe-off timing is approximated from peak horizontal pelvis velocity",
        "exact toe-off is not claimed without validated foot-ground contact detection",
      ]
    ),
    buildEvent(
      movementId,
      frames,
      "first_contact",
      firstContactIndex,
      firstContactIndex == null
        ? 0
        : eventConfidence(movementId, frames[firstContactIndex]!, contactLandmarks, cameraAngle, 68),
      "leading_ankle_low_point_proxy",
      [
        "first-contact timing is approximated from the leading ankle returning toward its lowest image position after launch",
      ]
    ),
  ]);
}

function segmentSprint(
  movementId: MovementId,
  frames: LandmarkFrame[],
  cameraAngle?: AnalysisCameraAngle
): JointMapPhaseSegmentationResult {
  const leftY = smooth3(frames.map((frame) => point(frame, "left_ankle")?.y ?? null));
  const rightY = smooth3(frames.map((frame) => point(frame, "right_ankle")?.y ?? null));
  const leftRange = rangeOf(leftY);
  const rightRange = rangeOf(rightY);
  const useLeft = leftRange >= rightRange;
  const ankleY = useLeft ? leftY : rightY;
  const ankleName = useLeft ? "left_ankle" : "right_ankle";
  const trajectoryRange = rangeOf(ankleY);
  const peaks = localMaxima(
    ankleY,
    Math.max(0.001, trajectoryRange * 0.02),
    3
  );

  const contactIndex = peaks[0] ?? null;
  const nextContactIndex = peaks[1] ?? null;

  let toeOffIndex: number | null = null;
  if (contactIndex != null && nextContactIndex != null) {
    const contactY = ankleY[contactIndex];
    const riseThreshold = Math.max(0.004, trajectoryRange * 0.18);
    if (contactY != null) {
      for (let index = contactIndex + 2; index < nextContactIndex; index += 1) {
        const value = ankleY[index];
        if (value != null && value <= contactY - riseThreshold) {
          toeOffIndex = index;
          break;
        }
      }
    }
  }

  const stanceIndex =
    contactIndex != null && toeOffIndex != null
      ? Math.floor((contactIndex + toeOffIndex) / 2)
      : null;
  const swingIndex =
    toeOffIndex != null && nextContactIndex != null
      ? argMin(ankleY, toeOffIndex, nextContactIndex + 1)
      : null;

  const ankleLandmarks = [ankleName];
  return finalize(
    movementId,
    [
      buildEvent(
        movementId,
        frames,
        "contact",
        contactIndex,
        contactIndex == null
          ? 0
          : eventConfidence(movementId, frames[contactIndex]!, ankleLandmarks, cameraAngle, 62),
        "ankle_low_point_proxy",
        [
          `${ankleName} was selected as the clearer cyclic foot trajectory`,
          "contact is a video-derived low-foot-position proxy, not instrumented foot strike",
        ]
      ),
      buildEvent(
        movementId,
        frames,
        "stance",
        stanceIndex,
        stanceIndex == null
          ? 0
          : eventConfidence(movementId, frames[stanceIndex]!, ankleLandmarks, cameraAngle, 58),
        "contact_to_toe_off_midpoint_proxy",
        ["stance reference is the temporal midpoint between contact and toe-off proxies"]
      ),
      buildEvent(
        movementId,
        frames,
        "toe_off",
        toeOffIndex,
        toeOffIndex == null
          ? 0
          : eventConfidence(movementId, frames[toeOffIndex]!, ankleLandmarks, cameraAngle, 58),
        "ankle_rise_from_contact_proxy",
        [
          "toe-off is approximated when the tracked ankle rises beyond an adaptive fraction of its observed vertical excursion",
        ]
      ),
      buildEvent(
        movementId,
        frames,
        "swing",
        swingIndex,
        swingIndex == null
          ? 0
          : eventConfidence(movementId, frames[swingIndex]!, ankleLandmarks, cameraAngle, 70),
        "highest_ankle_position_proxy",
        ["swing/frontside proxy uses the tracked ankle's highest image position between toe-off and the next contact proxy"]
      ),
      buildEvent(
        movementId,
        frames,
        "next_contact",
        nextContactIndex,
        nextContactIndex == null
          ? 0
          : eventConfidence(movementId, frames[nextContactIndex]!, ankleLandmarks, cameraAngle, 62),
        "next_ankle_low_point_proxy",
        ["next contact is the next detected low-foot-position proxy for the selected ankle trajectory"]
      ),
    ],
    peaks.length < 2
      ? ["A full repeated foot cycle was not observable, so sprint phase segmentation remains incomplete."]
      : []
  );
}

export function segmentMovementPhases(
  input: JointMapCaptureInput
): JointMapPhaseSegmentationResult {
  const frames = orderedFrames(input.frames);
  const contract = getJointMapMovementContract(input.movementId);

  if (frames.length < contract.minimumFrames) {
    return finalize(input.movementId, [], [
      `Only ${frames.length} valid timestamped frames were available; ${contract.minimumFrames} are required.`,
    ]);
  }

  const spanMs = frames[frames.length - 1]!.timestampMs - frames[0]!.timestampMs;
  if (spanMs < contract.minimumTemporalSpanMs) {
    return finalize(input.movementId, [], [
      `Pose trajectory spans only ${Math.max(0, Math.round(spanMs))} ms; at least ${contract.minimumTemporalSpanMs} ms are required for phase segmentation.`,
    ]);
  }

  if (input.movementId === "basic-jump-takeoff") {
    return segmentJumpTakeoff(input.movementId, frames, input.cameraAngle);
  }

  if (input.movementId === "landing-mechanics") {
    return segmentLanding(input.movementId, frames, input.cameraAngle);
  }

  if (input.movementId === "first-step-acceleration") {
    return segmentFirstStep(input.movementId, frames, input.cameraAngle);
  }

  return segmentSprint(input.movementId, frames, input.cameraAngle);
}
