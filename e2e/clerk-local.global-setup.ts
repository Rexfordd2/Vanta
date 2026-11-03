import { clerkSetup } from "@clerk/testing/playwright";
import { loadClerkLocalEnv } from "./helpers/clerk-dev-env";

export default async function globalSetup() {
  const env = loadClerkLocalEnv();
  Object.assign(process.env, env);
  await clerkSetup();
}
