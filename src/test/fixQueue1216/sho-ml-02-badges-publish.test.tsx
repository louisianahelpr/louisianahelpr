/**
 * Audit 12-03 Shops, lane sho-02 (12-16).
 * SHO-182: the shop's badges were inert chips; a newcomer couldn't tell a checked badge from the shop's own claim.
 * SHO-139: after Publish the owner landed at the top of the Edit my shop form, not where the new item shows.
 *
 * In the train (audit-ml-1216-shops) SHO-182's inline line gave way to SHO-431's one "What the badges mean" sheet
 * (lane sho-06, src/components/shops/shopBadgesExplained.test.tsx pins it); the plain browse-card pills and the
 * Spanish lines stay pinned here.
 * @mutate src/components/shops/ShopItemEditor.tsx |       if (next === "live" && onListed) onListed(); |       if (false) onListed?.();
 */
import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { cleanup, render, screen } from "@testing-library/react";
import { ShopBadgeList } from "@/components/shops/shopsUi";
import type { ShopBadges } from "@/lib/shops/api";

afterEach(cleanup);

const BADGES = { id_checked: true, licensed: false, insured: true, permit: true, registered: true } as ShopBadges;

describe("SHO-182: each badge says what was checked and by whom", () => {
  it("the compact badges on a browse card stay plain (the card is the link)", () => {
    render(<ShopBadgeList badges={BADGES} compact />);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.getByText("Insured")).toBeTruthy();
  });

  it("every explanation has its Spanish", () => {
    const es = readFileSync("src/lib/i18n/esShopsBrowse.ts", "utf8");
    for (const k of ["id_checked", "licensed", "insured", "permit", "registered"]) expect(es).toContain(`"shb.badgeWhy.${k}":`);
  });
});

describe("SHO-139: a live Publish shows the item on the shop page", () => {
  it("the editor leaves through onListed on a live publish; Edit my shop sends it to the shop page", () => {
    const editor = readFileSync("src/components/shops/ShopItemEditor.tsx", "utf8");
    expect(editor).toContain('if (next === "live" && onListed) onListed();');
    expect(editor).toContain('data-testid="shop-item-view-live">{wordInLang("sed.ie.viewOnShop", "View on my shop")}');
    expect(readFileSync("src/components/shops/ShopItemsSection.tsx", "utf8")).toContain("onListed={ownScreen && onListed ? onListed : undefined}");
    expect(readFileSync("src/components/shops/ShopEditView.tsx", "utf8")).toContain("onListed={() => navigate(`/shops/${myId.data}`, { replace: leaveGuardOnTop() })}");
    expect(readFileSync("src/lib/i18n/esShopEdit.ts", "utf8")).toContain('"sed.ie.viewOnShop": "Ver en mi tienda"');
  });
});
