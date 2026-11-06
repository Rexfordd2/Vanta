import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  approvalPhrase,
  canarySubjects,
  DELETE_ORDER,
  KEEP,
  MUST_BE_EMPTY_BEFORE,
  POST_MIGRATION_HEAD,
  PRE_MIGRATION_HEAD,
  PRODUCTION_REF,
  resetBlock,
  ROW_FILTERS,
} from "../../scripts/identity/clean-slate-reset.mjs";

/** Cascade and restrict edges read from puwjpnmlfwaxtrjtxxsj, child then parent. */
const PRODUCTION_FK_EDGES: Array<[string, string]> = [
  ["arena_crew_members", "arena_crews"],
  ["arena_event_actions", "arena_events"],
  ["arena_event_flags", "arena_events"],
  ["arena_event_members", "arena_events"],
  ["arena_event_flags", "arena_match_results"],
  ["arena_invites", "arena_matches"],
  ["arena_match_players", "arena_matches"],
  ["arena_match_results", "arena_matches"],
  ["arena_room_members", "arena_rooms"],
  ["achievements", "athlete_profiles"],
  ["arena_achievements", "athlete_profiles"],
  ["arena_crew_members", "athlete_profiles"],
  ["arena_event_flags", "athlete_profiles"],
  ["arena_event_members", "athlete_profiles"],
  ["arena_match_players", "athlete_profiles"],
  ["arena_match_results", "athlete_profiles"],
  ["arena_room_members", "athlete_profiles"],
  ["challenge_attempts", "athlete_profiles"],
  ["coach_comments", "athlete_profiles"],
  ["coach_reviews", "athlete_profiles"],
  ["missions", "athlete_profiles"],
  ["rep_analyses", "athlete_profiles"],
  ["rep_captures", "athlete_profiles"],
  ["session_scores", "athlete_profiles"],
  ["sessions", "athlete_profiles"],
  ["team_athletes", "athlete_profiles"],
  ["trend_scores", "athlete_profiles"],
  ["coach_comments", "coach_profiles"],
  ["coach_reviews", "coach_profiles"],
  ["missions", "coach_profiles"],
  ["team_coaches", "coach_profiles"],
  ["arena_crews", "profiles"],
  ["arena_event_actions", "profiles"],
  ["arena_event_flags", "profiles"],
  ["arena_events", "profiles"],
  ["arena_invites", "profiles"],
  ["arena_matches", "profiles"],
  ["arena_rooms", "profiles"],
  ["athlete_profiles", "profiles"],
  ["billing_customers", "profiles"],
  ["coach_profiles", "profiles"],
  ["privacy_requests", "profiles"],
  ["coach_reviews", "rep_analyses"],
  ["detected_faults", "rep_analyses"],
  ["metric_scores", "rep_analyses"],
  ["recommended_cues", "rep_analyses"],
  ["coach_comments", "rep_captures"],
  ["coach_reviews", "rep_captures"],
  ["pose_frames", "rep_captures"],
  ["rep_analyses", "rep_captures"],
  ["rep_analyses", "sessions"],
  ["rep_captures", "sessions"],
  ["session_scores", "sessions"],
  ["team_athletes", "teams"],
  ["team_coaches", "teams"],
];

describe("clean-slate reset plan", () => {
  it("deletes every child before the parent it references", () => {
    const position = (name: string) => DELETE_ORDER.indexOf(`public.${name}`);
    for (const [child, parent] of PRODUCTION_FK_EDGES) {
      expect(position(child), child).toBeGreaterThanOrEqual(0);
      expect(position(parent), parent).toBeGreaterThanOrEqual(0);
      expect(position(child), `${child} before ${parent}`).toBeLessThan(position(parent));
    }
    expect(DELETE_ORDER.at(-1)).toBe("public.profiles");
  });

  it("keeps the catalog, migration history, and identity issuers out of the delete list", () => {
    for (const name of KEEP) expect(DELETE_ORDER).not.toContain(name);
    for (const name of DELETE_ORDER) {
      expect(name.startsWith("public.") || name.startsWith("vanta_identity.")).toBe(true);
    }
    expect(DELETE_ORDER).not.toContain("vanta_identity.allowed_issuers");
    expect(DELETE_ORDER.join(",")).not.toMatch(/movement_profiles|fault_definitions|cue_definitions|music_bank_tracks|schema_migrations/);
    expect(ROW_FILTERS["public.music_tracks"]).toContain("is_app_preset");
  });

  it("uses no cascade and leaves Storage and Auth rows to their APIs", () => {
    const sql = resetBlock({ rehearse: false }).toLowerCase();
    expect(sql).not.toContain("cascade");
    expect(sql).not.toContain("truncate");
    expect(sql).not.toContain("storage.objects");
    expect(sql).not.toContain("auth.users");
    expect(resetBlock({ rehearse: true })).toContain("rehearsal-rollback");
  });

  it("requires founder review when records outside the manifest exist", () => {
    expect(MUST_BE_EMPTY_BEFORE).toEqual(
      expect.arrayContaining(["public.privacy_requests", "public.billing_customers"]),
    );
  });

  it("binds approval to the production project and one commit", () => {
    const sha = "961a716057a505cd1bb2160853828c5020e7f35b";
    expect(approvalPhrase(sha)).toBe(`APPROVE VANTA CLEAN-SLATE CUTOVER ${PRODUCTION_REF} ${sha}`);
    expect(PRODUCTION_REF).toBe("puwjpnmlfwaxtrjtxxsj");
  });

  it("returns from canary cleanup before the unscoped reset", () => {
    const source = readFileSync(new URL("../../scripts/identity/clean-slate-reset.mjs", import.meta.url), "utf8");
    const canary = source.indexOf('args.mode === "canary-dry-run"');
    const returned = source.indexOf("return;", canary);
    const wipe = source.indexOf("await removeStorage");
    expect(canary).toBeGreaterThan(0);
    expect(returned).toBeGreaterThan(canary);
    expect(wipe).toBeGreaterThan(returned);
    const branch = source.slice(canary, returned);
    expect(branch).not.toContain("removeAuthUsers");
    expect(branch).not.toContain("resetBlock");
    expect(branch).not.toContain("removeStorage");
  });

  it("scopes canary cleanup to explicit Clerk subjects", () => {
    expect(canarySubjects("user_abc123, user_DEF456")).toEqual(["user_abc123", "user_DEF456"]);
    expect(canarySubjects("")).toBeNull();
    expect(canarySubjects("none")).toEqual([]);
    expect(canarySubjects("athlete@example.com")).toBeNull();
    expect(canarySubjects("user_abc,*")).toBeNull();
    expect(POST_MIGRATION_HEAD > PRE_MIGRATION_HEAD).toBe(true);
  });
});
