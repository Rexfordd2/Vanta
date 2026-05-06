"use client";

import { useState } from "react";
import { track } from "@/lib/analytics";

interface DemoResetButtonProps {
  onReset?: () => void;
  className?: string;
}

/**
 * DemoResetButton — appears in demo mode to let presenters reset state instantly.
 *
 * Shown only when NEXT_PUBLIC_DEMO_MODE=true.
 * Resets both the athlete localStorage state and coach workspace state.
 * Fires a demo_reset analytics event for tracking.
 */
export function DemoResetButton({ onReset, className }: DemoResetButtonProps) {
  const [status, setStatus] = useState<"idle" | "resetting" | "done">("idle");

  async function handleReset() {
    setStatus("resetting");

    const { resetDemoAthleteState } = await import("@/lib/demo-athlete-session");
    const { resetCoachWorkspaceState } = await import("@/lib/coach-workspace");

    resetDemoAthleteState();
    resetCoachWorkspaceState();
    track("demo_reset", { source: "demo_page" });

    setStatus("done");

    if (onReset) {
      onReset();
    }

    setTimeout(() => {
      setStatus("idle");
    }, 2000);
  }

  const label =
    status === "resetting"
      ? "Resetting…"
      : status === "done"
        ? "Reset complete"
        : "Reset demo data";

  return (
    <button
      onClick={handleReset}
      disabled={status !== "idle"}
      aria-label="Reset demo data to seeded state"
      className={`rounded-sm border border-vanta-steel px-3 py-1.5 font-mono text-xs uppercase tracking-widest transition-colors disabled:opacity-[0.52] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal-blue focus-visible:ring-offset-2 focus-visible:ring-offset-vanta-black ${
        status === "done"
          ? "border-signal-green/40 text-signal-green"
          : "text-vanta-smoke hover:border-vanta-ash hover:text-vanta-ash"
      } ${className ?? ""}`}
    >
      {label}
    </button>
  );
}

/**
 * DemoModeBanner — sticky demo indicator shown in demo mode.
 * Only renders when NEXT_PUBLIC_DEMO_MODE=true.
 */
export function DemoModeBanner({ onReset }: { onReset?: () => void }) {
  const isDemoMode = process.env.NEXT_PUBLIC_DEMO_MODE === "true";

  if (!isDemoMode) return null;

  return (
    <div className="sticky top-0 z-50 flex items-center justify-between gap-4 border-b border-signal-amber/30 bg-signal-amber/10 px-4 py-2">
      <div className="flex items-center gap-2">
        <span className="h-1.5 w-1.5 rounded-full bg-signal-amber animate-pulse flex-shrink-0" />
        <p className="font-mono text-xs uppercase tracking-widest text-signal-amber">
          Demo Mode · Seeded data · Not live analysis
        </p>
      </div>
      <DemoResetButton onReset={onReset} />
    </div>
  );
}
