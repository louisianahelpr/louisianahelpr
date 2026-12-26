/**
 * What a reader with no JavaScript gets (measured 2026-12-25, audit 12-25: SEO-01, SEO-05 to SEO-09, SEO-12, SEO-13). Five pages of the sitemap
 * and all 269 Declutter items were served with 8 words, 37 guide pages with the plain logo card, two old holiday links
 * and /search as the home page, and nothing linked to the 40 town pages.
 *
 * @mutate api/share.ts | const own = seo?.kind === "page" ? seo : meta.item ? { body: itemBody(meta.item), jsonLd: itemLd(meta.item) } : null; | const own = seo?.kind === "page" ? seo : null;
 * @mutate api/share.ts | const UNREAD_CARD_CDN_CACHE = "public, s-maxage=10"; | const UNREAD_CARD_CDN_CACHE = "public, s-maxage=300, stale-while-revalidate=86400";
 * @mutate api/share.ts | if (search) return wideCard(searchPageParent(search) ?? "", name) ?? giftGuideCover("gift-guides", name); | 
 * @mutate api/share.ts | if (route?.kind === "helprs") return | if (false) return
 * @mutate src/components/Footer.tsx | "/hire/handyman/lafayette" | "/hire/handyman/nowhere"
 * @mutate src/lib/seoBodies.mjs | </h1><p><strong>${escapeHtml(price)}</strong> | </h1><img src="/og.png" alt=""><p><strong>${escapeHtml(price)}</strong>
 * @mutate src/lib/seoBodies.mjs | price: amount ?? "0.00", priceCurrency: "USD", url | price: amount ?? "0.00", priceCurrency: "USD", itemCondition: "https://schema.org/UsedCondition", url
 * @mutate vercel.json |       "source": "/holiday", |       "source": "/holidayx",
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { ensureOgShellSnapshot } from "./helpers/ogShellSnapshot";
import { buildSeoData } from "@/prerender/seoData";
import { renderStaticPages } from "@/prerender/staticPages";
import { HELPRS_WORDS } from "@/lib/seoBodies.mjs";
import { TOWN_PAGE_TOWNS, allTownPagePaths } from "@/lib/townPages.mjs";
import { SEARCH_PAGES } from "@/content/guideSearchPages.mjs";
import { enPublic } from "@/lib/i18n/enPublic";
import { enDeclVd2 } from "@/lib/i18n/enDeclVd2";

const ROOT = resolve(__dirname, "../..");
const ORIGIN = "https://www.louisianahelpr.com";
const ITEM = "1d4d5816-2a2d-419c-b40b-132be465fb98";
const PHOTO = "2d4d5816-2a2d-419c-b40b-132be465fb98";
const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200, headers: { "Content-Type": "application/json" } });

/** The Declutter card read's answer for this test: a card, null (sold) or "down". */
let card: unknown = null;
let handler: { fetch: (req: Request) => Promise<Response> };
beforeAll(async () => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://db.invalid");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "anon");
  vi.stubGlobal("fetch", async (u: string | URL) => {
    if (String(u).includes("declutter_public_item_card")) {
      if (card === "down") throw new Error("timed out");
      return json(card);
    }
    return json([]);
  });
  ensureOgShellSnapshot(ROOT);
  const data = await buildSeoData();
  vi.doMock(resolve(ROOT, "scripts/generated/seo-data.js"), () => ({ SEO_DATA: data }));
  vi.doMock(resolve(ROOT, "scripts/generated/static-pages.js"), () => ({ STATIC_PAGE_BODIES: renderStaticPages() }));
  handler = (await import(/* @vite-ignore */ ["..", "..", "api", "share"].join("/"))).default;
}, 120_000);
afterAll(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const vercel = JSON.parse(readFileSync(resolve(ROOT, "vercel.json"), "utf8")) as { rewrites: { source: string; destination: string }[]; redirects: { source: string; destination: string }[] };
const get = (query: string) => handler.fetch(new Request(`${ORIGIN}/api/share?${query}`));
/** #root's own words: scripts, styles and tags out. */
const wordsOf = (html: string) => {
  const root = html.slice(html.indexOf('<div id="root"'));
  return root.replace(/<(script|style)[\s\S]*?<\/\1>/g, " ").replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean);
};
/** Photos our own body starts downloading behind the boot loader (one inside <noscript> does not). */
const eagerPhotos = (html: string) => (/<main id="seo-page"[\s\S]*?<\/main>/.exec(html)?.[0] ?? "").replace(/<noscript>[\s\S]*?<\/noscript>/g, "").match(/<img\b[^>]*>/g) ?? [];
const ld = (html: string) => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]) as Record<string, unknown>);

