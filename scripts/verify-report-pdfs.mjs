#!/usr/bin/env node
// Renders every Vanta V2 report format in dark and print themes from synthetic fixtures,
// then checks each PDF: one-page formats stay on one page, nothing overflows, and when
// installed, pdfinfo / pdftotext (poppler) and pypdf (strict) read every file.
// Writes into a temp folder only; pass --keep to print its path and keep it.
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const keep = process.argv.includes("--keep");
const dir = mkdtempSync(join(tmpdir(), "vanta-reports-"));
const out = join(dir, "samples.mjs");
await build({ entryPoints: [join(root, "scripts/v2-report-check/samples.ts")], bundle: true, platform: "node", format: "esm", outfile: out, alias: { "@": join(root, "src") }, logLevel: "error" });
const { renderSamples } = await import(pathToFileURL(out).href);

const has = (cmd, args) => { try { execFileSync(cmd, args, { stdio: "ignore" }); return true; } catch { return false; } };
const poppler = has("pdfinfo", ["-v"]);
const pypdf = has("python3", ["-c", "import pypdf"]);

let failed = 0;
for (const f of renderSamples()) {
  const file = join(dir, `${f.name}-${f.theme}.pdf`);
  writeFileSync(file, f.bytes);
  const problems = [];
  if (f.overflowed) problems.push("content overflowed");
  if (f.onePage && f.pages !== 1) problems.push(`expected 1 page, got ${f.pages}`);
  if (poppler) {
    const info = execFileSync("pdfinfo", [file]).toString();
    const pages = Number(/Pages:\s+(\d+)/.exec(info)?.[1]);
    if (pages !== f.pages) problems.push(`pdfinfo reads ${pages} pages`);
    const text = execFileSync("pdftotext", ["-layout", file, "-"]).toString();
    if (!/limitation/i.test(text)) problems.push("no limitations text");
    if (/[\w.+-]+@[A-Za-z][\w-]*\.[A-Za-z]{2,}/.test(text)) problems.push("email-like text found");
  }
  if (pypdf) {
    try {
      execFileSync("python3", ["-I", "-c", "import sys,pypdf;r=pypdf.PdfReader(sys.argv[1],strict=True);[p.extract_text() for p in r.pages]", file], { stdio: ["ignore", "ignore", "pipe"] });
    } catch (e) {
      problems.push(`pypdf strict: ${String(e.stderr ?? e).split("\n").filter(Boolean).pop()}`);
    }
  }
  console.log(`${problems.length ? "FAIL" : "ok  "} ${f.name} (${f.theme}) ${f.pages} page(s)${problems.length ? ": " + problems.join("; ") : ""}`);
  failed += problems.length ? 1 : 0;
}
if (!poppler) console.log("pdfinfo/pdftotext not found; skipped those checks.");
if (!pypdf) console.log("pypdf not found; skipped the strict parse.");
if (keep) console.log(`Kept: ${dir}`); else rmSync(dir, { recursive: true, force: true });
if (failed) { console.error(`${failed} report PDF(s) failed.`); process.exit(1); }
console.log("All report PDFs passed.");
