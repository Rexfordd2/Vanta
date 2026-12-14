"use client";

/**
 * React, round by round, beside the athlete's previous React attempt (V2 flag). Read
 * only when asked; nothing is saved. The game's own result is unchanged.
 */

import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { ReactComparison, ReactRoundRow } from "@/lib/game-results/react-compare";

export type ReactComparisonFetch = (attemptId: string) => Promise<{ ok: true; comparison: ReactComparison } | { ok: false; reason: string }>;

const cellText = (c: ReactRoundRow["now"] | null) => (!c ? "–" : c.status === "valid" ? `${Math.round(c.ms!)} ms` : c.status === "false_start" ? "False start" : "–");
const change = (ms: number | null) => (ms == null ? "" : ms === 0 ? "same" : ms < 0 ? `${Math.abs(Math.round(ms))} ms faster` : `${Math.round(ms)} ms slower`);

export function ReactRoundTable({ comparison }: { comparison: ReactComparison }) {
  const c = comparison;
  return (
    <div className="space-y-2 text-sm" data-testid="react-round-comparison">
      <table className="w-full text-left">
        <thead className="text-xs text-fg-muted">
          <tr>
            <th className="py-1 font-normal">Round</th>
            <th className="py-1 font-normal">This attempt</th>
            {c.before ? <th className="py-1 font-normal">Previous</th> : null}
            {c.before ? <th className="py-1 font-normal">Change</th> : null}
          </tr>
        </thead>
        <tbody>
          {c.rows.map((r) => (
            <tr key={r.round} className="border-t border-edge/40">
              <td className="py-1">{r.round}</td>
              <td className="py-1 tabular-nums">{cellText(r.now)}</td>
              {c.before ? <td className="py-1 tabular-nums">{cellText(r.before)}</td> : null}
              {c.before ? <td className="py-1 text-fg-muted">{change(r.changeMs)}</td> : null}
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        Median of valid taps: {c.now.medianMs == null ? "not enough valid taps" : `${c.now.medianMs} ms`}, {c.now.falseStarts} false start{c.now.falseStarts === 1 ? "" : "s"}.
        {c.before ? ` Previous attempt: ${c.before.medianMs == null ? "no median" : `${c.before.medianMs} ms`}${c.medianChangeMs != null ? ` (${change(c.medianChangeMs)})` : ""}.` : " No earlier React attempt to compare with."}
      </p>
      <p className="text-xs text-fg-muted">{c.settle}</p>
    </div>
  );
}

export function ReactRoundComparison({ attemptId, fetchComparison }: { attemptId: string; fetchComparison: ReactComparisonFetch }) {
  const [state, setState] = useState<{ kind: "idle" } | { kind: "loading" } | { kind: "error" } | { kind: "ready"; comparison: ReactComparison }>({ kind: "idle" });
  async function open() {
    if (state.kind === "ready") return setState({ kind: "idle" });
    setState({ kind: "loading" });
    const r = await fetchComparison(attemptId);
    setState(r.ok ? { kind: "ready", comparison: r.comparison } : { kind: "error" });
  }
  return (
    <section aria-label="React rounds" className="space-y-2">
      <Button type="button" variant="secondary" className="w-full" onClick={open} disabled={state.kind === "loading"}>
        {state.kind === "loading" ? "Loading rounds…" : state.kind === "ready" ? "Hide rounds" : "Each round vs your last attempt"}
      </Button>
      {state.kind === "error" ? <p className="text-sm text-fg-muted">The saved rounds couldn&apos;t be read.</p> : null}
      {state.kind === "ready" ? <ReactRoundTable comparison={state.comparison} /> : null}
    </section>
  );
}