describe("SEO-01: a live Declutter item is on its own page before JavaScript", () => {
  it("heading, price, town, link back and one Offer at the buyer's price", async () => {
    card = { title: "oak <rocking> chair", price_cents: 2500, area_label: "New Iberia", pickup: true, photo_id: PHOTO };
    const html = await (await get(`_og=declutter&_id=${ITEM}`)).text();
    expect(html).toContain("<h1>Oak &lt;rocking&gt; Chair</h1>");
    expect(html).toContain("<strong>$26.95</strong>");
    expect(html).toContain('<a href="/declutter">');
    expect(html).toContain("<title>Oak &lt;rocking&gt; Chair in New Iberia — Helpr</title>");
    expect(html).toMatch(/<meta name="description" content="Oak [^"]*, \$26\.95\. From a neighbor in New Iberia\./);
    const product = ld(html).find((b) => b["@type"] === "Product")!;
    expect(product.offers).toMatchObject({ price: "26.95", priceCurrency: "USD", url: `${ORIGIN}/declutter/item/${ITEM}` });
    expect(JSON.stringify(product)).not.toMatch(/seller|rating|review/i);
    // The card says neither whether the item is new nor whether someone has it on hold, so the page claims neither.
    expect(JSON.stringify(product)).not.toMatch(/itemCondition|availability/);
    // The photo is in the Product and the link card, never an <img>: a phone would download it (up to 1.2 MB) for nothing.
    expect(product.image).toEqual([expect.stringContaining(PHOTO)]);
    expect(html).toContain('id="seo-page"');
    expect(eagerPhotos(html)).toEqual([]);
  });

  it("two items never share a description, and a free one is offered at 0.00", async () => {
    const desc = async (c: unknown) => {
      card = c;
      return /<meta name="description" content="([^"]*)"/.exec(await (await get(`_og=declutter&_id=${ITEM}`)).text())?.[1];
    };
    const base = { price_cents: 2500, area_label: "New Iberia", pickup: true, photo_id: null };
    expect(await desc({ ...base, title: "Lamp" })).not.toBe(await desc({ ...base, title: "Couch" }));
    card = { ...base, title: "Lamp", price_cents: 0 };
    const free = await (await get(`_og=declutter&_id=${ITEM}`)).text();
    expect(ld(free).find((b) => b["@type"] === "Product")?.offers).toMatchObject({ price: "0.00" });
  });

  it("a sold or unknown item has no body or Product, and stays out of search", async () => {
    card = null;
    const res = await get(`_og=declutter&_id=${ITEM}`);
    const html = await res.text();
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex");
    expect(ld(html).some((b) => b["@type"] === "Product")).toBe(false);
    expect(html).not.toContain('id="seo-page"');
  });
});

describe("SEO-12: an answer nobody could read is not kept", () => {
  it("a slow database hides a live item for seconds, never minutes", async () => {
    card = "down";
    const res = await get(`_og=declutter&_id=${ITEM}`);
    expect(res.headers.get("X-Robots-Tag")).toBe("noindex");
    const cache = res.headers.get("Vercel-CDN-Cache-Control") ?? "";
    expect(Number(/s-maxage=(\d+)/.exec(cache)?.[1])).toBeLessThanOrEqual(15);
    expect(cache).not.toContain("stale-while-revalidate");
    // Control: a page with fixed words keeps the default.
    expect((await get("_og=page&_id=fees")).headers.get("Vercel-CDN-Cache-Control")).toContain("s-maxage=300");
  });
});

