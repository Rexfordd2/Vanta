// @vitest-environment jsdom

/**
 * Rep Analysis panel parts, each on its own, with made-up pose only. Checks
 * what shows, that unmeasured values say "waiting", that tapping a rep moves
 * the video, and that coach and AI notes stay apart.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { useReducer } from "react";
import {
  JointList,
  NotesPanel,
  PhaseBar,
  RepAnalysisPanel,
  RepCards,
  RepChecksList,
  RepHeader,
  RepNumbersList,
  TravelGraph,
  UnscoredReps,
  VerdictBar,
  phaseAtTime,
  repAtTime,
} from "@/components/rep-analysis/rep-analysis-panel";
import { RepAnalysisView } from "@/components/rep-analysis/rep-analysis-view";
import { coachReviewReducer, EMPTY_COACH_REVIEW, formatClock } from "@/lib/rep-analysis/coach-notes";
import { readJoints } from "@/lib/rep-analysis/rep-joints";
import { getRepAnalysisExercise } from "@/lib/rep-analysis/rep-analysis-exercises";
import type { LiveCoachAssess } from "@/lib/capture/live-coach-engine";
import { JUMP, SIZE, clip, fault, frame, run, scoring } from "@/tests/fixtures/rep-analysis-fixture";

afterEach(cleanup);

const withFault = () => run({ analyze: () => scoring(60, [fault("poor_triple_extension", "critical", "hipKneeAnkleSequencing")]) });

/** Rep 2 has its knees out of view. */
const poorTracking = () =>
  run({ frames: clip(6, 83, { drop: (t) => (t > 1500 && t <= 3000 ? ["left_knee", "right_knee"] : []) }) });

describe("header", () => {
  it("shows the exercise, view, rep X of Y and the set score", () => {
    const a = run();
    render(<RepHeader analysis={a} rep={a.reps[1]!} />);
    const h = screen.getByTestId("rep-header");
    expect(h).toHaveTextContent("Jump takeoff");
    expect(h).toHaveTextContent("Side view");
    expect(h).toHaveTextContent("rep 2 of 3");
    expect(screen.getByLabelText("Set score")).toHaveTextContent("80/100");
  });

  it("shows a dash, not a number, when no rep was scored", () => {
    const assess: LiveCoachAssess = () => ({ decision: "recapture", confidenceCap: 10, reasons: ["Too dark."] }) as unknown as ReturnType<LiveCoachAssess>;
    const a = run({ assess });
    render(<RepHeader analysis={a} rep={a.reps[0]!} />);
    expect(screen.getByLabelText("Set score")).toHaveTextContent("—/100");
  });
});

describe("phase bar", () => {
  it("lights only the current phase", () => {
    const a = run();
    const rep = a.reps[0]!;
    const current = phaseAtTime(rep, 800);
    expect(current).toBe("reversal");
    render(<PhaseBar phases={a.phases} current={current} />);
    const items = within(screen.getByTestId("phase-bar")).getAllByRole("listitem");
    expect(items.length).toBe(a.phases.length);
    expect(items.filter((li) => li.getAttribute("aria-current") === "step")).toHaveLength(1);
  });
});

describe("rep cards", () => {
  it("shows one score per rep and jumps the video to the rep on tap", () => {
    const a = poorTracking();
    const onSelect = vi.fn();
    render(<RepCards reps={a.reps} activeIndex={1} onSelect={onSelect} />);
    const cards = within(screen.getByTestId("rep-cards")).getAllByRole("button");
    expect(cards).toHaveLength(3);
    expect(cards[1]).toHaveTextContent("not scored");
    fireEvent.click(cards[2]!);
    expect(onSelect).toHaveBeenCalledWith(a.reps[2]);
  });

  it("says no rep was found for an empty clip", () => {
    render(<RepCards reps={[]} activeIndex={null} onSelect={() => {}} />);
    expect(screen.getByTestId("rep-cards")).toHaveTextContent("No full rep");
  });
});

