/**
 * Movement Lab rewards, kept on this device only.
 *
 * Only the idea id, the best score, how many takes and the last date are
 * kept, in the browser's local storage. No video, frame, landmark or
 * account data is stored, and nothing is sent anywhere. Clearing the
 * browser clears it. Shared rankings need server tables and wait for a
 * reviewed design (docs/camera/movement-lab.md).
 */

export const MOVEMENT_LAB_STORAGE_KEY = "vanta.movementLab.v1";

export interface IdeaRecord {
  best: number;
  takes: number;
  lastAt: string;
}

export type LabRecords = Record<string, IdeaRecord>;

export interface Badge {
  id: string;
  title: string;
  detail: string;
}

export interface TakeReward {
  records: LabRecords;
  /** Best before this take, or null on the first take. */
  previousBest: number | null;
  newBest: boolean;
  /** Badges this take earned for the first time. */
  badges: Badge[];
}

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function storage(): StorageLike | null {
  try {
    return typeof window !== "undefined" && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadRecords(store: StorageLike | null = storage()): LabRecords {
  if (!store) return {};
  try {
    const raw = store.getItem(MOVEMENT_LAB_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return {};
    const out: LabRecords = {};
    for (const [id, rec] of Object.entries(parsed as Record<string, unknown>)) {
      const r = rec as Partial<IdeaRecord>;
      if (typeof r?.best === "number" && typeof r.takes === "number" && typeof r.lastAt === "string") {
        out[id] = { best: r.best, takes: r.takes, lastAt: r.lastAt };
      }
    }
    return out;
  } catch {
    return {};
  }
}

function saveRecords(records: LabRecords, store: StorageLike | null): void {
  if (!store) return;
  try {
    store.setItem(MOVEMENT_LAB_STORAGE_KEY, JSON.stringify(records));
  } catch {
    // Storage full or blocked: the reward still shows for this take.
  }
}

/** Badges a set of records has earned. */
export function earnedBadges(records: LabRecords): Badge[] {
  const ids = Object.keys(records);
  const takes = ids.reduce((s, id) => s + records[id]!.takes, 0);
  const bests = ids.map((id) => records[id]!.best);
  const out: Badge[] = [];
  if (takes >= 1) out.push({ id: "first-take", title: "First take", detail: "Graded your first movement." });
  if (ids.length >= 3) out.push({ id: "explorer", title: "Explorer", detail: "Tried three different ideas." });
  if (ids.length >= 8) out.push({ id: "all-rounder", title: "All-rounder", detail: "Tried eight different ideas." });
  if (takes >= 10) out.push({ id: "ten-takes", title: "Ten takes", detail: "Graded ten clips." });
  if (bests.some((b) => b >= 80)) out.push({ id: "gold", title: "Gold standard", detail: "Scored 80 or more on an idea." });
  if (bests.some((b) => b >= 90)) out.push({ id: "elite", title: "Elite take", detail: "Scored 90 or more on an idea." });
  return out;
}

/** Records a graded take and works out what it earned. */
export function recordTake(
  ideaId: string,
  score: number,
  options: { now?: Date; store?: StorageLike | null } = {}
): TakeReward {
  const store = options.store === undefined ? storage() : options.store;
  const before = loadRecords(store);
  const prev = before[ideaId] ?? null;
  const records: LabRecords = {
    ...before,
    [ideaId]: {
      best: prev ? Math.max(prev.best, score) : score,
      takes: (prev?.takes ?? 0) + 1,
      lastAt: (options.now ?? new Date()).toISOString(),
    },
  };
  saveRecords(records, store);
  const had = new Set(earnedBadges(before).map((b) => b.id));
  const badges = earnedBadges(records).filter((b) => !had.has(b.id));
  if (prev && score > prev.best) {
    badges.unshift({ id: `best-${ideaId}`, title: "New personal best", detail: `Up from ${prev.best} to ${score}.` });
  }
  return { records, previousBest: prev?.best ?? null, newBest: prev != null && score > prev.best, badges };
}
