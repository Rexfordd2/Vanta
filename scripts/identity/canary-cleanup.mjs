/**
 * Scoped cleanup for one canary run.
 *
 * Deletes only inventoried rows and storage keys that are proved to belong to the
 * approved issuer, the exact Clerk subjects, and those created IDs. It never calls
 * the full reset, never deletes auth.users, and never deletes an unlisted object.
 */
import { readFileSync } from "node:fs";
import { BUCKETS, DELETE_ORDER } from "./clean-slate-reset.mjs";

export const PRODUCTION_ISSUER = "https://clerk.athletehouze.com";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SUBJECT = /^user_[A-Za-z0-9]+$/;
const STORAGE_REST = /^[A-Za-z0-9._/-]+$/;

/** Profile-valued columns. A row that mixes canary and non-canary values is blocking. */
export const PROFILE_COLUMNS = {
  "public.profiles": ["id"],
  "public.athlete_profiles": ["id"],
  "public.coach_profiles": ["id"],
  "public.teams": ["owner_coach_id"],
  "public.team_coaches": ["coach_id"],
  "public.team_athletes": ["athlete_id"],
  "public.missions": ["athlete_id", "coach_id"],
  "public.sessions": ["athlete_id", "coach_id"],
  "public.rep_captures": ["athlete_id"],
  "public.rep_analyses": ["athlete_id"],
  "public.session_scores": ["athlete_id"],
  "public.trend_scores": ["athlete_id"],
  "public.challenge_attempts": ["athlete_id"],
  "public.coach_reviews": ["athlete_id", "coach_id"],
  "public.coach_comments": ["athlete_id", "coach_id"],
  "public.privacy_requests": ["requester_id"],
  "public.billing_customers": ["profile_id"],
  "public.enrollment_invitations": ["invited_by"],
  "public.music_tracks": ["created_by"],
  "public.achievements": ["athlete_id"],
  "public.arena_achievements": ["athlete_id"],
  "vanta_identity.clerk_links": ["profile_id"],
  "vanta_identity.role_grants": ["profile_id"],
  "public.arena_crews": ["created_by"],
  "public.arena_crew_members": ["athlete_id"],
  "public.arena_events": ["created_by", "current_turn_athlete_id"],
  "public.arena_event_members": ["athlete_id"],
  "public.arena_event_flags": ["athlete_id", "created_by"],
  "public.arena_event_actions": ["actor_id", "target_athlete_id"],
  "public.arena_rooms": ["created_by", "current_turn_athlete_id"],
  "public.arena_room_members": ["athlete_id"],
  "public.arena_matches": ["created_by"],
  "public.arena_match_players": ["athlete_id"],
  "public.arena_match_results": ["athlete_id"],
  "public.arena_invites": ["created_by", "redeemed_by"],
};

/** Non-profile parents. The parent row must already be classified. */
export const PARENT_COLUMNS = {
  "public.team_coaches": [["team_id", "public.teams"]],
  "public.team_athletes": [["team_id", "public.teams"]],
  "public.missions": [["team_id", "public.teams"]],
  "public.sessions": [["team_id", "public.teams"], ["mission_id", "public.missions"]],
  "public.rep_captures": [["session_id", "public.sessions"], ["challenge_attempt_id", "public.challenge_attempts"]],
  "public.pose_frames": [["rep_capture_id", "public.rep_captures"]],
  "public.rep_analyses": [["rep_capture_id", "public.rep_captures"], ["session_id", "public.sessions"]],
  "public.metric_scores": [["rep_analysis_id", "public.rep_analyses"]],
  "public.detected_faults": [["rep_analysis_id", "public.rep_analyses"]],
  "public.recommended_cues": [["rep_analysis_id", "public.rep_analyses"]],
  "public.session_scores": [["session_id", "public.sessions"], ["best_rep_id", "public.rep_captures"]],
  "public.coach_reviews": [["rep_analysis_id", "public.rep_analyses"], ["rep_capture_id", "public.rep_captures"]],
  "public.coach_comments": [["rep_capture_id", "public.rep_captures"]],
  "public.privacy_requests": [["target_rep_capture_id", "public.rep_captures"], ["target_session_id", "public.sessions"]],
  "public.challenge_attempts": [
    ["rep_analysis_id", "public.rep_analyses"],
    ["rep_capture_id", "public.rep_captures"],
    ["arena_match_id", "public.arena_matches"],
    ["source_attempt_id", "public.challenge_attempts"],
  ],
  "public.achievements": [["mission_id", "public.missions"]],
  "public.arena_events": [
    ["current_match_id", "public.arena_matches"],
    ["qualifier_match_id", "public.arena_matches"],
    ["final_match_id", "public.arena_matches"],
  ],
  "public.arena_rooms": [["match_id", "public.arena_matches"]],
  "public.arena_matches": [["event_id", "public.arena_events"]],
  "public.arena_crew_members": [["crew_id", "public.arena_crews"]],
  "public.arena_event_members": [["event_id", "public.arena_events"]],
  "public.arena_event_flags": [["event_id", "public.arena_events"], ["result_id", "public.arena_match_results"]],
  "public.arena_event_actions": [["event_id", "public.arena_events"], ["target_result_id", "public.arena_match_results"]],
  "public.arena_room_members": [["room_id", "public.arena_rooms"]],
  "public.arena_match_players": [["match_id", "public.arena_matches"]],
  "public.arena_match_results": [
    ["match_id", "public.arena_matches"],
    ["challenge_attempt_id", "public.challenge_attempts"],
    ["rep_analysis_id", "public.rep_analyses"],
  ],
  "public.arena_invites": [["match_id", "public.arena_matches"]],
};

