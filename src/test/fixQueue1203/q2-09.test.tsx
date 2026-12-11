/**
 * Fix queue 12-03, Q2-09: finding a shop (SHO-010, SHO-011, SHO-015, SHO-016, SHO-019).
 * SHO-011's database half is src/test/pglite/shopsBrowseSearch.pglite.mjs (CARD_MIGRATION=skip is red); SHO-015's screen
 * is src/pages/search/searchShops.test.tsx; SHO-010's step order is src/test/newMemberHome1114.test.tsx.
 *
 * @mutate src/components/shops/ShopBrowseCard.tsx |       src={shopBrowsePhotoUrl(photoRef, width, shape)} |       src={shopBrowsePhotoUrl(photoRef, 1200, shape)}
 * @mutate src/components/shops/ShopBrowseCard.tsx |       fallback={fallback}\n |
 * @mutate src/components/shops/ShopBrowseCard.tsx | openStatus(shop.hours ?? []) | openStatus([])
 * @mutate src/components/shops/ShopsHomeView.tsx |                 category={s.category_label ? shopCategoryWord(s.category, s.category_label) : categoryLabel(categories.data, s.category)} |                 category={categoryLabel(categories.data, s.category)}
 * @mutate src/components/shops/ShopsHomeView.tsx | (!!group && list.length === 0 && categories.isLoading) | categories.isLoading
 * @mutate src/components/shops/ShopsHomeView.tsx | await takeShopsFirstPage(userId, from) | null
 * @mutate src/boot/shopsPrefetch.ts |     if ((s as Row \| null)?.shops !== true \|\| p?.length !== 1) return null; |     if (p?.length !== 1) return null;
 * @mutate src/boot/shopsPrefetch.ts |   return row.zip_code \|\| row.parish ? undefined : null; |   return null;
 * @mutate src/boot/signedInPrefetch.ts |   startShopsPrefetch(pathname, location.search);\n |
 * @mutate src/lib/shops/bootPrefetch.ts |   w[KEY] = undefined;\n |
 * @mutate src/lib/shops/bootPrefetch.ts | s.userId !== userId \|\| now | now
 * @mutate src/lib/shops/bootPrefetch.ts |  \|\| a.lat !== (from?.lat ?? null) |
 * @mutate src/components/tour/ShortTour.tsx | t.path === "/shops" && t.on && t.listed | t.path === "/shops" && t.on
 * @mutate src/components/tour/ShortTour.tsx |   if (shopsOpen) sections.push({ target: "shops", text: t("home.tour.shops") });\n |
 * @mutate src/components/Footer.tsx |             {shopsOpen && (\n |             {true && (\n
 * @mutate src/components/Footer.tsx | {near && ( | {false && (
 * @mutate src/components/FooterShopsCheck.tsx |   const shops = !!open?.has("shops"); |   const shops = !!open;
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const URL_BASE = "https://proj.supabase.co";
const ME = "11111111-2222-4333-8444-555555555555";
/** SHO-020: shops_browse answers signed refs ('<photo id>.<exp>.<sig>'), never the '<owner uid>/shops/...' path. */
const LOGO_REF = `aaaaaaaa-0000-4000-8000-000000000001.1765303200.${"a".repeat(32)}`;
const COVER_REF = `aaaaaaaa-0000-4000-8000-000000000002.1765303200.${"b".repeat(32)}`;
const h = vi.hoisted(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://proj.supabase.co");
  vi.stubEnv("VITE_SUPABASE_PUBLISHABLE_KEY", "pk");
  return {
    user: null as { id: string } | null,
    browse: [] as unknown[],
    calls: [] as string[],
    tabs: [] as { path: string; on: boolean; listed: boolean }[],
  };
});

