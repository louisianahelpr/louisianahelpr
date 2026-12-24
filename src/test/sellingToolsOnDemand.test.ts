/**
 * Q178 (12-22): the Selling tab's first screen is its to-dos and listings. The seller tools under them (Shop sale, Away,
 * the trades prompt) and the taken-down history come in their own chunks; the two cards hold their place with the bones
 * their own reads already use, so nothing jumps.
 *
 * @mutate src/components/declutter/DeclutterMineViews.tsx | import { ShopToolBones } from "./ShopToolBones"; | import { ShopToolBones } from "./ShopToolBones";\nimport { AwayCard as Eager } from "./AwayMode";
 * @mutate src/components/declutter/DeclutterMineViews.tsx | <Suspense fallback={<ShopToolBones name="away" />}> | <Suspense fallback={null}>
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { blankComments } from "./helpers/blankNonCode";

const src = blankComments(readFileSync("src/components/declutter/DeclutterMineViews.tsx", "utf8"));

describe("the Selling tab's tools load beside its first screen (Q178)", () => {
  it.each(["ShopSaleCard", "AwayMode", "DeclutterTradesPrompt", "DeclutterTakenDown"])("%s is imported on demand only", (mod) => {
    expect(src).toContain(`import("./${mod}")`);
    expect(src).not.toMatch(new RegExp(`from "\\./${mod}"`));
  });

  it("the two cards hold their place while their code arrives", () => {
    expect((src.match(/\bimport\("\.\//g) ?? []).length).toBeGreaterThan(4);
    expect(src).toContain('<ShopToolBones name="sale" />');
    expect(src).toContain('<Suspense fallback={<ShopToolBones name="away" />}>');
  });
});