export const ROW_ID = {
  "vanta_identity.clerk_links": (row) => row.profile_id,
  "vanta_identity.role_grants": (row) => `${row.profile_id}:${row.role}`,
};

const CLASSIFY_ORDER = [
  "public.profiles",
  "public.athlete_profiles",
  "public.coach_profiles",
  "vanta_identity.clerk_links",
  "vanta_identity.role_grants",
  "public.teams",
  "public.team_coaches",
  "public.team_athletes",
  "public.missions",
  "public.sessions",
  "public.rep_captures",
  "public.pose_frames",
  "public.rep_analyses",
  "public.metric_scores",
  "public.detected_faults",
  "public.recommended_cues",
  "public.session_scores",
  "public.trend_scores",
  "public.challenge_attempts",
  "public.achievements",
  "public.arena_achievements",
  "public.coach_comments",
  "public.coach_reviews",
  "public.privacy_requests",
  "public.billing_customers",
  "public.enrollment_invitations",
  "public.music_tracks",
  "public.arena_crews",
  "public.arena_crew_members",
  "public.arena_rooms",
  "public.arena_room_members",
  "public.arena_matches",
  "public.arena_match_players",
  "public.arena_match_results",
  "public.arena_invites",
  "public.arena_events",
  "public.arena_event_members",
  "public.arena_event_flags",
  "public.arena_event_actions",
];

const DELETABLE_PARENTS = new Set([
  "public.profiles",
  "public.athlete_profiles",
  "public.coach_profiles",
  "public.teams",
  "public.sessions",
  "public.rep_captures",
  "public.rep_analyses",
  "public.missions",
  "public.challenge_attempts",
  "public.arena_crews",
  "public.arena_events",
  "public.arena_rooms",
  "public.arena_matches",
  "public.arena_match_results",
]);

