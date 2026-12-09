/**
 * Fix queue 1203, packet Q1-28 (gift guides, 25 Days, Secret Santa).
 *
 *   FTU-1498 (+FTU-1014): Secret Santa marked a person "Sent" the moment Send was tapped, even when the share sheet was
 *     closed or failed. Only "shared" or "copied" counts now.
 *   V-516: the phone banner split "Numberblocks" mid-word. A banner title breaks only between words, and its words shrink
 *     until the longest one fits the arch.
 *   V-009: good photos showed as the store's name ("Walmart", "Ulta Beauty") on desktop. Cause, measured on www 12-06:
 *     many cutouts are narrower than their srcset labels (Touchland 241x400 under "384w"), so the browser's naturalWidth
 *     read under the 50 px "too small" bar once the slot was 72 px (a page loaded wide, then narrowed, or a full-page
 *     screenshot: 22 of KPop's photos). A cutout now fails only when it did not load. A gift with truly no photo shows a
 *     small gift icon, never a store's or sponsor's name as big text (a two-word shop keeps its initials on a phone, V-546).
 *   V-010 (phone part): "shop similar" ran into the product name on a phone. The name's column was sized for the old
 *     4-letter "dupe". The words now sit on two short lines ("shop" over "similar") in the owner's spot beside the cart
 *     (11-23), and the column leaves room for "similar" only, so the name keeps its room on a 320px phone. The desktop
 *     on-photo spot is the owner's call and is not changed here.
 *   FTU-1086 (+FTU-1466): the /25days button opened the Day 1 post (closed Dec 1). A migration clears that one stale
 *     link, so the button opens the Facebook Page. Full proof: src/test/pglite/giveawayReminders.pglite.mjs.
 *
 * @mutate src/pages/info/giftGuides/fun/SecretSanta.tsx |     if (r === "shared" \|\| r === "copied") markSent(i); |     void r; markSent(i);
 * @mutate src/pages/info/giftGuides/giftGuidesStyles.ts | overflow:visible;overflow-wrap:normal;word-break:normal;hyphens:manual} | overflow:visible;overflow-wrap:break-word}
 * @mutate src/pages/info/giftGuides/GiftGuideCover.tsx | ? 0.75 : 0.62), 0); | ? 0.6 : 0.5), 0);
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx | img.srcset ? img.naturalWidth === 0 : tooSmall(img, box) | tooSmall(img, box)
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx | <Gift className="gg-letter-icon" /> | {storeLabel(pick)}
 * @mutate src/pages/info/giftGuides/giftGuidesStyles.ts | .gg-nophoto .gg-letter-full{display:none} | .gg-nophoto .gg-letter-full{display:block}
 * @mutate src/pages/info/giftGuides/giftGuidesStyles.ts | :has(>.gg-dupe) .gg-nm{grid-template-columns:minmax(0,1fr) 128px} | :has(>.gg-dupe) .gg-nm{grid-template-columns:minmax(0,1fr) 120px}
 * @mutate src/pages/info/giftGuides/giftGuidesStyles.ts | :has(>.gg-dupe) .gg-nm{grid-template-columns:minmax(0,1fr) 128px} | :has(>.gg-dupe) .gg-nm{grid-template-columns:minmax(0,1fr) 160px}
 * @mutate src/pages/info/giftGuides/giftGuidesStyles.ts | >.gg-dupe{top:25px;bottom:auto;max-width:52px;white-space:normal; | >.gg-dupe{top:25px;bottom:auto;max-width:52px;
 */
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { blankCssComments, blankSqlComments } from "../helpers/blankNonCode";

