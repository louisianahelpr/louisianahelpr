import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/**
 * SHO-427: a shop's Licensed / Insured badge counts only a credential that can speak for what the shop sells.
 * Behavior proof: src/test/pglite/sho427ShopBadges.pglite.mjs.
 *
 * @mutate supabase/migrations/20261221210840_sho427_shop_badges_match_the_shop.sql | -- SHO-427: a Helpr's policy never vouches for food, party rentals or goods.\n                          AND k.group_slug IN ('trades', 'home_services', 'auto_marine') | -- none
 */
const sql = readFileSync("supabase/migrations/20261221210840_sho427_shop_badges_match_the_shop.sql", "utf8");

describe("SHO-427: Helpr credentials on a shop page", () => {
  it("both badges ask the shop's own category group first", () => {
    expect(sql.match(/AND k\.group_slug IN \('trades', 'home_services', 'auto_marine'\)/g)).toHaveLength(2);
  });
  it("the badge sheet tells a buyer to ask what the paper covers", async () => {
    const { enShopsBrowse } = await import("@/lib/i18n/enShopsBrowse");
    expect(enShopsBrowse["shb.badgeWhy.licensed"]).toMatch(/which work it covers/);
  });
});
