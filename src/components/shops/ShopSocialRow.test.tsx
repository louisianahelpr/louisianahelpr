/**
 * Social pages (owner 12-03, slice L2): the shop page's "Find us on" row. Only filled links show, in the order
 * Instagram, Facebook, TikTok; each opens in a new tab with rel="noopener noreferrer nofollow ugc" and carries an
 * aria-label; the row is gone when no link is set; a stored value that is not the canonical shape never becomes a
 * link; the about card shows for links alone; the word "Follow" is never used; Spanish reads Spanish.
 *
 * @mutate src/components/shops/ShopSocialRow.tsx |                 rel="noopener noreferrer nofollow ugc"\n                aria-label={t(NAME[kind])} |                 rel="noopener"\n                aria-label={t(NAME[kind])}
 * @mutate src/components/shops/ShopSocialRow.tsx |   if (shown.length === 0) return null; |
 * @mutate src/lib/shops/links.ts |   return typeof url === "string" && CANONICAL[kind].test(url) ? url : null; |   return typeof url === "string" ? url : null;
 * @mutate src/components/shops/ShopProfile.tsx |   if (!about && !anyLink) return null; |   if (!about) return null;
 */
import { afterEach, describe, expect, it } from "vitest";
import { blankComments } from "@/test/helpers/blankNonCode";
import { cleanup, render, screen, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ShopSocialRow } from "./ShopSocialRow";
import { ShopAboutCard } from "./ShopProfile";
import { enShopsBrowse } from "@/lib/i18n/enShopsBrowse";
import { esShopsBrowse } from "@/lib/i18n/esShopsBrowse";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";

afterEach(() => {
  cleanup();
  __resetLangForTests();
});

const ALL = {
  instagram: "https://www.instagram.com/yourshop",
  facebook: "https://www.facebook.com/profile.php?id=100089123456789",
  tiktok: "https://www.tiktok.com/@your.shop",
};

describe("ShopSocialRow", () => {
  it("shows every filled link in order, each a new-tab link with the safe rel and its aria-label", () => {
    render(<ShopSocialRow links={ALL} />);
    const row = screen.getByTestId("shop-social-row");
    expect(row.textContent).toContain(enShopsBrowse["shb.social.findUs"]);
    const links = within(row).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("aria-label"))).toEqual(["Instagram", "Facebook", "TikTok"]);
    expect(links.map((a) => a.getAttribute("href"))).toEqual([ALL.instagram, ALL.facebook, ALL.tiktok]);
    for (const a of links) {
      expect(a.getAttribute("target")).toBe("_blank");
      expect(a.getAttribute("rel")).toBe("noopener noreferrer nofollow ugc");
      expect(a.className).toMatch(/\bh-11\b/);
      expect(a.className).toMatch(/\bw-11\b/);
      expect(a.querySelector("svg")?.getAttribute("class")).toMatch(/\bh-5 w-5\b/);
    }
  });

  it("shows only the filled links", () => {
    render(<ShopSocialRow links={{ instagram: null, facebook: null, tiktok: ALL.tiktok }} />);
    const links = within(screen.getByTestId("shop-social-row")).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("aria-label"))).toEqual(["TikTok"]);
  });

  it("is gone when no link is set (all null, missing, or an older server with no links)", () => {
    for (const links of [{ instagram: null, facebook: null, tiktok: null }, {}, null, undefined]) {
      const { container } = render(<ShopSocialRow links={links} />);
      expect(container.innerHTML, JSON.stringify(links)).toBe("");
      cleanup();
    }
  });

  it("never links a value that is not the canonical shape for its box", () => {
    render(
      <ShopSocialRow
        links={{ instagram: "javascript:alert(1)", facebook: "https://www.evil.com/yourshop", tiktok: "https://www.instagram.com/x" }}
      />,
    );
    expect(screen.queryByTestId("shop-social-row")).toBeNull();
  });

  it("reads Spanish in Spanish (the label; brand names stay)", async () => {
    setLang("es");
    await ensureLangLoaded();
    render(<ShopSocialRow links={ALL} />);
    expect(screen.getByTestId("shop-social-row").textContent).toContain(esShopsBrowse["shb.social.findUs"]);
    expect(esShopsBrowse["shb.social.findUs"]).toBe("Encuéntranos en");
  });

  it("never uses the word Follow (the shop's in-app Follow button already does)", () => {
    const words = Object.entries({ ...enShopsBrowse }).filter(([k]) => k.startsWith("shb.social."));
    const es = Object.entries(esShopsBrowse).filter(([k]) => k.startsWith("shb.social."));
    expect(words.length).toBeGreaterThan(10);
    for (const [k, v] of [...words, ...es]) expect(v, k).not.toMatch(/follow|\bs[ií]gue(nos)?\b|\bs[ií]ganos\b/i);
    for (const f of ["ShopSocialRow.tsx", "ShopSocialPagesFields.tsx", "socialIcons.tsx"]) {
      const src = readFileSync(join(process.cwd(), "src/components/shops", f), "utf8");
      // rel="nofollow" is the search-engine hint on a member's link, not the word on screen.
      expect(blankComments(src), f).not.toMatch(/(?<!no)follow/i);
    }
  });
});

describe("ShopAboutCard", () => {
  it("shows the about text with the row below it", () => {
    render(<ShopAboutCard title="About" about="We make pralines." links={ALL} />);
    const card = screen.getByRole("region", { name: "About" });
    expect(card.textContent).toContain("We make pralines.");
    const p = within(card).getByText("We make pralines.");
    const row = within(card).getByTestId("shop-social-row");
    expect(p.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("shows for links alone, and is gone with neither about text nor links", () => {
    render(<ShopAboutCard title="About" about="" links={{ instagram: ALL.instagram, facebook: null, tiktok: null }} />);
    expect(within(screen.getByRole("region", { name: "About" })).getAllByRole("link")).toHaveLength(1);
    cleanup();
    const { container } = render(<ShopAboutCard title="About" about="" links={{ instagram: null, facebook: null, tiktok: null }} />);
    expect(container.innerHTML).toBe("");
  });
});
