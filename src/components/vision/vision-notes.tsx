"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ANNOTATION_DEFAULT_MS, ANNOTATION_MAX_CHARS, addAnnotation, removeAnnotation, type CoachAnnotation } from "@/lib/vision/annotations";
import { formatMediaTime } from "./vision-timeline";

const ERRORS = {
  empty: "Write a note first.",
  too_long: `Keep notes to ${ANNOTATION_MAX_CHARS} characters.`,
  outside_clip: "That moment is outside the clip.",
  bad_anchor: "That spot is outside the picture.",
} as const;

/** Coach notes pinned to the current moment. Kept with this screen only; not saved. */
export function VisionNotes({
  notes,
  onChange,
  tMs,
  durationMs,
  author,
  pendingAnchor,
  onClearAnchor,
  onSeek,
}: {
  notes: readonly CoachAnnotation[];
  onChange: (n: CoachAnnotation[]) => void;
  tMs: number;
  durationMs: number;
  author: CoachAnnotation["author"];
  pendingAnchor: { x: number; y: number } | null;
  onClearAnchor: () => void;
  onSeek: (t: number) => void;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <p className="label">Coach notes</p>
      <div className="flex gap-2">
        <input
          value={text}
          maxLength={ANNOTATION_MAX_CHARS}
          onChange={(e) => setText(e.target.value)}
          placeholder={pendingAnchor ? "Note for the spot you tapped" : "Note for this moment (tap the video to pin a spot)"}
          className="min-w-0 flex-1 rounded border border-edge bg-raised px-2 py-1 text-sm text-fg"
          aria-label="Note text"
        />
        <Button
          size="sm"
          variant="coach"
          onClick={() => {
            const r = addAnnotation(notes, { tMs, durationMs: ANNOTATION_DEFAULT_MS, text, author, ...(pendingAnchor ? { anchor: pendingAnchor } : {}) }, durationMs);
            if (r.error) return setError(ERRORS[r.error]);
            setError(null);
            setText("");
            onClearAnchor();
            onChange(r.list);
          }}
        >
          Add at {formatMediaTime(tMs)}
        </Button>
      </div>
      {error ? <p className="text-xs text-signal-red">{error}</p> : null}
      {notes.length ? (
        <ul className="space-y-1 text-sm">
          {notes.map((n) => (
            <li key={n.id} className="flex items-center justify-between gap-2">
              <button type="button" className="text-left text-fg-muted hover:text-fg" onClick={() => onSeek(n.tMs)}>
                {formatMediaTime(n.tMs)} · {n.text}
              </button>
              <button type="button" className="text-xs text-fg-subtle hover:text-signal-red" onClick={() => onChange(removeAnnotation(notes, n.id))} aria-label={`Remove note at ${formatMediaTime(n.tMs)}`}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <p className="text-xs text-fg-subtle">Notes stay on this screen and appear in exports. They aren&apos;t saved to the account yet.</p>
    </div>
  );
}
