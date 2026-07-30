#!/usr/bin/env node
/**
 * Dependency vulnerability audit (npm audit).
 * Exits non-zero on high/critical by default.
 */
import { spawnSync } from "node:child_process";

const args = ["audit", "--audit-level=high"];
const result = spawnSync("npm", args, { stdio: "inherit", shell: true });
process.exit(result.status ?? 1);
