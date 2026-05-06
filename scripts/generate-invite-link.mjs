#!/usr/bin/env node
import { createClient } from "@supabase/supabase-js";
import { validateAppOrigin } from "./lib/app-origin.mjs";

function readArg(flag) {
  const index = process.argv.indexOf(flag);
  if (index < 0) return null;
  return process.argv[index + 1] ?? null;
}

function hasFlag(flag) {
  return process.argv.includes(flag);
}

function exitWithUsage(message) {
  if (message) {
    console.error(`ERROR: ${message}`);
  }
  console.error(
    [
      "Usage:",
      "  node scripts/generate-invite-link.mjs --email <athlete-email> --coach-id <coach-uuid>",
      "  node scripts/generate-invite-link.mjs --email <athlete-email> --coach-id <coach-uuid> --safe",
      "  node scripts/generate-invite-link.mjs --email <athlete-email> --coach-id <coach-uuid> --safe --show-link",
      "",
      "Required env vars:",
      "  NEXT_PUBLIC_SUPABASE_URL",
      "  SUPABASE_SERVICE_ROLE_KEY",
      "  NEXT_PUBLIC_APP_URL",
    ].join("\n")
  );
  process.exit(1);
}

function normalizePathname(pathname) {
  if (!pathname) return "/";
  if (pathname.length > 1 && pathname.endsWith("/")) {
    return pathname.replace(/\/+$/, "");
  }
  return pathname;
}

function getSortedSearchEntries(url) {
  return Array.from(url.searchParams.entries()).sort(([aKey, aValue], [bKey, bValue]) => {
    if (aKey !== bKey) return aKey.localeCompare(bKey);
    return aValue.localeCompare(bValue);
  });
}

function urlsMatchExactly(a, b) {
  if (!a || !b) return false;
  return (
    a.origin === b.origin &&
    normalizePathname(a.pathname) === normalizePathname(b.pathname) &&
    JSON.stringify(getSortedSearchEntries(a)) ===
      JSON.stringify(getSortedSearchEntries(b))
  );
}

function buildRedirectDecodeCandidates(rawRedirect) {
  const base = (rawRedirect ?? "").trim();
  if (!base) return [];

  const candidates = [];
  const seen = new Set();

  function addCandidate(value) {
    const next = (value ?? "").trim();
    if (!next || seen.has(next)) return;
    seen.add(next);
    candidates.push(next);
  }

  const seeds = [base, base.replace(/\+/g, "%20")];
  for (const seed of seeds) {
    let current = seed;
    for (let i = 0; i < 4; i += 1) {
      addCandidate(current);
      try {
        const decoded = decodeURIComponent(current);
        if (decoded === current) break;
        current = decoded;
      } catch {
        break;
      }
    }
  }

  return candidates;
}

function parseRedirectCandidates(rawRedirect, expectedRedirectTo) {
  const expectedBase = expectedRedirectTo ? new URL(expectedRedirectTo) : null;
  const candidates = buildRedirectDecodeCandidates(rawRedirect);
  const parsed = [];

  for (const candidate of candidates) {
    try {
      parsed.push({ decodedValue: candidate, url: new URL(candidate) });
    } catch {
      if (expectedBase) {
        try {
          parsed.push({
            decodedValue: candidate,
            url: new URL(candidate, expectedBase.origin),
          });
        } catch {
          // Try next candidate.
        }
      }
    }
  }

  return parsed;
}

function chooseBestRedirectCandidate(parsedCandidates, expectedRedirectTo) {
  if (!parsedCandidates.length) return null;
  if (!expectedRedirectTo) return parsedCandidates[0];

  const expected = new URL(expectedRedirectTo);
  const expectedPath = normalizePathname(expected.pathname);
  const expectedCoach = expected.searchParams.get("coach");

  let best = parsedCandidates[0];
  let bestScore = Number.NEGATIVE_INFINITY;

  for (const candidate of parsedCandidates) {
    let score = 0;
    const candidatePath = normalizePathname(candidate.url.pathname);
    if (candidate.url.origin === expected.origin) score += 4;
    if (candidatePath === expectedPath) score += 4;
    const coach = candidate.url.searchParams.get("coach");
    if (coach) score += 1;
    if (expectedCoach && coach === expectedCoach) score += 2;

    if (score > bestScore) {
      best = candidate;
      bestScore = score;
    }
  }

  return best;
}

