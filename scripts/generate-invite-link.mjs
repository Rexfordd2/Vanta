#!/usr/bin/env node
import { createClient } from "@supabase/supabase-js";

function readArg(flag) {
  const index = process.argv.indexOf(flag);
  if (index < 0) return null;
  return process.argv[index + 1] ?? null;
}

function exitWithUsage(message) {
  if (message) {
    console.error(`ERROR: ${message}`);
  }
  console.error(
    [
      "Usage:",
      "  node scripts/generate-invite-link.mjs --email <athlete-email> --coach-id <coach-uuid>",
      "",
      "Required env vars:",
      "  NEXT_PUBLIC_SUPABASE_URL",
      "  SUPABASE_SERVICE_ROLE_KEY",
      "  NEXT_PUBLIC_APP_URL",
    ].join("\n")
  );
  process.exit(1);
}

function toOrigin(urlLike) {
  const parsed = new URL(urlLike);
  return `${parsed.protocol}//${parsed.host}`;
}

async function main() {
  const email = (readArg("--email") ?? "").trim().toLowerCase();
  const coachId = (readArg("--coach-id") ?? "").trim();
  if (!email) exitWithUsage("Missing --email");
  if (!coachId) exitWithUsage("Missing --coach-id");

  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "").trim();
  if (!supabaseUrl || !serviceRoleKey || !appUrl) {
    exitWithUsage("Missing required env vars.");
  }

  const origin = toOrigin(appUrl);
  const redirectTo = `${origin}/auth/callback?next=/invite?coach=${coachId}`;

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await admin.auth.admin.generateLink({
    type: "invite",
    email,
    options: {
      redirectTo,
      data: {
        role: "athlete",
        invited_by_coach_id: coachId,
      },
    },
  });

  if (error) {
    throw new Error(`generateLink failed: ${error.message}`);
  }

  const userId = data?.user?.id ?? null;
  if (userId) {
    const { error: updateError } = await admin.auth.admin.updateUserById(userId, {
      app_metadata: {
        role: "athlete",
        invited_by_coach_id: coachId,
      },
    });
    if (updateError) {
      throw new Error(`updateUserById failed: ${updateError.message}`);
    }
  }

  if (!data?.properties?.action_link) {
    throw new Error("No invite action_link was returned by Supabase generateLink.");
  }

  console.log("Invite link generated (no email sent):");
  console.log(data.properties.action_link);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
