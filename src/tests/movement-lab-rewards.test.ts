/**
 * Movement Lab rewards: personal bests and badges kept in a local store, with
 * only scores and counts in it.
 */
import { describe, expect, it } from "vitest";
import { MOVEMENT_LAB_STORAGE_KEY, loadRecords, recordTake } from "@/lib/movement-lab/rewards";

function memoryStore() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    raw: () => map.get(MOVEMENT_LAB_STORAGE_KEY),
  };
}

describe("Movement Lab rewards", () => {
  it("sets the mark on a first take and earns the first badge", () => {
    const store = memoryStore();
    const reward = recordTake("vertical-hop", 64, { store, now: new Date("2026-12-29T12:00:00Z") });
    expect(reward.previousBest).toBeNull();
    expect(reward.newBest).toBe(false);
    expect(reward.badges.map((b) => b.id)).toEqual(["first-take"]);
    expect(loadRecords(store)["vertical-hop"]).toEqual({ best: 64, takes: 1, lastAt: "2026-12-29T12:00:00.000Z" });
  });

  it("marks a new personal best and keeps the higher score", () => {
    const store = memoryStore();
    recordTake("vertical-hop", 64, { store });
    const better = recordTake("vertical-hop", 82, { store });
    expect(better.newBest).toBe(true);
    expect(better.badges.map((b) => b.id)).toEqual(["best-vertical-hop", "gold"]);
    const worse = recordTake("vertical-hop", 50, { store });
    expect(worse.newBest).toBe(false);
    expect(worse.previousBest).toBe(82);
    expect(loadRecords(store)["vertical-hop"]!.best).toBe(82);
    expect(loadRecords(store)["vertical-hop"]!.takes).toBe(3);
  });

  it("earns Explorer on the third different idea, once", () => {
    const store = memoryStore();
    recordTake("a", 50, { store });
    recordTake("b", 50, { store });
    expect(recordTake("c", 50, { store }).badges.map((b) => b.id)).toContain("explorer");
    expect(recordTake("c", 40, { store }).badges.map((b) => b.id)).not.toContain("explorer");
  });

  it("stores only scores, counts and dates", () => {
    const store = memoryStore();
    recordTake("plank-hold", 77, { store });
    const saved = JSON.parse(store.raw()!) as Record<string, object>;
    expect(Object.keys(saved["plank-hold"]!).sort()).toEqual(["best", "lastAt", "takes"]);
  });

  it("ignores a broken store and still returns the reward", () => {
    const broken = {
      getItem: () => "{not json",
      setItem: () => {
        throw new Error("full");
      },
    };
    expect(loadRecords(broken)).toEqual({});
    expect(recordTake("x", 70, { store: broken }).badges[0]!.id).toBe("first-take");
    expect(recordTake("x", 70, { store: null }).records.x!.best).toBe(70);
  });
});
