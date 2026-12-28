/**
 * Coach notes on a Rep Analysis.
 *
 * Two sources are always kept apart: "AI" (the scoring engine's findings, with
 * its confidence) and "Coach" (what a coach writes). A coach can pin a note to
 * a rep or to a moment in the video, and agree with or override the AI
 * verdict. An override keeps the AI verdict beside the coach's, never in place
 * of it.
 *
 * Storage is designed (docs/coaching/draft-migrations) but not applied, so for
 * now these notes live in memory on the screen and are gone when it closes.
 */

export type NoteSource = "coach" | "ai";

export interface CoachNote {
  id: string;
  source: "coach";
  text: string;
  repIndex: number | null;
  timestampMs: number | null;
  createdAt: number;
}

export type VerdictDecision =
  | { kind: "none" }
  | { kind: "agree"; at: number }
  | { kind: "override"; text: string; at: number };

export interface CoachReview {
  notes: CoachNote[];
  verdict: VerdictDecision;
}

export type CoachReviewAction =
  | { type: "add_note"; id: string; text: string; repIndex: number | null; timestampMs: number | null; at: number }
  | { type: "remove_note"; id: string }
  | { type: "agree"; at: number }
  | { type: "override"; text: string; at: number }
  | { type: "clear_verdict" };

/** A note longer than this is cut; matches the draft table's check. */
export const COACH_NOTE_MAX_LENGTH = 1000;

export const EMPTY_COACH_REVIEW: CoachReview = { notes: [], verdict: { kind: "none" } };

export function coachReviewReducer(state: CoachReview, action: CoachReviewAction): CoachReview {
  switch (action.type) {
    case "add_note": {
      const text = action.text.trim().slice(0, COACH_NOTE_MAX_LENGTH);
      if (!text) return state;
      if (action.repIndex == null && action.timestampMs == null) return state;
      const note: CoachNote = {
        id: action.id,
        source: "coach",
        text,
        repIndex: action.repIndex,
        timestampMs: action.timestampMs == null ? null : Math.max(0, Math.round(action.timestampMs)),
        createdAt: action.at,
      };
      return { ...state, notes: [...state.notes, note] };
    }
    case "remove_note":
      return { ...state, notes: state.notes.filter((note) => note.id !== action.id) };
    case "agree":
      return { ...state, verdict: { kind: "agree", at: action.at } };
    case "override": {
      const text = action.text.trim().slice(0, COACH_NOTE_MAX_LENGTH);
      if (!text) return state;
      return { ...state, verdict: { kind: "override", text, at: action.at } };
    }
    case "clear_verdict":
      return { ...state, verdict: { kind: "none" } };
    default:
      return state;
  }
}

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.round(ms / 100)) / 10;
  const minutes = Math.floor(total / 60);
  const seconds = (total - minutes * 60).toFixed(1).padStart(4, "0");
  return `${minutes}:${seconds}`;
}
