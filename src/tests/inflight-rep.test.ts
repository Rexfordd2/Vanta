// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest";
import { clearInflightRep, readInflightRep, saveInflightRep } from "@/lib/athlete/inflight-rep";

describe("inflight-rep", () => {
  afterEach(() => {
    vi.useRealTimers();
    clearInflightRep();
  });

  it("round-trips rep id through sessionStorage", () => {
    saveInflightRep("rep-abc-123");
    const read = readInflightRep();
    expect(read?.repId).toBe("rep-abc-123");
    expect(read?.savedAt).toBeGreaterThan(0);
  });

  it("clears payload when JSON is malformed", () => {
    sessionStorage.setItem("vanta_grade_inflight_rep", "{not-json");
    expect(readInflightRep()).toBeNull();
    expect(sessionStorage.getItem("vanta_grade_inflight_rep")).toBeNull();
  });

  it("drops entries older than MAX_AGE_MS", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-05-11T12:00:00.000Z"));
    saveInflightRep("rep-old");
    vi.setSystemTime(new Date("2026-05-12T13:00:01.000Z"));
    expect(readInflightRep()).toBeNull();
    expect(sessionStorage.getItem("vanta_grade_inflight_rep")).toBeNull();
  });
});
