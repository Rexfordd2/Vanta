"use client";

import { useEffect, useRef, useState } from "react";
import {
  ARENA_RECORD_BURST_MS,
  ARENA_RECORD_BURST_REDUCED_MS,
  ARENA_RECORD_HEADLINES,
  type ArenaRecordScope,
} from "@/lib/arena/records";

const HEADLINE: Record<Exclude<ArenaRecordScope, "venue">, string> = ARENA_RECORD_HEADLINES;

export function ArenaRecordBurst({
  kind,
  token,
}: {
  kind: Exclude<ArenaRecordScope, "venue">;
  token: string | null;
}) {
  const [visible, setVisible] = useState(false);
  const lastToken = useRef<string | null>(null);

  useEffect(() => {
    if (!token || token === lastToken.current) return;
    lastToken.current = token;
    setVisible(true);
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timeout = window.setTimeout(
      () => setVisible(false),
      reduced ? ARENA_RECORD_BURST_REDUCED_MS : ARENA_RECORD_BURST_MS
    );
    return () => window.clearTimeout(timeout);
  }, [token]);

  if (!visible || !token) return null;

  return (
    <div
      className="pointer-events-none fixed inset-0 z-[90] flex items-center justify-center bg-canvas/70"
      role="status"
      aria-live="polite"
    >
      <p className="animate-arena-record-burst font-mono text-4xl font-bold uppercase tracking-[0.16em] text-signal-red sm:text-5xl">
        {HEADLINE[kind]}
      </p>
    </div>
  );
}
