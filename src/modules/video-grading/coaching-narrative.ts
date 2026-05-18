import type { VideoGradeReport } from "./types";

function uniq(lines: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const line of lines) {
    const t = line.trim();
    if (!t || seen.has(t)) continue;
    seen.add(t);
    out.push(t);
  }
  return out;
}

export function buildCoachingNarrative(report: Omit<VideoGradeReport, "coaching_tips" | "strengths" | "improvements">): Pick<
  VideoGradeReport,
  "coaching_tips" | "strengths" | "improvements"
> {
  if (!report.sufficient) {
    const tips = uniq([
      ...report.insufficientReasons.map((r) =>
        r.endsWith(".") ? r.slice(0, -1) + " — try again with hips and feet in frame." : r
      ),
      "Film from a stable side or 45° angle with the full body visible.",
      "Use bright, even lighting so joints are visible for the full rep.",
    ]);
    return {
      coaching_tips: tips.slice(0, 5),
      strengths: [],
      improvements: uniq([
        ...report.insufficientReasons,
        "Re-record when you can see clear joint positions for the whole movement.",
      ]).slice(0, 5),
    };
  }

  const tips: string[] = [];
  const strengths: string[] = [];
  const improvements: string[] = [];

  const mq = report.movement_quality_score;
  const ja = report.joint_alignment_score;
  const vel = report.velocity_score;
  const tempo = report.tempo_sync_score;
  const cons = report.rep_consistency_score;

  if (mq != null && mq >= 75) {
    strengths.push("Solid overall movement quality on this rep.");
  } else if (mq != null && mq < 60) {
    improvements.push("Prioritize smoother positions through the middle of the rep.");
    tips.push("Move with control — avoid rushing the portion where you usually lose shape.");
  }

  if (ja != null && ja >= 75) {
    strengths.push("Joint alignment stayed organized for this clip.");
  } else if (ja != null && ja < 60) {
    improvements.push("Tune knee/hip symmetry and torso position relative to your sport standard.");
    tips.push("Film a plate-clearing angle so we can verify knee and hip alignment.");
  }

  if (vel != null && vel >= 72) {
    strengths.push("Good intent and bar/body speed for this movement.");
  } else if (vel != null && vel < 55) {
    improvements.push("Add a touch more concentric speed while keeping positions stacked.");
    tips.push("Stay explosive on the way up — maintain posture while moving faster.");
  }

  if (tempo != null && tempo >= 80) {
    strengths.push("Rhythm and tempo stayed close to your target pacing.");
  } else if (tempo != null && tempo < 62) {
    improvements.push("Align rep timing more closely with your music or metronome.");
    tips.push("Count the same beats each rep so tempo becomes automatic.");
  }

  if (cons != null && cons >= 72) {
    strengths.push("Repeats inside this clip looked consistent.");
  } else if (cons != null && cons < 58) {
    improvements.push("Reduce rep-to-rep variance — aim for the same depth and tempo each time.");
    tips.push("Reset your start position the same way before each repeat.");
  }

  if (tips.length < 2) {
    tips.push("Log how this set felt — match the next clip to the same RPE.");
  }
  if (strengths.length === 0 && report.overall_score != null && report.overall_score >= 65) {
    strengths.push("Nice work — this rep clears an acceptable performance bar.");
  }
  if (improvements.length === 0 && report.overall_score != null && report.overall_score < 70) {
    improvements.push("Dial in one priority (alignment or tempo) on the next take.");
  }

  return {
    coaching_tips: uniq(tips).slice(0, 5),
    strengths: uniq(strengths).slice(0, 5),
    improvements: uniq(improvements).slice(0, 5),
  };
}
