"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  CaptureAudioEngine,
  isAudioContextSupported,
  isHtmlAudioSupported,
  type CaptureAudioActionResult,
} from "@/lib/capture/capture-audio-engine";

const METRONOME_TEST_BPM = 80;
const METRONOME_TEST_DURATION_MS = 10_000;

function formatResult(result: CaptureAudioActionResult | null): string {
  if (!result) return "—";
  return [
    `clicked: ${new Date(result.clickedAtMs).toISOString()}`,
    `success: ${result.success}`,
    `resume: ${result.resumeSuccess ?? "n/a"}`,
    `ctx: ${result.contextStateAfter}`,
    `oscillator: ${result.oscillatorStarted}`,
    `fallback: ${result.fallbackPlayResolved ?? "n/a"}`,
    result.errorMessage ? `error: ${result.errorMessage}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Development/beta audio diagnostic — not linked from main nav.
 * Uses the same CaptureAudioEngine as live capture.
 */
export function CaptureAudioTestPanel() {
  const engineRef = useRef<CaptureAudioEngine | null>(null);
  const [isPulsing, setIsPulsing] = useState(false);
  const [metronomeRunning, setMetronomeRunning] = useState(false);
  const [lastAction, setLastAction] = useState<string>("");
  const [lastResult, setLastResult] = useState<CaptureAudioActionResult | null>(null);
  const [userAgent, setUserAgent] = useState("");
  const [initialCtxState, setInitialCtxState] = useState<string>("—");
  const [currentCtxState, setCurrentCtxState] = useState<string>("—");

  const pulse = useCallback(() => {
    setIsPulsing(true);
    setTimeout(() => setIsPulsing(false), 120);
  }, []);

  const ensureEngine = useCallback(() => {
    if (!engineRef.current) {
      engineRef.current = new CaptureAudioEngine(pulse);
      const d = engineRef.current.getDiagnostics();
      setInitialCtxState(d.initialContextState);
    }
    return engineRef.current;
  }, [pulse]);

  useEffect(() => {
    setUserAgent(typeof navigator !== "undefined" ? navigator.userAgent : "—");
    ensureEngine();
    return () => {
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, [ensureEngine]);

  function syncDiagnostics() {
    const engine = engineRef.current;
    if (!engine) return;
    const d = engine.getDiagnostics();
    setCurrentCtxState(d.currentContextState);
  }

  function record(action: string, result: CaptureAudioActionResult) {
    setLastAction(action);
    setLastResult(result);
    syncDiagnostics();
  }

  async function handleUnlock() {
    const engine = ensureEngine();
    const result = await engine.unlockAudio();
    record("Unlock Audio", result);
  }

  async function handleBeep() {
    const engine = ensureEngine();
    const result = await engine.playTestSound("beep");
    record("WebAudio Beep", result);
  }

  async function handleTone() {
    const engine = ensureEngine();
    const result = await engine.playTestSound("tone");
    record("WebAudio Tone", result);
  }

  async function handleFallback() {
    const engine = ensureEngine();
    const fallback = await engine.playFallbackBeep("beep");
    const result: CaptureAudioActionResult = {
      success: fallback.success,
      clickedAtMs: Date.now(),
      resumeSuccess: null,
      contextStateAfter: engine.getDiagnostics().currentContextState,
      oscillatorStarted: false,
      fallbackPlayResolved: fallback.success,
      errorMessage: fallback.errorMessage,
    };
    pulse();
    record("WAV Fallback Beep", result);
  }

  function handleStartMetronome() {
    const engine = ensureEngine();
    void engine.unlockAudio().then(() => {
      engine.startMetronomeTest(METRONOME_TEST_BPM, METRONOME_TEST_DURATION_MS, "beep");
      setMetronomeRunning(true);
      record("Start Metronome", {
        success: true,
        clickedAtMs: Date.now(),
        resumeSuccess: true,
        contextStateAfter: engine.getDiagnostics().currentContextState,
        oscillatorStarted: false,
        fallbackPlayResolved: null,
        errorMessage: null,
      });
      setTimeout(() => setMetronomeRunning(false), METRONOME_TEST_DURATION_MS + 100);
    });
  }

  function handleStop() {
    engineRef.current?.stopMetronomeTest();
    setMetronomeRunning(false);
    setLastAction("Stop");
    syncDiagnostics();
  }

  const diagnostics = engineRef.current?.getDiagnostics();

  return (
    <div className="mx-auto max-w-lg space-y-6 p-4" data-testid="capture-audio-test">
      <div>
        <h1 className="text-lg font-semibold text-fg">Capture Audio Diagnostic</h1>
        <p className="mt-1 text-sm text-fg-muted">
          Turn volume up. On iPhone, silent mode may affect output depending on browser/device
          behavior.
        </p>
      </div>

      <div className="space-y-2 rounded-sm border border-edge/60 bg-depth/30 p-4 text-xs">
        <p>
          <span className="text-fg-muted">User agent:</span>{" "}
          <span className="break-all font-mono text-fg">{userAgent}</span>
        </p>
        <p>
          <span className="text-fg-muted">AudioContext support:</span>{" "}
          {isAudioContextSupported() ? "yes" : "no"}
        </p>
        <p>
          <span className="text-fg-muted">HTMLAudio support:</span>{" "}
          {isHtmlAudioSupported() ? "yes" : "no"}
        </p>
        <p>
          <span className="text-fg-muted">Initial AudioContext state:</span> {initialCtxState}
        </p>
        <p>
          <span className="text-fg-muted">Current AudioContext state:</span> {currentCtxState}
        </p>
      </div>

      <div className="flex items-center gap-3">
        <div
          aria-hidden
          data-testid="audio-test-beat-light"
          className={cn(
            "h-8 w-8 rounded-full transition-all duration-75",
            isPulsing ? "scale-125 bg-signal-red" : "bg-edge"
          )}
        />
        <p className="text-sm text-fg-muted">Beat light</p>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" onPointerDown={() => void handleUnlock()}>
          Unlock Audio
        </Button>
        <Button type="button" size="sm" onPointerDown={() => void handleBeep()}>
          Test WebAudio Beep
        </Button>
        <Button type="button" size="sm" onPointerDown={() => void handleTone()}>
          Test WebAudio Tone
        </Button>
        <Button type="button" size="sm" onPointerDown={() => void handleFallback()}>
          Test WAV Fallback Beep
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={metronomeRunning}
          onPointerDown={handleStartMetronome}
        >
          Start 10-second Metronome Test
        </Button>
        <Button type="button" variant="secondary" size="sm" onClick={handleStop}>
          Stop
        </Button>
      </div>

      <div className="space-y-2 rounded-sm border border-edge/60 bg-depth/30 p-4">
        <p className="font-mono text-xs uppercase tracking-[0.12em] text-fg-muted">Last action</p>
        <p className="text-sm font-medium text-fg">{lastAction || "—"}</p>
        <p className="font-mono text-[11px] text-fg-subtle" data-testid="audio-test-last-result">
          {formatResult(lastResult)}
        </p>
        {diagnostics ? (
          <p className="font-mono text-[10px] text-fg-muted">
            fallback: {diagnostics.fallbackActive ? "on" : "off"} · last attempt:{" "}
            {diagnostics.lastBeepAttemptMs ?? "—"}
          </p>
        ) : null}
      </div>
    </div>
  );
}
