/**
 * SHO-119: the shop-item photo check flags food the model reads as home-kitchen food or farm produce when the owner listed
 * it under another kind, in the editor's check and in the sweep alike.
 *
 * @mutate supabase/functions/declutter-ai-draft/index.ts | p_judged_description: it.description,\n          p_flag_reason: verdict.flagReason, | p_judged_description: it.description,\n          p_flag_reason: shopDraft.flagReason,
 * @mutate supabase/functions/declutter-ai-draft/shopItemSanitize.ts |   if (FOOD_KINDS.includes(d.kind) && !FOOD_KINDS.includes(itemKind)) { |   if (false) {
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { shopItemCheckVerdict } from "../../../supabase/functions/declutter-ai-draft/shopItemSanitize";
import { blankComments } from "@/test/helpers/blankNonCode";

describe("SHO-119: food listed as another kind is held for a check", () => {
  it("compares the model's kind with the item's", () => {
    expect(shopItemCheckVerdict({ kind: "home_food", flagged: false, flagReason: null }, "made"))
      .toEqual({ flagged: true, flagReason: "Looks like food listed as Made by me." });
    expect(shopItemCheckVerdict({ kind: "farm", flagged: false, flagReason: null }, "service").flagged).toBe(true);
    expect(shopItemCheckVerdict({ kind: "home_food", flagged: false, flagReason: null }, "farm").flagged).toBe(false);
    expect(shopItemCheckVerdict({ kind: "made", flagged: false, flagReason: null }, "home_food").flagged).toBe(false);
    expect(shopItemCheckVerdict({ kind: "made", flagged: true, flagReason: "Knife." }, "made")).toEqual({ flagged: true, flagReason: "Knife." });
  });
  it("both shop-item verdict writers record it", () => {
    const src = blankComments(readFileSync("supabase/functions/declutter-ai-draft/index.ts", "utf8"));
    const calls = src.match(/shopItemCheckVerdict\(/g) ?? [];
    expect(calls.length).toBe(2);
    expect(src).toMatch(/p_flag_reason: verdict\.flagReason/);
    expect(src).not.toMatch(/p_flag_reason: shopDraft\.flagReason/);
  });
});
