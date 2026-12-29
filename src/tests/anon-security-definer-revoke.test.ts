import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Static contract for Supabase lint 0028: SECURITY DEFINER helpers must not be
 * callable by signed-out visitors over /rest/v1/rpc. Signed-in access stays,
 * because RLS policies scoped to `authenticated` call these helpers.
 */
describe("anon SECURITY DEFINER revoke migration contract", () => {
  const migration = fs.readFileSync(
    path.join(
      process.cwd(),
      "supabase/migrations/20261229210000_revoke_anon_security_definer_helpers.sql"
    ),
    "utf8"
  );

  const helpers = [
    "current_user_role()",
    "is_team_coach(uuid)",
    "is_team_athlete(uuid)",
    "is_assigned_athlete(uuid)",
    "is_shared_team_coach(uuid)",
  ];

  it.each(helpers)("revokes %s from public and anon", (sig) => {
    const escaped = sig.replace(/[()]/g, "\\$&");
    expect(migration).toMatch(
      new RegExp(`revoke execute on function public\\.${escaped} from public, anon;`, "i")
    );
  });

  it.each(helpers)("keeps %s for authenticated so RLS policies still work", (sig) => {
    const escaped = sig.replace(/[()]/g, "\\$&");
    expect(migration).toMatch(
      new RegExp(`grant execute on function public\\.${escaped} to authenticated, service_role;`, "i")
    );
    expect(migration).not.toMatch(
      new RegExp(`revoke[^;]*public\\.${escaped}[^;]*authenticated`, "i")
    );
  });

  it("revokes the rls_auto_enable event-trigger function from every API role, guarded", () => {
    expect(migration).toMatch(/to_regprocedure\('public\.rls_auto_enable\(\)'\) is not null/i);
    expect(migration).toMatch(
      /revoke execute on function public\.rls_auto_enable\(\) from public, anon, authenticated/i
    );
  });

  it("does not grant anything to anon", () => {
    const sqlOnly = migration.replace(/--.*$/gm, "");
    expect(sqlOnly).not.toMatch(/\bgrant\b[^;]*\banon\b/i);
  });
});
