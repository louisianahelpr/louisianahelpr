/**
 * S2-043 (Shops audit 2): on phones the card is a compact row (logo, then the lines); the photo card is sm and up.
 * S2-040 (Shops audit 2): a Browse shop card's link has a short name (name, rating, category, open or not, place),
 * not the logo's letter and every line and badge run together ("TTEST Boudin shop 5 Bakery ... ID checked Permit").
 * @mutate src/components/shops/ShopBrowseCard.tsx |       aria-label={label} |       aria-label={undefined}
 */
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ShopBrowseCard } from "./ShopBrowseCard";

const shop = {
  id: "s1", name: "TEST Boudin shop", category: "bakery", area_label: "Broussard", pin_lat: 30, pin_lng: -92, paused: true,
  miles: 4.2, rating: 4.8, review_count: 12, logo_ref: null,
  badges: { id_checked: true, licensed: false, insured: false, registered: false, permit: true },
};

describe("S2-040: shop card link name", () => {
  it("is short and leaves out the logo letter and the badges", () => {
    render(<MemoryRouter><ShopBrowseCard shop={shop} category="Bakery and cakes" group={null} /></MemoryRouter>);
    const link = screen.getByRole("link");
    expect(link.getAttribute("aria-label")).toBe("TEST Boudin shop, rated 4.8 from 12 reviews, Bakery and cakes, Paused for now, Broussard, 4 miles away");
    expect(screen.getByRole("link", { name: /^TEST Boudin shop,/ })).toBe(link);
  });
});

describe("S2-043: compact row on phones", () => {
  it("phones get a row with a round logo; the cover and badges are sm and up only", () => {
    render(<MemoryRouter><ShopBrowseCard shop={shop} category="Bakery and cakes" group={null} /></MemoryRouter>);
    const link = screen.getByRole("link");
    const cls = link.className.split(/\s+/);
    expect(cls).toContain("flex");
    expect(cls).toContain("sm:block");
    const rowLogo = link.querySelector("[data-shop-logo-row]") as HTMLElement;
    expect(rowLogo.className.split(/\s+/)).toContain("sm:hidden");
    expect(rowLogo.textContent).toBe("TB"); // V-440 (Q4-94): the shop's initials, not one bare letter
    const cover = (link.querySelector("[data-shop-logo]") as HTMLElement).parentElement as HTMLElement;
    expect(cover.className.split(/\s+/)).toEqual(expect.arrayContaining(["hidden", "sm:block"]));
    expect(link.querySelector('ul[aria-label="Badges"]')?.closest(".hidden")).not.toBeNull();
  });
});

// SHO-026: a buyer on a phone tells a checked shop from any other: one compact mark (first badge, +n) in the row.
// @mutate src/components/shops/ShopBrowseCard.tsx |               <ShopBadgeMark badges={shop.badges} className="sm:hidden" /> |
describe("SHO-026: the phone row shows one trust mark", () => {
  it("first earned badge and +1, phone only", () => {
    render(<MemoryRouter><ShopBrowseCard shop={shop} category="Bakery and cakes" group={null} /></MemoryRouter>);
    const mark = screen.getByRole("link").querySelector("[data-card-badge-mark]") as HTMLElement;
    expect(mark).not.toBeNull();
    expect(mark.textContent).toBe("ID checked+1");
    expect(mark.className.split(/\s+/)).toContain("sm:hidden");
  });
  it("no badge, no mark", () => {
    const none = { ...shop, badges: { id_checked: false, licensed: false, insured: false, registered: false, permit: false } };
    render(<MemoryRouter><ShopBrowseCard shop={none} category="Bakery and cakes" group={null} /></MemoryRouter>);
    expect(document.querySelector("[data-card-badge-mark]")).toBeNull();
  });
});
