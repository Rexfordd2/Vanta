/**
 * Coach annotations: a note pinned to a moment of the clip, optionally to a spot on
 * the picture. They live in memory with the player; saving them is a separate decision.
 */

export interface CoachAnnotation {
  id: string;
  /** Media time the note appears, ms. */
  tMs: number;
  /** How long it stays on screen, ms. */
  durationMs: number;
  text: string;
  /** Normalized point on the video the note refers to. */
  anchor?: { x: number; y: number };
  author: "coach" | "athlete";
}

export const ANNOTATION_MAX_CHARS = 140;
export const ANNOTATION_DEFAULT_MS = 2000;

export type AnnotationError = "empty" | "too_long" | "outside_clip" | "bad_anchor";

export function validateAnnotation(a: Omit<CoachAnnotation, "id">, clipDurationMs: number): AnnotationError | null {
  const text = a.text.trim();
  if (!text) return "empty";
  if (text.length > ANNOTATION_MAX_CHARS) return "too_long";
  if (!(a.tMs >= 0) || a.tMs > clipDurationMs || !(a.durationMs > 0)) return "outside_clip";
  if (a.anchor && !(a.anchor.x >= 0 && a.anchor.x <= 1 && a.anchor.y >= 0 && a.anchor.y <= 1)) return "bad_anchor";
  return null;
}

let seq = 0;
export function addAnnotation(list: readonly CoachAnnotation[], a: Omit<CoachAnnotation, "id">, clipDurationMs: number): { list: CoachAnnotation[]; error: AnnotationError | null } {
  const error = validateAnnotation(a, clipDurationMs);
  if (error) return { list: [...list], error };
  seq += 1;
  const next = { ...a, text: a.text.trim(), durationMs: Math.min(a.durationMs, clipDurationMs - a.tMs || a.durationMs), id: `note-${Date.now().toString(36)}-${seq}` };
  return { list: [...list, next].sort((x, y) => x.tMs - y.tMs), error: null };
}

export function removeAnnotation(list: readonly CoachAnnotation[], id: string): CoachAnnotation[] {
  return list.filter((a) => a.id !== id);
}

export function annotationsAt(list: readonly CoachAnnotation[], tMs: number): CoachAnnotation[] {
  return list.filter((a) => a.tMs <= tMs && tMs < a.tMs + a.durationMs);
}