describe("graph", () => {
  it("draws travel and speed in cm and m/s with a marker at the video time", () => {
    const a = run();
    render(<TravelGraph travel={a.travel} unit={a.unit} durationMs={6000} currentMs={3000} />);
    const g = screen.getByTestId("travel-graph");
    expect(g).toHaveTextContent("cm");
    expect(g).toHaveTextContent("m/s");
    expect(screen.getByTestId("graph-marker").getAttribute("x1")).toBe("160");
  });

  it("uses a share of height when cm does not hold", () => {
    const a = run({ heightCm: null });
    render(<TravelGraph travel={a.travel} unit={a.unit} durationMs={6000} currentMs={0} />);
    expect(screen.getByTestId("travel-graph")).toHaveTextContent("% height");
  });

  it("waits instead of drawing when the hips were not tracked", () => {
    const a = run({ frames: clip(6, 83, { drop: () => ["left_hip", "right_hip"] }) });
    render(<TravelGraph travel={a.travel} unit={a.unit} durationMs={6000} currentMs={0} />);
    expect(screen.getByTestId("travel-graph")).toHaveTextContent("Waiting");
  });
});

describe("live joints", () => {
  it("numbers markers to match the list, with waiting for an unseen joint", () => {
    const exercise = getRepAnalysisExercise(JUMP)!;
    render(<JointList readings={readJoints(exercise, frame(0, 0, { drop: ["left_knee", "right_knee"] }), SIZE, null, "cm")} />);
    const items = within(screen.getByTestId("joint-list")).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("1");
    expect(items[0]).toHaveTextContent("waiting");
    expect(items[2]).toHaveTextContent(/\d+°/);
  });
});

describe("rep numbers", () => {
  it("lists lift, pause and lowering times and speeds", () => {
    const a = run();
    render(<RepNumbersList rep={a.reps[0]!} unit={a.unit} />);
    const n = screen.getByTestId("rep-numbers");
    expect(n).toHaveTextContent("Dip time0.40 s");
    expect(n).toHaveTextContent("Pause at the bottom0.20 s");
    expect(n).toHaveTextContent("Drive time0.60 s");
    expect(n).toHaveTextContent(/Peak speed\d+\.\d\d m\/s/);
  });

  it("shows waiting with the reason for a rep that was not scored", () => {
    const a = poorTracking();
    render(<RepNumbersList rep={a.reps[1]!} unit={a.unit} />);
    const n = screen.getByTestId("rep-numbers");
    expect(n).toHaveTextContent("Dip timewaiting");
    expect(n).toHaveTextContent(/knee/);
  });
});

describe("rep checks", () => {
  it("shows pass, fail and waiting, never a guess", () => {
    const a = withFault();
    render(<RepChecksList checks={a.reps[0]!.checks} />);
    const text = screen.getByTestId("rep-checks").textContent ?? "";
    expect(text).toMatch(/fail/);
    expect(text).toMatch(/pass/);
    expect(text).toMatch(/waiting/);
  });
});

describe("verdict bar", () => {
  it("shows one fix with its measured number and target", () => {
    const a = withFault();
    render(<VerdictBar verdict={a.verdict} review={EMPTY_COACH_REVIEW} />);
    const v = screen.getByTestId("verdict-bar");
    expect(v).toHaveTextContent("Extend hips, knees, ankles.");
    expect(v).toHaveTextContent("Measured: Triple extension: 151.2 deg, score 41 of 100");
    expect(v).toHaveTextContent("Target: aim for a triple extension score above 58");
  });

  it("keeps the AI verdict beside a coach override", () => {
    const a = withFault();
    const review = coachReviewReducer(EMPTY_COACH_REVIEW, { type: "override", text: "Arms first", at: 1 });
    render(<VerdictBar verdict={a.verdict} review={review} />);
    const v = screen.getByTestId("verdict-bar");
    expect(v).toHaveTextContent("AI verdict");
    expect(v).toHaveTextContent("Extend hips, knees, ankles.");
    expect(v).toHaveTextContent("Coach verdict: Arms first");
  });
});

function NotesHarness({ onSeek }: { onSeek: (ms: number) => void }) {
  const a = withFault();
  const [review, dispatch] = useReducer(coachReviewReducer, EMPTY_COACH_REVIEW);
  return (
    <>
      <VerdictBar verdict={a.verdict} review={review} />
      <NotesPanel aiNotes={a.aiNotes} reps={a.reps} review={review} dispatch={dispatch} currentMs={2300} activeRep={a.reps[1]!} onSeek={onSeek} />
    </>
  );
}

