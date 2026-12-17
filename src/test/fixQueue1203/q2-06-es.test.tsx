/**
 * Fix queue 12-03, packet Q2-06, SHO-049: Open a shop / Edit my shop (/shops/mine) in Español.
 *
 * The screen is drawn twice, in English and in Spanish, with every part it owns (pickup address, permit, questions,
 * items, daily limit, photos); any text, label, placeholder or title left the same in both is English left over.
 * Weekdays, the shop page's Storefront line, the flyer and the form's refusals read in Spanish too. (Category, group and
 * badge names by slug are SHO-014's, src/test/fixQueue1203/q2-04.test.tsx; the category picker's own names follow them.)
 *
 * @mutate src/components/shops/ShopEditView.tsx | <Label htmlFor="shop-name">{t("sed.name")}</Label> | <Label htmlFor="shop-name">Shop or business name</Label>
 * @mutate src/components/shops/ShopHoursFields.tsx |         const day = weekdayName(t, i); |         const day = WEEKDAYS[i];
 * @mutate src/components/shops/shopsUi.tsx |     g.items.push({ ...c, label: shopCategoryWord(c.slug, c.label) }); |     g.items.push(c);
 * @mutate src/components/shops/ShopPermitSection.tsx |           {tp("sed.pm.help")} |           Have a food permit? Send a copy.
 * @mutate src/components/shops/shopEditForm.tsx | out.name = shopsErrorMessage("invalid_name"); | out.name = "Give your shop a name of 2 to 60 characters.";
 * @mutate src/lib/shops/shopFlyer.ts | ctx.fillText(wordInLang("shb.flyer.order", "Order and message us on Louisiana Helpr"), W / 2, y); | ctx.fillText("Order and message us on Louisiana Helpr", W / 2, y);
 * @mutate src/components/shops/ShopProfile.tsx | {props.storefront ? ` · ${t("shb.profile.storefront")}` : ""} | {props.storefront ? " · Storefront" : ""}
 * @mutate src/pages/shops/ShopEditPage.tsx | <ShopsGate title={t("sed.title.mine")} backTo="/shops"> | <ShopsGate title="My shop" backTo="/shops">
 * @mutate src/components/shops/shopsUi.tsx | <p className="sr-only" role="status">{tr("shb.loadingMore")}</p> | <p className="sr-only" role="status">Loading</p>
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactNode } from "react";
import type { ShopPage as ShopPageData } from "@/lib/shops/api";


const sb = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: sb }));
const feature = vi.hoisted(() => ({ on: true }));
vi.mock("@/hooks/useFeature", () => ({
  useFeature: () => feature.on,
  useFeatureStatus: () => ({ on: feature.on, settled: true, lastAnswer: feature.on, failed: false, tryAgain: () => undefined }),
}));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
const account = { user: { id: "u1" }, profile: {}, isLoading: false };
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => account }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/toastPolicy", () => ({ confirmConsequential: vi.fn() }));
vi.mock("@/lib/addressLookup", () => ({ lookUpAddress: async () => ({ status: "approximate", lat: 30.15, lng: -91.96, precision: "town" }) }));
vi.mock("@/components/AppPage", () => ({
  default: ({ title, onBack, children }: { title: string; onBack?: () => void; children: ReactNode }) => (
    <main><button type="button" onClick={onBack}>Go back</button><h1>{title}</h1>{children}</main>
  ),
}));
vi.mock("@/components/shops/ShopNotificationsRow", () => ({ ShopNotificationsRow: () => null }));

const api = vi.hoisted(() => ({
  fetchShop: vi.fn(),
  fetchMyShopId: vi.fn(async () => "s1" as string | null),
  saveMyShopAll: vi.fn(async () => "s1"),
  saveMyShop: vi.fn(async () => "s1"),
  setMyShopLinks: vi.fn(async () => undefined),
  setShopHours: vi.fn(async () => 0),
}));
vi.mock("@/lib/shops/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/api")>()),
  ...api,
  fetchShopCategories: async () => [{ slug: "bakery", label: "Bakery", group_slug: "food", group_label: "Food" }],
  shopPhotoUrl: (p: string) => `https://cdn/${p}`,
}));
const orders = vi.hoisted(() => ({ mode: "off", setCustomOrders: vi.fn(async (m: string) => m) }));
vi.mock("@/lib/shops/orders", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/orders")>()),
  fetchCustomOrders: async () => orders.mode,
  setCustomOrders: orders.setCustomOrders,
}));
const items = vi.hoisted(() => ({ fetchShopItems: vi.fn(async () => [] as { id: string; status: string }[]) }));
vi.mock("@/lib/shops/items", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/items")>()), fetchShopItems: items.fetchShopItems, fetchDailyOrderCap: async () => 20 }));
const strikes = vi.hoisted(() => ({ fetchMyShopStrikes: vi.fn(async () => [] as unknown[]) }));
vi.mock("@/lib/shops/strikes", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/strikes")>()), fetchMyShopStrikes: strikes.fetchMyShopStrikes }));
vi.mock("@/lib/shops/faqs", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/faqs")>()), fetchShopFaqs: async () => [] }));

import ShopEditPage from "@/pages/shops/ShopEditPage";

const page = (over: Partial<ShopPageData> = {}): ShopPageData => ({
  id: "s1", owner_id: "u1", name: "Bayou Bakes", about: "Kolaches.", category: "bakery", parishes_served: ["Lafayette"],
  area_label: "Broussard", storefront: false, pin_lat: 30.15, pin_lng: -91.96, offers_selling: true, offers_quotes: false,
  paused: false, badges: {} as ShopPageData["badges"], rating: null, review_count: 0, follower_count: 0, following: false,
  mine: true, sos_number: null, hidden: null, hidden_reason: null, hours: [], photos: [], created_at: "2026-10-15", ...over,
});


function renderEdit() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/shops", "/shops/mine"]} initialIndex={1}>
        <Routes>
          <Route path="/shops/mine" element={<ShopEditPage />} />
          <Route path="/shops/:id" element={<p>Shop page</p>} />
          <Route path="/shops" element={<p>Shops home</p>} />
          <Route path="/messages" element={<p>Messages page</p>} />
          <Route path="/support" element={<p>Support page</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return qc;
}

vi.mock("@/lib/shops/pickupAddress", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/pickupAddress")>()), fetchMyPickupAddress: async () => null, fetchMyPickupAddressProblem: async () => null }));
vi.mock("@/lib/shops/permits", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/permits")>()), fetchMyPermits: async () => permits.list }));
vi.mock("@/lib/shops/variants", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/variants")>()), fetchItemOptions: async () => new Set<string>() }));
vi.mock("@/lib/shops/preorders", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/preorders")>()), fetchItemPreorders: async () => new Set<string>() }));
const permits = vi.hoisted(() => ({ list: [] as unknown[] }));
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";
import { enShopEdit } from "@/lib/i18n/enShopEdit";
import { esShopEdit } from "@/lib/i18n/esShopEdit";
import { esShopsBrowse } from "@/lib/i18n/esShopsBrowse";
import { SHOP_ITEM_MAX_PRICE_CENTS, SHOPS_ERROR_COPY, shopsErrorMessage } from "@/lib/shops/errors";
import { ShopHero } from "@/components/shops/ShopProfile";
import { validate } from "@/components/shops/shopEditForm";
import { EMPTY } from "@/components/shops/shopEditForm";
import { wordInLang } from "@/lib/i18n/inLang";
import { blankComments } from "../helpers/blankNonCode";
import { featureSwitchBatchKey } from "@/lib/featureSwitchQuery";

/** Words that read the same in both languages, or are names and data, not copy. */
const SAME_IN_BOTH = new Set(["Instagram", "Facebook", "TikTok", "Logo", "Lafayette", "Broussard", "Pan Dulce", "Pan.", "@yourshop", "facebook.com/yourshop", "Kolache", "Go back"]);

