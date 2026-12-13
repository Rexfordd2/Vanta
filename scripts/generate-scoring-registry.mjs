#!/usr/bin/env node
// Writes docs/VANTA_V2_SCORING_REGISTRY.md and docs/VANTA_V2_EVIDENCE_INDEX.md from src/lib/scoring-v2.
import { build } from "esbuild";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dir = mkdtempSync(join(tmpdir(), "vanta-scoring-"));
const out = join(dir, "doc.mjs");
await build({
  entryPoints: [join(root, "src/lib/scoring-v2/registry-doc.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  outfile: out,
  alias: { "@": join(root, "src") },
  logLevel: "error",
});
const { renderScoringRegistryMarkdown, renderEvidenceIndexMarkdown } = await import(pathToFileURL(out).href);
writeFileSync(join(root, "docs/VANTA_V2_SCORING_REGISTRY.md"), renderScoringRegistryMarkdown());
writeFileSync(join(root, "docs/VANTA_V2_EVIDENCE_INDEX.md"), renderEvidenceIndexMarkdown());
rmSync(dir, { recursive: true, force: true });
console.log("wrote docs/VANTA_V2_SCORING_REGISTRY.md and docs/VANTA_V2_EVIDENCE_INDEX.md");
