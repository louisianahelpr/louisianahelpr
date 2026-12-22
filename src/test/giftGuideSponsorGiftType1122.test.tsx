/**
 * Gift guides consistency audit 1122 (#7, #8, #9, #10), data and image fixes on the 25 Days sponsors guide and the
 * Small Business Saturday cards:
 *   - #9 (owner 2026-11-22, "Show the gift type"): every sponsors-guide row with no price shows ONE short gift-type label
 *     ("Gift card", "Experience", "Photo session", "Classes", "Wellness sessions", "Gift set", "Product", shown through
 *     G.sponsorPrizeType since fix queue 1203 Q3-11 V-544) in the price slot, in the price's own style
 *     (src/content/giftGuideSponsorGiftTypes.ts); a row with a price keeps its price; no grey gift line; no other guide
 *     shows a label; the map names exactly the rows with no price (both ways).
 *   - #10, superseded by walk 12-1 #170 (owner 11-24: the website does not link to /25days, Facebook only): a sponsor
 *     whose href is our own 25 Days page keeps its row but the row is not a link (no new tab, no rel="sponsored"), on
 *     the rendered page and in the server HTML; Wanderlust by Abby links her public Facebook page.
 *   - #7: the Small Business Saturday cards that showed a name box (Monarch Books, Hair Fashion and Spa, Tiffany Morton,
 *     Phyllis Guy) and Mystic Forests show the same image file as the sponsors guide.
 *   - #8: the cleaned logos (Birdwell's border, Perfectly Planned's grey well, Bayou Grace's cream box, Tiffany Morton's
 *     black corners) are cutouts: their corners are clear.
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx | const giftType = guide === SPONSORS_PAGE && !showsPrice(pick) ? pick.giftType : undefined; | const giftType = !showsPrice(pick) ? pick.giftType : undefined;
 * @mutate src/content/giftGuideSponsorGiftTypes.ts |   "The Fois": "Product", // a Fois Christmas sweater or the wooden Fois roux spoon |   "The Fois ": "Product",
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx | const toOurPage = isOur25DaysPage(pick.href); | const toOurPage = false;
 * @mutate src/lib/seoBodies.mjs |       const link = isOur25DaysPage(href) ? null : safeHref(href); |       const link = safeHref(href);
 * @mutate src/content/giftGuideSmallBiz.json | "logo":"/gift-guides/sponsors/monarch-books.webp", | "logo":"/gift-guides/small-biz/monarch-books.png",
 */
import { existsSync, readFileSync } from "node:fs";
import { render } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import sharp from "sharp";
import { afterEach, describe, expect, it, vi } from "vitest";
import { guideBySlug, loadGuidePicks, type CatalogPick } from "@/content/giftGuideCatalog";
import { SPONSOR_GIFT_TYPES, SPONSOR_GIFT_TYPE_LABELS } from "@/content/giftGuideSponsorGiftTypes";
import GiftGuides from "@/pages/info/GiftGuides";
import { PickRow } from "@/pages/info/giftGuides/GiftGuideView";

type Row = { name: string; href: string; image?: string | null; price?: number | null };
const CHUNK = JSON.parse(readFileSync("src/content/giftGuidePicks/25-days-sponsors.json", "utf8")) as { picks: Row[] };
const SMALL_BIZ = JSON.parse(readFileSync("src/content/giftGuideSmallBiz.json", "utf8")) as { slug: string; logo?: string }[];
const noPrice = CHUNK.picks.filter((p) => p.price == null).map((p) => p.name);
const OUR_PAGE = "https://www.louisianahelpr.com/25days";

const renderSponsors = () =>
  render(
    <MemoryRouter initialEntries={["/gift-guides/25-days-sponsors"]}>
      <Routes><Route path="/gift-guides/:slug" element={<GiftGuides />} /></Routes>
    </MemoryRouter>,
  ).container;

afterEach(() => {
  vi.useRealTimers();
});

describe("25 Days sponsors guide: the gift type in the price slot (owner 11-22)", () => {
  it("names exactly the rows with no price, each with one label from the vocabulary", () => {
    // 69 of 104 rows had no price, measured 2026-11-22 (consistency audit #9).
    expect(noPrice.length).toBeGreaterThan(60);
    expect(Object.keys(SPONSOR_GIFT_TYPES).sort()).toEqual([...noPrice].sort());
    for (const [name, label] of Object.entries(SPONSOR_GIFT_TYPES)) expect(SPONSOR_GIFT_TYPE_LABELS, name).toContain(label);
    // No label is a dollar amount (no value is ever made up).
    expect(Object.values(SPONSOR_GIFT_TYPES).join(" ")).not.toMatch(/\$|\d/);
  });

  it("draws the label where the price sits, in the price's style; priced rows keep their price; no grey gift line", async () => {
    vi.useFakeTimers({ toFake: ["Date"] }); // a price over 30 days old is hidden (PRICE_MAX_AGE_DAYS), so the day is pinned
    vi.setSystemTime(new Date("2026-12-01T18:00:00Z"));
    await loadGuidePicks("25-days-sponsors");
    expect(guideBySlug("25-days-sponsors")!.picks.length).toBe(CHUNK.picks.length);
    const c = renderSponsors();
    const types = [...c.querySelectorAll<HTMLElement>("[data-gift-type]")];
    expect(types.length).toBe(noPrice.length);
    for (const t of types) {
      expect(t.classList.contains("gg-price"), t.textContent ?? "").toBe(true);
      expect(t.parentElement?.classList.contains("gg-nm-meta")).toBe(true);
    }
    expect(c.querySelectorAll("[data-gift-price]").length).toBe(CHUNK.picks.length - noPrice.length);
    expect(c.querySelector("[data-gift-sponsor-gift]")).toBeNull();
    // "The Fois" showed nothing at all before (audit #9); it gets its label too.
    const fois = [...c.querySelectorAll<HTMLAnchorElement>("a[data-gift-title-link]")].find((a) => a.querySelector(".gg-nm-name")?.textContent === "The Fois")!;
    expect(fois.querySelector("[data-gift-type]")?.textContent).toBe("One of their products"); // V-544 (fix queue 1203 Q3-11): the type "Product" reads as words
  });

  it("shows no label on any other guide", () => {
    const pick = { name: "Everyday Dose", href: "https://www.example.com/x", store: "sponsor", badges: [], giftType: "Gift card" } as unknown as CatalogPick;
    const c = render(<MemoryRouter><ol><PickRow pick={pick} guide="her" /></ol></MemoryRouter>).container;
    expect(c.querySelector("[data-gift-type]")).toBeNull();
  });
});

