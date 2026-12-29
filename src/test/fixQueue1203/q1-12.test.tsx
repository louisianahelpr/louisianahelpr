/**
 * Fix queue 12-03, packet Q1-12 (everything else: the app-wide crash screen, the guest logo, the giveaway pages' nav,
 * the restored query cache, the giver's list heading, the new-listing route and the poster's first-offer ID line).
 * One test per finding, each named by its id. The return from Stripe and the verified notice for FTU-1436 shipped on the
 * train as FTU-0747 / Q4-27 (q4-27-idsheet.test.tsx).
 *
 * @mutate src/components/ErrorBoundary.tsx |     if (this.props.resetKey === undefined \|\| isChunkLoadError(this.state.error)) { |     if (isChunkLoadError(this.state.error)) {
 * @mutate src/components/sections/AppTopBar.tsx |   const logoTo = !user && !hasPersistedAuthToken() ? "/" : "/home"; |   const logoTo = "/home";
 * @mutate src/components/mobileNav/mobileNavHelpers.ts |   "/25days", "/sponsor",\n | \n
 * @mutate src/lib/desktopNavRoutes.ts |   "/25days", "/sponsor", // FTU-1088 | // FTU-1088
 * @mutate src/components/QueryCacheHydrator.tsx |         if (!cancelled) markRestoredQueriesStale(queryClient, pageLoadedAt()); | void pageLoadedAt;
 * @mutate src/components/declutter/DeclutterFreeClaim.tsx | {rows.length > 0 ? t("free.whoAskedN", { n: rows.length }) : t("free.whoAsked")} | {t("free.whoAsked")}
 * @mutate src/components/rentals/listings/ListingEditor.tsx | return <PickAHomeFirst title={title} />; | return <ListingUnavailable />;
 * @mutate src/components/ErrorBoundary.tsx | {wordInLang("crash.tryAgain", "Try again")} | Try again
 * @mutate src/lib/posterIdAtOffer.ts |   return idCheckOn && !!profile && profile.is_seed !== true && !hasIdBadge(profile.idv_status); |   return false;
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider, dehydrate, useQuery } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { blankComments } from "@/test/helpers/blankNonCode";

const h = vi.hoisted(() => ({
  idRow: { idv_status: null, is_seed: false } as { idv_status: string | null; is_seed: boolean } | null,
  reload: vi.fn(async () => {}),
  testClient: { current: null as unknown },
  persisted: { current: null as unknown },
  asks: { current: [] as unknown[] },
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: () => {
      const answer = Promise.resolve({ data: [], error: null });
      return Object.assign(answer, { abortSignal: () => answer });
    },
    auth: {
      getSession: async () => ({ data: { session: { user: { id: "poster-1" } } } }),
      getUser: async () => ({ data: { user: null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: h.idRow, error: null }) }) }) }),
    functions: { invoke: vi.fn() },
  },
}));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
// V-483: the add-a-home page is rendered through its real route page (ListingEditPage -> RentalsGate -> ListingEditor),
// with only the hidden 'rentals' switch answered on; every other switch reads as it does in the app.
vi.mock("@/hooks/useFeature", async (orig) => {
  const real = await orig<typeof import("@/hooks/useFeature")>();
  return { ...real, useFeature: (k: Parameters<typeof real.useFeature>[0]) => (k === "rentals" ? true : real.useFeature(k)) };
});
vi.mock("@/lib/chunkReload", async (orig) => ({
  ...(await orig<typeof import("@/lib/chunkReload")>()),
  hardReloadBypassCache: h.reload,
}));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: null, profile: null, loading: false }) }));
vi.mock("@/hooks/useIsWebDesktop", () => ({ useIsWebDesktop: () => false }));
vi.mock("@/hooks/useGuestPublicFrame", () => ({ useGuestPublicFrame: () => false }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ gate: (_k: string, fn: () => void) => fn, gatedProps: () => ({}), underAge: false, explain: () => {} }) }));
vi.mock("@/lib/persistedAuthToken", () => ({ hasPersistedAuthToken: () => false }));
vi.mock("@/lib/queryClient", async (orig) => ({
  ...(await orig<typeof import("@/lib/queryClient")>()),
  get queryClient() {
    return h.testClient.current;
  },
}));
vi.mock("@/lib/queryPersister", () => ({
  PERSIST_MAX_AGE_MS: 1000 * 60 * 60 * 24,
  removePersistedClient: async () => {},
  persistOptions: {
    persister: {
      persistClient: async () => {},
      restoreClient: async () => h.persisted.current,
      removeClient: async () => {},
    },
    maxAge: 1000 * 60 * 60 * 24,
    buster: "q1-12",
  },
}));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  fetchFreeRequestsForItem: vi.fn(async () => h.asks.current),
}));

import ErrorBoundary from "@/components/ErrorBoundary";
import { AppTopBar } from "@/components/sections/AppTopBar";
import { authPages, routeHasDock } from "@/components/mobileNav/mobileNavHelpers";
import { isDesktopRailRoute } from "@/lib/desktopNavRoutes";
import { EntrantHero, Footer, Hero } from "@/components/sponsor/Sections";
import QueryCacheHydrator from "@/components/QueryCacheHydrator";
import { FreeRequestsForGiver } from "@/components/declutter/DeclutterFreeClaim";
import ListingEditPage from "@/pages/rentals/ListingEditPage";
import { ResponseDeadlineDialog } from "@/components/ResponseDeadlineDialog";
import { posterIdComesFirst } from "@/lib/posterIdAtOffer";
import { setIdentityCheckOn } from "@/lib/identityCheckSwitch";
import { enIdentity } from "@/lib/i18n/enIdentity";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";

const ROOT = resolve(__dirname, "..", "..", "..");
const code = (rel: string) => blankComments(readFileSync(resolve(ROOT, rel), "utf8"));

function Boom(): never {
  throw new Error("render crash in the chrome");
}

function withQuery(ui: React.ReactNode, path = "/") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={[path]}>{ui}</MemoryRouter></QueryClientProvider>);
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  h.reload.mockClear();
  setIdentityCheckOn(false);
});

describe("Q1-12", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("FTU-1121 / FTU-1605: the app-root crash screen reloads, fills the screen and links home; a routed card still re-renders", () => {
    render(<ErrorBoundary><Boom /></ErrorBoundary>);
    const screenEl = document.querySelector("[data-root-error-screen]") as HTMLElement;
    expect(screenEl, "the root boundary draws its full-screen fallback").not.toBeNull();
    expect(screenEl.className).toContain("min-h-[100dvh]");
    expect(screenEl.getAttribute("style") ?? "").toMatch(/--safe-area-top/);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("We couldn’t load this page.");
    expect(document.body.textContent).not.toContain("sideways");
    expect(screen.queryByText(/—/)).toBeNull();
    expect(screen.getByRole("link", { name: "Go to Home" }).getAttribute("href")).toBe("/");
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(h.reload, "Reload at the root reloads the app, it never re-renders the same crash").toHaveBeenCalledTimes(1);
    cleanup();
    h.reload.mockClear();

    // A routed boundary (resetKey) keeps its card and its Try again; the nav around it is still mounted.
    let crash = true;
    function Maybe() {
      if (crash) throw new Error("page crash");
      return <p>page back</p>;
    }
    render(<ErrorBoundary resetKey="/x"><Maybe /></ErrorBoundary>);
    expect(document.querySelector("[data-root-error-screen]")).toBeNull();
    crash = false;
    fireEvent.click(screen.getByRole("button", { name: /Try again/ }));
    expect(h.reload).not.toHaveBeenCalled();
    expect(screen.getByText("page back")).toBeTruthy();
  });

  it("FTU-1121: a Spanish reader's crash screens are all Spanish, title and button included", async () => {
    const { setLang, ensureLangLoaded, __resetLangForTests } = await import("@/lib/i18n/language");
    try {
      await act(async () => { setLang("es"); await ensureLangLoaded(); });
      const { unmount } = render(<ErrorBoundary><Boom /></ErrorBoundary>);
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("No pudimos cargar esta página.");
      expect(screen.getByRole("button", { name: "Volver a cargar" })).toBeTruthy();
      unmount();
      render(<ErrorBoundary resetKey="/x"><Boom /></ErrorBoundary>);
      // FTU-1609: the routed card's title is an h1 with the route card's words, like every crash card.
      expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("No pudimos cargar esta página.");
      expect(screen.getByText("Intente de nuevo. Ya lo anotamos.")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Intentar de nuevo" })).toBeTruthy();
      expect(document.body.textContent).not.toMatch(/Something went|Try again/);
    } finally {
      __resetLangForTests();
    }
  });

  it("FTU-0137 / FTU-1687: a guest's H never links to the /home log-in wall, on any row shape", () => {
    const hrefs = () => Array.from(document.querySelectorAll("a")).map((a) => a.getAttribute("href"));
    // No title, with a search: the compact row's logo.
    withQuery(<AppTopBar search={<span>search</span>} showProfile={false} />);
    expect(hrefs()).not.toContain("/home");
    expect(hrefs()).toContain("/");
    cleanup();
    // No title, no search: the title row's logo.
    withQuery(<AppTopBar showProfile={false} />);
    expect(hrefs()).not.toContain("/home");
    expect(hrefs()).toContain("/");
    // The guest-title row keeps its own choice ("/" on phone web, /browse in the app).
    expect(code("src/components/sections/AppTopBar.tsx")).toContain('to={backHome ? "/" : guestHomePath()}');
  });

  it("FTU-1088 / FTU-1468: /25days and /sponsor carry the dock and the rail for a member, and their links go home in the app", () => {
    for (const p of ["/25days", "/sponsor"]) {
      expect(isDesktopRailRoute(p), `${p} rail`).toBe(true);
      expect(routeHasDock(p, null), `${p} dock`).toBe(true);
    }
    expect(authPages).toEqual(expect.arrayContaining(["/25days", "/sponsor", "/gift-guides", "/holidays"]));
    // The page clears the dock (pb-safe-nav collapses to 0 for a guest, who gets no dock).
    const page = code("src/pages/sponsor/SponsorPage.tsx");
    expect(page.match(/className="lh25 min-h-screen bg-premium-page pb-safe-nav"/g)?.length, "every wrapper, the ended state too").toBe(5);
    expect(page).not.toMatch(/className="lh25 min-h-screen bg-premium-page"/);
    // The footer's site link stays in the app (an absolute https link went to Safari, signed out).
    render(<MemoryRouter><Footer /></MemoryRouter>);
    const home = document.querySelector("[data-lh25-footer-home]");
    expect(home?.getAttribute("href")).toBe("/");
    cleanup();
    // Both heroes' logos lead home.
    render(<MemoryRouter><Hero greetingBrand={null} /></MemoryRouter>);
    expect(document.querySelector("[data-lh25-logo-home]")?.getAttribute("href")).toBe("/");
    cleanup();
    render(<MemoryRouter><EntrantHero enterUrl="https://facebook.com/x" /></MemoryRouter>);
    expect(document.querySelector("[data-lh25-logo-home]")?.getAttribute("href")).toBe("/");
  });

  it("FTU-1762: a query restored from the last visit refetches when its screen mounts, even inside its staleTime", async () => {
    // The restored copy: an item still "live" with no asks, from before the giver tapped Pick.
    const source = new QueryClient();
    source.setQueryData(["declutter", "item", "i1"], { status: "live" }, { updatedAt: performance.timeOrigin - 30_000 });
    h.persisted.current = { timestamp: Date.now(), buster: "q1-12", clientState: dehydrate(source) };
    // staleTime Infinity: without the fix nothing would ever refetch the restored copy.
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
    h.testClient.current = client;
    render(<QueryCacheHydrator />);
    await waitFor(() => expect(client.getQueryData(["declutter", "item", "i1"])).toEqual({ status: "live" }));
    const fetchItem = vi.fn(async () => ({ status: "reserved" }));
    function ItemScreen() {
      const q = useQuery({ queryKey: ["declutter", "item", "i1"], queryFn: fetchItem });
      return <p>{q.data?.status}</p>;
    }
    await act(async () => {
      render(<QueryClientProvider client={client}><ItemScreen /></QueryClientProvider>);
    });
    await waitFor(() => expect(screen.getByText("reserved")).toBeTruthy());
    expect(fetchItem).toHaveBeenCalledTimes(1);
    // A query this page fetched itself (newer than the page load) is left alone.
    client.setQueryData(["declutter", "fresh"], 1);
    const { markRestoredQueriesStale } = await import("@/components/QueryCacheHydrator");
    markRestoredQueriesStale(client, performance.timeOrigin);
    expect(client.getQueryState(["declutter", "fresh"])?.isInvalidated).toBe(false);
  });

  it("FTU-1334: the giver's list reads 'Who asked', with a count only once someone asked, and holds its place while loading", async () => {
    const ITEM = { id: "i1", seller_id: "s1", title: "Lamp", status: "live", porch_ok: true, price_cents: 0, current_price_cents: 0 } as never;
    h.asks.current = [];
    withQuery(<FreeRequestsForGiver item={ITEM} />);
    expect(document.querySelector("[data-free-requests-loading]"), "a placeholder while the asks load").not.toBeNull();
    expect(await screen.findByRole("heading", { name: "Who asked" })).toBeTruthy();
    expect(screen.queryByText(/\(0\)/)).toBeNull();
    cleanup();
    h.asks.current = [{ request_id: "r1", display_name: "Ana", avg_rating: 4.5, review_count: 2, pickup_at: null }];
    withQuery(<FreeRequestsForGiver item={ITEM} />);
    expect(await screen.findByRole("heading", { name: "Who asked (1)" })).toBeTruthy();
    expect((es as Record<string, string>)["free.whoAsked"]).toBe("Quién lo pidió");
  });

  it("V-483: /rentals/listings/new with no home named says to pick a home and leads back to Homes, not 'This listing isn't available'", () => {
    withQuery(
      <Routes>
        <Route path="/rentals/listings/new" element={<ListingEditPage />} />
      </Routes>,
      "/rentals/listings/new",
    );
    expect(screen.queryByText("This listing isn't available.")).toBeNull();
    expect(screen.getByText("Pick a home first")).toBeTruthy();
    expect(screen.getByText("List a home for rent")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to Homes" }).getAttribute("href")).toBe("/rentals?tab=own"); // Homes audit 12-27: straight to their homes
    // Review 12-05: the on-screen button label is quoted, so a reader can tell where it starts, in both languages.
    expect(screen.getByText('Every listing starts from one of your homes. Go to Homes and tap "List this unit for rent".')).toBeTruthy();
    // Walk 12-29: the quoted label is the button as each language draws it, so it is read from the button's own key.
    expect((en as Record<string, string>)["rent.pickHomeBody"]).toContain(`"${(en as Record<string, string>)["hm.unit.list"]}"`);
    expect((es as Record<string, string>)["rent.pickHomeBody"]).toBe('Cada anuncio empieza con una de sus casas. Vaya a Casas y toque "Anunciar esta unidad en alquiler".');
    expect((es as Record<string, string>)["hm.unit.list"]).toBe("Anunciar esta unidad en alquiler");
    // Spanish names the area "Casas" everywhere (nav.homes), so the empty state does too.
    expect((es as Record<string, string>)["rent.backToHomes"]).toBe("Volver a Casas");
    expect((es as Record<string, string>)["nav.homes"]).toBe("Casas");
    for (const k of ["rent.pickHomeTitle", "rent.pickHomeBody", "rent.backToHomes", "crash.rootBody", "crash.reload", "crash.routedBody", "crash.title", "crash.tryAgain", "crash.offlineTitle", "crash.offlineBody", "jp.idFirstOffer"]) {
      expect((en as Record<string, string>)[k], `en ${k}`).toBeTruthy();
      expect((es as Record<string, string>)[k], `es ${k}`).toBeTruthy();
    }
  });

  it("FTU-1436 / FTU-1701: an unverified poster reads about their ID check in the Hire sheet before the offer, and the ID sheet says the offer wasn't sent", async () => {
    expect(posterIdComesFirst(true, { idv_status: null, is_seed: false })).toBe(true);
    expect(posterIdComesFirst(true, { idv_status: "verified", is_seed: false })).toBe(false);
    expect(posterIdComesFirst(true, { idv_status: null, is_seed: true })).toBe(false);
    expect(posterIdComesFirst(false, { idv_status: null, is_seed: false })).toBe(false);

    const LINE = "Your first offer: Stripe checks a photo ID and a selfie before it goes out. It takes about 2 minutes, once.";
    const sheet = () => render(<MemoryRouter><ResponseDeadlineDialog open helperName="Andre" onConfirm={vi.fn()} onClose={vi.fn()} /></MemoryRouter>);
    setIdentityCheckOn(true);
    h.idRow = { idv_status: null, is_seed: false };
    sheet();
    expect(await screen.findByText(LINE)).toBeTruthy();
    cleanup();
    h.idRow = { idv_status: "verified", is_seed: false };
    sheet();
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(screen.queryByText(LINE)).toBeNull();
    cleanup();
    // ID check switched off: no line, no read.
    setIdentityCheckOn(false);
    h.idRow = { idv_status: null, is_seed: false };
    sheet();
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(screen.queryByText(LINE)).toBeNull();

    // The sheet a refusal opens (reason "post") says the offer has not gone out.
    expect(enIdentity["idv.lead.post"]).toMatch(/^Your offer hasn't been sent yet\./);
    expect((es as Record<string, string>)["idv.lead.post"]).toMatch(/^Su oferta todavía no se ha enviado\./);
  });
});
