import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { listArenaGamePack } from "@/lib/arena/game-pack";
import { AGE_BANDS } from "@/lib/trust/age-band";

/**
 * Static contract for the server-side age lock. The behaviour itself is
 * checked against a local Postgres by scripts/age-lock-local-check.sh.
 */
describe("server-side age lock migration contract", () => {
  const migration = fs.readFileSync(
    path.join(process.cwd(), "supabase/migrations/20270101210000_server_side_age_lock.sql"),
    "utf8"
  );
  const sqlOnly = migration.replace(/--.*$/gm, "");

  it("lists exactly the adults-only beta games from the game pack", () => {
    const adultSlugs = listArenaGamePack()
      .filter((game) => game.audience === "adults_beta")
      .map((game) => game.slug)
      .sort();
    const match = sqlOnly.match(
      /split_part\(coalesce\(p_slug, ''\), ':', 1\) in \(([^)]*)\)/i
    );
    expect(match).not.toBeNull();
    const sqlSlugs = [...match![1].matchAll(/'([^']+)'/g)].map((m) => m[1]).sort();
    expect(sqlSlugs).toEqual(adultSlugs);
  });

  it("accepts the same age groups as the app", () => {
    const match = sqlOnly.match(/->> 'age_band' in \(([^)]*)\)/i);
    expect(match).not.toBeNull();
    const sqlBands = [...match![1].matchAll(/'([^']+)'/g)].map((m) => m[1]).sort();
    expect(sqlBands).toEqual([...AGE_BANDS].sort());
  });

  it("keeps the helpers that read other athletes' settings off the browser", () => {
    for (const fn of ["athlete_age_band(uuid)", "athlete_sharing_eligible(uuid)"]) {
      const escaped = fn.replace(/[()]/g, "\\$&");
      expect(sqlOnly).toMatch(
        new RegExp(`revoke all on function public\\.${escaped} from public, anon, authenticated;`, "i")
      );
      expect(sqlOnly).toMatch(
        new RegExp(`grant execute on function public\\.${escaped} to service_role;`, "i")
      );
    }
    expect(sqlOnly).not.toMatch(/\bgrant\b[^;]*\banon\b/i);
  });

  it("adds the three triggers", () => {
    for (const trigger of [
      "protect_athlete_age_group on public.athlete_profiles",
      "enforce_adults_only_challenge_attempts on public.challenge_attempts",
      "enforce_athlete_houze_link_eligibility on public.athlete_houze_links",
    ]) {
      const [name, table] = trigger.split(" on ");
      expect(sqlOnly).toMatch(
        new RegExp(`create trigger ${name}\\s+before insert or update on ${table.replace(".", "\\.")}`, "i")
      );
    }
  });
});
