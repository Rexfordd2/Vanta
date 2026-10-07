import { describe, expect, it } from "vitest";
import {
  canAcceptArenaResults,
  isAllowedArenaJoinTransition,
  isAllowedArenaMatchTransition,
  isTerminalArenaMatchStatus,
} from "@/lib/arena/lifecycle";

describe("arena match lifecycle", () => {
  it("allows draft → open → active → complete", () => {
    expect(isAllowedArenaMatchTransition("draft", "open")).toBe(true);
    expect(isAllowedArenaMatchTransition("open", "active")).toBe(true);
    expect(isAllowedArenaMatchTransition("active", "complete")).toBe(true);
    expect(canAcceptArenaResults("active")).toBe(true);
    expect(canAcceptArenaResults("complete")).toBe(false);
  });

  it("allows draft to jump to active for solo play", () => {
    expect(isAllowedArenaMatchTransition("draft", "active")).toBe(true);
  });

  it("allows cancellation from draft, open, and active only", () => {
    expect(isAllowedArenaMatchTransition("draft", "cancelled")).toBe(true);
    expect(isAllowedArenaMatchTransition("open", "cancelled")).toBe(true);
    expect(isAllowedArenaMatchTransition("active", "cancelled")).toBe(true);
    expect(isAllowedArenaMatchTransition("complete", "cancelled")).toBe(false);
    expect(isTerminalArenaMatchStatus("cancelled")).toBe(true);
    expect(isTerminalArenaMatchStatus("complete")).toBe(true);
  });

  it("rejects illegal match transitions", () => {
    expect(isAllowedArenaMatchTransition("complete", "active")).toBe(false);
    expect(isAllowedArenaMatchTransition("cancelled", "open")).toBe(false);
    expect(isAllowedArenaMatchTransition("active", "draft")).toBe(false);
  });

  it("keeps join-status transitions simple", () => {
    expect(isAllowedArenaJoinTransition("invited", "joined")).toBe(true);
    expect(isAllowedArenaJoinTransition("invited", "declined")).toBe(true);
    expect(isAllowedArenaJoinTransition("joined", "forfeited")).toBe(true);
    expect(isAllowedArenaJoinTransition("declined", "joined")).toBe(false);
    expect(isAllowedArenaJoinTransition("forfeited", "joined")).toBe(false);
  });
});