export const COVERED_FOREIGN_KEYS = [
  ["public.athlete_profiles", "id", "public.profiles"],
  ["public.coach_profiles", "id", "public.profiles"],
  ["public.teams", "owner_coach_id", "public.coach_profiles"],
  ["public.team_coaches", "team_id", "public.teams"],
  ["public.team_coaches", "coach_id", "public.coach_profiles"],
  ["public.team_athletes", "team_id", "public.teams"],
  ["public.team_athletes", "athlete_id", "public.athlete_profiles"],
  ["public.missions", "athlete_id", "public.athlete_profiles"],
  ["public.missions", "coach_id", "public.coach_profiles"],
  ["public.missions", "team_id", "public.teams"],
  ["public.sessions", "athlete_id", "public.athlete_profiles"],
  ["public.sessions", "coach_id", "public.coach_profiles"],
  ["public.sessions", "team_id", "public.teams"],
  ["public.sessions", "mission_id", "public.missions"],
  ["public.rep_captures", "session_id", "public.sessions"],
  ["public.rep_captures", "athlete_id", "public.athlete_profiles"],
  ["public.pose_frames", "rep_capture_id", "public.rep_captures"],
  ["public.rep_analyses", "rep_capture_id", "public.rep_captures"],
  ["public.rep_analyses", "session_id", "public.sessions"],
  ["public.rep_analyses", "athlete_id", "public.athlete_profiles"],
  ["public.metric_scores", "rep_analysis_id", "public.rep_analyses"],
  ["public.detected_faults", "rep_analysis_id", "public.rep_analyses"],
  ["public.recommended_cues", "rep_analysis_id", "public.rep_analyses"],
  ["public.session_scores", "session_id", "public.sessions"],
  ["public.session_scores", "athlete_id", "public.athlete_profiles"],
  ["public.session_scores", "best_rep_id", "public.rep_captures"],
  ["public.trend_scores", "athlete_id", "public.athlete_profiles"],
  ["public.trend_scores", "session_id", "public.sessions"],
  ["public.challenge_attempts", "athlete_id", "public.athlete_profiles"],
  ["public.challenge_attempts", "rep_analysis_id", "public.rep_analyses"],
  ["public.coach_reviews", "rep_analysis_id", "public.rep_analyses"],
  ["public.coach_reviews", "rep_capture_id", "public.rep_captures"],
  ["public.coach_reviews", "athlete_id", "public.athlete_profiles"],
  ["public.coach_reviews", "coach_id", "public.coach_profiles"],
  ["public.coach_comments", "rep_capture_id", "public.rep_captures"],
  ["public.coach_comments", "athlete_id", "public.athlete_profiles"],
  ["public.coach_comments", "coach_id", "public.coach_profiles"],
  ["public.privacy_requests", "requester_id", "public.profiles"],
  ["public.privacy_requests", "target_rep_capture_id", "public.rep_captures"],
  ["public.privacy_requests", "target_session_id", "public.sessions"],
  ["public.billing_customers", "profile_id", "public.profiles"],
  ["public.enrollment_invitations", "invited_by", "public.profiles"],
  ["public.enrollment_invitations", "team_id", "public.teams"],
  ["public.music_tracks", "created_by", "public.profiles"],
  ["public.achievements", "athlete_id", "public.athlete_profiles"],
  ["public.achievements", "mission_id", "public.missions"],
  ["public.rep_captures", "challenge_attempt_id", "public.challenge_attempts"],
  ["public.challenge_attempts", "rep_capture_id", "public.rep_captures"],
  ["public.challenge_attempts", "arena_match_id", "public.arena_matches"],
  ["public.challenge_attempts", "source_attempt_id", "public.challenge_attempts"],
  ["public.arena_achievements", "athlete_id", "public.athlete_profiles"],
  ["public.arena_events", "current_match_id", "public.arena_matches"],
  ["public.arena_events", "qualifier_match_id", "public.arena_matches"],
  ["public.arena_events", "final_match_id", "public.arena_matches"],
  ["public.arena_events", "current_turn_athlete_id", "public.athlete_profiles"],
  ["public.arena_event_flags", "result_id", "public.arena_match_results"],
  ["public.arena_event_actions", "target_athlete_id", "public.athlete_profiles"],
  ["public.arena_event_actions", "target_result_id", "public.arena_match_results"],
  ["public.arena_rooms", "match_id", "public.arena_matches"],
  ["public.arena_rooms", "current_turn_athlete_id", "public.athlete_profiles"],
  ["public.arena_matches", "event_id", "public.arena_events"],
  ["public.arena_match_results", "challenge_attempt_id", "public.challenge_attempts"],
  ["public.arena_match_results", "rep_analysis_id", "public.rep_analyses"],
  ["vanta_identity.clerk_links", "profile_id", "public.profiles"],
  ["vanta_identity.role_grants", "profile_id", "public.profiles"],
  ["public.arena_crews", "created_by", "public.profiles"],
  ["public.arena_crew_members", "crew_id", "public.arena_crews"],
  ["public.arena_crew_members", "athlete_id", "public.athlete_profiles"],
  ["public.arena_events", "created_by", "public.profiles"],
  ["public.arena_event_members", "event_id", "public.arena_events"],
  ["public.arena_event_members", "athlete_id", "public.athlete_profiles"],
  ["public.arena_event_flags", "event_id", "public.arena_events"],
  ["public.arena_event_flags", "athlete_id", "public.athlete_profiles"],
  ["public.arena_event_flags", "created_by", "public.profiles"],
  ["public.arena_event_actions", "event_id", "public.arena_events"],
  ["public.arena_event_actions", "actor_id", "public.profiles"],
  ["public.arena_rooms", "created_by", "public.profiles"],
  ["public.arena_room_members", "room_id", "public.arena_rooms"],
  ["public.arena_room_members", "athlete_id", "public.athlete_profiles"],
  ["public.arena_matches", "created_by", "public.profiles"],
  ["public.arena_match_players", "match_id", "public.arena_matches"],
  ["public.arena_match_players", "athlete_id", "public.athlete_profiles"],
  ["public.arena_match_results", "match_id", "public.arena_matches"],
  ["public.arena_match_results", "athlete_id", "public.athlete_profiles"],
  ["public.arena_invites", "match_id", "public.arena_matches"],
  ["public.arena_invites", "created_by", "public.profiles"],
  ["public.arena_invites", "redeemed_by", "public.profiles"],
];

