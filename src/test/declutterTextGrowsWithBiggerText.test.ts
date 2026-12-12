/**
 * FTUD-52 (Declutter first-time-user audit, 12-11): Bigger text (html.senior-mode, src/index.css) enlarges only the
 * text-ds-* scale. Declutter used Tailwind text-xs / text-sm (the same 11px / 13px) about 400 times across 88 files (measured 2026-12-11),
 * so refund rules, fees, errors and pickup steps stayed 11-13px with Bigger text on. Every Declutter screen now uses
 * text-ds-11 / text-ds-13 (identical at the normal size), so all of its words grow. Same guard as Shops
 * (src/test/shopsTextGrowsWithBiggerText.test.ts); this one keeps a new text-xs / text-sm out of Declutter.
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx | <p className="text-ds-11 font-medium" aria-hidden="true" data-refund-ask-question=""> | <p className="text-xs font-medium" aria-hidden="true" data-refund-ask-question="">
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { readdirSync } from "./helpers/trackedFiles";
import { join, resolve } from "node:path";

const ROOT = resolve(__dirname, "../..");
const DIRS = ["src/components/declutter", "src/pages/declutter"];
const files = [
  ...DIRS.flatMap((d) => readdirSync(join(ROOT, d)).filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f)).map((f) => join(d, f))),
  "src/components/DeclutterRouteSkeleton.tsx",
];

describe("FTUD-52 Declutter words grow with Bigger text", () => {
  it("no Declutter file uses text-xs or text-sm (use text-ds-11 / text-ds-13)", () => {
    const hits = files.flatMap((f) => readFileSync(join(ROOT, f), "utf8").split("\n")
      .map((line, i) => (/(^|[^\w-])text-(xs|sm)(?![\w-])/.test(line) ? `${f}:${i + 1}` : null)).filter(Boolean));
    expect(files.length).toBeGreaterThan(150);
    expect(hits).toEqual([]);
  });
  it("Bigger text still enlarges the two rungs Declutter now uses", () => {
    const css = readFileSync(join(ROOT, "src/index.css"), "utf8");
    expect(css).toMatch(/html\.senior-mode \.text-ds-11 \{ font-size: 16px !important;/);
    expect(css).toMatch(/html\.senior-mode \.text-ds-13 \{ font-size: 16px !important;/);
  });
});