// The real storage URLs (no network: getPublicUrl only builds them) on a fake rpc/from.
vi.mock("@/integrations/supabase/client", async () => {
  const { createClient } = await import("@supabase/supabase-js");
  const real = createClient("https://proj.supabase.co", "pk", { auth: { persistSession: false, autoRefreshToken: false } });
  return {
    supabase: {
      storage: real.storage,
      rpc: async (name: string) => {
        h.calls.push(name);
        return name === "shops_browse" ? { data: h.browse, error: null } : { data: null, error: null };
      },
      from: (table: string) => {
        h.calls.push(table);
        const never = new Promise(() => {});
        const b: Record<string, unknown> = {};
        for (const m of ["select", "eq", "in", "order"]) b[m] = () => b;
        // The category list never answers here: the cards must not wait for it.
        b.then = (...a: Parameters<typeof never.then>) => never.then(...a);
        return b;
      },
    },
  };
});
vi.mock("@/components/sections/useSectionPrefs", async (orig) => {
  const { SECTIONS } = await import("@/components/sections/sectionsConfig");
  return { ...(await orig<object>()), useSectionPrefs: () => ({ prefs: { order: SECTIONS.map((s) => s.key), hidden: [] }, visible: SECTIONS, setHidden: () => true, move: () => {}, putFirst: () => {} }) };
});
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/components/NotificationPanel", () => ({ default: () => null }));
vi.mock("@/components/notificationPanel/NotificationBell", () => ({ default: () => null }));
vi.mock("@/components/sections/SectionScreen", () => ({ SectionScreen: ({ children }: { children: React.ReactNode }) => <main>{children}</main> }));
vi.mock("@/components/declutter/DeclutterMilesFrom", () => ({ DeclutterMilesFrom: () => null }));
vi.mock("@/components/sections/BrowseEndCard", () => ({ BrowseEndCard: () => null }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true, lastAnswer: true }) }));
vi.mock("@/hooks/useAuthReady", async (orig) => ({ ...(await orig<object>()), useAuthReady: () => ({ user: h.user, isReady: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: h.user, profile: null }) }));
vi.mock("@/lib/needsYouStore", async (orig) => ({ ...(await orig<object>()), useNeedsYouCounts: () => ({ shops: 0 }) }));
vi.mock("@/components/declutter/useDeclutterOrigin", () => ({ useDeclutterOrigin: () => ({ origin: { status: "ready", lat: 30.2, lng: -92 } }) }));
vi.mock("@/lib/errorLogger", async (orig) => ({ ...(await orig<object>()), report: () => {} }));
vi.mock("@/components/mobileNav/useSectionTabs", async (orig) => ({ ...(await orig<object>()), useSectionTabs: () => h.tabs }));
vi.mock("@/components/LanguageToggle", () => ({ LanguageToggle: () => null }));
vi.mock("@/lib/routePrefetch", async (orig) => ({ ...(await orig<object>()), prefetchRoutesWhenIdle: () => () => {} }));

import ShopsHomeView from "@/components/shops/ShopsHomeView";
import { ShopBrowseCard } from "@/components/shops/ShopBrowseCard";
import ShortTour, { tourSteps } from "@/components/tour/ShortTour";
import Footer from "@/components/Footer";
import { SECTIONS_OPEN_QUERY_KEY } from "@/components/landing/useSectionsOpen";
import { SHOPS_BROWSE_PAGE, type ShopCard } from "@/lib/shops/api";
import { SHOPS_PREFETCH_MAX_AGE_MS, takeShopsFirstPage } from "@/lib/shops/bootPrefetch";
import { SHOPS_FIRST_PAGE, SHOPS_PREFETCH_KEY, startShopsPrefetch } from "@/boot/shopsPrefetch";
import { SIGNED_IN_PREFETCH_STARTED_KEY, startSignedInPrefetch } from "@/boot/signedInPrefetch";
import { PROFILE_PREFETCH_KEY } from "@/boot/profilePrefetch";
import { JOBS_PREFETCH_KEY } from "@/boot/jobsPrefetch";
import { takeProfileSwitches } from "@/lib/profileBootPrefetch";
import { takeJobsMePrefetch } from "@/hooks/jobsPrefetchTake";
import { esPublic } from "@/lib/i18n/esPublic";
import { esNewMember } from "@/lib/i18n/esNewMember";
import { esSearch } from "@/lib/i18n/esSearch";
import { blankComments, blankSqlComments } from "../helpers/blankNonCode";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";

const w = window as unknown as Record<string, unknown>;
const ROOT = resolve(__dirname, "../../..");
const src = (p: string) => readFileSync(resolve(ROOT, p), "utf8");
const qcOf = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
/** Open every day, all day but the last minute, so the card always says so. */
const ALWAYS = [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: "00:00", closes: "23:59:59" }));
const shop = (over: Partial<ShopCard> = {}): ShopCard => ({
  id: "s1", name: "TEST Boudin shop", category: "bakery", area_label: "Broussard", pin_lat: 30, pin_lng: -92, paused: false, miles: 4,
  rating: null, review_count: 0, badges: { id_checked: false, licensed: false, insured: false, registered: false, permit: false },
  logo_ref: LOGO_REF, cover_ref: COVER_REF, hours: ALWAYS, category_label: "Bakery and cakes", group_slug: "food_to_order", ...over,
});