const COVERED_KEY = new Set(COVERED_FOREIGN_KEYS.map((item) => item.join("->")));

function rowId(table, row) {
  const reader = ROW_ID[table];
  return reader ? reader(row) : row.id;
}

function quoteId(value) {
  if (!UUID.test(value)) throw new Error("malformed id");
  return `'${value.toLowerCase()}'`;
}

export function parseCanaryInventory(input) {
  const problems = [];
  const source = typeof input === "string" ? JSON.parse(input) : input;
  if (!source || typeof source !== "object" || Array.isArray(source)) return { ok: false, reason: "inventory is missing" };
  if (source.issuer !== PRODUCTION_ISSUER) problems.push("issuer is not the production issuer");
  const subjects = Array.isArray(source.subjects) ? source.subjects : null;
  const profileIds = Array.isArray(source.profileIds) ? source.profileIds : null;
  if (!subjects || subjects.length === 0 || subjects.some((item) => !SUBJECT.test(item))) problems.push("subjects are missing or malformed");
  if (subjects && new Set(subjects).size !== subjects.length) problems.push("subjects are ambiguous");
  if (!profileIds || profileIds.length === 0 || profileIds.some((item) => !UUID.test(item))) problems.push("profile ids are missing or malformed");
  if (profileIds && new Set(profileIds.map((item) => item.toLowerCase())).size !== profileIds.length) problems.push("profile ids are ambiguous");
  if (subjects && profileIds && subjects.length !== profileIds.length) problems.push("subjects and profile ids do not pair");
  const rows = {};
  const rawRows = source.rows && typeof source.rows === "object" ? source.rows : null;
  if (!rawRows) problems.push("row inventory is missing");
  for (const [table, ids] of Object.entries(rawRows ?? {})) {
    if (!CLASSIFY_ORDER.includes(table)) {
      problems.push(`unexpected table ${table}`);
      continue;
    }
    if (!Array.isArray(ids)) {
      problems.push(`malformed ids for ${table}`);
      continue;
    }
    const parsed = [];
    for (const id of ids) {
      if (table === "vanta_identity.role_grants") {
        const [profileId, role] = String(id).split(":");
        if (!UUID.test(profileId ?? "") || !["athlete", "coach", "administrator"].includes(role)) problems.push("malformed role grant id");
        else parsed.push(`${profileId.toLowerCase()}:${role}`);
      } else if (!UUID.test(String(id))) problems.push(`malformed id in ${table}`);
      else parsed.push(String(id).toLowerCase());
    }
    if (new Set(parsed).size !== parsed.length) problems.push(`duplicate ids in ${table}`);
    rows[table] = parsed;
  }
  const storage = [];
  if (!Array.isArray(source.storage)) problems.push("storage inventory is missing");
  const profiles = new Set((profileIds ?? []).filter((item) => UUID.test(item)).map((item) => item.toLowerCase()));
  for (const item of source.storage ?? []) {
    const bucket = item?.bucket;
    const name = item?.name;
    if (!BUCKETS.includes(bucket) || typeof name !== "string" || name.includes("..") || name.includes("\\")) {
      problems.push("malformed storage key");
      continue;
    }
    const prefix = name.split("/")[0]?.toLowerCase();
    if (!profiles.has(prefix) || !STORAGE_REST.test(name.slice(prefix.length + 1)) || !name.startsWith(`${prefix}/`)) {
      problems.push("storage key is outside the canary profiles");
      continue;
    }
    storage.push({ bucket, name });
  }
  if (storage.length !== new Set(storage.map((item) => `${item.bucket}:${item.name}`)).size) problems.push("duplicate storage keys");
  if (problems.length) return { ok: false, reason: problems[0], problems };
  return {
    ok: true,
    inventory: {
      issuer: source.issuer,
      subjects: [...new Set(subjects)],
      profileIds: [...profiles],
      rows,
      storage,
    },
  };
}