function summarizeActionLink(actionLink, expectedRedirectTo) {
  const parsed = new URL(actionLink);
  const queryParamNames = Array.from(
    new Set(Array.from(parsed.searchParams.keys()))
  ).sort();
  const typeValue = parsed.searchParams.get("type");
  const redirectRaw = parsed.searchParams.get("redirect_to");
  const parsedRedirectCandidates = parseRedirectCandidates(
    redirectRaw,
    expectedRedirectTo
  );
  const selectedRedirectCandidate = chooseBestRedirectCandidate(
    parsedRedirectCandidates,
    expectedRedirectTo
  );
  const normalizedRedirect = selectedRedirectCandidate?.url ?? null;
  const expectedRedirect = new URL(expectedRedirectTo);
  const expectedCoachId = expectedRedirect.searchParams.get("coach");
  const decodedRedirectOrigin = normalizedRedirect?.origin ?? null;
  const decodedRedirectPathname = normalizedRedirect
    ? normalizePathname(normalizedRedirect.pathname)
    : null;
  const decodedRedirectSearchParamNames = normalizedRedirect
    ? Array.from(new Set(Array.from(normalizedRedirect.searchParams.keys()))).sort()
    : [];
  const decodedRedirectToCoachMatches = normalizedRedirect
    ? normalizedRedirect.searchParams.get("coach") === expectedCoachId
    : false;
  const decodedRedirectOriginPath = normalizedRedirect
    ? `${normalizedRedirect.origin}${normalizePathname(
        normalizedRedirect.pathname
      )}${normalizedRedirect.search}`
    : null;

  return {
    hostname: parsed.hostname,
    pathname: parsed.pathname,
    queryParamNames,
    hasToken: parsed.searchParams.has("token"),
    hasTokenHash: parsed.searchParams.has("token_hash"),
    hasType: parsed.searchParams.has("type"),
    typeValue,
    hasRedirectTo: parsed.searchParams.has("redirect_to"),
    redirectToRaw: redirectRaw,
    redirectToDecodeCandidateCount: parsedRedirectCandidates.length,
    redirectToSelectedDecodedValue:
      selectedRedirectCandidate?.decodedValue ?? null,
    decodedRedirectToOrigin: decodedRedirectOrigin,
    decodedRedirectToPathname: decodedRedirectPathname,
    decodedRedirectToSearchParamNames: decodedRedirectSearchParamNames,
    decodedRedirectToCoachMatches,
    decodedRedirectToOriginPath: decodedRedirectOriginPath,
    redirectToExactMatch: urlsMatchExactly(normalizedRedirect, expectedRedirect),
  };
}

async function main() {
  const email = (readArg("--email") ?? "").trim().toLowerCase();
  const coachId = (readArg("--coach-id") ?? "").trim();
  const safeMode = hasFlag("--safe");
  const showLink = hasFlag("--show-link");
  if (!email) exitWithUsage("Missing --email");
  if (!coachId) exitWithUsage("Missing --coach-id");

  const supabaseUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim();
  const appUrlRaw = process.env.NEXT_PUBLIC_APP_URL ?? "";
  if (!supabaseUrl || !serviceRoleKey || !appUrlRaw) {
    exitWithUsage("Missing required env vars.");
  }

  const appOriginValidation = validateAppOrigin(appUrlRaw);
  if (!appOriginValidation.ok) {
    exitWithUsage(`NEXT_PUBLIC_APP_URL ${appOriginValidation.message}.`);
  }

  const origin = appOriginValidation.origin;
  const redirectTo = `${origin}/invite/complete?coach=${coachId}`;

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

  const actionLink = data.properties.action_link;
  const safeSummary = summarizeActionLink(actionLink, redirectTo);

  if (safeMode) {
    console.log("Invite link generated (safe diagnostics, no token output):");
    console.log(JSON.stringify(safeSummary, null, 2));
    if (showLink) {
      console.log("Full invite action_link (token-bearing, one-time URL):");
      console.log(actionLink);
    }
    return;
  }

  console.log("Invite link generated (no email sent):");
  console.log(actionLink);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
