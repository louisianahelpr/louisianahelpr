/**
 * Fix queue 1203, packet Q1-28 (gift guides, 25 Days, Secret Santa).
 *
 *   FTU-1498 (+FTU-1014): Secret Santa marked a person "Sent" the moment Send was tapped, even when the share sheet was
 *     closed or failed. Only "shared" or "copied" counts now.
 *   V-516: the phone banner split "Numberblocks" mid-word. A banner title breaks only between words, and its words shrink
 *     until the longest one fits the arch.
 *   V-009: a photo-less gift showed the store's name as big text ("Walmart"). It shows a small gift icon on the white tile;
 *     a Louisiana shop or sponsor keeps its name (V-546).
 *   V-010: on a phone "shop similar" ran into the gift's name. It sits on its own line at the row's foot.
 *   FTU-1086 (+FTU-1466): the /25days button opened the Day 1 post (closed Dec 1). A migration clears that one stale
 *     link, so the button opens the Facebook Page. Full proof: src/test/pglite/giveawayReminders.pglite.mjs.
 *
 * @mutate src/pages/info/giftGuides/fun/SecretSanta.tsx |     if (r === "shared" \|\| r === "copied") markSent(i); |     void r; markSent(i);
 * @mutate src/pages/info/giftGuides/giftGuidesStyles.ts | overflow:visible;overflow-wrap:normal;word-break:normal;hyphens:manual} | overflow:visible;overflow-wrap:break-word}
 * @mutate src/pages/info/giftGuides/GiftGuideCover.tsx | ? 0.75 : 0.62), 0); | ? 0.6 : 0.5), 0);
 * @mutate src/pages/info/giftGuides/GiftGuideView.tsx |       <Gift />\n | {storeLabel(pick)}\n
 * @mutate src/pages/info/giftGuides/giftGuidesStyles.ts | >.gg-dupe-solo{top:auto;bottom:0;right:0} | >.gg-dupe-solo{top:25px;bottom:auto}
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

describe("V-009: a gift with no photo never shows a store name as big text", () => {
  it("V-009: a big store's photo-less gift shows a small gift icon; a Louisiana shop keeps its name", () => {
    const walmart = { name: "Hello Kitty tee", href: "https://www.walmart.com/ip/1", store: "walmart" } as Parameters<typeof PickThumb>[0]["pick"];
    const tile = render(<PickThumb pick={walmart} />).container.querySelector<HTMLElement>("[data-gift-letter]")!;
    expect(tile.hasAttribute("data-gift-nophoto")).toBe(true);
    expect(tile.querySelector("svg")).not.toBeNull();
    expect(tile.textContent).toBe("");
    expect(tile.getAttribute("aria-hidden")).toBe("true");
    cleanup();
    const shop = { name: "Candle", href: "https://example.com/c", store: "louisiana", brand: "TABASCO" } as Parameters<typeof PickThumb>[0]["pick"];
    const local = render(<PickThumb pick={shop} />).container.querySelector<HTMLElement>("[data-gift-letter]")!;
    expect(local.textContent).toBe("TABASCO");
    expect(local.hasAttribute("data-gift-nophoto")).toBe(false);
    expect(CSS).toContain(".gg-nophoto{color:#9c8461}");
  });
});

describe("V-010: on a phone 'shop similar' has its own line", () => {
  it("V-010: the phone puts it at the row's foot, right side, with a strip kept for it; the name column stays 88px", () => {
    const phone = CSS.lastIndexOf("@media (max-width:767px){\n");
    expect(phone).toBeGreaterThan(0);
    const foot = CSS.indexOf(".gg .gg-list>:where([data-gift-pick])>.gg-dupe,.gg .gg-list>:where([data-gift-pick])>.gg-dupe-solo{top:auto;bottom:0;right:0}");
    const strip = CSS.indexOf(".gg .gg-list>li[data-gift-pick]:has(>.gg-dupe){padding-bottom:36px}");
    expect(foot).toBeGreaterThan(phone);
    expect(strip).toBeGreaterThan(phone);
    // Nothing later moves it back beside the cart on a phone.
    expect(CSS.slice(foot + 10)).not.toMatch(/\.gg-dupe(-solo)?\{top:25px/);
    expect(CSS).not.toContain(":has(>.gg-dupe) .gg-nm{grid-template-columns:minmax(0,1fr) 132px}");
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
