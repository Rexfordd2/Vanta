import { BLAZEPOSE_LANDMARK_KEYS } from "@/lib/capture/blazepose-landmarks";

export type NormalizedLandmark = {
  x: number;
  y: number;
  visibility?: number;
};

export type LivePoseLandmarks = Partial<Record<(typeof BLAZEPOSE_LANDMARK_KEYS)[number], NormalizedLandmark>>;

export type JointMapQuality = "good" | "warning" | "bad" | "checking";

export interface JointMapPoseSnapshot {
  landmarks: LivePoseLandmarks | null;
  quality: JointMapQuality;
  visibleJointCount: number;
  fullBodyVisible: boolean;
  headTorsoHipsVisible: boolean;
  anklesVisible: boolean;
  centered: boolean;
  tooClose: boolean;
  helperText: string | null;
}

const VISIBILITY_MIN = 0.35;

/** Major joints drawn on the live overlay. */
export const JOINT_MAP_JOINTS = [
  "nose",
  "left_shoulder",
  "right_shoulder",
  "left_elbow",
  "right_elbow",
  "left_wrist",
  "right_wrist",
  "left_hip",
  "right_hip",
  "left_knee",
  "right_knee",
  "left_ankle",
  "right_ankle",
] as const;

/** Limb connections for skeleton lines. */
export const JOINT_MAP_CONNECTIONS: Array<[string, string]> = [
  ["left_shoulder", "right_shoulder"],
  ["left_shoulder", "left_elbow"],
  ["left_elbow", "left_wrist"],
  ["right_shoulder", "right_elbow"],
  ["right_elbow", "right_wrist"],
  ["left_hip", "right_hip"],
  ["left_shoulder", "left_hip"],
  ["right_shoulder", "right_hip"],
  ["left_hip", "left_knee"],
  ["left_knee", "left_ankle"],
  ["right_hip", "right_knee"],
  ["right_knee", "right_ankle"],
  ["nose", "left_shoulder"],
  ["nose", "right_shoulder"],
];

export const JOINT_MAP_QUALITY_COLORS: Record<JointMapQuality, string> = {
  good: "#22c55e",
  warning: "#f59e0b",
  bad: "#ef4444",
  checking: "rgba(255,255,255,0.45)",
};

function isVisible(lm: NormalizedLandmark | undefined): boolean {
  if (!lm) return false;
  if (lm.visibility != null && lm.visibility < VISIBILITY_MIN) return false;
  return lm.x >= 0 && lm.x <= 1 && lm.y >= 0 && lm.y <= 1;
}

function getLm(landmarks: LivePoseLandmarks, key: string): NormalizedLandmark | undefined {
  return landmarks[key as keyof LivePoseLandmarks];
}

/** Map MediaPipe landmark array to keyed record (normalized 0–1). */
export function mapBlazePoseLandmarks(
  points: readonly { x: number; y: number; visibility?: number }[]
): LivePoseLandmarks {
  const out: LivePoseLandmarks = {};
  for (let i = 0; i < points.length && i < BLAZEPOSE_LANDMARK_KEYS.length; i++) {
    const key = BLAZEPOSE_LANDMARK_KEYS[i]!;
    const p = points[i]!;
    out[key] = { x: p.x, y: p.y, visibility: p.visibility };
  }
  return out;
}