beforeEach(() => {
  h.user = { id: ME };
  h.browse = [shop()];
  h.calls = [];
  h.tabs = [];
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  for (const k of [SHOPS_PREFETCH_KEY, PROFILE_PREFETCH_KEY, JOBS_PREFETCH_KEY, SIGNED_IN_PREFETCH_STARTED_KEY]) delete w[k];
  window.history.replaceState(null, "", "/");
});

describe("SHO-016: a Browse card asks for card-sized photos", () => {
  const card = (s: ShopCard) => render(<MemoryRouter><ShopBrowseCard shop={s} category="Bakery" group={null} /></MemoryRouter>);
  const imgs = (c: HTMLElement) => [...c.querySelectorAll("img")];

  // SHO-020 (20261209083627): the card-sized photo now comes from the shop-photo function by signed ref (it asks
  // storage's resizer for the same crop at quality 55), never from a storage URL that names the owner's user id.
  it("SHO-016: every photo comes card-sized at the size it is drawn, logo and cover (SHO-020: by signed ref)", () => {
    const { container } = card(shop());
    const list = imgs(container);
    expect(list).toHaveLength(3);
    for (const i of list) expect(i.src.startsWith(`${URL_BASE}/functions/v1/shop-photo?r=`)).toBe(true);
    expect(list.map((i) => new URL(i.src).search)).toEqual([
      `?r=${LOGO_REF}&w=112&sq=1`,
      `?r=${COVER_REF}&w=640&wide=1`,
      `?r=${LOGO_REF}&w=112&sq=1`,
    ]);
  });

  it("SHO-016: with no logo the phone row's small cover is small too", () => {
    const { container } = card(shop({ logo_ref: null }));
    expect(new URL(imgs(container)[0].src).search).toBe(`?r=${COVER_REF}&w=112&sq=1`);
  });

  it("SHO-016: a photo that fails shows the shop's letter (SHO-020: never a retry by storage path)", () => {
    const { container } = card(shop({ cover_ref: null }));
    const row = container.querySelector("[data-shop-logo-row]") as HTMLElement;
    fireEvent.error(row.querySelector("img")!);
    expect(row.querySelector("img")).toBeNull();
    expect(row.textContent).toBe("TB"); // V-440 (Q4-94): the shop's initials
    expect(container.innerHTML).not.toContain(ME);
    expect(container.innerHTML).not.toContain("/storage/v1/");
  });
});

