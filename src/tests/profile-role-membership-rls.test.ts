import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Static denial contract for the profile-role and team-coach escalation.
 * The initial schema is left intact. This test proves the forward migration
 * closes it and does not trust user-editable claims.
 */
describe("profile role and team membership lock", () => {
  const migrationsDir = path.join(process.cwd(), "supabase/migrations");
  const initial = fs.readFileSync(
    path.join(migrationsDir, "20260406120000_vanta_initial_schema.sql"),
    "utf8"
  );
  const lockName = fs
    .readdirSync(migrationsDir)
    .find((name) => name.endsWith("_lock_profile_role_and_team_membership.sql"));
  const lock = fs.readFileSync(path.join(migrationsDir, lockName ?? ""), "utf8");

  it("records the original self-service role and membership grants", () => {
    expect(lockName).toBeTruthy();
    expect(initial).toMatch(/create policy "profiles_update_self"/);
    expect(initial).toMatch(/using \(id = auth\.uid\(\)\)/);
    expect(initial).toMatch(/from public\.profiles/);
    expect(initial).toMatch(
      /coach_id = auth\.uid\(\)\s+and public\.current_user_role\(\) = 'coach'/
    );
  });

  it("reads only trusted app_metadata and rejects every other claim", () => {
    const roleFn = lock.slice(
      lock.indexOf("create or replace function public.current_user_role()"),
      lock.indexOf("comment on function public.current_user_role()")
    );
    expect(roleFn).toMatch(/auth\.jwt\(\) -> 'app_metadata' ->> 'role'/);
    expect(roleFn).toMatch(/'athlete', 'coach', 'admin'/);
    expect(roleFn).not.toMatch(/user_metadata/);
    expect(roleFn).not.toMatch(/raw_user_meta_data/);
    expect(roleFn).not.toMatch(/from public\.profiles/);
    expect(lock).toMatch(/profiles\.role is not consulted/);
    expect(lock).not.toMatch(/raw_user_meta_data/);
  });

  it("denies end-user profile role insert and role changes", () => {
    expect(lock).toMatch(/profile role is immutable for this session/);
    expect(lock).toMatch(/profile role writes are server-owned/);
    expect(lock).toMatch(/current_user in \('anon', 'authenticated', 'authenticator'\)/);
    expect(lock).not.toMatch(/pg_catalog\.current_user\s+in\s*\(/);
    expect(lock).toMatch(/before insert or update on public\.profiles/);
    expect(lock).toMatch(/security invoker/);
  });

  it("denies client team_coaches insert and membership mutation", () => {
    expect(lock).toMatch(
      /drop policy if exists "team_coaches_insert_team_coach" on public\.team_coaches/
    );
    expect(lock).not.toMatch(/create policy "team_coaches_insert_team_coach"/i);
    expect(lock).not.toMatch(
      /coach_id = auth\.uid\(\)\s+and public\.current_user_role\(\) = 'coach'/
    );
    expect(lock).toMatch(/team_coaches membership writes are server-owned/);
    expect(lock).toMatch(/team_coaches membership fields are immutable/);
    expect(lock).toMatch(/new\.team_id is distinct from old\.team_id/);
    expect(lock).toMatch(/new\.coach_id is distinct from old\.coach_id/);
    expect(lock).toMatch(/new\.is_active is distinct from old\.is_active/);
  });

  it("keeps invitation finalization on the security definer path", () => {
    const finalize = fs.readFileSync(
      path.join(
        migrationsDir,
        "20260802200138_finalize_enrollment_invitation_acceptance.sql"
      ),
      "utf8"
    );
    expect(finalize).toMatch(/security definer/);
    expect(finalize).toMatch(/insert into public\.profiles/);
    expect(finalize).toMatch(/insert into public\.team_coaches/);
    expect(lock).toMatch(/finalize_enrollment_invitation_acceptance/);
  });
});
