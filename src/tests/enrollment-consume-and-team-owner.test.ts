import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migrationsDir = path.join(process.cwd(), "supabase/migrations");

function readMigration(suffix: string): string {
  const name = fs.readdirSync(migrationsDir).find((entry) => entry.endsWith(suffix));
  expect(name).toBeTruthy();
  return fs.readFileSync(path.join(migrationsDir, name ?? ""), "utf8");
}

describe("browser enrollment consume revoke", () => {
  const original = readMigration("_enrollment_invitations_and_abuse_limits.sql");
  const revoke = readMigration("_revoke_browser_consume_enrollment_invitation.sql");
  const inviteAction = fs.readFileSync(
    path.join(process.cwd(), "src/app/(auth)/actions.ts"),
    "utf8"
  );

  it("keeps the security-definer consume body from trusting the caller identity", () => {
    expect(original).toMatch(/security definer/);
    expect(original).toMatch(/auth_user_id = coalesce\(auth_user_id, p_auth_user_id\)/);
    expect(original).not.toMatch(/auth\.uid\(\)/);
    expect(original).toMatch(/revoke all on function public\.consume_enrollment_invitation/);
    expect(original).not.toMatch(/from public, anon, authenticated/);
  });

  it("revokes anon and authenticated without removing service_role", () => {
    expect(revoke).toMatch(
      /revoke all on function public\.consume_enrollment_invitation\(uuid, uuid, text\)\s+from public, anon, authenticated/
    );
    expect(revoke).toMatch(
      /grant execute on function public\.consume_enrollment_invitation\(uuid, uuid, text\)\s+to service_role/
    );
    expect(revoke).not.toMatch(
      /grant execute on function public\.consume_enrollment_invitation\(uuid, uuid, text\)\s+to anon/
    );
    expect(revoke).not.toMatch(/vanta_identity/);
  });

  it("leaves signed-in enrollment on the finalize function", () => {
    expect(inviteAction).toMatch(/finalizeEnrollmentInvitationAcceptance/);
    expect(inviteAction).not.toMatch(/consumeEnrollmentInvitation/);
  });
});

describe("team owner protection", () => {
  const initial = readMigration("_vanta_initial_schema.sql");
  const protect = readMigration("_protect_team_owner_coach_id.sql");

  it("starts from an update policy with no owner column check", () => {
    expect(initial).toMatch(/create policy "teams_update_team_coach"/);
    expect(initial).toMatch(/using \(public\.is_team_coach\(id\)\)/);
    expect(initial).not.toMatch(/protect_team_owner/);
  });

  it("blocks end-user owner changes and leaves other team edits alone", () => {
    expect(protect).toMatch(/team owner is immutable for this session/);
    expect(protect).toMatch(/new\.owner_coach_id is distinct from old\.owner_coach_id/);
    expect(protect).toMatch(/current_user in \('anon', 'authenticated', 'authenticator'\)/);
    expect(protect).not.toMatch(/pg_catalog\.current_user\s+in\s*\(/);
    expect(protect).toMatch(/before update on public\.teams/);
    expect(protect).not.toMatch(/vanta_identity/);
  });
});
