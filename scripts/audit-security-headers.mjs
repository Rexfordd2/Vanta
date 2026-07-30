#!/usr/bin/env node
/**
 * Security header check against a running origin (default http://localhost:3000).
 * Usage: node scripts/audit-security-headers.mjs [origin]
 */
const origin = process.argv[2] || process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

const required = [
  "x-content-type-options",
  "x-frame-options",
  "referrer-policy",
  "content-security-policy",
];

async function main() {
  let res;
  try {
    res = await fetch(origin, { redirect: "manual" });
  } catch (err) {
    console.error(
      `security-headers: could not reach ${origin} (${err instanceof Error ? err.message : err}). Start the app or pass an origin.`
    );
    process.exit(2);
  }

  const missing = [];
  for (const h of required) {
    if (!res.headers.get(h)) missing.push(h);
  }

  if (missing.length) {
    console.error(`security-headers: missing ${missing.join(", ")} on ${origin}`);
    process.exit(1);
  }

  console.log(`security-headers: ok on ${origin}`);
  for (const h of required) {
    console.log(`  ${h}: ${res.headers.get(h)}`);
  }
}

main();