/** English words a Spanish sentence may still carry (a badge or a label named inside it). */
const ENGLISH_WORD = /\b(the|your|you|and|with|shop|business|registered|storefront|permit|file|items?|orders?|save|add|choose)\b/i;

/** Every text node, label, placeholder and title on the page with a word of 4+ letters. */
function wordsOnScreen(): Set<string> {
  const out = new Set<string>();
  const add = (raw: string | null | undefined) => {
    const s = (raw ?? "").trim();
    if (/[A-Za-z]{4,}/.test(s) && !SAME_IN_BOTH.has(s)) out.add(s);
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) add(n.textContent);
  for (const el of Array.from(document.body.querySelectorAll("[aria-label],[placeholder],[title]"))) {
    for (const a of ["aria-label", "placeholder", "title"]) add(el.getAttribute(a));
  }
  return out;
}

async function drawIn(lang: "en" | "es", isNew: boolean): Promise<Set<string>> {
  cleanup();
  __resetLangForTests();
  setLang(lang);
  await ensureLangLoaded();
  api.fetchMyShopId.mockResolvedValue(isNew ? null : "s1");
  renderEdit();
  await waitFor(() => expect(document.getElementById("shop-name")).not.toBeNull(), { timeout: 8000 });
  if (!isNew) await screen.findByTestId("shop-permit-row", undefined, { timeout: 8000 });
  await act(async () => { await new Promise((r) => setTimeout(r, 200)); });
  const words = wordsOnScreen();
  // Behind one tap: the business number box, and the full category list ("More").
  fireEvent.click(screen.getByRole("button", { name: lang === "es" ? esShopEdit["sed.sosAsk"] : enShopEdit["sed.sosAsk"] }));
  fireEvent.click(screen.getByRole("button", { name: lang === "es" ? esShopEdit["sed.more"] : enShopEdit["sed.more"] }));
  for (const w of wordsOnScreen()) words.add(w);
  return words;
}

