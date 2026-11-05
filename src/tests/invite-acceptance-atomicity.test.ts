import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Static + contract tests for atomic invitation acceptance.
 * Destructive concurrency proofs run against isolated DB when available.
 */
describe("invitation acceptance atomicity contract", () => {
  const migrationPath = path.join(
    process.cwd(),
    "supabase/migrations/20260802200138_finalize_enrollment_invitation_acceptance.sql"
  );
  const migration = fs.readFileSync(migrationPath, "utf8");
  const acceptAction = fs.readFileSync(
    path.join(process.cwd(), "src/app/(auth)/actions.ts"),
    "utf8"
  );
  const enrollmentLib = fs.readFileSync(
    path.join(process.cwd(), "src/lib/auth/enrollment-invitations.ts"),
    "utf8"
  );
  const middlewareSrc = fs.readFileSync(
    path.join(process.cwd(), "src/middleware.ts"),
    "utf8"
  );

  it("defines a security-definer finalize RPC with explicit search_path", () => {
    expect(migration).toMatch(/security definer/i);
    expect(migration).toMatch(/set search_path = public/i);
    expect(migration).toMatch(
      /create or replace function public\.finalize_enrollment_invitation_acceptance/i
    );
  });

  it("locks the pending invitation row before writes", () => {
    expect(migration).toMatch(/for update/i);
    expect(migration).toMatch(/status = 'pending'/i);
  });

  it("consumes the invitation only after profile and roster/team writes", () => {
    const profileIdx = migration.search(/insert into public\.profiles/i);
    const rosterIdx = migration.search(/insert into public\.team_athletes/i);
    // Final consume update sets accepted_at (status-only checks appear earlier).
    const consumeIdx = migration.search(/accepted_at = now\(\)/i);
    expect(profileIdx).toBeGreaterThan(-1);
    expect(rosterIdx).toBeGreaterThan(profileIdx);
    expect(consumeIdx).toBeGreaterThan(rosterIdx);
  });

  it("returns minimal safe status codes and does not grant anon execute", () => {
    expect(migration).toMatch(/return 'completed'/);
    expect(migration).toMatch(/return 'already_completed'/);
    expect(migration).toMatch(/return 'expired'/);
    expect(migration).toMatch(/return 'revoked'/);
    expect(migration).toMatch(/return 'invalid'/);
    expect(migration).toMatch(
      /revoke all on function public\.finalize_enrollment_invitation_acceptance\(text\) from anon/i
    );
    expect(migration).toMatch(
      /grant execute on function public\.finalize_enrollment_invitation_acceptance\(text\) to authenticated/i
    );
  });

  it("does not restore coach INSERT policies on team_athletes", () => {
    expect(migration).not.toMatch(
      /create policy "team_athletes_insert_team_coach"/i
    );
    expect(migration).toMatch(/Does not restore authenticated INSERT/i);
  });

  it("accept action finalizes the verified session and does not set a password", () => {
    const actionBody = acceptAction.slice(
      acceptAction.indexOf("export async function acceptInviteAction")
    );
    expect(actionBody).toMatch(/findPendingInvitationForVerifiedEmail/);
    expect(actionBody).toMatch(/await finalizeEnrollmentInvitationAcceptance/);
    expect(actionBody).not.toMatch(/updateUser/);
    expect(actionBody).not.toMatch(/signInWithPassword/);
    expect(acceptAction).not.toMatch(/from\("team_athletes"\)\.(insert|upsert)/);
    expect(acceptAction).not.toMatch(/from\("profiles"\)\.upsert/);
    expect(actionBody).not.toMatch(/consumeEnrollmentInvitation/);
  });

  it("maps finalize failures to safe error categories", () => {
    expect(acceptAction).toMatch(/invitation-expired/);
    expect(acceptAction).toMatch(/invitation-revoked/);
    expect(acceptAction).toMatch(/invitation-invalid/);
    expect(acceptAction).toMatch(/enrollment-retry/);
    expect(acceptAction).not.toMatch(/password-invalid/);
  });

  it("enrollment helper exposes finalize RPC wrapper", () => {
    expect(enrollmentLib).toMatch(/finalize_enrollment_invitation_acceptance/);
    expect(enrollmentLib).toMatch(/FinalizeEnrollmentStatus/);
  });

  it("middleware gates product surfaces until enrollment is complete", () => {
    expect(middlewareSrc).toMatch(/isEnrollmentComplete/);
    expect(middlewareSrc).toMatch(/enrollment_complete/);
    expect(middlewareSrc).toMatch(/\/invite/);
  });

  it("derives identity from auth.uid and auth.users email, not browser role/team/athlete ids", () => {
    expect(migration).toMatch(/auth\.uid\(\)/);
    expect(migration).toMatch(/from auth\.users/);
    expect(migration).not.toMatch(/p_team_id/);
    expect(migration).not.toMatch(/p_athlete_id/);
    expect(migration).not.toMatch(/p_role/);
  });
});
