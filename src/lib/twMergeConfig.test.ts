/**
 * DEC-606 (2026-12-25): cn()'s class table is a cut-down copy of tailwind-merge's own (src/lib/twMergeConfig.ts), and
 * every class this app writes still resolves exactly as the library's full table resolves it.
 *
 * Inventory: every class-shaped word in src/ (tests aside) that the library's table knows, plus the families written
 * with a value filled in at run time (`grid-cols-${n}`). For each: our table knows it too, it replaces and is replaced
 * by the same classes, and every pair of class families conflicts (or not) in both orders as in the library.
 *
 * Proven red 2026-12-25: the first cut lost the `themeBreakpoint` line (the build passed, every cn() threw); and without the backdrop-saturate group, "backdrop-saturate-150" fails by name.
 */
// @mutate src/lib/twMergeConfig.ts |       "backdrop-saturate": [{ "backdrop-saturate": [isNumber, isArbitraryVariable, isArbitraryValue] }],\n | \n
// @mutate src/lib/twMergeConfig.ts |   const themeBreakpoint = fromTheme("breakpoint");\n | \n
// @mutate src/lib/twMergeConfig.ts |       px: ["ps", "pe", "pr", "pl"], |       px: ["ps", "pe", "pr"],
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { extendTailwindMerge } from "tailwind-merge";
import { describe, expect, it } from "vitest";
import { cn } from "./utils";
import { trackedFiles } from "../test/helpers/trackedFiles";

const ROOT = join(__dirname, "../..");
const listOf = (name: string) =>
  [...(readFileSync(join(ROOT, "src/lib/utils.ts"), "utf8").match(new RegExp(`const ${name} = \\[([^\\]]*)\\]`))?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((m) => m[1]);
const library = extendTailwindMerge({
  extend: { classGroups: { "font-size": [{ text: listOf("DS_FONT_SIZES") }], rounded: [{ rounded: listOf("DS_RADII") }] } },
});

/** A table knows a class when it drops the repeat. */
const known = (merge: (s: string) => string, c: string) => merge(`${c} ${c}`) === c;
const agree = (a: string, b: string) => cn(`${a} ${b}`) === library(`${a} ${b}`);

const words = new Set<string>();
for (const f of trackedFiles().filter((p) => /^src\/.*\.(tsx?|mjs)$/.test(p) && !/\.test\.|^src\/test\//.test(p))) {
  const text = readFileSync(join(ROOT, f), "utf8");
  for (const m of text.matchAll(/[^\s"'`<>{}=;,]+/g)) words.add(m[0].replace(/^(?:\[[^\]]*\]:|[\w-]+(?:-\[[^\]]*\])?(?:\/[\w-]+)?:)+/, "").replace(/^!/, ""));
  for (const m of text.matchAll(/([a-z][a-z-]*-)\$\{/g)) for (const v of ["1", "4", "full", "auto", "primary"]) words.add(m[1] + v);
}
/** Words that only look like classes: Tailwind 4 has a `tab-<n>` (tab-size) family, Tailwind 3 (this app) has none; here they are element ids. */
const NOT_CLASSES = /^tab-\d$/;
const classes = [...words].filter((w) => w && !NOT_CLASSES.test(w) && known(library, w));

// One class per family: two classes are one family when each replaces the other in the library's table.
const families: string[] = [];
const familyOf = new Map<string, string>();
for (const c of classes) {
  const rep = families.find((r) => library(`${r} ${c}`) === c && library(`${c} ${r}`) === r);
  if (!rep) families.push(c);
  familyOf.set(c, rep ?? c);
}

describe("cn()'s class table answers as tailwind-merge's own", () => {
  it("reads the app's classes", () => {
    expect(listOf("DS_FONT_SIZES").length).toBeGreaterThan(10);
    expect(classes.length).toBeGreaterThan(1500);
    expect(families.length).toBeGreaterThan(120);
  });

  it("knows every class the app writes, in the same family", () => {
    expect(classes.filter((c) => !known(cn, c) || !agree(c, familyOf.get(c)!) || !agree(familyOf.get(c)!, c))).toEqual([]);
  });

  it("resolves every pair of families the same way, in both orders", () => {
    const wrong: string[] = [];
    for (const a of families) for (const b of families) if (a !== b && !agree(a, b)) wrong.push(`${a} ${b}`);
    expect(wrong).toEqual([]);
  });
});