const itemRow = { id: "i1", kind: "made", subtype: "baked_goods", status: "live", title: "Kolache", description: "", price_cents: 1200, lead_time_days: 2, stock_count: null, home_kitchen: false, photos: [] };

beforeEach(() => {
  vi.clearAllMocks();
  api.fetchShop.mockResolvedValue(page({ name: "Pan Dulce", about: "Pan.", area_label: "Broussard", storefront: true,
    photos: [{ id: "p1", kind: "logo", storage_path: "x/logo.jpg" }] as ShopPageData["photos"] }));
  orders.mode = "off";
  items.fetchShopItems.mockResolvedValue([itemRow]);
  strikes.fetchMyShopStrikes.mockResolvedValue([]);
  feature.on = true;
  permits.list = [{ kind: "food_permit", status: "verified", expires_on: "2027-06-01", review_note: null, sent_at: "2026-11-01", expired: false }];
});

describe("SHO-049: Open a shop / Edit my shop in Español", () => {
  it("SHO-049 Edit my shop: nothing on the screen is left in English", async () => {
    const english = await drawIn("en", false);
    expect(english.size).toBeGreaterThan(40);
    expect(english).toContain(enShopEdit["sed.pk.title"]);
    const spanish = await drawIn("es", false);
    expect([...spanish].filter((s) => english.has(s))).toEqual([]);
    expect([...spanish].filter((s) => ENGLISH_WORD.test(s))).toEqual([]);
    expect(spanish).toContain(esShopEdit["sed.pm.title"]);
    expect(spanish).toContain(esShopEdit["sed.it.status.live"]);
    expect(spanish).toContain("Domingo");
    expect(spanish).toContain(esShopsBrowse["shb.cat.bakery"]);
  });

  it("SHO-049 Open a shop: nothing on the screen is left in English", async () => {
    const english = await drawIn("en", true);
    expect(english).toContain(enShopEdit["sed.title.open"]);
    const spanish = await drawIn("es", true);
    expect([...spanish].filter((s) => english.has(s))).toEqual([]);
    expect([...spanish].filter((s) => ENGLISH_WORD.test(s))).toEqual([]);
    expect(spanish).toContain(esShopEdit["sed.open"]);
  });

  it("SHO-049 the form's refusals read in Spanish, and each English one is the sentence the code already shows", async () => {
    const refusals = Object.keys(enShopEdit).filter((k) => k.startsWith("she."));
    expect(refusals.length).toBeGreaterThan(20);
    __resetLangForTests();
    // The English is the sentence the code already shows (SHOPS_ERROR_COPY, or the pickup point's checkout copy).
    // she.invalid_price names the item price cap as {max} (SHOP_ITEM_MAX_PRICE_CENTS), never typed in (Q210(e)).
    const filled = (w: string) => w.replace("{max}", `$${(SHOP_ITEM_MAX_PRICE_CENTS / 100).toLocaleString("en-US")}`);
    for (const k of refusals) expect(shopsErrorMessage({ message: k.slice(4) }), k).toBe(filled(enShopEdit[k as keyof typeof enShopEdit]));
    expect(validate({ ...EMPTY, name: "" }).name).toBe(SHOPS_ERROR_COPY.invalid_name);
    setLang("es");
    await ensureLangLoaded();
    for (const k of refusals) expect(shopsErrorMessage({ message: k.slice(4) }), k).toBe(filled(esShopEdit[k as keyof typeof esShopEdit]));
    const errs = validate({ ...EMPTY, name: "", areaLabel: "" , offersSelling: false });
    expect([errs.name, errs.area, errs.offers, errs.category]).toEqual([esShopEdit["she.invalid_name"], esShopEdit["she.invalid_area"], esShopEdit["she.offers_required"], esShopEdit["she.invalid_category"]]);
  });

  it("SHO-049 the shop page's Storefront line and the flyer read in Spanish", async () => {
    cleanup();
    __resetLangForTests();
    setLang("es");
    await ensureLangLoaded();
    render(<MemoryRouter><ShopHero name="Pan Dulce" categoryLabel="Panadería" areaLabel="Broussard" storefront photos={[]} badges={null} hours={[]} rating={null} reviewCount={0} /></MemoryRouter>);
    expect(document.body.textContent).toContain("Broussard · Local abierto al público");
    // The flyer draws its two lines through the member's language.
    expect(wordInLang("shb.flyer.search", "x", { name: "Pan Dulce" })).toBe('Abra Louisiana Helpr, toque Tiendas y busque "Pan Dulce"');
    const flyer = blankComments(readFileSync(resolve(__dirname, "../../lib/shops/shopFlyer.ts"), "utf8"));
    expect(flyer).toContain('wordInLang("shb.flyer.order", "Order and message us on Louisiana Helpr")');
    expect(flyer).toContain('wordInLang("shb.flyer.search", `Open Louisiana Helpr, tap Shops and search');
  });
});