export function uncoveredForeignKeys(foreignKeys) {
  return (foreignKeys ?? []).filter((fk) => {
    if (!DELETABLE_PARENTS.has(fk.parent)) return false;
    return !COVERED_KEY.has(`${fk.child}->${fk.column}->${fk.parent}`);
  });
}

function indexRows(rows) {
  const indexed = {};
  for (const table of CLASSIFY_ORDER) {
    indexed[table] = new Map();
    for (const row of rows?.[table] ?? []) {
      if (rowId(table, row) == null) continue;
      indexed[table].set(String(rowId(table, row)).toLowerCase(), row);
    }
  }
  return indexed;
}

function classifyRow(table, row, profiles, owned) {
  if (table === "public.music_tracks" && (row.is_app_preset === true || row.is_app_preset === "t")) return "unrelated";
  if (table === "vanta_identity.clerk_links" && row.issuer !== PRODUCTION_ISSUER) {
    return profiles.has(String(row.profile_id).toLowerCase()) ? "blocking" : "unrelated";
  }
  let canary = false;
  let other = false;
  let unproved = false;
  for (const column of PROFILE_COLUMNS[table] ?? []) {
    const value = row[column];
    if (value == null || value === "") continue;
    if (profiles.has(String(value).toLowerCase())) canary = true;
    else other = true;
  }
  for (const [column, parent] of PARENT_COLUMNS[table] ?? []) {
    const value = row[column];
    if (value == null || value === "") continue;
    const key = String(value).toLowerCase();
    if (owned[parent]?.has(key)) canary = true;
    else if ((PROFILE_COLUMNS[table] ?? []).length === 0) {
      const parentRows = owned._rows?.[parent];
      if (parentRows && !parentRows.has(key)) unproved = true;
      else other = true;
    }
  }
  if (unproved && canary) return "unproved";
  if (canary && other) return "blocking";
  if (canary) return "owned";
  return "unrelated";
}