/** Assess pose quality for setup readiness and overlay color. */
export function assessJointMapPose(landmarks: LivePoseLandmarks | null): JointMapPoseSnapshot {
  if (!landmarks) {
    return {
      landmarks: null,
      quality: "checking",
      visibleJointCount: 0,
      fullBodyVisible: false,
      headTorsoHipsVisible: false,
      anklesVisible: false,
      centered: false,
      tooClose: false,
      helperText: "Loading joint map…",
    };
  }

  const visibleJoints = JOINT_MAP_JOINTS.filter((k) => isVisible(getLm(landmarks, k)));
  const visibleJointCount = visibleJoints.length;

  const nose = getLm(landmarks, "nose");
  const lShoulder = getLm(landmarks, "left_shoulder");
  const rShoulder = getLm(landmarks, "right_shoulder");
  const lHip = getLm(landmarks, "left_hip");
  const rHip = getLm(landmarks, "right_hip");
  const lAnkle = getLm(landmarks, "left_ankle");
  const rAnkle = getLm(landmarks, "right_ankle");

  const headTorsoHipsVisible =
    isVisible(nose) &&
    isVisible(lShoulder) &&
    isVisible(rShoulder) &&
    isVisible(lHip) &&
    isVisible(rHip);

  const anklesVisible = isVisible(lAnkle) && isVisible(rAnkle);
  const fullBodyVisible = headTorsoHipsVisible && anklesVisible && visibleJointCount >= 10;

  let centerX = 0.5;
  let centerY = 0.5;
  const anchorPoints = [nose, lShoulder, rShoulder, lHip, rHip].filter(Boolean) as NormalizedLandmark[];
  if (anchorPoints.length > 0) {
    centerX = anchorPoints.reduce((s, p) => s + p.x, 0) / anchorPoints.length;
    centerY = anchorPoints.reduce((s, p) => s + p.y, 0) / anchorPoints.length;
  }
  const centered = Math.abs(centerX - 0.5) < 0.14 && centerY > 0.18 && centerY < 0.82;

  const shoulderSpan =
    isVisible(lShoulder) && isVisible(rShoulder)
      ? Math.abs((lShoulder!.x - rShoulder!.x))
      : 0;
  const tooClose = shoulderSpan > 0.72;

  let quality: JointMapQuality = "bad";
  let helperText: string | null = "Camera sees partial body only.";

  if (fullBodyVisible && centered) {
    quality = "good";
    helperText = "Joint map active — setup looks good.";
  } else if (headTorsoHipsVisible && !anklesVisible) {
    quality = "warning";
    helperText = "Step back until ankles and shoulders are visible.";
  } else if (visibleJointCount >= 4 && !centered) {
    quality = "warning";
    helperText = "Center your body inside the guide.";
  } else if (visibleJointCount >= 2) {
    quality = "warning";
    helperText = "Camera sees partial body only.";
  } else {
    quality = "bad";
    helperText = "Step into frame so joints can be detected.";
  }

  if (tooClose && quality !== "bad") {
    quality = "warning";
    helperText = "Move farther back — full body needs to stay in frame.";
  }

  return {
    landmarks,
    quality,
    visibleJointCount,
    fullBodyVisible,
    headTorsoHipsVisible,
    anklesVisible,
    centered,
    tooClose,
    helperText,
  };
}

export interface DrawJointMapOptions {
  width: number;
  height: number;
  quality: JointMapQuality;
  showFrameGuide?: boolean;
}

/** Draw skeleton overlay onto a 2D canvas context (video-normalized coords). */
export function drawJointMapOnCanvas(
  ctx: CanvasRenderingContext2D,
  landmarks: LivePoseLandmarks | null,
  options: DrawJointMapOptions
) {
  const { width, height, quality, showFrameGuide = true } = options;
  ctx.clearRect(0, 0, width, height);

  const color = JOINT_MAP_QUALITY_COLORS[quality];

  if (showFrameGuide) {
    ctx.strokeStyle = "rgba(255,255,255,0.25)";
    ctx.lineWidth = 1;
    ctx.setLineDash([6, 6]);
    const padX = width * 0.12;
    const padY = height * 0.08;
    ctx.strokeRect(padX, padY, width - padX * 2, height - padY * 2);
    ctx.setLineDash([]);

    ctx.strokeStyle = "rgba(255,255,255,0.15)";
    ctx.beginPath();
    ctx.moveTo(width / 2, padY);
    ctx.lineTo(width / 2, height - padY);
    ctx.stroke();
  }

  if (!landmarks) return;

  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.lineCap = "round";

  for (const [a, b] of JOINT_MAP_CONNECTIONS) {
    const pa = getLm(landmarks, a);
    const pb = getLm(landmarks, b);
    if (!isVisible(pa) || !isVisible(pb)) continue;
    ctx.beginPath();
    ctx.moveTo(pa!.x * width, pa!.y * height);
    ctx.lineTo(pb!.x * width, pb!.y * height);
    ctx.stroke();
  }

  for (const key of JOINT_MAP_JOINTS) {
    const lm = getLm(landmarks, key);
    if (!isVisible(lm)) continue;
    const x = lm!.x * width;
    const y = lm!.y * height;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, key === "nose" ? 5 : 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(0,0,0,0.35)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }
}