/** /shops/mine before the 'shops' switch answers, and once it answered "not yet" (ShopsGate's own frames). */
async function drawGate(lang: "en" | "es", answered: boolean): Promise<string> {
  cleanup();
  __resetLangForTests();
  setLang(lang);
  await ensureLangLoaded();
  feature.on = false;
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (answered) qc.setQueryData(featureSwitchBatchKey("u1"), { shops: false });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/shops/mine"]}>
        <Routes><Route path="/shops/mine" element={<ShopEditPage />} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return screen.getByRole("heading", { level: 1 }).textContent ?? "";
}

describe("SHO-049: /shops/mine's loading and Coming soon frames in Español", () => {
  it("SHO-049 while Shops loads, the title and the screen reader's loading line read in Spanish", async () => {
    expect(await drawGate("en", false)).toBe(enShopEdit["sed.title.mine"]);
    expect(await drawGate("es", false)).toBe(esShopEdit["sed.title.mine"]);
    expect(screen.getByRole("status").textContent).toBe(esShopsBrowse["shb.loadingMore"]);
    expect(document.body.textContent).not.toMatch(/My shop|Loading/);
  });

  it("SHO-049 Coming soon on /shops/mine: the title over the Spanish body is Spanish too", async () => {
    expect(await drawGate("es", true)).toBe(esShopEdit["sed.title.mine"]);
    expect(document.body.textContent).toContain(esShopsBrowse["shb.soonBody"]);
    expect(document.body.textContent).not.toContain("My shop");
  });
});