export function planCanaryCleanup({ inventory, links, rows, storage, foreignKeys }) {
  const parsed = inventory?.issuer ? { ok: true, inventory } : parseCanaryInventory(inventory);
  if (!parsed.ok) return { ok: false, reason: parsed.reason, problems: parsed.problems ?? [parsed.reason] };
  const spec = parsed.inventory;
  const problems = [];
  const uncovered = uncoveredForeignKeys(foreignKeys);
  if (uncovered.length) problems.push(`unproved ownership ${uncovered[0].child}.${uncovered[0].column}`);
  const profiles = new Set(spec.profileIds);
  const subjectSet = new Set(spec.subjects);
  const presentProfiles = new Set((rows?.["public.profiles"] ?? []).map((row) => String(row.id).toLowerCase()));
  const linkedProfiles = new Set();
  for (const subject of spec.subjects) {
    const matches = (links ?? []).filter((link) => link.clerk_sub === subject);
    if (matches.length > 1) problems.push(`ambiguous link for ${subject}`);
    const link = matches[0];
    if (!link) continue;
    if (link.issuer !== PRODUCTION_ISSUER) problems.push("link issuer does not match");
    if (!profiles.has(String(link.profile_id).toLowerCase())) problems.push("link profile is outside the inventory");
    linkedProfiles.add(String(link.profile_id).toLowerCase());
  }
  for (const id of profiles) {
    if (!linkedProfiles.has(id) && presentProfiles.has(id)) problems.push("missing link for a profile that still exists");
  }
  for (const link of links ?? []) {
    const profile = String(link.profile_id).toLowerCase();
    if (profiles.has(profile) && (link.issuer !== PRODUCTION_ISSUER || !subjectSet.has(link.clerk_sub))) {
      problems.push("inventory profile has a conflicting link");
    }
  }
  if (problems.length) return { ok: false, reason: problems[0], problems };

  const indexed = indexRows(rows);
  const owned = { _rows: indexed };
  const blocking = [];
  for (const table of CLASSIFY_ORDER) {
    owned[table] = new Set();
    for (const row of indexed[table].values()) {
      const kind = classifyRow(table, row, profiles, owned);
      const id = String(rowId(table, row)).toLowerCase();
      if (kind === "owned") owned[table].add(id);
      else if (kind === "blocking" || kind === "unproved") blocking.push({ table, id, kind });
    }
  }
  for (const [id] of indexed["public.teams"] ?? []) {
    if (!owned["public.teams"].has(id)) continue;
    for (const name of ["public.team_athletes", "public.team_coaches"]) {
      for (const member of indexed[name].values()) {
        if (String(member.team_id).toLowerCase() !== id) continue;
        if (!owned[name].has(String(rowId(name, member)).toLowerCase())) {
          owned["public.teams"].delete(id);
          blocking.push({ table: "public.teams", id, kind: "blocking" });
        }
      }
    }
  }
  for (const [child, column, parent] of COVERED_FOREIGN_KEYS) {
    if (!owned[parent] || !indexed[child]) continue;
    for (const row of indexed[child].values()) {
      const value = row[column];
      if (value == null || value === "") continue;
      if (!owned[parent].has(String(value).toLowerCase())) continue;
      const childId = String(rowId(child, row)).toLowerCase();
      if (!owned[child]?.has(childId)) blocking.push({ table: child, id: childId, kind: "blocking" });
    }
  }
  if (blocking.length) return { ok: false, reason: `${blocking[0].kind} row in ${blocking[0].table}`, problems: blocking.map((item) => `${item.kind} ${item.table}`) };

  const ownedStorage = [];
  for (const object of storage ?? []) {
    const prefix = String(object.name ?? "").split("/")[0]?.toLowerCase();
    if (!profiles.has(prefix)) continue;
    if (!BUCKETS.includes(object.bucket_id ?? object.bucket) || String(object.name).includes("..")) {
      return { ok: false, reason: "canary storage key is malformed", problems: ["malformed storage"] };
    }
    ownedStorage.push({ bucket: object.bucket_id ?? object.bucket, name: object.name });
  }
  const wantedStorage = new Set(spec.storage.map((item) => `${item.bucket}:${item.name}`));
  const foundStorage = new Set(ownedStorage.map((item) => `${item.bucket}:${item.name}`));
  for (const key of foundStorage) if (!wantedStorage.has(key)) problems.push("storage scope expanded");
  for (const item of spec.storage) {
    const live = (storage ?? []).find((object) => (object.bucket_id ?? object.bucket) === item.bucket && object.name === item.name);
    if (live && !foundStorage.has(`${item.bucket}:${item.name}`)) problems.push("storage key is not owned by the canary");
  }

  const deletions = {};
  const absent = {};
  for (const table of CLASSIFY_ORDER) {
    const wanted = new Set(spec.rows[table] ?? []);
    const found = owned[table] ?? new Set();
    for (const id of found) if (!wanted.has(id)) problems.push(`row scope expanded in ${table}`);
    for (const id of wanted) {
      if (!found.has(id)) {
        const live = indexed[table].get(id);
        if (live) problems.push(`inventoried row in ${table} is not owned by the canary`);
        else absent[table] = (absent[table] ?? 0) + 1;
      }
    }
    deletions[table] = [...found].filter((id) => wanted.has(id));
  }
  if (problems.length) return { ok: false, reason: problems[0], problems };
  const storageDeletions = ownedStorage.filter((item) => wantedStorage.has(`${item.bucket}:${item.name}`));
  return {
    ok: true,
    reason: "scoped",
    manifest: {
      issuer: spec.issuer,
      subjects: spec.subjects,
      profileIds: spec.profileIds,
      rows: Object.fromEntries(Object.entries(deletions).filter(([, ids]) => ids.length).map(([table, ids]) => [table, ids.length])),
      storage: storageDeletions.map((item) => ({ bucket: item.bucket, name: item.name })),
      absent,
    },
    deletions: { rows: deletions, storage: storageDeletions },
  };
}

export function canaryCleanupCallsFullReset() {
  const body = `${runCanaryCleanup}${applyCanaryPlan}${planCanaryCleanup}`;
  return /removeStorage|resetBlock|removeAuthUsers|deleteUser|auth\.users/.test(body);
}

