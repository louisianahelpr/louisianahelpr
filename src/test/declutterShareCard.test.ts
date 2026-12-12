/**
 * Q2426 Share a Declutter item to Facebook (owner 2026-10-27).
 *
 * Before: /declutter/item/:id had no link card, so a seller posting an item in a local Facebook group showed
 * the generic Helpr homepage card (no photo, title, price or town). Now vercel.json sends the item path to
 * api/share.ts, which builds the card from declutter_public_item_card (20261027194426, anon, only the card's
 * four fields) and shows the cover through shop-photo kind=declutter (by photo id, never the storage path,
 * which names the seller). The seller's own live listing carries "Share this item" and "Post to Facebook".
 *
 * Behaviour of the SQL: src/test/pglite/declutterShareCard.pglite.mjs (30 PASS, migration applied 3x; RED
 * with it absent, with the seller_hidden check planted out, and with the switch check planted out).
 *
 * @mutate vercel.json |       "destination": "/api/share?_og=declutter&_id=:id" |       "destination": "/api/share?_og=page&_id=browse"
 * @mutate api/share.ts |   if (route.kind === "declutter") {\n    const seg = safeIdSegment(route.id); |   if (false) {\n    const seg = safeIdSegment(route.id);
 * @mutate api/share.ts |     ogTitle: itemOgTitle(title, price), |     ogTitle: title,
 *
 * The owner's UI audit 11-09, F076: its line said "pay in the app" on a website where a visitor can buy; it says "From
 * a neighbor in <town> on Louisiana Helpr. Pick it up nearby." (Q5-05, DEC-070 / FTU-1081: now "Pay securely on
 * Louisiana Helpr, then pick it up.", or "get it delivered" on a delivery-only item; src/test/fixQueue1203/q5-05.test.ts)
 * Owner 11-20 (site polish E): product:price:amount / currency; the title in the item page's smart title case ("Vintage Duck Touch
 * Lamp", titleCase.mjs); and its ONE og:image is api/og-item.ts's safe-crop card (src/test/declutterOgItemCard.test.ts).
 * Owner 11-30 3:15 PM (audit 11-30 #42, supersedes 11-20's seller's price): the card's price is the buyer's ONE price,
 * fee included ("$26.95" for $25), equal to money.ts buyNowTotalCents for every price (parity test below).
 * @mutate src/lib/declutter/shareCardPrice.mjs |   return priceCents + Math.round(priceCents * SHARE_FEE_RATE) + SHARE_FEE_FIXED_CENTS; |   return priceCents;
 * @mutate src/lib/declutter/shareCardPrice.mjs | const SHARE_FEE_FIXED_CENTS = 70; | const SHARE_FEE_FIXED_CENTS = 75;
 * @mutate src/lib/declutter/shareCardPrice.mjs |   return priceCents + Math.round(priceCents * SHARE_FEE_RATE) + SHARE_FEE_FIXED_CENTS; |   return priceCents + Math.floor(priceCents * SHARE_FEE_RATE) + SHARE_FEE_FIXED_CENTS;
 * @mutate api/share.ts |   const price = shareCardPriceLabel(item.price_cents); |   const price = `$${item.price_cents / 100}.00`;
 * @mutate src/lib/declutter/shareCardPrice.mjs |   if (!Number.isFinite(priceCents) \|\| priceCents <= 0) return 0; |   if (!Number.isFinite(priceCents)) return 0;
 * @mutate api/share.ts |   const title = clean(titleCase(item.title), 80); |   const title = clean(item.title, 80);
 * @mutate api/share.ts |     productPrice: amount ? { amount, currency: "USD" } : undefined, |     productPrice: undefined,
 * @mutate src/lib/declutter/titleCase.mjs |       if (i !== first && i !== last && SMALL.has(m[2])) return t; |
 * @mutate supabase/functions/shop-photo/index.ts |       kind === "declutter"\n        ? await admin.rpc("declutter_public_photo_path", { p_photo_id: id }) |       false\n        ? await admin.rpc("declutter_public_photo_path", { p_photo_id: id })
 * @mutate supabase/migrations/20261027194426_declutter_share_card.sql |           AND NOT i.seller_hidden\n |
 * (The row on the seller's own listing: its @mutate lives in src/components/declutter/declutterShareRow.test.tsx,
 *  which renders that panel.)
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { newestFunction } from "./helpers/parityReaders";
import { ensureOgShellSnapshot } from "./helpers/ogShellSnapshot";
import { shareCardPriceAmount, shareCardPriceLabel, shareCardTotalCents } from "@/lib/declutter/shareCardPrice.mjs";
import { buyNowTotalCents } from "@/lib/declutter/money";
import { buyerPriceLabel } from "@/components/declutter/BuyerPrice";
import { titleCase } from "@/lib/declutter/titleCase.mjs";
import { OG_ITEM_STYLE } from "@/lib/ogItemCard.mjs";

const read = (p: string) => readFileSync(resolve(p), "utf8");
const code = (name: string) => blankSqlComments(newestFunction(name).body).replace(/\s+/g, " ");
const ITEM = "3f2a1b0c-1111-4222-8333-444455556666";
const PHOTO = "9a8b7c6d-1111-4222-8333-444455556666";

describe("Q2426: the Declutter item link card (SQL)", () => {
  it("the three functions are defined in 20261027194426 and read one visibility rule", () => {
    const names = ["declutter_item_link_visible", "declutter_public_item_card", "declutter_public_photo_path"];
    // F061 (20261109194234) restates the photo path (+ a sold item's cover); the other two stay in 20261027194426.
    expect(newestFunction("declutter_item_link_visible").file).toContain("20261027194426");
    // Q5-05 (20261211190300) restates the card to add `pickup`.
    expect(newestFunction("declutter_public_item_card").file).toContain("20261211190300");
    expect(newestFunction("declutter_public_photo_path").file).toContain("20261109194234");
    expect(names.length).toBeGreaterThan(2);
    const rule = code("declutter_item_link_visible");
    expect(rule).toContain("f.key = 'declutter' AND f.audience IN ('testers', 'everyone')");
    expect(rule).toContain("i.status IN ('live', 'reserved') AND NOT i.seller_hidden AND (NOT i.is_seed OR NOT public.seed_hidden_in_discovery())");
    expect(code("declutter_public_item_card")).toContain("IF p_item_id IS NULL OR NOT public.declutter_item_link_visible(p_item_id) THEN RETURN NULL;");
    expect(code("declutter_public_photo_path")).toContain("public.declutter_item_link_visible(ph.item_id)");
  });

  it("the card returns only title, price, town and the cover photo id: never the seller, description, floor or a path", () => {
    const card = code("declutter_public_item_card");
    const keys = [...card.matchAll(/'([a-z_]+)', /g)].map((m) => m[1]).sort();
    // Q5-05 (DEC-070): `pickup` is a yes/no for the preview's words, never the pickup address.
    expect(keys).toEqual(["area_label", "photo_id", "pickup", "price_cents", "title"]);
    expect(card).not.toMatch(/seller_id'|description|floor|pickup_|storage_path/);
  });

  it("anon may run the card; the photo path and the rule are service_role only", () => {
    // The card's and the rule's grants live where they are newest (20261027194426); the photo path's newest is below.
    const fileOf = (fn: string) => {
      const f = newestFunction(fn).file;
      return blankSqlComments(read(f.includes("/") ? f : `supabase/migrations/${f}`));
    };
    expect(fileOf("declutter_public_item_card")).toContain("GRANT EXECUTE ON FUNCTION public.declutter_public_item_card(uuid) TO anon, authenticated, service_role;");
    const sql = fileOf("declutter_item_link_visible");
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.declutter_item_link_visible(uuid) FROM PUBLIC, anon, authenticated;");
    // The newest restatement of the photo path (F061) keeps it service_role only.
    const newest = fileOf("declutter_public_photo_path");
    expect(newest).toContain("REVOKE ALL ON FUNCTION public.declutter_public_photo_path(uuid) FROM PUBLIC, anon, authenticated;");
    expect(newest).not.toMatch(/GRANT EXECUTE ON FUNCTION public\.declutter_public_photo_path\(uuid\) TO [^;]*\b(anon|authenticated)\b/);
  });

  it("shop-photo serves kind=declutter through declutter_public_photo_path, after the rate limit", () => {
    const edge = blankComments(read("supabase/functions/shop-photo/index.ts"));
    expect(edge).toContain('askedKind === "declutter" ? "declutter"');
    const flat = edge.replace(/\s+/g, " ");
    expect(flat).toContain('kind === "declutter" ? await admin.rpc("declutter_public_photo_path", { p_photo_id: id }) : await admin.rpc("shops_public_photo_path"');
    const at = edge.indexOf('admin.rpc("declutter_public_photo_path", { p_photo_id: id })');
    expect(at).toBeGreaterThan(0);
    expect(edge.indexOf("await checkRateLimit(req,")).toBeLessThan(at);
  });
});

describe("Q2426: the link preview (api/share.ts + vercel.json)", () => {
  let handler: { fetch: (req: Request) => Promise<Response> };
  let answer: unknown = null;
  beforeAll(async () => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "anon-key");
    vi.stubGlobal("fetch", async (url: string) => {
      if (String(url).endsWith("/rest/v1/rpc/declutter_public_item_card")) {
        return new Response(JSON.stringify(answer), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      throw new Error("unexpected fetch");
    });
    ensureOgShellSnapshot(resolve("."));
    const sharePath = ["..", "..", "api", "share"].join("/");
    handler = (await import(/* @vite-ignore */ sharePath)).default;
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  const page = async (id: string) => handler.fetch(new Request(`https://www.louisianahelpr.com/api/share?_og=declutter&_id=${id}`));

  it("a live item previews with its photo, title, price and town, indexed (FTUD-33), linking back to the item", async () => {
    answer = { title: "Oak rocking chair", price_cents: 2500, area_label: "Mid-City, Baton Rouge", photo_id: PHOTO };
    const res = await page(ITEM);
    expect(res.headers.get("Vercel-CDN-Cache-Control")).toBe("public, s-maxage=60, stale-while-revalidate=60");
    const html = await res.text();
    // Owner 11-30 (#42): the buyer's fee-included price ($25 + $1.25 + 70c), and the title in smart title case.
    expect(html).toContain('<meta property="og:title" content="$26.95 · Oak Rocking Chair"');
    expect(html).toContain('<meta property="product:price:amount" content="26.95" />');
    expect(html).toContain('<meta property="product:price:currency" content="USD" />');
    expect(html).toContain('<meta property="og:description" content="From a neighbor in Mid-City, Baton Rouge. Pick up, or get it delivered from $5. Pay safely on Louisiana Helpr."');
    expect(html).not.toMatch(/pay in the app/i);
    // FTUD-33 (12-11): a live item is indexed, in the page and with no X-Robots-Tag header.
    expect(html).toContain('<meta name="robots" content="index, follow"');
    expect(res.headers.get("X-Robots-Tag")).toBeNull();
    expect(html).toContain(`<meta property="og:url" content="https://www.louisianahelpr.com/declutter/item/${ITEM}"`);
    expect(html).toContain(`<link rel="canonical" href="https://www.louisianahelpr.com/declutter/item/${ITEM}"`);
    // Owner 11-20 (site polish E): the safe-crop card drawn by api/og-item.ts, a 1200x630 PNG.
    expect(html).toContain(`<meta property="og:image" content="https://www.louisianahelpr.com/api/og-item?id=${ITEM}&amp;p=${PHOTO}&amp;v=${OG_ITEM_STYLE}"`);
    expect(html).toContain('<meta property="og:image:type" content="image/png"');
    expect(html).toContain('<meta property="og:image:width" content="1200"');
    expect(html).toContain('<meta property="og:image:height" content="630"');
    // A concrete storage path (bucket, then a path: it starts with the owner's user id). index.html's guest /declutter
    // script names only the bucket's URL prefix, which carries no one's path (Q2705, 11-08).
    expect(html).not.toMatch(/job-photos(?:\/|%2F)[\w-]|storage\/v1\/object\/(?:public|sign|authenticated)\/[\w-]+\/[\w-]|storage\/v1\/render\/image\/(?:public|sign|authenticated)\/[\w-]+\/[\w-]/i);
    // Values only: still exactly one og:image tag (owner 10-31: no second, square one).
    expect(html.match(/<meta property="og:image" /g)?.length).toBe(1);
    // The line names no fee: the price on the title is already the buyer's whole price.
    expect(html.match(/<meta property="og:description" content="([^"]*)"/)?.[1]).not.toMatch(/fee/i);
  });

  it("a free item says Free (no product price); cents print as dollars and cents", async () => {
    answer = { title: "Kids' bike", price_cents: 0, area_label: "Lafayette", photo_id: null };
    let html = await (await page(ITEM)).text();
    expect(html).toContain('<meta property="og:title" content="Free · Kids&#39; Bike"');
    expect(html).not.toContain("product:price:amount");
    expect(html).toContain('<meta property="og:description" content="Free from a neighbor in Lafayette on Louisiana Helpr. Ask for it, then pick it up."');
    answer = { title: "vintage duck touch Lamp", price_cents: 1250, area_label: null, photo_id: null };
    html = await (await page(ITEM)).text();
    expect(html).toContain('<meta property="og:title" content="$13.83 · Vintage Duck Touch Lamp"');
    expect(html).toContain('<meta property="product:price:amount" content="13.83" />');
    expect(html).toContain('<meta property="og:description" content="From a neighbor. Pick up, or get it delivered from $5. Pay safely on Louisiana Helpr."');
  });

  it("the fee-included price (owner 11-30, #42) and the title case rules (owner 11-20)", () => {
    expect(shareCardPriceLabel(8500)).toBe("$89.95");
    expect(shareCardPriceLabel(2500)).toBe("$26.95");
    expect(shareCardPriceLabel(8550)).toBe("$90.48");
    expect(shareCardPriceLabel(5)).toBe("$0.75");
    expect(shareCardPriceLabel(0)).toBe("Free");
    expect(shareCardPriceAmount(8500)).toBe("89.95");
    expect(shareCardPriceAmount(0)).toBeNull();
    expect(titleCase("vintage duck touch Lamp")).toBe("Vintage Duck Touch Lamp");
    expect(titleCase("box of old iPhone cases")).toBe("Box of Old iPhone Cases");
    expect(titleCase("mid-century chair w/ LSU cushion")).toBe("Mid-Century Chair w/ LSU Cushion");
    expect(titleCase("3-piece set for the kitchen")).toBe("3-piece Set for the Kitchen");
    expect(titleCase("the lamp i want to sell for")).toBe("The Lamp I Want to Sell For");
  });

  it("#42 parity: the card's price equals the item page's buyer price (money.ts buyNowTotalCents) for every price", () => {
    let checked = 0;
    for (let c = 1; c <= 200000; c++) {
      if (shareCardTotalCents(c) !== buyNowTotalCents(c)) throw new Error(`price ${c}: card ${shareCardTotalCents(c)} vs checkout ${buyNowTotalCents(c)}`);
      if (shareCardPriceLabel(c) !== buyerPriceLabel(c)) throw new Error(`price ${c}: card ${shareCardPriceLabel(c)} vs item page ${buyerPriceLabel(c)}`);
      checked++;
    }
    expect(checked).toBeGreaterThan(199999);
    expect(shareCardTotalCents(0)).toBe(0);
    expect(buyerPriceLabel(0)).toBe(shareCardPriceLabel(0));
  });

  it("an item the card may not show, or a non-id path, is a noindex 'isn't available' card", async () => {
    answer = null;
    const gone = await page(ITEM);
    let html = await gone.text();
    expect(html).toContain("This item isn&#39;t available");
    expect(html).toContain('<meta name="robots" content="noindex, follow"');
    // FTUD-33: a sold or removed item says noindex in the header too (vercel.json no longer sends it for an item id).
    expect(gone.headers.get("X-Robots-Tag")).toBe("noindex");
    html = await (await page("not-an-id")).text();
    expect(html).toContain("This item isn&#39;t available");
  });

  it("vercel.json rewrites item ids to the card before the SPA catch-all; only a non-id item path gets X-Robots-Tag: noindex", () => {
    const v = JSON.parse(read("vercel.json")) as {
      rewrites: { source: string; destination: string }[];
      headers: { source: string; headers: { key: string; value: string }[] }[];
    };
    const rw = v.rewrites.find((r) => r.destination === "/api/share?_og=declutter&_id=:id");
    expect(rw?.source.startsWith("/declutter/item/:id(")).toBe(true);
    expect(v.rewrites.indexOf(rw!)).toBeLessThan(v.rewrites.findIndex((r) => r.destination === "/index.html"));
    // FTUD-33: an item id is indexed when live (api/share.ts says noindex itself for a gone one), so the blanket rule is gone.
    expect(v.headers.find((x) => x.source === "/declutter/item/(.*)")).toBeUndefined();
    const nonId = v.headers.find((x) => x.source.startsWith("/declutter/item/:path((?!"));
    expect(nonId?.headers).toContainEqual({ key: "X-Robots-Tag", value: "noindex" });
  });

  it("robots.txt keeps the item path fetchable (a Disallow would kill the preview)", () => {
    const disallowed = read("public/robots.txt")
      .split("\n")
      .map((l) => l.replace(/#.*/, "").trim())
      .map((l) => /^disallow:\s*(\S+)$/i.exec(l)?.[1])
      .filter((p): p is string => !!p);
    expect(disallowed.length).toBeGreaterThan(5);
    expect(disallowed.filter((p) => `/declutter/item/${ITEM}`.startsWith(p))).toEqual([]);
  });
});