describe("coach and AI notes", () => {
  it("labels the two sources and shows AI confidence", () => {
    render(<NotesHarness onSeek={() => {}} />);
    const panel = screen.getByTestId("notes-panel");
    expect(panel).toHaveTextContent("AI");
    expect(panel).toHaveTextContent("Coach");
    expect(panel).toHaveTextContent("72% confidence");
    expect(panel).toHaveTextContent("Not saved yet");
  });

  it("pins a note to a rep or to a time, and seeks to it", () => {
    const onSeek = vi.fn();
    render(<NotesHarness onSeek={onSeek} />);
    fireEvent.change(screen.getByLabelText("Coach note"), { target: { value: "Good depth" } });
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    fireEvent.click(screen.getByLabelText(/Pin to 0:02.3/));
    fireEvent.change(screen.getByLabelText("Coach note"), { target: { value: "Late arms" } });
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    const panel = screen.getByTestId("notes-panel");
    expect(panel).toHaveTextContent("Rep 2: Good depth");
    expect(panel).toHaveTextContent("0:02.3: Late arms");
    fireEvent.click(screen.getByRole("button", { name: "0:02.3" }));
    expect(onSeek).toHaveBeenCalledWith(2300);
  });

  it("records agree and override against the AI verdict", () => {
    render(<NotesHarness onSeek={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Agree with AI" }));
    expect(screen.getByTestId("verdict-bar")).toHaveTextContent("Coach agrees");
    fireEvent.change(screen.getByLabelText("Coach verdict"), { target: { value: "Fix the arm swing first" } });
    fireEvent.click(screen.getByRole("button", { name: "Override" }));
    const v = screen.getByTestId("verdict-bar");
    expect(v).toHaveTextContent("Extend hips, knees, ankles.");
    expect(v).toHaveTextContent("Coach verdict: Fix the arm swing first");
  });

  it("lists reps the AI couldn't score, with the reason", () => {
    const a = poorTracking();
    render(<UnscoredReps reps={a.reps} onSelect={() => {}} />);
    expect(screen.getByTestId("unscored-reps")).toHaveTextContent(/Rep 2: Some body points were out of view: left knee, right knee/);
  });
});

describe("coach review reducer", () => {
  it("ignores empty notes and notes with nowhere to pin, and trims long ones", () => {
    let s = coachReviewReducer(EMPTY_COACH_REVIEW, { type: "add_note", id: "a", text: "  ", repIndex: 1, timestampMs: null, at: 1 });
    expect(s.notes).toHaveLength(0);
    s = coachReviewReducer(s, { type: "add_note", id: "b", text: "x", repIndex: null, timestampMs: null, at: 1 });
    expect(s.notes).toHaveLength(0);
    s = coachReviewReducer(s, { type: "add_note", id: "c", text: "y".repeat(2000), repIndex: null, timestampMs: 12.6, at: 1 });
    expect(s.notes[0]!.text).toHaveLength(1000);
    expect(s.notes[0]!.timestampMs).toBe(13);
    s = coachReviewReducer(s, { type: "remove_note", id: "c" });
    expect(s.notes).toHaveLength(0);
    expect(formatClock(61_250)).toBe("1:01.3");
  });
});

describe("whole panel", () => {
  it("follows the playhead and explains a rep that was not scored", () => {
    const a = poorTracking();
    const props = { analysis: a, durationMs: 6000, readings: [], review: EMPTY_COACH_REVIEW, dispatch: () => {}, onSeek: () => {} };
    const { rerender } = render(<RepAnalysisPanel {...props} currentMs={500} />);
    expect(screen.getByTestId("rep-header")).toHaveTextContent("rep 1 of 3");
    expect(screen.queryByTestId("not-scored-reason")).toBeNull();
    rerender(<RepAnalysisPanel {...props} currentMs={2200} />);
    expect(screen.getByTestId("rep-header")).toHaveTextContent("rep 2 of 3");
    expect(screen.getByTestId("not-scored-reason")).toHaveTextContent("Rep 2 not scored");
    expect(screen.getByTestId("scale-note")).toHaveTextContent("172.7 cm height over 1344 px");
    expect(repAtTime(a.reps, 99_999)?.index).toBe(3);
  });

  it("shows video and numbered markers that match the list", () => {
    const a = run();
    render(<RepAnalysisView analysis={a} frames={clip(6)} videoUrl="blob:test" videoSize={SIZE} durationMs={6000} />);
    expect(screen.getByTestId("rep-analysis-view").querySelector("video")).not.toBeNull();
    for (const n of [1, 2, 3, 4]) expect(screen.getByTestId(`joint-marker-${n}`)).toHaveTextContent(String(n));
  });
});