describe("SEO-06, SEO-07: no page in the sitemap is served empty", () => {
  it("every address in public/sitemap.xml has an <h1> and real words", async () => {
    const urls = [...readFileSync(resolve(ROOT, "public/sitemap.xml"), "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1].replace(/&amp;/g, "&")));
    expect(urls.length).toBeGreaterThan(100);
    const empty: string[] = [];
    const photos: string[] = [];
    for (const u of urls) {
      // The home page is the static index.html; /browse draws its cards and its footer from the build (browseShellFooter.test.tsx).
      if (u.pathname === "/" || u.pathname === "/browse") continue;
      const q = u.pathname === "/helprs" ? "_og=helprs" : `_og=page&_id=${u.pathname.slice(1)}${u.search ? `&${u.search.slice(1)}` : ""}`;
      const html = await (await get(q)).text();
      const n = wordsOf(html).length;
      if (n < 30 || !/<h1[ >]/.test(html.slice(html.indexOf('<div id="root"')))) empty.push(`${u.pathname}${u.search}: ${n} words`);
      if (eagerPhotos(html).length) photos.push(u.pathname);
    }
    expect(empty).toEqual([]);
    expect(photos).toEqual([]);
  }, 60_000);

  it("the served words are the page's own", async () => {
    expect(HELPRS_WORDS).toEqual({ h1: enPublic["pub.helprs.title"], intro: enPublic["pub.helprs.intro"], trust: enPublic["pub.helprs.cost"] });
    const how = await (await get("_og=page&_id=declutter/how-it-works")).text();
    for (const k of ["vd2.hiw.step1", "vd2.hiw.step2", "vd2.hiw.step3", "vd2.hiw.sellerFee", "vd2.hiw.protect1", "vd2.hiw.protect2"] as const) expect(how, k).toContain(enDeclVd2[k]);
    expect(how).toContain("/og-declutter.png");
  });
});

describe("SEO-05: the town pages are linked", () => {
  it("/helprs links every one, and the footer one real page per town", async () => {
    const html = await (await get("_og=helprs")).text();
    const all = allTownPagePaths();
    expect(all.length).toBeGreaterThan(39);
    for (const p of all) expect(html, p).toContain(`href="${p}"`);
    const footer = [...readFileSync(resolve(ROOT, "src/components/Footer.tsx"), "utf8").matchAll(/"(\/hire\/[^"]+)"/g)].map((m) => m[1]);
    for (const p of footer) expect(all, p).toContain(p);
    expect(footer.map((p) => p.split("/")[3]).sort()).toEqual(TOWN_PAGE_TOWNS.map((t) => t.slug).sort());
  });
});

describe("SEO-08, SEO-13: old and guessed addresses", () => {
  it("the retired holiday lists are a 301 that keeps their filters, and /search is its own noindex page", async () => {
    for (const [path, to] of [["holidays/lights&region=acadiana", "/holidays?what=lights&region=acadiana"], ["holidays/events", "/holidays?what=events"]]) {
      const res = await get(`_og=page&_id=${path}`);
      expect([res.status, res.headers.get("Location")]).toEqual([301, `${ORIGIN}${to}`]);
    }
    expect(vercel.rewrites.find((r) => r.source === "/search")?.destination).toBe("/api/share?_og=noindex&_id=search");
    const search = await (await get("_og=noindex&_id=search")).text();
    expect(search).toContain('<meta name="robots" content="noindex, follow"');
    expect(search).toContain(`<link rel="canonical" href="${ORIGIN}/search">`);
  });

  it("the addresses people guessed land somewhere", () => {
    const to = Object.fromEntries(vercel.redirects.map((r) => [r.source, r.destination]));
    expect([to["/holiday"], to["/declutter/new"], to["/declutter/selling"], to["/declutter/my-sales"]]).toEqual(["/holidays", "/declutter/sell", "/declutter?tab=selling", "/declutter?tab=selling"]);
  });
});

describe("SEO-09: a gift search page shares a gift card", () => {
  it("none shares the plain logo", async () => {
    expect(SEARCH_PAGES.length).toBeGreaterThan(30);
    for (const p of SEARCH_PAGES) {
      const html = await (await get(`_og=page&_id=gift-guides/${p.slug}`)).text();
      const image = /<meta property="og:image" content="([^"]*)"/.exec(html)?.[1];
      expect(image, p.slug).toMatch(p.guides.length === 1 ? new RegExp(`/og-wide/${p.guides[0]}\\.jpg`) : /landing-plaid/);
    }
  });
});