function sqlFor(table, ids) {
  if (table === "vanta_identity.role_grants") {
    const pairs = ids.map((id) => {
      const [profileId, role] = id.split(":");
      if (!["athlete", "coach", "administrator"].includes(role)) throw new Error("malformed role grant");
      return `(${quoteId(profileId)}, '${role}')`;
    });
    return `delete from vanta_identity.role_grants where (profile_id, role) in (${pairs.join(", ")})`;
  }
  if (table === "vanta_identity.clerk_links") {
    return `delete from vanta_identity.clerk_links where issuer = '${PRODUCTION_ISSUER}' and profile_id in (${ids.map(quoteId).join(", ")})`;
  }
  const quoted = table.startsWith("vanta_identity.") ? table : table;
  return `delete from ${quoted} where id in (${ids.map(quoteId).join(", ")})`;
}

export async function applyCanaryPlan(db, plan, storageRemover) {
  if (!plan?.ok) throw new Error("refusing to apply a rejected canary plan");
  const completed = [];
  for (const object of plan.deletions.storage) {
    try {
      await storageRemover(object);
      completed.push(`storage:${object.bucket}:${object.name}`);
    } catch (error) {
      return { ok: false, reason: "storage delete failed", completed };
    }
  }
  for (const table of DELETE_ORDER) {
    const ids = plan.deletions.rows[table] ?? [];
    if (!ids.length) continue;
    if (!CLASSIFY_ORDER.includes(table)) return { ok: false, reason: "unexpected table", completed };
    const result = await db.run(sqlFor(table, ids));
    if (!result.ok) return { ok: false, reason: `row delete failed in ${table}`, completed };
    completed.push(table);
  }
  return { ok: true, completed };
}

async function relationExists(db, name) {
  const rows = await db.query(`select to_regclass('${name}') as present`);
  return Boolean(rows[0]?.present);
}

async function loadRows(db, table, columns) {
  if (!(await relationExists(db, table))) return [];
  return db.query(`select ${columns.join(", ")} from ${table}`);
}

export async function loadCanaryState(db) {
  const columns = {
    "public.profiles": ["id"],
    "public.athlete_profiles": ["id"],
    "public.coach_profiles": ["id"],
    "public.teams": ["id", "owner_coach_id"],
    "public.team_coaches": ["id", "team_id", "coach_id"],
    "public.team_athletes": ["id", "team_id", "athlete_id"],
    "public.missions": ["id", "athlete_id", "coach_id", "team_id"],
    "public.sessions": ["id", "athlete_id", "coach_id", "team_id", "mission_id"],
    "public.rep_captures": ["id", "athlete_id", "session_id", "challenge_attempt_id"],
    "public.pose_frames": ["id", "rep_capture_id"],
    "public.rep_analyses": ["id", "athlete_id", "rep_capture_id", "session_id"],
    "public.metric_scores": ["id", "rep_analysis_id"],
    "public.detected_faults": ["id", "rep_analysis_id"],
    "public.recommended_cues": ["id", "rep_analysis_id"],
    "public.session_scores": ["id", "athlete_id", "session_id", "best_rep_id"],
    "public.trend_scores": ["id", "athlete_id", "session_id"],
    "public.challenge_attempts": ["id", "athlete_id", "rep_analysis_id", "rep_capture_id", "arena_match_id", "source_attempt_id"],
    "public.coach_reviews": ["id", "athlete_id", "coach_id", "rep_analysis_id", "rep_capture_id"],
    "public.coach_comments": ["id", "athlete_id", "coach_id", "rep_capture_id"],
    "public.privacy_requests": ["id", "requester_id", "target_rep_capture_id", "target_session_id"],
    "public.billing_customers": ["id", "profile_id"],
    "public.enrollment_invitations": ["id", "invited_by", "team_id"],
    "public.music_tracks": ["id", "created_by", "is_app_preset"],
    "public.achievements": ["id", "athlete_id", "mission_id"],
    "public.arena_achievements": ["id", "athlete_id"],
    "vanta_identity.clerk_links": ["issuer", "clerk_sub", "profile_id"],
    "vanta_identity.role_grants": ["profile_id", "role"],
    "public.arena_crews": ["id", "created_by"],
    "public.arena_crew_members": ["id", "crew_id", "athlete_id"],
    "public.arena_events": ["id", "created_by", "current_match_id", "qualifier_match_id", "final_match_id", "current_turn_athlete_id"],
    "public.arena_event_members": ["id", "event_id", "athlete_id"],
    "public.arena_event_flags": ["id", "event_id", "athlete_id", "created_by", "result_id"],
    "public.arena_event_actions": ["id", "event_id", "actor_id", "target_athlete_id", "target_result_id"],
    "public.arena_rooms": ["id", "created_by", "match_id", "current_turn_athlete_id"],
    "public.arena_room_members": ["id", "room_id", "athlete_id"],
    "public.arena_matches": ["id", "created_by", "event_id"],
    "public.arena_match_players": ["id", "match_id", "athlete_id"],
    "public.arena_match_results": ["id", "match_id", "athlete_id", "challenge_attempt_id", "rep_analysis_id"],
    "public.arena_invites": ["id", "match_id", "created_by", "redeemed_by"],
  };
  const rows = {};
  for (const [table, fields] of Object.entries(columns)) rows[table] = await loadRows(db, table, fields);
  const storage = (await relationExists(db, "storage.objects"))
    ? await db.query("select bucket_id, name from storage.objects")
    : [];
  const foreignKeys = await db.query(`select n.nspname || '.' || c.relname as child, a.attname as column, fn.nspname || '.' || f.relname as parent
    from pg_constraint con
    join pg_class c on c.oid = con.conrelid
    join pg_namespace n on n.oid = c.relnamespace
    join pg_class f on f.oid = con.confrelid
    join pg_namespace fn on fn.oid = f.relnamespace
    join unnest(con.conkey) as ck(attnum) on true
    join pg_attribute a on a.attrelid = c.oid and a.attnum = ck.attnum
    where con.contype = 'f'`);
  const links = rows["vanta_identity.clerk_links"] ?? [];
  return { rows, storage, foreignKeys, links };
}

