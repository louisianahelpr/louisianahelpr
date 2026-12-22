/**
 * SHO-431: a newcomer could not learn what "Permit on file" or "Registered business" meant or who checked it. On the
 * shop page each badge opens one "What the badges mean" sheet; a browse card (already one link) keeps plain pills.
 *
 * @mutate src/components/shops/shopsUi.tsx |               <Button type="button" variant="ghost" size="wrapSm" className={`${pill} whitespace-nowrap font-normal tracking-normal [&_svg]:size-3.5`} onClick={() => setExplaining(true)} aria-haspopup="dialog"> |               <Button type="button" variant="ghost" size="wrapSm" className={`${pill} whitespace-nowrap font-normal tracking-normal [&_svg]:size-3.5`} onClick={() => undefined} aria-haspopup="dialog">
 * @mutate src/components/shops/shopsUi.tsx |   { key: "verified", label: "shb.badge.verified", meaning: "shb.badgeWhy.verified", icon: Store },\n | 
 */
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { ShopBadgeList, ShopBadgeMark } from "./shopsUi";
import type { ShopBadges } from "@/lib/shops/api";

const badges = { id_checked: false, licensed: false, insured: false, permit: true, registered: true } as ShopBadges;

describe("SHO-431: badges explain themselves", () => {
  it("on the shop page a badge opens the sheet, with every badge's meaning and the footer", async () => {
    render(<ShopBadgeList badges={badges} />);
    fireEvent.click(screen.getByRole("button", { name: "Permit on file" }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByText("What the badges mean")).toBeTruthy();
    const text = within(sheet).getByTestId("shop-badges-explained").textContent ?? "";
    expect(text).toContain("Permit on file: We checked the shop's permit, and it hasn't expired.");
    expect(text).toContain("Registered business: We found the business on the Louisiana Secretary of State list.");
    expect(text).toContain("A shop without badges can still be a good shop.");
  });

  it("a browse card's pills are plain words, never buttons", () => {
    render(<ShopBadgeList badges={badges} compact />);
    expect(screen.getByText("Permit on file")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("SHO-424: Verified shop comes first on the page, the card and the phone row, and claims no ID check", async () => {
    const { container, unmount } = render(<ShopBadgeList badges={{ ...badges, verified: true }} />);
    expect(container.querySelector("li")?.textContent).toBe("Verified shop");
    fireEvent.click(screen.getByRole("button", { name: "Verified shop" }));
    const text = (await screen.findByTestId("shop-badges-explained")).textContent ?? "";
    expect(text).toMatch(/Verified shop: Payouts are set up, at least 5 different buyers.*doesn't mean we checked anyone's ID/);
    unmount();
    const card = render(<ShopBadgeList badges={{ ...badges, verified: true }} compact />);
    expect(card.container.querySelector("li")?.textContent).toBe("Verified shop");
    card.unmount();
    render(<ShopBadgeMark badges={{ ...badges, verified: true }} />);
    expect(screen.getByText("Verified shop")).toBeTruthy();
  });

  it("SHO-424: an answer without it (an older server) shows no Verified shop pill", () => {
    render(<ShopBadgeList badges={badges} compact />);
    expect(screen.queryByText("Verified shop")).toBeNull();
  });
});