describe("SHO-011: a Browse card's cover and hours come with its row", () => {
  const mount = (at = "/shops") =>
    render(
      <QueryClientProvider client={qcOf()}>
        <MemoryRouter initialEntries={[at]}><ShopsHomeView /></MemoryRouter>
      </QueryClientProvider>,
    );

  it("SHO-011: the cards draw from shops_browse alone: hours, cover and category, no second read, no wait on the category list", async () => {
    const { container } = mount();
    const link = await waitFor(() => {
      const l = container.querySelector("[data-shop-card]");
      expect(l).not.toBeNull();
      return l as HTMLElement;
    });
    expect(link.querySelector("[data-card-hours]")!.textContent).toMatch(/^Open now/);
    expect(link.textContent).toContain("Bakery and cakes");
    expect([...link.querySelectorAll("img")].some((i) => i.src.includes(COVER_REF))).toBe(true);
    expect(h.calls).toContain("shops_browse");
    expect(h.calls).not.toContain("shop_photos");
    expect(h.calls).not.toContain("shop_hours");
    // Neither screen that draws the card reads the two tables any more.
    for (const f of ["src/lib/shops/api.ts", "src/components/declutter/SellItForMe.tsx", "src/components/shops/ShopsHomeView.tsx"]) {
      expect(blankComments(src(f)), f).not.toMatch(/fetchShopCardExtras|from\("shop_(photos|hours)"\)/);
    }
  });

  it("SHO-011: an empty category from a link still waits for its name, never its slug", async () => {
    h.browse = [];
    mount("/shops?group=food_to_order");
    await waitFor(() => expect(h.calls).toContain("shops_browse"));
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(document.body.textContent).not.toContain("food_to_order");
  });

  it("SHO-011: an older server's row (no hours, no cover) still draws", () => {
    const old = shop({ logo_ref: null, hours: undefined, cover_ref: undefined, category_label: undefined, group_slug: undefined });
    const { container } = render(<MemoryRouter><ShopBrowseCard shop={old} category="Bakery" group={null} /></MemoryRouter>);
    expect(container.querySelector("[data-card-hours]")).toBeNull();
    expect(container.querySelector("img")).toBeNull();
  });

  it("SHO-011: the newest shops_browse returns them, behind the same switch, sign-in and visibility", () => {
    // The NEWEST definition (SHO-020, 20261209083627, answers the photos as signed refs in the same places).
    const def = effectiveDefs(resolve(ROOT, "supabase/migrations")).get("shops_browse");
    expect(def?.file).toBeTruthy();
    const sql = blankSqlComments(src(`supabase/migrations/${def!.file}`)).replace(/\s+/g, " ");
    expect(sql).toContain("logo_ref text, cover_ref text, hours jsonb, category_label text, group_slug text )");
    expect(sql).toContain("BEGIN PERFORM public.require_feature('shops'); IF v_uid IS NULL THEN");
    expect(sql).toContain("WHERE public.shop_visible_to(s.id, v_uid)");
    expect(sql).toContain("FROM PUBLIC, anon;");
  });

  // The entry's head start (src/boot/shopsPrefetch.ts).
  type Call = { url: string; body: unknown };
  let sent: Call[] = [];
  const ok = (body: unknown) => ({ ok: true, json: async () => body }) as unknown as Response;
  function server(over: { shops?: boolean; row?: Record<string, unknown> } = {}) {
    sent = [];
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      sent.push({ url: url.replace(`${URL_BASE}/rest/v1/`, ""), body: init?.body ? JSON.parse(String(init.body)) : undefined });
      if (url.includes("feature_switches_for_me")) return ok({ shops: over.shops ?? true });
      if (url.includes("/profiles?")) return ok([{ user_id: ME, latitude: "30.2", longitude: "-92.0", zip_code: "70501", parish: null, ...over.row }]);
      if (url.includes("/user_roles?")) return ok([]);
      return ok([shop()]);
    }));
    localStorage.setItem("sb-test-auth-token", JSON.stringify({ access_token: "tok", expires_at: Date.now() / 1000 + 3600, user: { id: ME } }));
  }
  const settle = () => new Promise((r) => setTimeout(r, 5));
  const asked = () => sent.filter((c) => c.url === "rpc/shops_browse").map((c) => c.body);

  it("SHO-011: a cold /shops asks its first page beside the app, and Browse draws from that answer", async () => {
    server();
    window.history.replaceState(null, "", "/shops");
    startSignedInPrefetch("/shops");
    await settle();
    expect(asked()).toEqual([{ p_lat: 30.2, p_lng: -92, p_limit: SHOPS_BROWSE_PAGE }]);
    expect(SHOPS_FIRST_PAGE).toBe(SHOPS_BROWSE_PAGE);
    // The switches and the member's row it read on the way go to the app's own reads.
    expect(await takeProfileSwitches(ME)).toEqual({ shops: true });
    expect((await takeJobsMePrefetch(ME))?.profile?.user_id).toBe(ME);
    const { container } = mount();
    await waitFor(() => expect(container.querySelector("[data-shop-card]")).not.toBeNull());
    expect(h.calls).not.toContain("shops_browse");
    const gate = /hasToken\(\) && (\/.*\/)\.test\(window\.location\.pathname\)/.exec(blankComments(src("src/entry.ts")))?.[1] ?? "";
    expect((new Function(`return ${gate}`)() as RegExp).test("/shops")).toBe(true);
  });

  it("SHO-011: nothing is asked for a search, a category, another tab, another page, a member without Shops or with only a ZIP", async () => {
    server();
    for (const [p, s] of [["/shops", "?q=cake"], ["/shops", "?group=pets"], ["/shops", "?tab=orders"], ["/shops/mine", ""], ["/home", ""]]) startShopsPrefetch(p, s);
    expect(sent).toEqual([]);
    server({ shops: false });
    startShopsPrefetch("/shops", "");
    await settle();
    expect(asked()).toEqual([]);
    server({ row: { latitude: null, longitude: null } });
    startShopsPrefetch("/shops", "");
    await settle();
    expect(asked()).toEqual([]);
    server({ row: { latitude: null, longitude: null, zip_code: null } });
    startShopsPrefetch("/shops/", "");
    await settle();
    expect(asked()).toEqual([{ p_lat: null, p_lng: null, p_limit: 60 }]);
  });

  it("SHO-011: the page is handed over once, to the same member, from the same place, while fresh", async () => {
    const put = () => { w[SHOPS_PREFETCH_KEY] = { at: 1000, userId: ME, first: Promise.resolve({ lat: 30.2, lng: -92, rows: [shop()] }) }; };
    const here = { lat: 30.2, lng: -92 };
    put();
    expect(await takeShopsFirstPage(ME, here, 1000)).toHaveLength(1);
    expect(await takeShopsFirstPage(ME, here, 1000)).toBeNull();
    put();
    expect(await takeShopsFirstPage("someone-else", here, 1000)).toBeNull();
    put();
    expect(await takeShopsFirstPage(ME, { lat: 31, lng: -92 }, 1000)).toBeNull();
    put();
    expect(await takeShopsFirstPage(ME, null, 1000)).toBeNull();
    put();
    expect(await takeShopsFirstPage(ME, here, 1001 + SHOPS_PREFETCH_MAX_AGE_MS)).toBeNull();
  });
});

