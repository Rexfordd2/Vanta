import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const marketingDir = path.join(process.cwd(), "src/app/(marketing)");

describe("public pages", () => {
  const pages = readdirSync(marketingDir, { recursive: true, encoding: "utf8" }).filter((file) =>
    file.endsWith("page.tsx")
  );

  it.each(pages)("%s shows no internal notes or repository paths", (file) => {
    const source = readFileSync(path.join(marketingDir, file), "utf8");
    const copy = (source.match(/"[^"\n]{25,}"/g) ?? []).join("\n");
    expect(copy).not.toMatch(/docs\/|\.md\b|Operator note|attorney review|\(RLS\)/i);
  });
});
