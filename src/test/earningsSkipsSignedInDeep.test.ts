/**
 * You › Money (the lazy Earnings tab) never statically pulls the signed-in-deep chunk (critical-path budget, Q178).
 *
 * #5202 (12-07): Spent began counting the gift cards a member bought (FTU-0676) with a static import of
 * src/lib/giftPurchases.ts. Receipts and the gift card page import it too, so bootReach filed it under signed-in-deep, and
 * the Earnings tab took that whole chunk and its closure: /profile?tab=earnings 380 -> 632 KB gz, 5 -> 7 rounds (CI
 * 47993641640). salePayouts.ts did the same on land #5157 (379 -> 620 KB gz).
 *
 * CLASS (from source): every signed-in-deep module (bootReach.mjs signedInSplit) in the Earnings tab's static closure is
 * either named by a vite.config.ts chunk group ranked above signed-in-deep (priority > 16), which takes it out of that
 * chunk, or is on SINGLE_IMPORTER below: imported by one chunk only, so signed-in-deep's minShareCount (2) never takes
 * it. Exact both ways: a module that leaves the closure must leave the list.
 *
 * @mutate vite.config.ts |               test: /[\\/]src[\\/]lib[\\/]giftPurchases\.ts$/, |               test: /[\\/]src[\\/]lib[\\/]giftPurchasesX\.ts$/,
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { signedInSplit, staticReach } from "../../scripts/perf/bootReach.mjs";
import { blankComments } from "./helpers/blankNonCode";

const ROOT = resolve(__dirname, "../..");
const EARNINGS_TAB = "src/components/profile/EarningsTab.tsx";

/** Deep modules only the Earnings tab's own chunk imports (one importer: signed-in-deep's minShareCount skips them). */
const SINGLE_IMPORTER = ["src/hooks/useHelperMilestones.ts", "src/lib/helperMilestones.ts"];

/** Every `{ name: "...", test: /re/, priority: N }` group in vite.config.ts with a regex test. */
function regexGroups(): Array<{ name: string; re: RegExp; priority: number }> {
  const cfg = blankComments(readFileSync(resolve(ROOT, "vite.config.ts"), "utf8"));
  const out: Array<{ name: string; re: RegExp; priority: number }> = [];
  for (const m of cfg.matchAll(/name:\s*"([^"]+)",\s*test:\s*\/(.+)\/,\s*\n\s*priority:\s*([\d.]+)/g)) {
    out.push({ name: m[1], re: new RegExp(m[2]), priority: Number(m[3]) });
  }
  return out;
}

describe("the Earnings tab stays off signed-in-deep (Q178)", () => {
  const { deep } = signedInSplit(ROOT);
  const onPath = [...staticReach(ROOT, [EARNINGS_TAB])]
    .filter((f) => deep.has(f))
    .map((f) => f.slice(ROOT.length + 1))
    .sort();
  const groups = regexGroups();

  it("reads the closure and the chunk groups", () => {
    expect(staticReach(ROOT, [EARNINGS_TAB]).size).toBeGreaterThan(50);
    expect(groups.find((g) => g.name === "earnings-reads")).toBeTruthy();
  });

  it("every deep module on its path is taken out by a group above signed-in-deep, or has one importer", () => {
    const loose = onPath.filter(
      (f) => !SINGLE_IMPORTER.includes(f) && !groups.some((g) => g.priority > 16 && g.re.test(`/${f}`)),
    );
    expect(loose).toEqual([]);
  });

  it("SINGLE_IMPORTER lists only modules still on the path", () => {
    expect(SINGLE_IMPORTER.filter((f) => !onPath.includes(f))).toEqual([]);
  });
});
