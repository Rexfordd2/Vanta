import { readFileSync } from "node:fs";

const productionRef = "puwjpnmlfwaxtrjtxxsj";
const file = process.argv[2];
if (!file) {
  console.error("Usage: node scripts/identity/check-preview-env.mjs <env-file>");
  process.exit(1);
}

const text = readFileSync(file, "utf8");
const env = Object.fromEntries(
  text.split(/\r?\n/).filter((line) => line && !line.startsWith("#") && line.includes("=")).map((line) => {
    const index = line.indexOf("=");
    return [line.slice(0, index).trim(), line.slice(index + 1).trim()];
  }),
);

const failures = [];
const url = env.NEXT_PUBLIC_SUPABASE_URL ?? env.SUPABASE_URL ?? "";
if (!url || url.includes(productionRef)) {
  failures.push("Supabase URL must be an isolated preview and must not be Vanta production.");
}
const clerk = (env.CLERK_SECRET_KEY ?? "").replace(/^["']|["']$/g, "");
if (!clerk.startsWith("sk_test_")) {
  failures.push("CLERK_SECRET_KEY must be a Development sk_test_ key.");
}
if ((env.STRIPE_SECRET_KEY ?? "").startsWith("sk_live_")) {
  failures.push("Stripe live keys are refused.");
}
if (failures.length) {
  for (const failure of failures) console.error(failure);
  process.exit(1);
}
console.log(JSON.stringify({
  ok: true,
  productionRefUsed: false,
  clerkKeyClass: "development-test",
  createdResources: false,
}));
