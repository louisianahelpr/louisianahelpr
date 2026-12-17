/**
 * SHO-054 (Shops deep audit 12-03): the one-tap categories never suggest one whose usual items the item check turns
 * down today (Plants and garden: plant dealer permit), a category with that trap says so under the picker, "More"
 * folds when tapped even with a full-list category chosen (aria-expanded matches), and the radios move by arrow key.
 *
 * @mutate src/components/shops/ShopCategoryQuickPick.tsx | const COMMON_SHOP_CATEGORIES = ["bakery", "crafts_gifts", "jewelry", "cleaning", "lawn_landscaping"] as const; | const COMMON_SHOP_CATEGORIES = ["bakery", "crafts_gifts", "plants_garden", "cleaning", "lawn_landscaping"] as const;
 * @mutate src/components/shops/ShopCategoryQuickPick.tsx |       {note && <p | {false && <p
 * @mutate src/components/shops/ShopCategoryQuickPick.tsx |   const showMore = more; |   const showMore = more \|\| (!!value && !isCommon);
 * @mutate src/components/shops/ShopCategoryQuickPick.tsx |     radios[next].focus(); |
 */
import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { ShopCategoryQuickPick } from "./ShopCategoryQuickPick";

const GROUPS = [
  { slug: "food", label: "Food to order", items: [{ slug: "bakery", label: "Bakery and cakes" }, { slug: "crawfish_seafood", label: "Crawfish and seafood" }] },
  { slug: "made", label: "Made locally", items: [{ slug: "crafts_gifts", label: "Crafts and gifts" }, { slug: "jewelry", label: "Jewelry" }, { slug: "candles_soap", label: "Candles and soap" }] },
  { slug: "home", label: "Home services", items: [{ slug: "cleaning", label: "Cleaning" }, { slug: "lawn_landscaping", label: "Lawn and landscaping" }, { slug: "plants_garden", label: "Plants and garden" }] },
];

function Pick({ start = "" }: { start?: string }) {
  const [v, setV] = useState(start);
  return <ShopCategoryQuickPick id="cat" value={v} onChange={setV} groups={GROUPS} />;
}

describe("SHO-054: the shop category picker", () => {
  it("the one-tap row has no Plants and garden; Jewelry is there", () => {
    render(<Pick />);
    const radios = screen.getAllByRole("radio").map((r) => r.textContent);
    expect(radios).toEqual(["Bakery and cakes", "Crafts and gifts", "Jewelry", "Cleaning", "Lawn and landscaping"]);
  });

  it.each([
    ["plants_garden", /plant dealer permit/],
    ["candles_soap", /soap, lotions and balms can't be listed yet/],
    ["crawfish_seafood", /can't have meat or fish/],
  ])("%s says what can't be listed yet", (slug, words) => {
    render(<Pick start={slug} />);
    expect(document.querySelector(`[data-category-note="${slug}"]`)?.textContent).toMatch(words);
  });

  it("a plain category has no note", () => {
    render(<Pick start="bakery" />);
    expect(document.querySelector("[data-category-note]")).toBeNull();
  });

  it("More folds when tapped with a full-list category chosen, and aria-expanded matches", () => {
    render(<Pick start="candles_soap" />);
    const more = screen.getByRole("button", { name: "More" });
    expect(more.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(more);
    expect(more.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("button", { name: /Choose another category/ })).toBeNull();
  });

  it("Right, End and Home move the choice and the focus; one tab stop", () => {
    render(<Pick start="bakery" />);
    const radios = () => screen.getAllByRole("radio");
    expect(radios().filter((r) => r.tabIndex === 0)).toHaveLength(1);
    radios()[0].focus();
    fireEvent.keyDown(radios()[0], { key: "ArrowRight" });
    expect(document.activeElement?.textContent).toBe("Crafts and gifts");
    expect(radios()[1].getAttribute("aria-checked")).toBe("true");
    fireEvent.keyDown(document.activeElement as Element, { key: "End" });
    expect(document.activeElement?.textContent).toBe("Lawn and landscaping");
    fireEvent.keyDown(document.activeElement as Element, { key: "Home" });
    expect(document.activeElement?.textContent).toBe("Bakery and cakes");
    expect(radios()[0].tabIndex).toBe(0);
  });
});
