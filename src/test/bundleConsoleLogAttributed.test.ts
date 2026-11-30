import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SourceMapGenerator } from "source-map-js";
import { attribute, checkDir, isAppSource, lineCol, urlImportedPackageFiles } from "../../scripts/check-bundle-console-log.mjs";

/**
 * Q2842: deploy.yml's console.log guard skipped chunks by a stale list of vendor file names. The replacement maps each
 * console.log in a built chunk back to its source through the build's hidden sourcemap: a dependency's passes, ours
 * fails, one nobody can place fails.
 */
// @mutate scripts/check-bundle-console-log.mjs |   if (/(^\|\/)node_modules\//.test(s)) return false; |
// @mutate scripts/check-bundle-console-log.mjs |     if (!map && copies.has(code)) continue; |     if (!map) continue;
// @mutate scripts/check-bundle-console-log.mjs |       if (h.verdict === "app") errors.push( |       if (false) errors.push(
// @mutate scripts/check-bundle-console-log.mjs |       hits.push({ offset: m.index, source: null, verdict: "unattributed" }); |       hits.push({ offset: m.index, source: null, verdict: "vendor" });
// @mutate .github/workflows/deploy.yml |         run: node scripts/check-bundle-console-log.mjs dist/assets |         run: echo skipped

const code = 'var a=1;console.log("x");var b=2;\nfoo();console.log(b)';
function mapFor(sources: string[]): object {
  const g = new SourceMapGenerator({ file: "chunk.js" });
  let i = 0;
  for (const m of code.matchAll(/console\.log/g)) {
    const { line, column } = lineCol(code, m.index ?? 0);
    g.addMapping({ generated: { line, column }, original: { line: 1, column: 0 }, source: sources[i++] });
  }
  return JSON.parse(g.toString());
}

let dir = "";
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); dir = ""; });

describe("check-bundle-console-log attributes every console.log through the sourcemap", () => {
  it("tells our sources from a dependency's", () => {
    expect(isAppSource("../../src/lib/x.ts")).toBe(true);
    expect(isAppSource("../../node_modules/pdfjs-dist/build/pdf.mjs")).toBe(false);
    expect(isAppSource("vite/preload-helper")).toBe(false);
    expect(isAppSource("../../node_modules/some-pkg/src/index.js")).toBe(false);
  });
  it("a vendor's passes, ours is named, an unmapped one fails", () => {
    const hits = attribute(code, mapFor(["../../node_modules/jspdf/dist/jspdf.es.js", "../../src/pages/Thing.tsx"]));
    expect(hits.map((h) => h.verdict)).toEqual(["vendor", "app"]);
    expect(attribute(code, null).map((h) => h.verdict)).toEqual(["unattributed", "unattributed"]);
  });
  it("checkDir fails on an app call and on an empty bundle, passes on vendor-only", () => {
    dir = mkdtempSync(join(tmpdir(), "lh-console-"));
    expect(checkDir(dir, new Map()).errors[0]).toMatch(/would pass on nothing/);
    writeFileSync(join(dir, "vendor-a.js"), code);
    writeFileSync(join(dir, "vendor-a.js.map"), JSON.stringify(mapFor(["node_modules/a/x.js", "node_modules/b/y.js"])));
    expect(checkDir(dir, new Map()).errors).toEqual([]);
    writeFileSync(join(dir, "Page-b.js"), code);
    writeFileSync(join(dir, "Page-b.js.map"), JSON.stringify(mapFor(["node_modules/a/x.js", "src/pages/Page.tsx"])));
    expect(checkDir(dir, new Map()).errors).toEqual(["Page-b.js: console.log from src/pages/Page.tsx"]);
  });
  it("an unmapped chunk passes only when it is byte for byte a package file src/ imports with ?url", () => {
    dir = mkdtempSync(join(tmpdir(), "lh-console-"));
    writeFileSync(join(dir, "pdf.worker.min-abc.js"), code);
    expect(checkDir(dir, new Map()).errors).toHaveLength(2);
    expect(checkDir(dir, new Map([["pdfjs-dist/legacy/build/pdf.worker.min.mjs", code]])).errors).toEqual([]);
    expect(checkDir(dir, new Map([["pdfjs-dist/legacy/build/pdf.worker.min.mjs", `${code};`]])).errors).toHaveLength(2);
    // The real one: PdfPages.tsx imports the legacy pdf.js worker with ?url, and it is read from node_modules.
    expect([...urlImportedPackageFiles().keys()]).toContain("pdfjs-dist/legacy/build/pdf.worker.min.mjs");
  });
  it("deploy.yml runs it in place of the old name-list grep", () => {
    const wf = readFileSync(".github/workflows/deploy.yml", "utf8");
    expect(wf).toContain("run: node scripts/check-bundle-console-log.mjs dist/assets");
    expect(wf).not.toMatch(/grep -vE "\/\(supabase\|jspdf/);
  });
});