describe("SHO-010: the tour points at Shops", () => {
  const texts = () => {
    const seen: string[] = [];
    for (let i = 0; i < 8; i++) {
      seen.push(document.querySelector("[data-coach-card]")!.getAttribute("data-coach-card")!);
      const next = screen.queryByRole("button", { name: "Next" });
      if (!next) break;
      fireEvent.click(next);
    }
    return seen;
  };
  const tabs = (listed: boolean) => [{ path: "/declutter", on: true, listed: true }, { path: "/shops", on: true, listed }];

  it("SHO-010: once Shops is listed there is a step for it, and Create says you can open a shop", () => {
    h.tabs = tabs(true);
    render(<ShortTour onDone={() => {}} />);
    expect(texts()).toEqual(["home", "jobs", "declutter", "shops", "create", "messages"]);
    expect(tourSteps(["earn"], true, false, true).find((s) => s.target === "create")!.text).toBe("Need a hand, selling something or opening a shop? Start here");
  });

  it("SHO-010: before it is listed (a tester's early look) there is none", () => {
    h.tabs = tabs(false);
    render(<ShortTour onDone={() => {}} />);
    expect(texts()).toEqual(["home", "jobs", "declutter", "create", "messages"]);
  });
});

describe("SHO-019: the footer names Shops once it is open to everyone", () => {
  let seen: ((e: { isIntersecting: boolean }[]) => void)[] = [];
  beforeEach(() => {
    h.user = null;
    seen = [];
    vi.stubGlobal("IntersectionObserver", class {
      constructor(cb: (e: { isIntersecting: boolean }[]) => void) { seen.push(cb); }
      observe() {}
      disconnect() {}
    });
  });
  const mount = (open: string[]) => {
    const qc = qcOf();
    qc.setQueryData(SECTIONS_OPEN_QUERY_KEY, open);
    render(<QueryClientProvider client={qc}><MemoryRouter><Footer /></MemoryRouter></QueryClientProvider>);
  };
  const scrollTo = async () => {
    await act(async () => { seen.forEach((cb) => cb([{ isIntersecting: true }])); await new Promise((r) => setTimeout(r, 50)); });
  };
  const text = () => document.querySelector("footer")!.textContent ?? "";

  it("SHO-019: open to everyone: 'Jobs, Declutter and Shops' and a Shops link in Explore", async () => {
    mount(["declutter", "shops"]);
    expect(text()).toContain("Jobs and Declutter");
    await scrollTo();
    await waitFor(() => expect(text()).toContain("Jobs, Declutter and Shops"));
    expect(screen.getByRole("link", { name: "Shops" }).getAttribute("href")).toBe("/shops");
  });

  it("SHO-019: not open yet: exactly as it was", async () => {
    mount(["declutter"]);
    await scrollTo();
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(text()).toContain("Jobs and Declutter");
    expect(text()).not.toContain("Shops");
  });

  it("SHO-010 SHO-015 SHO-019: every new line has its Spanish", () => {
    expect(esPublic["footer.taglineLeadShops"]).toBe("Trabajos, Declutter y Tiendas");
    expect(esPublic["footer.shops"]).toBe("Tiendas");
    expect(esNewMember["home.tour.shops"]).toContain("tiendas");
    expect(esNewMember["home.tour.createPostSellShop"]).toContain("tienda");
    expect(esNewMember["home.tour.createHandSellShop"]).toContain("tienda");
    expect(esSearch["srch.seeAllShops"]).toContain("Tiendas");
  });
});

describe("SHO-015: /search asks Shops Browse's own search", () => {
  it("SHO-015: the words go to shops_browse, never to the shops table", () => {
    expect(blankComments(src("src/pages/search/useShopHits.ts"))).toContain("m.browseShops({ lat, lng, query: q })");
    expect(blankComments(src("src/pages/search/SearchPage.tsx"))).not.toContain('.from("shops")');
  });
});
