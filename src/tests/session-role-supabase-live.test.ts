import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createClient } from "@supabase/supabase-js";
import { getSessionRole, sessionHasAdminRole } from "@/lib/auth/session-role";

const proof = process.env.VANTA_LOCAL_SUPABASE_PROOF === "true" ? describe : describe.skip;

function isolatedStatus() {
  if (process.env.GITHUB_ACTIONS !== "true" || process.env.CI !== "true") {
    throw new Error("Disposable proof requires hosted CI");
  }
  if (process.env.SUPABASE_ACCESS_TOKEN || process.env.SUPABASE_DB_PASSWORD) {
    throw new Error("No production Supabase credentials permitted");
  }
  const directory = String(process.env.RUNNER_TEMP) + "/vanta-local-auth";
  const raw = execFileSync("supabase", ["status", "-o", "json"], {
    cwd: directory,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const status = JSON.parse(raw.slice(raw.indexOf("{")));
  const url = status.API_URL as string;
  const host = new URL(url);
  if (host.protocol !== "http:" ||
      !["localhost", "127.0.0.1", "::1"].includes(host.hostname)) {
    throw new Error("Non-local Supabase forbidden");
  }
  const anon = status.ANON_KEY || status.PUBLISHABLE_KEY;
  const service = status.SERVICE_ROLE_KEY || status.SECRET_KEY;
  if (!anon || !service) throw new Error("Missing local keys");
  return { url, anon: String(anon), service: String(service) };
}

proof("Vanta real isolated GoTrue role trust", () => {
  it("rejects editable admin claims while allowing independently verified app_metadata role and JWT refresh", async () => {
    const { url, anon, service } = isolatedStatus();
    const health = await fetch(url + "/auth/v1/health");
    expect(health.ok).toBe(true);
    const admin = createClient(url, service, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const suffix = randomBytes(8).toString("hex");
    const password = randomBytes(24).toString("base64url");
    const emails = [
      "vanta-role-a-" + suffix + "@example.invalid",
      "vanta-role-b-" + suffix + "@example.invalid",
    ];
    const ids: string[] = [];
    try {
      for (const email of emails) {
        const { data, error } = await admin.auth.admin.createUser({
          email, password, email_confirm: true,
        });
        expect(error).toBeNull();
        expect(data?.user).toBeTruthy();
        ids.push(data.user!.id);
      }
      const athlete = createClient(url, anon, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const other = createClient(url, anon, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const loginA = await athlete.auth.signInWithPassword({ email: emails[0], password });
      const loginB = await other.auth.signInWithPassword({ email: emails[1], password });
      expect(loginA.error).toBeNull();
      expect(loginB.error).toBeNull();
      expect(loginA.data.user?.id).not.toBe(loginB.data.user?.id);

      const spoof = await athlete.auth.updateUser({ data: { role: "admin" } });
      expect(spoof.error).toBeNull();
      const beforeTrust = await athlete.auth.getUser();
      expect(beforeTrust.error).toBeNull();
      expect(beforeTrust.data.user?.user_metadata.role).toBe("admin");
      expect(getSessionRole(beforeTrust.data.user)).toBeNull();
      expect(sessionHasAdminRole(beforeTrust.data.user)).toBe(false);

      const spoofCoachB = await other.auth.updateUser({ data: { role: "coach" } });
      expect(spoofCoachB.error).toBeNull();
      const otherUser = await other.auth.getUser();
      expect(getSessionRole(otherUser.data.user)).toBeNull();
      expect(sessionHasAdminRole(otherUser.data.user)).toBe(false);

      const trusted = await admin.auth.admin.updateUserById(ids[0], {
        app_metadata: { role: "athlete" },
      });
      expect(trusted.error).toBeNull();
      const refreshed = await athlete.auth.refreshSession();
      expect(refreshed.error).toBeNull();
      expect(getSessionRole(refreshed.data.user)).toBe("athlete");
      expect(sessionHasAdminRole(refreshed.data.user)).toBe(false);

      const asCoach = await admin.auth.admin.updateUserById(ids[0], {
        app_metadata: { role: "coach" },
      });
      expect(asCoach.error).toBeNull();
      const coachSession = await athlete.auth.refreshSession();
      expect(getSessionRole(coachSession.data.user)).toBe("coach");
      expect(sessionHasAdminRole(coachSession.data.user)).toBe(false);

      const asAdmin = await admin.auth.admin.updateUserById(ids[0], {
        app_metadata: { role: "admin" },
      });
      expect(asAdmin.error).toBeNull();
      const operatorSession = await athlete.auth.refreshSession();
      expect(getSessionRole(operatorSession.data.user)).toBe("admin");
      expect(sessionHasAdminRole(operatorSession.data.user)).toBe(true);
      expect(getSessionRole((await other.auth.getUser()).data.user)).toBeNull();

      console.log("VANTA_DISPOSABLE_GOTRUE_ROLE_TRUST_PASS");
    } finally {
      for (const id of ids) {
        await admin.auth.admin.deleteUser(id);
      }
    }
  }, 60_000);
});
