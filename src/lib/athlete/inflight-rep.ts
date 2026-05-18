/**
 * Persists the active rep ID after a successful video stamp so refreshing /app/grade
 * can resume the pipeline via /app/processing/[repId].
 */

const STORAGE_KEY = "vanta_grade_inflight_rep";
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

export type InflightRepPayload = { repId: string; savedAt: number };

export function saveInflightRep(repId: string): void {
  if (typeof sessionStorage === "undefined") return;
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify({ repId, savedAt: Date.now() }));
  } catch {
    /* quota / private mode */
  }
}

export function clearInflightRep(): void {
  if (typeof sessionStorage === "undefined") return;
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

export function readInflightRep(): InflightRepPayload | null {
  if (typeof sessionStorage === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<InflightRepPayload>;
    if (typeof parsed.repId !== "string" || typeof parsed.savedAt !== "number") {
      sessionStorage.removeItem(STORAGE_KEY);
      return null;
    }
    if (Date.now() - parsed.savedAt > MAX_AGE_MS) {
      sessionStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return { repId: parsed.repId, savedAt: parsed.savedAt };
  } catch {
    try {
      sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      /* ignore */
    }
    return null;
  }
}
