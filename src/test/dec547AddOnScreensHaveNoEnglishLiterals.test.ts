/**
 * DEC-547 (Declutter deep audit 12-03): the add-on screens (approval card, list-for-me sheet, manager screens,
 * moving sale banner, Add a Helpr, haul-away prefill) were English-only while the rest of Declutter follows the
 * member's language. They now read every word through t() / wordInLang. This guard keeps a new hard-coded English
 * word out of them: no JSX text, no English aria-label/title/placeholder literal, no toast with a bare string, and
 * no component drawing the English-only helpers (managerMode shareWords/splitWords, SETUP_KIND_INFO.button).
 */
import { readFileSync, statSync } from "node:fs";
import { readdirSync } from "./helpers/trackedFiles";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { blankComments } from "./helpers/blankNonCode";

// @mutate src/components/declutter/ListedForYouCard.tsx | {t("lfs.ap.approve")} | Approve
// @mutate src/components/declutter/MovingSaleBanner.tsx | toast(wordInLang("dms.stopped", "Stopped watching the items in this sale.")) | toast("Stopped watching the items in this sale.")
// @mutate src/components/declutter/ManagerPanel.tsx | import { useState } from "react"; | import { useState } from "react"; import { shareWords } from "@/lib/declutter/managerMode";

const FILES = [
  "src/components/declutter/ListedForYouCard.tsx",
  "src/components/declutter/HelprListExplainSheet.tsx",
  "src/components/declutter/ManagerPanel.tsx",
  "src/components/declutter/ManagerActForSeller.tsx",
  "src/components/declutter/ManagerWaitingForOk.tsx",
  "src/components/declutter/MovingSaleBanner.tsx",
  "src/components/declutter/DeclutterAddHelpr.tsx",
];

const read = (f: string) => blankComments(readFileSync(f, "utf8"));

/** JSX text like `>Approve<` or `>Show all {n}<`: a run of letters between a tag end and a tag/expression start. */
function jsxEnglish(src: string): string[] {
  return [...src.matchAll(/>\s*([A-Za-z][A-Za-z',.!? ]*[A-Za-z.!?])\s*(?=<|\{)/g)]
    .map((m) => m[1])
    .filter((w) => /[a-z]/.test(w));
}

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

describe("DEC-547: Declutter add-on screens follow the member's language", () => {
  it("the add-on files exist and are read", () => {
    expect(FILES.length).toBeGreaterThan(6);
    for (const f of FILES) expect(read(f).length).toBeGreaterThan(500);
  });

  it.each(FILES)("%s has no hard-coded English JSX text", (f) => {
    expect(jsxEnglish(read(f))).toEqual([]);
  });

  it.each(FILES)("%s has no English aria-label/title/placeholder literal or bare-string toast", (f) => {
    const src = read(f);
    expect(src.match(/\b(?:aria-label|title|placeholder)="[A-Za-z][^"]*"/g) ?? []).toEqual([]);
    expect(src.match(/\btoast(?:\.\w+)?\(\s*["'`]/g) ?? []).toEqual([]);
  });

  it("no member-facing component draws the English-only manager or setup helpers", () => {
    const comps = walk("src/components").filter((p) => !p.includes("/admin/") && !/\.test\.tsx?$/.test(p));
    expect(comps.length).toBeGreaterThan(200);
    const hits = comps.filter((p) => {
      const src = read(p);
      return /\b(?:shareWords|splitWords)\b[^\n]*from\s+["']@\/lib\/declutter\/managerMode["']/.test(src)
        || /import\s*\{[^}]*\b(?:shareWords|splitWords)\b[^}]*\}\s*from\s+["'][^"']*managerMode["']/.test(src)
        || /SETUP_KIND_INFO\[[^\]]+\]\.button|SETUP_KIND_INFO\.\w+\.button/.test(src);
    });
    expect(hits).toEqual([]);
  });
});
