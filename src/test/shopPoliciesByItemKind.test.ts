/**
 * Shops deep audit 12-03, SHO-160 and SHO-175 (lane ml-sho-04, owner 12-15).
 *
 * SHO-160: the Shop policies card said "Your card is held, not charged" and the dated-order cancel rule for every
 * shop, though preorders are paid in full at once and downloads at checkout. shops_shop_policies now says which kinds
 * of order the live items make, and shopPolicyLines shows the hold and cancel lines only for dated items, plus a line
 * for preorders and one for downloads. Each combination is checked here.
 * SHO-175: a signed-in member reads a paused shop's FAQs and policies wherever its page is shown to them.
 * The SQL runs verbatim in src/test/pglite/shopsPoliciesByItemKind.pglite.mjs (ALL PASS; 7 FAIL with NEW_MIGRATION=skip).
 *
 * @mutate src/lib/shops/faqs.ts |   const dated = !flags \|\| p.has_dated_items === true; |   const dated = true;
 * @mutate src/lib/shops/faqs.ts |   if (p.has_preorders === true) { |   if (false) {
 * @mutate src/lib/shops/faqs.ts |   if (p.has_downloads === true) { |   if (false) {
 * @mutate supabase/migrations/20261216120700_shops_policies_by_item_kind_and_member_extras.sql |   IF v_uid IS NOT NULL AND COALESCE(public.shop_visible_to(p_shop_id, v_uid), false) THEN |   IF false THEN
 * @mutate supabase/migrations/20261216120700_shops_policies_by_item_kind_and_member_extras.sql |             'has_downloads', EXISTS ( |             'has_downloadz', EXISTS (
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankSqlComments } from "@/test/helpers/blankNonCode";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { shopPolicyLines } from "@/lib/shops/faqs";
import { ORDER_HOLD_TEXT } from "@/lib/shops/orders";

const base = { cancel_policy: "until_accept", ready_tap_cancel: "from_day_before" } as const;
const keys = (f: { has_dated_items?: boolean; has_preorders?: boolean; has_downloads?: boolean }) => shopPolicyLines({ ...base, ...f }).map((l) => l.key);

describe("SHO-160: the policy lines follow what the shop sells", () => {
  it.each([
    [{ has_dated_items: true, has_preorders: false, has_downloads: false }, ["cancel", "payment"]],
    [{ has_dated_items: false, has_preorders: true, has_downloads: false }, ["preorder"]],
    [{ has_dated_items: false, has_preorders: false, has_downloads: true }, ["download"]],
    [{ has_dated_items: false, has_preorders: true, has_downloads: true }, ["preorder", "download"]],
    [{ has_dated_items: true, has_preorders: true, has_downloads: false }, ["cancel", "payment", "preorder"]],
    [{ has_dated_items: true, has_preorders: false, has_downloads: true }, ["cancel", "payment", "download"]],
    [{ has_dated_items: true, has_preorders: true, has_downloads: true }, ["cancel", "payment", "preorder", "download"]],
    [{ has_dated_items: false, has_preorders: false, has_downloads: false }, []],
  ])("%j -> %j", (flags, want) => {
    expect(keys(flags)).toEqual(want);
  });

  it("an older server (no flags) keeps the two lines it always showed", () => {
    expect(keys({})).toEqual(["cancel", "payment"]);
  });

  it("a preorder-only shop never reads the held-card sentence", () => {
    const text = shopPolicyLines({ ...base, has_dated_items: false, has_preorders: true, has_downloads: false }).map((l) => l.text).join(" ");
    expect(text).not.toContain(ORDER_HOLD_TEXT);
    expect(text).toContain("You're charged in full when you order.");
  });

  it("the newest shops_shop_policies returns the three flags; shop_extras_readable lets a member see a paused shop's", () => {
    const defs = effectiveDefs(join(process.cwd(), "supabase/migrations"));
    expect(defs.size).toBeGreaterThan(2000);
    const pol = blankSqlComments(defs.get("shops_shop_policies")?.stmt ?? "");
    for (const k of ["has_dated_items", "has_preorders", "has_downloads"]) expect(pol, k).toContain(`'${k}'`);
    const ext = blankSqlComments(defs.get("shop_extras_readable")?.stmt ?? "");
    expect(ext).toMatch(/public\.shop_visible_to\(p_shop_id, v_uid\)/);
    const mig = readFileSync(join(process.cwd(), "supabase/migrations/20261216120700_shops_policies_by_item_kind_and_member_extras.sql"), "utf8");
    expect(mig).toContain("REVOKE ALL ON FUNCTION public.shop_extras_readable(uuid) FROM PUBLIC, anon, authenticated;");
  });
});
