"use client";

import { useEffect, useRef, useState } from "react";
import type { Route } from "next";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AthleteHeader } from "@/components/nav/athlete-nav";
import { Card } from "@/components/ui/card";
import { linkButtonClasses } from "@/components/ui/button";
import { athleteMainStack } from "@/components/shell/athlete-main-classes";
import { getArenaPackAttemptAction } from "@/app/app/arena-pack-actions";
import { persistReactArenaAttemptAction } from "@/app/app/arena-pack-actions";
import {
  REACT_HOLD_MS,
  REACT_ROUND_COUNT,
  isReactFalseStart,
  nextReactDelayMs,
  type ReactRoundOutcome,
} from "@/lib/arena/react-game";
import { arenaPackResultHref } from "@/lib/arena/pack-attempt";
import { CollapseRunnerPlayPanel } from "@/components/arena/collapse-runner-play-panel";
import { MoveOnCuePlayPanel } from "@/components/arena/move-on-cue-play-panel";

type ReactPhase = "idle" | "wait" | "go" | "result";

export function ArenaPackAttemptScreen({
  gameSlug,
  attemptId,
}: {
  gameSlug: string;
  attemptId: string;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState(gameSlug);
  const [gameName, setGameName] = useState(gameSlug);
  const [captureHref, setCaptureHref] = useState<string | null>(null);
  const [repCaptureId, setRepCaptureId] = useState<string | null>(null);
  const [playKind, setPlayKind] = useState<"camera" | "react" | "collapse_runner" | "move_on_cue">("camera");
  const [instructions, setInstructions] = useState("");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const attempt = await getArenaPackAttemptAction(attemptId);
      if (cancelled) return;
      setLoading(false);
      if (!attempt) {
        setError("Attempt not found.");
        return;
      }
      setName(attempt.challengeName);
      setGameName(attempt.gameName);
      setCaptureHref(attempt.captureHref);
      setRepCaptureId(attempt.repCaptureId);
      setPlayKind(attempt.playKind);
      setInstructions(attempt.instructions);
    })();
    return () => {
      cancelled = true;
    };
  }, [attemptId]);

  return (
    <>
      <AthleteHeader
        title={gameName}
        back={{ href: `/app/arena/games/${gameSlug}` as Route, label: gameName }}
      />
      <main className={athleteMainStack()}>
        <header className="space-y-1">
          <h2 className="font-mono text-2xl font-bold uppercase tracking-[0.12em] text-fg">
            {name}
          </h2>
          <p className="text-sm text-fg-muted">{instructions}</p>
        </header>
        {loading ? (
          <Card flush>
            <p className="p-5 text-sm text-fg-muted">Loading attempt…</p>
          </Card>
        ) : null}
        {error ? (
          <Card flush className="border-signal-red/30">
            <p className="p-5 text-sm text-signal-red">{error}</p>
          </Card>
        ) : null}
        {playKind === "react" && !loading && !error ? (
          <ReactPlayPanel
            attemptId={attemptId}
            onDone={() =>
              router.push(arenaPackResultHref("react", attemptId))
            }
          />
        ) : null}
        {playKind === "collapse_runner" && !loading && !error ? (
          <CollapseRunnerPlayPanel
            attemptId={attemptId}
            onDone={() => router.push(arenaPackResultHref("collapse-runner", attemptId))}
          />
        ) : null}
        {playKind === "move_on_cue" && !loading && !error ? (
          <MoveOnCuePlayPanel
            attemptId={attemptId}
            onDone={() => router.push(arenaPackResultHref("move-on-cue", attemptId))}
            onExit={() => router.push(`/app/arena/games/${gameSlug}` as Route)}
          />
        ) : null}
        {playKind === "camera" && captureHref ? (
          <Link
            href={captureHref as Route}
            className={linkButtonClasses({
              variant: "primary",
              size: "lg",
              fullWidth: true,
              className: "justify-center",
            })}
          >
            Record / upload
          </Link>
        ) : null}
        {playKind === "camera" && repCaptureId ? (
          <Link
            href={arenaPackResultHref(gameSlug, attemptId)}
            className={linkButtonClasses({
              variant: "secondary",
              fullWidth: true,
              className: "justify-center",
            })}
          >
            Open score
          </Link>
        ) : null}
      </main>
    </>
  );
}

