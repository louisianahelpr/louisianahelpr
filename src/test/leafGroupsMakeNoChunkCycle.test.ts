/**
 * THE ORDER-CHAT UNREAD LEAF STAYS IN A CHUNK WITH NO IMPORTS (#5251 smoke, 2026-12-11).
 *
 * fa947daac5 put src/lib/declutter/orderTalkUnread.ts in vite.config.ts's "decl-leaves" group. useMarkTalkRead (in
 * declutter-item-pages) imports it, and decl-leaves' other modules import decl-item-first, which imports
 * declutter-item-pages: a chunk cycle. Entered from My Posts (/jobs?tab=posted), decl-item-first then evaluated before
 * declutter-item-pages, bundleErrors' top-level addDesignedKeys() threw "Cannot read properties of undefined (reading
 * 'set')", vite's preload handler resolved the lazy import to undefined, React.lazy threw "reading 'default'", and
 * chunkReload reloaded the page in a loop. Measured on a local build with the happy-path smoke's
 * activity-card-density spec: red with the leaf in decl-leaves, 22/22 green with it in tiny-leaves.
 *
 * tiny-leaves is safe only while every module in it has no runtime import: then the chunk imports nothing and cannot
 * close a cycle. This guard holds both: the leaf is in tiny-leaves (not decl-leaves), and every tiny-leaves module
 * imports types only.
 *
 * @mutate vite.config.ts | \|pages[\\/]info[\\/]shortInfoCard\|lib[\\/]declutter[\\/]orderTalkUnread)\.ts$/, | \|pages[\\/]info[\\/]shortInfoCard)\.ts$/,
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";

const root = resolve(__dirname, "../..");
const config = blankComments(readFileSync(join(root, "vite.config.ts"), "utf8"));

/** The `test:` regex of the manual chunk group with this name. */
function groupTest(name: string): RegExp {
  const at = config.indexOf(`name: "${name}",`);
  expect(at, `group ${name}`).toBeGreaterThan(-1);
  const line = /test:\s*\/(.+)\/([a-z]*),\s*\n/.exec(config.slice(at, at + 600));
  expect(line, `group ${name} has a test regex`).not.toBeNull();
  return new RegExp(line![1], line![2]);
}

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

describe("leaf chunk groups make no chunk cycle", () => {
  const leaf = join(root, "src/lib/declutter/orderTalkUnread.ts");

  it("orderTalkUnread is in tiny-leaves, never decl-leaves (decl-leaves imports decl-item-first)", () => {
    expect(groupTest("tiny-leaves").test(leaf)).toBe(true);
    expect(groupTest("decl-leaves").test(leaf)).toBe(false);
  });

  it("every tiny-leaves module imports types only, so the chunk imports nothing", () => {
    const tiny = groupTest("tiny-leaves");
    const members = walk(join(root, "src")).filter((f) => tiny.test(f));
    expect(members.length).toBeGreaterThan(6);
    expect(members).toContain(leaf);
    for (const f of members) {
      const code = blankComments(readFileSync(f, "utf8"));
      const runtime = [...code.matchAll(/^\s*(import|export)\s+(?!type\b)[^;]*?\bfrom\s+["'][^"']+["']/gm)].map((m) => m[0]);
      const bare = [...code.matchAll(/^\s*import\s+["'][^"']+["']/gm)].map((m) => m[0]);
      const dynamic = [...code.matchAll(/\bimport\s*\(/g)].map((m) => m[0]);
      expect([...runtime, ...bare, ...dynamic], f).toEqual([]);
    }
  });
});