describe("25 Days sponsors guide: no row links our own /25days (walk 12-1 #170, owner 11-24)", () => {
  it("a sponsor with no page of its own is a plain row: no link, no new tab, no rel=sponsored; Wanderlust by Abby opens her Facebook page", async () => {
    await loadGuidePicks("25-days-sponsors");
    const ours = CHUNK.picks.filter((p) => p.href === OUR_PAGE);
    // Bake & Brush, Breads and Sweets by Babs, Bayou Grace Outfitters, Summar T. Photography, Victoria Nicole, HOTWORX
    // Kenner (6, measured 2026-12-01).
    expect(ours.length).toBeGreaterThan(3);
    expect(CHUNK.picks.find((p) => p.name === "Wanderlust by Abby")?.href).toBe("https://www.facebook.com/wanderlustbyabby");
    const c = renderSponsors();
    // The guide itself links no row to /25days. The site bar's own "25 Days" link (V-052, fix queue 12-3 Q3-04, Dec 1 to
    // 25 from lg up, guarded by fixQueue1203/q3-04-hidden-giveaway) sits in the <nav>, outside the guide.
    expect([...c.querySelectorAll('a[href*="/25days"]')].filter((a) => !a.closest("nav")).length).toBe(0);
    for (const p of ours) {
      const row = [...c.querySelectorAll<HTMLElement>("[data-gift-title-link]")].find((x) => x.querySelector(".gg-nm-name")?.textContent === p.name)!;
      expect(row, p.name).toBeTruthy();
      expect(row.tagName, p.name).toBe("DIV");
      expect(row.closest("a"), p.name).toBeNull();
      expect(row.textContent, p.name).not.toMatch(/new tab|25 Days giveaway page|On /);
    }
    // Every other row is still its store link.
    const links = c.querySelectorAll<HTMLAnchorElement>("a[data-gift-title-link]");
    expect(links.length).toBe(CHUNK.picks.length - ours.length);
  });

  it("the server HTML lists those sponsors by name with no /25days link", async () => {
    const { giftGuideBody } = await import("@/lib/seoBodies.mjs");
    const picks = CHUNK.picks.map((p): [string, string, string] => [p.name, "a 25 Days sponsor", p.href]);
    const html = giftGuideBody("25-days-sponsors", { name: "25 Days Sponsors", indexed: false, picks, count: picks.length }, "2026-12-01") as string;
    const list = html.slice(html.indexOf("<ol>"), html.indexOf("</ol>"));
    expect(list).not.toMatch(/href="https:\/\/www\.louisianahelpr\.com\/25days/);
    expect(list).toContain("<li>Bake &amp; Brush <span>");
    expect(list).toContain('href="https://www.facebook.com/wanderlustbyabby"');
  });
});

describe("Sponsor images: one image per business, cutouts only (audit #7, #8)", () => {
  it("the Small Business Saturday cards use the sponsors guide's own logo file", () => {
    const sponsorImage = (name: string) => new URL(CHUNK.picks.find((p) => p.name === name)!.image!).pathname;
    const same: [string, string][] = [
      ["monarch-books", "Monarch Books"],
      ["hair-fashion-and-spa", "Hair Fashion and Spa"],
      ["tiffany-morton-cosmetic-tattooing", "Tiffany Morton Cosmetic Tattooing"],
      ["phyllis-guy-dance-center", "Phyllis Guy Dance Center"],
      ["mystic-forests-nursery", "Mystic Forests Nursery"],
    ];
    for (const [slug, name] of same) {
      const logo = SMALL_BIZ.find((b) => b.slug === slug)?.logo;
      expect(logo, slug).toBe(sponsorImage(name));
      expect(existsSync(`public${logo}`), slug).toBe(true);
    }
  });

  it("the cleaned logos have clear corners (no box or well behind them)", async () => {
    for (const slug of ["birdwells", "perfectly-planned-events", "bayou-grace-outfitters", "tiffany-morton-cosmetic-tattooing"]) {
      const { data, info } = await sharp(`public/gift-guides/sponsors/${slug}.webp`).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
      const alphaAt = (x: number, y: number) => data[(y * info.width + x) * 4 + 3];
      const corners = [alphaAt(0, 0), alphaAt(info.width - 1, 0), alphaAt(0, info.height - 1), alphaAt(info.width - 1, info.height - 1)];
      expect(Math.max(...corners), slug).toBeLessThan(16);
      expect(Math.max(info.width, info.height), slug).toBeLessThanOrEqual(160);
    }
  });
});