function ReactPlayPanel({
  attemptId,
  onDone,
}: {
  attemptId: string;
  onDone: () => void;
}) {
  const [phase, setPhase] = useState<ReactPhase>("idle");
  const [roundIndex, setRoundIndex] = useState(0);
  const [note, setNote] = useState("Wait for the signal. Tap as soon as it appears.");
  const [saving, setSaving] = useState(false);
  const roundsRef = useRef<ReactRoundOutcome[]>([]);
  const delayRef = useRef(0);
  const stimulusAtRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const armedRef = useRef(false);

  useEffect(() => {
    return () => {
      if (timerRef.current != null) window.clearTimeout(timerRef.current);
    };
  }, []);

  async function finish(rounds: ReactRoundOutcome[]) {
    setSaving(true);
    const persisted = await persistReactArenaAttemptAction({ attemptId, rounds });
    setSaving(false);
    if (!persisted.ok) {
      setNote(persisted.error);
      setPhase("idle");
      return;
    }
    onDone();
  }

  function armRound() {
    armedRef.current = true;
    stimulusAtRef.current = null;
    const delay = nextReactDelayMs();
    delayRef.current = delay;
    setPhase("wait");
    setNote("Wait.");
    timerRef.current = window.setTimeout(() => {
      stimulusAtRef.current = performance.now();
      setPhase("go");
      setNote("Tap.");
    }, delay);
  }

  function handleTap() {
    if (saving) return;
    if (phase === "idle") {
      roundsRef.current = [];
      setRoundIndex(0);
      armRound();
      return;
    }
    if (!armedRef.current) return;
    const tapAt = performance.now();
    if (timerRef.current != null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    armedRef.current = false;
    const stimulusAt = stimulusAtRef.current;
    const delayMs = delayRef.current;
    const round: ReactRoundOutcome = isReactFalseStart(stimulusAt, tapAt)
      ? { status: "false_start", delayMs }
      : {
          status: "valid",
          delayMs,
          reactionMs: Math.round(tapAt - (stimulusAt as number)),
        };
    const nextRounds = [...roundsRef.current, round];
    roundsRef.current = nextRounds;
    const nextIndex = nextRounds.length;
    setRoundIndex(nextIndex);
    if (round.status === "false_start") {
      setNote("False start. That round does not count.");
    } else {
      setNote(`${round.reactionMs} ms`);
    }
    setPhase("result");
    window.setTimeout(() => {
      if (nextRounds.length >= REACT_ROUND_COUNT) {
        void finish(nextRounds);
        return;
      }
      armRound();
    }, REACT_HOLD_MS);
  }

  return (
    <button
      type="button"
      onPointerDown={(event) => {
        event.preventDefault();
        handleTap();
      }}
      className="flex min-h-[22rem] w-full flex-col items-center justify-center rounded-sm border border-edge/70 bg-depth px-6 py-16 text-center"
    >
      <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-fg-subtle">
        Round {Math.min(roundIndex + 1, REACT_ROUND_COUNT)} / {REACT_ROUND_COUNT}
      </p>
      <p
        className={`mt-6 font-mono text-5xl font-bold uppercase tracking-[0.12em] ${
          phase === "go" ? "text-signal-red" : "text-fg"
        }`}
      >
        {phase === "idle" ? "Ready" : phase === "wait" ? "Wait" : phase === "go" ? "Go" : note}
      </p>
      <p className="mt-4 max-w-xs text-sm text-fg-muted">
        {saving
          ? "Saving median on this phone, then posting the result."
          : phase === "idle"
            ? "Tap to start. Timing stays on this device."
            : phase === "wait"
              ? "Do not tap yet."
              : phase === "go"
                ? "Tap now."
                : note}
      </p>
    </button>
  );
}