export async function runCanaryCleanup(db, args, storageRemover) {
  const { approvedFrozenTarget, POST_MIGRATION_HEAD, stop } = await import("./clean-slate-reset.mjs");
  if (args.target === "preview") stop("preview keeps acceptance evidence");
  if (!["local", "production"].includes(args.target)) stop("canary cleanup target must be local or production");
  if (args.target === "production") {
    await approvedFrozenTarget(db, args);
    const head = await db.query("select max(version) as migration_head, (to_regnamespace('vanta_identity') is not null) as identity_schema from supabase_migrations.schema_migrations");
    if (head[0]?.migration_head !== POST_MIGRATION_HEAD || !(head[0]?.identity_schema === true || head[0]?.identity_schema === "t")) {
      stop("Clerk schema is not the approved post-cutover state");
    }
  }
  const file = args["canary-inventory"];
  if (!file) stop("canary inventory is required");
  const parsed = parseCanaryInventory(JSON.parse(readFileSync(file, "utf8")));
  if (!parsed.ok) stop(parsed.reason);
  const state = await loadCanaryState(db);
  const plan = planCanaryCleanup({ inventory: parsed.inventory, ...state });
  console.log(JSON.stringify({ phase: args.mode === "canary-dry-run" ? "dry-run" : "plan", ...plan.manifest, ok: plan.ok, reason: plan.reason }));
  if (!plan.ok) stop(plan.reason);
  if (args.mode === "canary-dry-run") return plan;
  const remover = storageRemover ?? (async (object) => {
    const result = await db.run(`delete from storage.objects where bucket_id = '${object.bucket}' and name = '${object.name.replace(/'/g, "")}' and split_part(name, '/', 1) = '${object.name.split("/")[0]}'`);
    if (!result.ok) throw new Error("storage delete failed");
  });
  const applied = await applyCanaryPlan(db, plan, remover);
  if (!applied.ok) stop(`${applied.reason}; completed=${applied.completed.join(",")}`);
  const after = planCanaryCleanup({ inventory: parsed.inventory, ...(await loadCanaryState(db)) });
  if (!after.ok) stop(after.reason);
  const remaining = Object.values(after.deletions.rows).some((ids) => ids.length) || after.deletions.storage.length;
  if (remaining) stop("canary rows remained after cleanup");
  console.log("VERIFIED canary cleanup");
  return after;
}
