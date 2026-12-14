// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the mocked component's props
type Props = Record<string, any>;
const h = vi.hoisted(() => ({ latest: null as null | Props }));

vi.mock("@/components/vision/vanta-ghost-studio", () => ({
  VantaGhostStudio: (props: Props) => {
    h.latest = props;
    return (
      <button type="button" onClick={() => void props.fetchVision(props.repCaptureId)}>
        Open Vanta Vision breakdown
      </button>
    );
  },
}));

import { GameResultPanel } from "@/components/game-results/game-result-panel";
import { ReactRoundTable } from "@/components/game-results/react-round-comparison";
import { compareReactRounds } from "@/lib/game-results/react-compare";
import { measureSession, PROFILES_BY_ID } from "@/lib/measurement";
import { scoreMeasurement } from "@/lib/scoring-v2";
import type { StoredVision } from "@/lib/vision/stored";
import { buildSession, keyed, times, type BodyPose } from "../measurement/synthetic-body";
import { REACT_ROUNDS } from "../reports/fixtures";

afterEach(() => {
  cleanup();
  h.latest = null;
});

function squatSession() {
  const keys: Array<[number, number]> = [[0, 0], [500, 0]];
  let t = 500;
  for (let i = 0; i < 4; i++) {
    keys.push([t + 1000, 1], [t + 1500, 1], [t + 2500, 0]);
    t += 3200;
    keys.push([t, 0]);
  }
  const depth = keyed(keys);
  const pose = (d: number): BodyPose => ({ ankle: { x: 400, y: 1700 }, shin: 30 * d, thigh: 80 * d, trunk: 30 * d });
  return buildSession(times(0, t, 30), (x) => pose(depth(x)), { width: 1080, height: 1920 });
}

const SUBJECT = { repId: "rep-1", capturedAt: "2026-12-14T10:00:00.000Z", sessionId: null, movementId: "squat", challengeId: "just-lift-squat-tempo-control", arenaGame: "beat-drop", cameraAngle: "side", retryOfRepId: null };

describe("game result panel", () => {
  it("reads the beat from the clip, measures with the Arena option, and seeks to the deciding moments", async () => {
    const session = squatSession();
    const profile = PROFILES_BY_ID.get("just-lift.squat-tempo-control")!;
    const plain = measureSession(session, profile);
    const beats = plain.events.filter((e) => e.kind === "rep_bottom").map((e) => e.timestampMs + 20);
    const readBeats = vi.fn(async () => ({ ok: true as const, grid: { version: "vanta.beats.v1.0" as const, timestampsMs: beats, intervalMs: 1000, bpm: 60, matchedShare: 1, matchedOnsets: beats.length, residualMs: 2 }, alignment: { offsetMs: 0, uncertaintyMs: 21, basis: "test" }, source: "4 beats heard at 60 BPM" }));
    const fetchVision = vi.fn(async () => ({ ok: true as const, signedUrl: "https://example.test/clip.mp4", expiresInSeconds: 60, poseFrames: [] }));
    const listCandidates = vi.fn(async () => ({ ok: true as const, list: { subject: SUBJECT, candidates: [] } }));

    render(<GameResultPanel repCaptureId="rep-1" game={{ arenaGame: "beat-drop", arenaOption: "squat" }} targetBpm={60} fetchVision={fetchVision} listCandidates={listCandidates} readBeats={readBeats} />);
    expect(screen.getByText(/Open the breakdown to see this game's result/)).toBeInTheDocument();
    expect(screen.getByTestId("game-result-ranking-note")).toHaveTextContent("Rankings and personal bests still use the current score");

    fireEvent.click(screen.getByText("Open Vanta Vision breakdown"));
    await waitFor(() => expect(h.latest?.context.beats?.timestampsMs).toEqual(beats));
    expect(readBeats).toHaveBeenCalledWith("https://example.test/clip.mp4", 60);
    expect(h.latest?.context).toMatchObject({ arenaGame: "beat-drop", arenaOption: "squat", cameraAngle: "side", rhythm: true });
    expect(h.latest?.hudExtras?.beats).toEqual(beats);

    const record = measureSession(session, profile, { beats: h.latest!.context.beats, rhythm: true });
    const seek = vi.fn();
    h.latest!.playerRef.current = { seek, pause: vi.fn(), play: vi.fn(), setRate: vi.fn(), timeMs: () => 0 };
    act(() => h.latest!.onVision({ source: null, record, score: scoreMeasurement(record), profile } as unknown as StoredVision));

    expect(screen.getByTestId("game-result-headline")).toHaveTextContent("Reps on the beat");
    expect(screen.getByTestId("game-result-headline")).toHaveTextContent("100%");
    expect(screen.getByTestId("game-result-settle")).toHaveAttribute("data-level", "strongest");
    const moments = screen.getByTestId("game-result-moments").querySelectorAll("button");
    expect(moments.length).toBe(beats.length);
    fireEvent.click(moments[1]!);
    expect(seek).toHaveBeenCalledWith(beats[1]! - 20);
  });

  it("says why there's no rhythm result when no beat is heard", async () => {
    const fetchVision = vi.fn(async () => ({ ok: true as const, signedUrl: "https://example.test/clip.mp4", expiresInSeconds: 60, poseFrames: [] }));
    const listCandidates = vi.fn(async () => ({ ok: false as const, reason: "not_found" }));
    const readBeats = vi.fn(async () => ({ ok: false as const, reason: "no_audio" as const, detail: "The clip has no sound, so the beat can't be checked." }));
    render(<GameResultPanel repCaptureId="rep-2" game={{ arenaGame: "beat-drop", arenaOption: "squat" }} targetBpm={60} fetchVision={fetchVision} listCandidates={listCandidates} readBeats={readBeats} />);
    fireEvent.click(screen.getByText("Open Vanta Vision breakdown"));
    await waitFor(() => expect(readBeats).toHaveBeenCalled());
    const session = squatSession();
    const profile = PROFILES_BY_ID.get("just-lift.squat-tempo-control")!;
    const record = measureSession(session, profile, { rhythm: true });
    act(() => h.latest!.onVision({ source: null, record, score: scoreMeasurement(record), profile } as unknown as StoredVision));
    expect(screen.getByTestId("game-result-headline")).toHaveTextContent("No result");
    expect(screen.getByTestId("game-result-settle")).toHaveAttribute("data-level", "not_yet");
    expect(screen.getByText("The clip has no sound, so the beat can't be checked.")).toBeInTheDocument();
  });

  it("renders nothing for a game with no camera result", () => {
    const { container } = render(<GameResultPanel repCaptureId="r" game={{ arenaGame: "react" }} fetchVision={vi.fn()} listCandidates={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("shows React rounds beside the previous attempt", () => {
    render(<ReactRoundTable comparison={compareReactRounds(REACT_ROUNDS, { rounds: REACT_ROUNDS.map((r) => (r.status === "valid" ? { ...r, reactionMs: r.reactionMs + 10 } : r)), at: "2026-12-10T10:00:00.000Z" })} />);
    const table = screen.getByTestId("react-round-comparison");
    expect(table).toHaveTextContent("241 ms");
    expect(table).toHaveTextContent("False start");
    expect(table).toHaveTextContent("10 ms faster");
    expect(table).toHaveTextContent("this phone only");
  });
});
