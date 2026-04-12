import type { NextConfig } from "next";
import path from "path";
import { fileURLToPath } from "url";

/** App root — avoids Next picking a parent folder when another lockfile exists (e.g. user home). */
const appRoot = path.dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  typedRoutes: true,
  outputFileTracingRoot: appRoot,
};

export default nextConfig;
