import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Static contract: roster relationships must not be insertable by authenticated
 * coaches via RLS. Legitimate links are created by acceptInviteAction using the
 * service-role admin client after invitation validation.
 */
describe("roster isolation migration contract", () => {
  const migrationPath = path.join(
    process.cwd(),
    "supabase/migrations/20260802185913_enforce_invitation_bound_athlete_roster_links.sql"
  );
  const migration = fs.readFileSync(migrationPath, "utf8");
  const initialSchema = fs.readFileSync(
    path.join(
      process.cwd(),
      "supabase/migrations/20260406120000_vanta_initial_schema.sql"
    ),
    "utf8"
  );
  const acceptAction = fs.readFileSync(
    path.join(process.cwd(), "src/app/(auth)/actions.ts"),
    "utf8"
  );
  const inviteRoute = fs.readFileSync(
    path.join(process.cwd(), "src/app/api/invite/route.ts"),
    "utf8"
  );

  it("drops the vulnerable coach INSERT policy", () => {
    expect(migration).toMatch(
      /drop policy if exists "team_athletes_insert_team_coach"/i
    );
    expect(migration).not.toMatch(
      /create policy "team_athletes_insert_team_coach"/i
    );
  });

  it("does not introduce another authenticated INSERT policy for team_athletes", () => {
    expect(migration).not.toMatch(
      /create policy\s+"[^"]+"\s+on public\.team_athletes\s+for insert/i
    );
  });

  it("adds an identity-immutability trigger for team_id and athlete_id", () => {
    expect(migration).toMatch(/prevent_team_athletes_identity_mutation/i);
    expect(migration).toMatch(/team_athletes identity columns are immutable/i);
    expect(migration).toMatch(/set search_path = public/i);
  });

  it("keeps unique (team_id, athlete_id) protection", () => {
    expect(initialSchema).toMatch(/unique \(team_id, athlete_id\)/);
    expect(migration).toMatch(/team_id%athlete_id|unique \(team_id, athlete_id\)/i);
  });

  it("documents that invite acceptance finalizes via atomic RPC, not coach INSERT", () => {
    expect(acceptAction).toMatch(/finalizeEnrollmentInvitationAcceptance/);
    expect(acceptAction).not.toMatch(/from\("team_athletes"\)\.(insert|upsert)/);
    const finalizeMigration = fs.readFileSync(
      path.join(
        process.cwd(),
        "supabase/migrations/20260802200138_finalize_enrollment_invitation_acceptance.sql"
      ),
      "utf8"
    );
    expect(finalizeMigration).toMatch(
      /finalize_enrollment_invitation_acceptance/i
    );
    expect(finalizeMigration).toMatch(/insert into public\.team_athletes/i);
    expect(finalizeMigration).not.toMatch(
      /create policy "team_athletes_insert_team_coach"/i
    );
  });

  it("coach invite API selects membership but does not insert team_athletes", () => {
    expect(inviteRoute).toMatch(/from\("team_athletes"\)/);
    expect(inviteRoute).not.toMatch(
      /from\("team_athletes"\)\.(insert|upsert)/
    );
  });

  it("initial schema historically contained the vulnerable INSERT policy being removed", () => {
    expect(initialSchema).toMatch(
      /create policy "team_athletes_insert_team_coach"/i
    );
  });
});