vi.mock("@/components/marketing/PublicHeaderPage", () => ({
  PublicHeaderPage: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
const share = vi.fn();
const copy = vi.fn();
vi.mock("@/lib/nativeShare", async (orig) => ({
  ...(await orig<typeof import("@/lib/nativeShare")>()),
  shareNative: (...a: unknown[]) => share(...a),
  copyToClipboard: (...a: unknown[]) => copy(...a),
}));
const create = vi.fn();
vi.mock("@/lib/giftGuideFunApi", async (orig) => ({
  ...(await orig<typeof import("@/lib/giftGuideFunApi")>()),
  createSecretSanta: (...a: unknown[]) => create(...a),
  cancelSecretSanta: vi.fn(async () => true),
}));

import SecretSanta from "@/pages/info/giftGuides/fun/SecretSanta";
import { readSantaLast } from "@/pages/info/giftGuides/fun/santaLastDraw";
import { GiftGuidesWords, longestWordEm } from "@/pages/info/giftGuides/GiftGuideCover";
import { PickThumb } from "@/pages/info/giftGuides/GiftGuideView";
import { GIFT_GUIDES_CSS } from "@/pages/info/giftGuides/giftGuidesStyles";
import { DUPE } from "@/content/giftGuideDupes";

const CODE = "abcdef0123";
const TOKENS = ["a", "b", "c"].map((c) => c.repeat(64));
const CSS = blankCssComments(GIFT_GUIDES_CSS);

const drawThree = async () => {
  const view = render(<MemoryRouter><SecretSanta /></MemoryRouter>);
  const { container } = view;
  ["Ann", "Ben", "Cal"].forEach((n, i) => fireEvent.change(container.querySelector(`[data-santa-name="${i}"]`)!, { target: { value: n } }));
  fireEvent.click(container.querySelector("[data-santa-draw]")!);
  await waitFor(() => expect(container.querySelector("[data-santa-done]")).not.toBeNull());
  return view;
};
const leaveWarns = () => {
  const e = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
};

beforeEach(() => {
  localStorage.clear();
  create.mockReset().mockResolvedValue({ code: CODE, tokens: TOKENS });
  share.mockReset();
  copy.mockReset().mockResolvedValue(true);
});
afterEach(() => cleanup());

describe("FTU-1498 FTU-1014: Secret Santa marks Sent only when the link really went out", () => {
  for (const outcome of ["cancelled", "failed", "surfaced"] as const) {
    it(`FTU-1498 FTU-1014: a share that ends "${outcome}" leaves the person unsent and the leave warning on`, async () => {
      share.mockResolvedValue(outcome);
      const { container } = await drawThree();
      fireEvent.click(container.querySelector('[data-santa-send="0"]')!);
      await waitFor(() => expect(share).toHaveBeenCalledTimes(1));
      // Let the awaited share settle before reading the row.
      await new Promise((r) => setTimeout(r, 0));
      expect(container.querySelector('[data-santa-sent="0"]')).toBeNull();
      expect(readSantaLast()?.sent ?? []).toEqual([]);
      expect(leaveWarns()).toBe(true);
    });
  }

  it("FTU-1498 FTU-1014: a share that ends shared or copied marks the person Sent", async () => {
    share.mockResolvedValueOnce("shared").mockResolvedValueOnce("copied");
    const { container } = await drawThree();
    fireEvent.click(container.querySelector('[data-santa-send="0"]')!);
    await waitFor(() => expect(container.querySelector('[data-santa-sent="0"]')?.textContent).toContain("Sent"));
    fireEvent.click(container.querySelector('[data-santa-send="1"]')!);
    await waitFor(() => expect(container.querySelector('[data-santa-sent="1"]')).not.toBeNull());
    expect(readSantaLast()?.sent.sort()).toEqual([0, 1]);
  });
});

describe("V-516: a banner title never splits a word", () => {
  it("V-516: no banner title rule breaks inside a word, and the last one says so", () => {
    const rules = [...CSS.matchAll(/([^{}]*\.gg-banner h1[^{}]*)\{([^}]*)\}/g)];
    expect(rules.length).toBeGreaterThan(8);
    for (const [, sel, body] of rules) expect(body, sel).not.toMatch(/overflow-wrap:(anywhere|break-word)|word-break:break-(all|word)/);
    expect(CSS).toContain(".gg-banner h1,.gg-banner-sub .gg-banner h1{display:block;-webkit-line-clamp:none;overflow:visible;overflow-wrap:normal;word-break:normal;hyphens:manual}");
  });

  it("V-516: the title's words shrink to fit the arch by the longest word (Numberblocks, KPop Demon Hunters)", () => {
    expect(CSS).toContain(".gg-arch{container-type:inline-size}");
    expect(CSS).toContain(".gg-banner-fit{display:inline-block;max-width:100%;font-size:min(1em,calc(72cqi / var(--gg-word,1)))}");
    // Bodoni Moda (public/fonts/bodoni-moda-normal-latin.woff2, read 2026-12-06): "Numberblocks" is 6.86em at 400; the
    // banner's 500 runs about 3% wider. The guess must not be narrower, or the word would still overflow.
    expect(longestWordEm("Numberblocks Gift Guide")).toBeGreaterThanOrEqual(6.86 * 1.03);
    expect(longestWordEm("KPop Demon Hunters Gift Guide")).toBeGreaterThanOrEqual(3.696 * 1.03);
    const c = render(<GiftGuidesWords lead="the" title="Numberblocks Gift Guide" titleId="t" tint="green" />).container;
    const fit = c.querySelector<HTMLElement>("h1#t .gg-banner-fit")!;
    expect(fit.textContent).toBe("Numberblocks Gift Guide");
    expect(Number(fit.style.getPropertyValue("--gg-word"))).toBeCloseTo(longestWordEm("Numberblocks Gift Guide"), 2);
    expect(c.querySelector("h1#t")!.textContent).toBe("the Numberblocks Gift Guide");
  });
});

const CUTOUT = "https://www.louisianahelpr.com/gift-guides/cutouts/touchland-power-mist-vanilla-blossom-986606.webp";
const loadAt = (img: HTMLImageElement, naturalWidth: number) => {
  Object.defineProperty(img, "complete", { configurable: true, get: () => true });
  Object.defineProperty(img, "naturalWidth", { configurable: true, get: () => naturalWidth });
  fireEvent.load(img);
};
type Pick = Parameters<typeof PickThumb>[0]["pick"];

describe("V-009: a good photo stays a photo, and a gift with no photo never shows a name as big text", () => {
  it("V-009: the failing cutouts are narrower than the 384w and 480w labels their srcset gives them (the cause)", () => {
    // public/gift-guides/cutouts, read with the file's own header (VP8X canvas width, little-endian 24-bit, +1).
    const width = (f: string) => {
      const b = readFileSync(resolve(process.cwd(), "public/gift-guides/cutouts", f));
      expect(b.toString("ascii", 12, 16), f).toBe("VP8X");
      return 1 + b.readUIntLE(24, 3);
    };
    expect(width("touchland-power-mist-vanilla-blossom-986606.webp")).toBe(241);
    expect(width("sb-mallard-can-cooler-b44a37.webp")).toBe(245);
    expect(width("tonies-grinch-tonie-8be4e8.webp")).toBe(228);
    expect(width("hello-kitty-toddler-patriotic-tee-12m-5t-walmart-2541ff.webp")).toBe(227);
  });

  it("V-009: a narrow cutout read at 45 px in a 72 px slot (241 x 72 / 384) keeps its sized photo", () => {
    const touchland: Pick = { name: "Touchland Power Mist", href: "https://www.ulta.com/p/1", store: "ulta-beauty", image: CUTOUT };
    const { container } = render(<PickThumb pick={touchland} />);
    const img = container.querySelector<HTMLImageElement>("img.gg-thumb")!;
    expect(img.getAttribute("srcset")).toContain("384w");
    loadAt(img, Math.floor((241 * 72) / 384));
    const still = container.querySelector<HTMLImageElement>("img.gg-thumb");
    expect(still?.getAttribute("srcset")).toBeTruthy();
    expect(container.querySelector("[data-gift-letter]")).toBeNull();
  });

  it("V-009: a cutout that did not load at all still falls back, and a store's blank pixel still counts as no photo", () => {
    const pick: Pick = { name: "x", href: "https://www.walmart.com/ip/1", store: "walmart", image: CUTOUT };
    const a = render(<PickThumb pick={pick} />).container;
    loadAt(a.querySelector<HTMLImageElement>("img.gg-thumb")!, 0);
    expect(a.querySelector("img.gg-thumb")?.getAttribute("srcset")).toBeNull(); // the original file is tried next
    cleanup();
    const b = render(<PickThumb pick={{ ...pick, image: "https://i5.walmartimages.com/seo/x.jpeg" }} />).container;
    loadAt(b.querySelector<HTMLImageElement>("img.gg-thumb")!, 1);
    expect(b.querySelector("[data-gift-nophoto]")).not.toBeNull();
  });

  it("V-009: every photo-less tile is a gift icon; a sponsor's name is never drawn, its initials only on a phone", () => {
    const walmart: Pick = { name: "Hello Kitty tee", href: "https://www.walmart.com/ip/1", store: "walmart" };
    const tile = render(<PickThumb pick={walmart} />).container.querySelector<HTMLElement>("[data-gift-letter]")!;
    expect(tile.hasAttribute("data-gift-nophoto")).toBe(true);
    expect(tile.querySelector("svg")).not.toBeNull();
    expect(tile.textContent).toBe("");
    expect(tile.getAttribute("aria-hidden")).toBe("true");
    expect(tile.classList.contains("gg-nophoto-solo")).toBe(true);
    cleanup();
    const one: Pick = { name: "Hot sauce", href: "https://example.com/c", store: "sponsor", brand: "TABASCO" };
    const solo = render(<PickThumb pick={one} />).container.querySelector<HTMLElement>("[data-gift-letter]")!;
    expect(solo.querySelector("svg")).not.toBeNull();
    expect(solo.classList.contains("gg-nophoto-solo")).toBe(true);
    cleanup();
    const two: Pick = { name: "Session", href: "https://example.com/p", store: "louisiana", brand: "Summar T. Photography" };
    const shop = render(<PickThumb pick={two} />).container.querySelector<HTMLElement>("[data-gift-letter]")!;
    expect(shop.querySelector("svg")).not.toBeNull();
    expect(shop.querySelector("[data-gift-letter-ini]")?.getAttribute("data-ini")).toBe("ST");
    expect(shop.classList.contains("gg-nophoto-solo")).toBe(false);
    // The name is never drawn at any width; on a phone a two-word shop's icon gives way to its initials.
    expect(CSS).toContain(".gg-nophoto .gg-letter-full{display:none}");
    expect(CSS).toContain("@media (max-width:767px){.gg-nophoto:not(.gg-nophoto-solo) svg{display:none}}");
    expect(CSS).not.toMatch(/\.gg-letter-full\{display:(block|inline|flex)/);
  });
});

describe("FTU-1086 FTU-1466: the /25days button no longer opens the closed Day 1 post", () => {
  it("FTU-1086 FTU-1466: a migration clears entry_url only while it holds the Day 1 post", () => {
    const dir = resolve(process.cwd(), "supabase/migrations");
    const DAY1 = "https://www.facebook.com/louisianahelpr/posts/pfbid02EW399QM48HBogiXnarYJLTQNSFW4dymDm4S5tswJQ53ksWMP6xjqWCfKV7WU8dn5l";
    const touching = readdirSync(dir)
      .filter((f) => f.endsWith(".sql"))
      .sort()
      .filter((f) => /UPDATE\s+public\.sponsor_settings\b[\s\S]*?\bentry_url\s*=/i.test(blankSqlComments(readFileSync(resolve(dir, f), "utf8"))));
    expect(touching.length).toBeGreaterThan(0);
    const sql = blankSqlComments(readFileSync(resolve(dir, touching[touching.length - 1]), "utf8")).replace(/\s+/g, " ");
    expect(sql).toContain(`UPDATE public.sponsor_settings SET entry_url = NULL, updated_at = now() WHERE entry_url = '${DAY1}';`);
  });
});

describe("V-010: on a phone, \"shop similar\" never runs into the product name", () => {
  // Measured 2026-12-09 with FreeType (PIL) on public/fonts/montserrat-normal-latin-core.woff2 at 12px: "shop similar" is
  // 70.8px, "similar" 38.9px, "shop" 28.9px. A new word needs a new measurement, so the word is pinned here.
  const WIDEST_LINE_PX = 39; // "similar", the longer of the two short lines
  const px = (re: RegExp) => {
    const all = [...CSS.matchAll(re)];
    expect(all.length, String(re)).toBeGreaterThan(0);
    return Number(all[all.length - 1][1]);
  };
  // The last (phone) rule for the words beside the cart: two short lines, right-aligned, in a box no wider than 52px.
  const phoneWords = () => {
    const all = [...CSS.matchAll(/\.gg \.gg-list>:where\(\[data-gift-pick\]\)>\.gg-dupe\{([^}]*)\}/g)];
    expect(all.length).toBeGreaterThan(0);
    return all[all.length - 1][1];
  };
  const layout = () => {
    const right = px(/\.gg-list>:where\(\[data-gift-pick\]\)>\.gg-dupe\{bottom:0;right:(\d+)px\}/g);
    const pad = px(/\.gg-dupe\{display:inline-flex;[^}]*padding:0 (\d+)px/g);
    const gap = px(/\.gg-list \.gg-nm\{display:grid;[^}]*column-gap:(\d+)px/g);
    const col = px(/:has\(>\.gg-dupe\) \.gg-nm\{grid-template-columns:minmax\(0,1fr\) (\d+)px\}/g);
    const thumb = px(/\.gg \.gg-list:not\(\.gg-top10\) \.gg-thumb\{width:(\d+)px/g);
    const itemGap = px(/\.gg \.gg-list:not\(\.gg-top10\) \.gg-item\{[^}]*gap:(\d+)px/g);
    return { right, pad, gap, col, thumb, itemGap };
  };

  it("V-010: the words wrap onto two short lines and \"similar\" fits in their box", () => {
    expect(DUPE.word).toBe("shop similar");
    const rule = phoneWords();
    expect(rule).toContain("white-space:normal");
    expect(rule).toContain("text-align:right");
    const max = Number(/max-width:(\d+)px/.exec(rule)?.[1]);
    const { pad } = layout();
    expect(CSS).toMatch(/\.gg-dupe\{display:inline-flex;[^}]*font-size:12px;/);
    // The box keeps its 44px tap width and holds "similar" between its 6px paddings.
    expect(max).toBeGreaterThanOrEqual(44);
    expect(max - 2 * pad).toBeGreaterThanOrEqual(WIDEST_LINE_PX);
  });

  it("V-010: the name stops before the words start, and still has at least 60px on a 320px phone", () => {
    const { right, pad, gap, col, thumb, itemGap } = layout();
    expect(right).toBe(88);
    const wordsStart = right + pad + WIDEST_LINE_PX;
    expect(col + gap, `name stops ${col + gap}px from the right; the words start ${wordsStart}px in`).toBeGreaterThanOrEqual(wordsStart);
    // No wider than it needs (a few px of air), so the name keeps as much room as it can.
    expect(col + gap).toBeLessThanOrEqual(wordsStart + 8);
    // 320px phone, 16px page gutters each side: what is left for the name beside the photo.
    const nameAt320 = 320 - 32 - (thumb + itemGap) - col - gap;
    expect(nameAt320, `the name gets ${nameAt320}px on a 320px phone`).toBeGreaterThanOrEqual(60);
  });
});
