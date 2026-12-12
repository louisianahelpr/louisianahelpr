/**
 * Q178 (12-12): the sell form's bundle read (src/lib/declutter/sellBundlePct.ts) keeps its own copy of the query key so
 * it does not import BundleDiscountCard (a chunk of its own on every page's preload maps). The two keys must stay equal:
 * one cache entry, so the percent saved in Settings is the one the sell form shows.
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/declutter/sellBundlePct", async () => await vi.importActual("@/lib/declutter/sellBundlePct"));

import { bundleRuleKey } from "@/components/declutter/BundleDiscountCard";
import { sellBundleRuleKey } from "@/lib/declutter/sellBundlePct";

describe("sell form bundle key", () => {
  it("is the same query key BundleDiscountCard (Settings) reads and invalidates", () => {
    // @mutate src/lib/declutter/sellBundlePct.ts | ["declutter", "bundle-rule", userId] | ["declutter", "bundle-pct", userId]
    for (const id of ["u-1", ""]) expect(sellBundleRuleKey(id)).toEqual(bundleRuleKey(id));
    expect(sellBundleRuleKey("u-1").length).toBeGreaterThan(2);
  });
});
