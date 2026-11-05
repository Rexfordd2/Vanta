import { clerkSetup } from "@clerk/testing/playwright";
import { loadHostedPreviewEnv } from "./helpers/hosted-preview-env";

export default async function globalSetup() {
  const env = loadHostedPreviewEnv();
  Object.assign(process.env, env);
  const health = await fetch(`${env.VANTA_PREVIEW_BASE_URL}/api/health`, {
    headers: { "x-vercel-protection-bypass": env.VERCEL_AUTOMATION_BYPASS_SECRET },
  });
  const body = (await health.json()) as { appVersion?: string; dataBinding?: { binding?: string } };
  if (body.dataBinding?.binding !== "isolated-preview") {
    throw new Error(`Refusing hosted acceptance. data binding is ${body.dataBinding?.binding ?? "absent"}.`);
  }
  process.env.VANTA_PREVIEW_APP_VERSION = body.appVersion ?? "";
  await clerkSetup();
}
