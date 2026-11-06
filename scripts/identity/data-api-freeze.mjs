/**
 * Retired. Removing `public` from PostgREST left Storage, Auth, sessions,
 * service-role jobs, and old deployment URLs writable. The complete tool is
 * legacy-write-freeze.mjs.
 */
import { pathToFileURL } from "node:url";

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log("STOP PostgREST-only freeze is retired; use legacy-write-freeze.mjs");
  process.exit(2);
}
