/**
 * Declutter "Sell it for me" (owner order 2026-10-19 ~21Z): the entry, the
 * sheet's two choices, and the switch gates.
 *   - The entry shows only while the 'declutter' switch is on.
 *   - A: "Hire a local Helpr" opens Post a job at ?sellForMe=1, which
 *     pre-fills a Declutter Help job (category, a title that fits the 32-char
 *     cap, the template with the no-account line).
 *   - B: nearby shops in "Declutter and estate sale services" on the Shops
 *     card, each with "Request a quote", which opens the member's chat with
 *     that business on its shop page with the quote line started (Q1947,
 *     ?ask=quote), and an empty state that only says so (deep
 *     audit #34: its "Hire a Helpr instead" did what "Hire a local Helpr",
 *     right above, does).
 *     Only while the 'shops' switch is on; otherwise the sheet offers A alone
 *     and never asks for shops.
 * The data modules are stubbed; the shop category's place in the list is
 * src/test/shopCategories.test.ts, the enum value src/lib/jobCategories.test.ts.
 *
 * @mutate src/components/declutter/SellItForMe.tsx |   if (!declutterOn) return null; |
 * @mutate src/components/declutter/SellItForMe.tsx | {shopsOn && open && <LocalBusinesses />} | {open && <LocalBusinesses />}
 * @mutate src/components/declutter/SellItForMe.tsx |     queryFn: () => browseShops({ lat: from?.lat ?? null, lng: from?.lng ?? null, category: SELL_FOR_ME_SHOP_CATEGORY }), |     queryFn: () => browseShops({ lat: from?.lat ?? null, lng: from?.lng ?? null }),
 * @mutate src/components/declutter/SellItForMe.tsx |                   onClick={() => ask.mutate(s.id)} |                   onClick={() => {}}
 * @mutate src/components/declutter/SellItForMe.tsx | navigate(`/shops/${shopId}?talk=${talkId}&ask=quote`) | navigate(`/shops/${shopId}?talk=${talkId}`)
 * @mutate src/components/declutter/SellItForMe.tsx |   if (!loading && !shops.isError && list.length === 0) return null; |   if (!loading && !shops.isError && list.length === 0) return <button type="button">Hire a Helpr instead</button>;
 * @mutate src/components/declutter/SellItForMe.tsx |     if (underAge) {\n      explain("post");\n      return;\n    } | 
 * @mutate src/components/declutter/SellItForMe.tsx |     }\n    setExplaining(true);\n  }; |     }\n  };
 * @mutate src/components/declutter/HelprListExplainSheet.tsx | navigate(sellForMePostJobPath()); | navigate("/post-job");
 * @mutate src/components/declutter/DeclutterHomeView.tsx |                 <SellChooserEntry movingOutOn={movingOutOn} />\n | \n
 * @mutate src/pages/post-job/useJobFormEffects.ts |     setCategory(p.category);\n    setTitle(kept?.title \|\| p.title); |     setTitle(kept?.title \|\| p.title);
 * @mutate src/components/declutter/SellOneScreen.tsx |         {!form.free && ai.state.status !== "done" && !s.keptWork.restored && <SellItForMeEntry />}\n | \n
 * @mutate src/pages/post-job/usePostJobForm.ts |   const skipEntry = !!(searchParams.get(SELL_FOR_ME_PARAM) \|\| | const skipEntry = !!(
 * @mutate src/lib/declutter/sellForMe.ts | const SELL_FOR_ME_TITLE = "Help me list my things to sell"; | const SELL_FOR_ME_TITLE = "Help me list my things to sell, please";
 * SHO-024: the member's own estate-sale shop is not offered back to them.
 * @mutate src/components/declutter/SellItForMe.tsx | (shops.data ?? []).filter((s) => !myShop.data \|\| s.id !== myShop.data) | (shops.data ?? [])
 * Audit 10-30 #14: a reload keeps what was typed; the template only fills an empty start.
 * @mutate src/pages/post-job/useJobFormEffects.ts |     setDescription(kept?.description \|\| p.description); |     setDescription(p.description);
 */
import { describe, expect, it, vi, beforeEach } from "vitest";
// FTU-1232: the sell screen records its steps; never sent from a unit test.
vi.mock("@/lib/analytics", async (orig) => ({ ...(await orig<object>()), track: () => {} }));
import { act, fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";

const state = vi.hoisted(() => ({
  switches: { declutter: true, shops: true } as Record<string, boolean>,
  shops: [] as unknown[],
  browseCalls: [] as unknown[],
  fail: false,
  underAge: false,
  explained: [] as string[],
  myShop: null as string | null,
}));

vi.mock("@/hooks/useFeature", () => ({ useFeature: (k: string) => !!state.switches[k] }));
vi.mock("@/hooks/useAgeGate", () => ({
  useAgeGate: () => ({
    underAge: state.underAge,
    explain: (kind: string) => { state.explained.push(kind); },
    gatedProps: (kind: string) => (state.underAge ? { "aria-disabled": true, "data-age-gated": kind } : {}),
  }),
}));
vi.mock("./useDeclutterOrigin", () => ({ useDeclutterOrigin: () => ({ origin: { status: "ready", lat: 30.45, lng: -91.15 } }) }));
vi.mock("@/lib/shops/api", () => ({
  browseShops: async (args: unknown) => {
    state.browseCalls.push(args);
    if (state.fail) throw Object.assign(new Error("Failed to fetch"), { userMessage: "We couldn't reach Louisiana Helpr. Try again." });
    return state.shops;
  },
  fetchShopCategories: async () => [
    { slug: "declutter_estate_sales", group_slug: "home_services", group_label: "Home services", label: "Declutter and estate sale services", position: 211 },
  ],
  shopPhotoUrl: (p: string) => `https://x/${p}`,
  fetchMyShopId: async () => state.myShop,
}));
const talk = vi.hoisted(() => ({ opened: [] as string[] }));
vi.mock("@/lib/shops/talk", () => ({
  openShopTalk: async (shopId: string) => { talk.opened.push(shopId); return "00000000-0000-4000-8000-0000000000aa"; },
}));

import { SellItForMeEntry } from "./SellItForMe";
import { buildSellForMePrefill, SELL_FOR_ME_NO_ACCOUNT_LINE, sellForMePostJobPath } from "@/lib/declutter/sellForMe";
import { JOB_CATEGORY_LABELS, JOB_CATEGORY_VALUES } from "@/lib/jobCategories";
import { isLaborTaxable } from "@/lib/salesTax";
import { HELPR_LIST_ROWS } from "./HelprListExplainSheet";

function shop(id: string, name: string) {
  return { id, name, category: "declutter_estate_sales", area_label: "Baton Rouge", miles: 3, rating: null, review_count: 0, logo_ref: null, paused: false, badges: null };
}

function Where() {
  const loc = useLocation();
  return <p data-testid="where">{loc.pathname + loc.search}</p>;
}

function show() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter initialEntries={["/declutter?tab=selling"]}>
      <QueryClientProvider client={qc}>
        <Routes>
          <Route path="/declutter" element={<SellItForMeEntry />} />
          <Route path="/post-job" element={<Where />} />
          <Route path="/shops/:id" element={<Where />} />
        </Routes>
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

const open = () => fireEvent.click(screen.getByTestId("sell-it-for-me-entry"));

describe("Sell it for me: the entry", () => {
  beforeEach(() => {
    state.switches = { declutter: true, shops: true };
    state.shops = [];
    state.browseCalls = [];
    state.fail = false;
  });

  it("shows the plain-words entry while Declutter is on", () => {
    show();
    const entry = screen.getByTestId("sell-it-for-me-entry");
    expect(entry).toHaveTextContent("Get help selling");
    expect(entry).toHaveTextContent("Hire a local Helpr or ask a local business.");
  });

  it("is not there when the declutter switch is off for the viewer", () => {
    state.switches.declutter = false;
    show();
    expect(screen.queryByTestId("sell-it-for-me-entry")).toBeNull();
  });

  it("is reachable from the Selling tab (with the listings, so the empty state shows it) and sits on Sell an item for a new listing", () => {
    const home = blankComments(readFileSync(join(process.cwd(), "src/components/declutter/DeclutterHomeView.tsx"), "utf8"));
    // Owner 2026-10-30: under the listings, "More ways to sell" is ONE row to the sell chooser (so the empty state shows
    // it too), whose "Have a Helpr list it for me" is this option A (src/components/declutter/declutterSellChooser.test.tsx).
    expect(home).toMatch(/<MyListingsView userId=\{userId\} haulOn=\{haulOn\} search=\{search\} onClearSearch=\{onClearSearch\} \/>[\s\S]{0,600}?<SellChooserEntry movingOutOn=\{movingOutOn\} \/>/);
    // A NEW listing is the one screen (owner 2026-10-29); a saved draft keeps the step form, without the entry.
    const sell = blankComments(readFileSync(join(process.cwd(), "src/components/declutter/SellOneScreen.tsx"), "utf8"));
    expect(sell).toMatch(/<SellItForMeEntry \/>/);
    const steps = blankComments(readFileSync(join(process.cwd(), "src/components/declutter/DeclutterSellView.tsx"), "utf8"));
    expect(steps).not.toMatch(/<SellItForMeEntry/);
  });
});

describe("Sell it for me: A, hire a Helpr", () => {
  beforeEach(() => {
    state.switches = { declutter: true, shops: true };
    state.shops = [];
    state.browseCalls = [];
    state.underAge = false;
    state.explained = [];
  });

  it("under 18 the Helpr choice is greyed and only says why (Q1586)", async () => {
    state.underAge = true;
    show();
    open();
    const hire = await screen.findByTestId("sell-for-me-hire-helpr");
    expect(hire).toHaveAttribute("data-age-gated", "post");
    fireEvent.click(hire);
    expect(state.explained).toEqual(["post"]);
    expect(screen.queryByTestId("where")).toBeNull();
  });

  // FTUD-108 (audit 12-11): the hire choice opened a second sheet over this one; how it works now folds open here.
  // @mutate src/components/declutter/SellItForMe.tsx |     setExplaining(true);\n  }; |     close(false);\n    setExplaining(true);\n  };
  it("FTUD-108: how hiring works folds open inside the same sheet", async () => {
    show();
    open();
    fireEvent.click(await screen.findByTestId("sell-for-me-hire-helpr"));
    const sheet = await screen.findByTestId("sell-it-for-me-sheet");
    expect(sheet.querySelector("[data-helpr-explain]")).not.toBeNull();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(await screen.findByTestId("sell-for-me-hire-helpr")).toBeInTheDocument();
  });

  it("opens Post a job pre-filled for a Declutter Help job", async () => {
    show();
    open();
    fireEvent.click(await screen.findByTestId("sell-for-me-hire-helpr"));
    // Audit 10-30 #1: the explanation first, then the job.
    fireEvent.click(await screen.findByRole("button", { name: "Post the job" }));
    expect(await screen.findByTestId("where")).toHaveTextContent("/post-job?sellForMe=1");
    expect(sellForMePostJobPath()).toBe("/post-job?sellForMe=1");
  });

  it("the pre-fill is a real category, a title that fits, and the no-account template", () => {
    const p = buildSellForMePrefill();
    expect(p.category).toBe("declutter_help");
    expect(JOB_CATEGORY_VALUES).toContain(p.category);
    expect(JOB_CATEGORY_LABELS.declutter_help).toBe("Clearing out stuff");
    // public.jobs CHECKs (Q782): title <= 32, description <= 1000 code points.
    expect(Array.from(p.title).length).toBeLessThanOrEqual(32);
    expect(p.title).toBe("Help me list my things to sell");
    expect(Array.from(p.description).length).toBeLessThanOrEqual(1000);
    for (const ask of ["How many items", "Rough size"]) expect(p.description).toContain(ask);
    // POST-H3 (owner 10-31): no "handle pickups" line.
    expect(p.description).not.toMatch(/pickups/i);
    expect(p.description).toContain(SELL_FOR_ME_NO_ACCOUNT_LINE);
    expect(SELL_FOR_ME_NO_ACCOUNT_LINE).toBe("You take the photos and write the listings in the app, on my account; I approve each one before it goes on sale.");
  });

  it("Declutter Help is untaxed, like errands and cleaning", () => {
    expect(isLaborTaxable("declutter_help")).toBe(false);
    expect(isLaborTaxable("errands")).toBe(false);
  });
});

describe("Sell it for me: B, ask a local business", () => {
  beforeEach(() => {
    state.switches = { declutter: true, shops: true };
    state.shops = [];
    state.browseCalls = [];
    state.fail = false;
  });

  it("lists nearby shops in the declutter category on the Shops card; Request a quote opens that shop's chat with the quote line", async () => {
    state.shops = [shop("s1", "Bayou Consignment"), shop("s2", "Red Stick Estate Sales")];
    show();
    open();
    const cards = await screen.findAllByTestId("sell-for-me-shop");
    expect(cards).toHaveLength(2);
    expect(state.browseCalls[0]).toMatchObject({ category: "declutter_estate_sales", lat: 30.45, lng: -91.15 });
    const first = within(cards[0]);
    expect(first.getByText("Bayou Consignment")).toBeInTheDocument();
    expect(cards[0].querySelector("[data-shop-card]")?.getAttribute("href")).toBe("/shops/s1");
    const ask = first.getByTestId("sell-for-me-request-quote");
    expect(ask).not.toHaveAttribute("aria-disabled");
    expect(first.queryByText("Coming soon")).toBeNull();
    talk.opened = [];
    fireEvent.click(ask);
    // The member's one chat with THAT shop, opened over its page with the quote line started (ShopTalk quoteDraft).
    expect(await screen.findByTestId("where")).toHaveTextContent("/shops/s1?talk=00000000-0000-4000-8000-0000000000aa&ask=quote");
    expect(talk.opened).toEqual(["s1"]);
  });

  it("SHO-024: the member's own shop is left out (its Request a quote could only say 'This is your own shop.')", async () => {
    state.myShop = "s1";
    state.shops = [shop("s1", "My Own Estate Sales"), shop("s2", "Red Stick Estate Sales")];
    show();
    open();
    // The shops are read first (the cards are there), THEN the own shop's absence is asserted (waitForEmptyIsVacuous).
    const cards = await screen.findAllByTestId("sell-for-me-shop");
    expect(screen.queryByText("My Own Estate Sales")).toBeNull();
    expect(cards).toHaveLength(1);
    expect(within(cards[0]).getByText("Red Stick Estate Sales")).toBeInTheDocument();
    state.myShop = null;
  });

  // DEC-567: six stacked shops ran past a phone screen. The sheet shows three, then "See all on Shops" in that group;
  // only the tapped quote pill says it is opening.
  // @mutate src/components/declutter/SellItForMe.tsx | const MAX_SHOPS = 3; | const MAX_SHOPS = 6;
  // @mutate src/components/declutter/SellItForMe.tsx | aria-busy={ask.isPending && ask.variables === s.id} | aria-busy={ask.isPending}
  it("DEC-567: at most 3 businesses, then See all on Shops in their group; a short list has no link", async () => {
    state.shops = ["a", "b", "c", "d", "e", "f"].map((k) => ({ ...shop(`s-${k}`, `Shop ${k}`), group_slug: "home_services" }));
    const { unmount } = show();
    open();
    const cards = await screen.findAllByTestId("sell-for-me-shop");
    expect(cards).toHaveLength(3);
    expect(screen.getByTestId("sell-for-me-see-all")).toHaveAttribute("href", "/shops?group=home_services");
    expect(screen.getByTestId("sell-for-me-see-all")).toHaveTextContent("See all on Shops");
    unmount();
    state.shops = [shop("s1", "Bayou Consignment"), shop("s2", "Red Stick Estate Sales"), shop("s3", "Third Shop")];
    show();
    open();
    expect(await screen.findAllByTestId("sell-for-me-shop")).toHaveLength(3);
    expect(screen.queryByTestId("sell-for-me-see-all")).toBeNull();
  });

  it("DEC-567: only the tapped Request a quote pill says Opening", async () => {
    state.shops = [shop("s1", "Bayou Consignment"), shop("s2", "Red Stick Estate Sales")];
    let release: (v: string) => void = () => {};
    const pending = new Promise<string>((r) => { release = r; });
    const talkMod = await import("@/lib/shops/talk");
    const spy = vi.spyOn(talkMod, "openShopTalk").mockImplementation(() => pending);
    show();
    open();
    const cards = await screen.findAllByTestId("sell-for-me-shop");
    fireEvent.click(within(cards[1]).getByTestId("sell-for-me-request-quote"));
    expect(await within(cards[1]).findByText("Opening…")).toBeInTheDocument();
    expect(within(cards[1]).getByTestId("sell-for-me-request-quote")).toHaveAttribute("aria-busy", "true");
    expect(within(cards[0]).getByTestId("sell-for-me-request-quote")).toHaveTextContent("Request a quote");
    expect(within(cards[0]).getByTestId("sell-for-me-request-quote")).toHaveAttribute("aria-busy", "false");
    release("00000000-0000-4000-8000-0000000000aa");
    spy.mockRestore();
  });

  // Audit 11-30 #86 (sell-forme-375-1.png): with none, "Or ask a local business" sat over an empty card; now the section
  // is not drawn at all, and the Helpr is the sheet's one choice.
  // @mutate src/components/declutter/SellItForMe.tsx |   if (!loading && !shops.isError && list.length === 0) return null; |   void 0;
  it("no businesses yet: no business section at all, and the sheet has ONE way to hire a Helpr (deep audit #34)", async () => {
    show();
    open();
    const sheet = await screen.findByTestId("sell-it-for-me-sheet");
    // Wait for the DATA (the shops read answered, waitForEmptyIsVacuous), then assert the section is gone.
    await waitFor(() => expect(state.browseCalls).toHaveLength(1));
    await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
    expect(screen.queryByRole("status", { name: "Loading businesses" })).toBeNull();
    expect(screen.queryByTestId("sell-for-me-businesses")).toBeNull();
    expect(screen.queryByText("Ask a local business")).toBeNull();
    expect(within(sheet).getAllByRole("button", { name: /hire a( local)? helpr/i })).toHaveLength(1);
    fireEvent.click(screen.getByTestId("sell-for-me-hire-helpr"));
    fireEvent.click(await screen.findByRole("button", { name: "Post the job" }));
    expect(await screen.findByTestId("where")).toHaveTextContent("/post-job?sellForMe=1");
  });

  it("a failed read is an error with Try again, never 'none yet'", async () => {
    state.fail = true;
    show();
    open();
    expect(await screen.findByText("We couldn't load businesses.")).toBeInTheDocument();
    expect(screen.queryByTestId("sell-for-me-no-businesses")).toBeNull();
  });

  it("with the shops switch off: only the Helpr choice, and shops are never asked for", async () => {
    state.switches.shops = false;
    state.shops = [shop("s1", "Bayou Consignment")];
    show();
    open();
    // FTU-0843: the one Get help selling sheet always opens; with Shops off it holds only the Helpr choice.
    fireEvent.click(await screen.findByTestId("sell-for-me-hire-helpr"));
    expect(await screen.findByRole("button", { name: "Post the job" })).toBeInTheDocument();
    expect(screen.queryByTestId("sell-for-me-businesses")).toBeNull();
    expect(state.browseCalls).toHaveLength(0);
  });
});

const noop = () => {};
/** Every param the effects read, on an empty form; `over` holds the setters a test watches. */
const effectParams = (over: Record<string, unknown>) => ({
  searchParams: new URLSearchParams("sellForMe=1"),
        profile: null,
        flushDraft: noop,
        saveDraft: noop,
        setOnboardingFeeCents: noop,
        setOpenJobCount: noop,
        setOnboardingFeePaid: noop,
        setStreetAddress: noop,
        setCity: noop,
        setAddrState: noop,
        setZipCode: noop,
        setBudget: noop,
        setEstimatedHours: noop,
        setSpecialRequirements: noop,
        setIsRecurring: noop,
        setRecurrenceInterval: noop,
        setParish: noop,
        setOfferToHelperId: noop,
        setOfferToHelperName: noop,
        title: "",
        description: "",
        category: "",
        streetAddress: "",
        city: "",
        addrState: "",
        zipCode: "",
        dateNeeded: "",
        startTime: "",
        estimatedHours: "",
        budget: "",
        specialRequirements: "",
        isRecurring: false,
        recurrenceInterval: "weekly",
        recurrenceEndDate: "",
        isFlexibleSchedule: false,
        isUrgent: false,
        urgentFee: "",
        isGroupJob: false,
        helpersNeeded: "1",
        credentialTier: 0,
        includeMaterials: false,
        materialsNote: "",
        offerToHelperId: null,
  ...over,
});

describe("Post a job reads ?sellForMe=1", () => {
  it("skips the entry screen and pre-fills category, title and description", async () => {
    const form = blankComments(readFileSync(join(process.cwd(), "src/pages/post-job/usePostJobForm.ts"), "utf8"));
    expect(form).toMatch(/const skipEntry = !!\(searchParams\.get\(SELL_FOR_ME_PARAM\) \|\|/);
    vi.resetModules();
    vi.doMock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: null, isReady: false }) }));
    vi.doMock("@/integrations/supabase/client", () => ({
      supabase: { rpc: () => Promise.resolve({ data: null, error: null }), from: () => ({}) },
    }));
    const { useJobFormEffects } = await import("@/pages/post-job/useJobFormEffects");
    const set = { category: "", title: "", description: "" };
    renderHook(() =>
      useJobFormEffects(effectParams({
        setTitle: (v: string) => { set.title = v; },
        setDescription: (v: string) => { set.description = v; },
        setCategory: (v: string) => { set.category = v; },
      }) as never),
    );
    expect(set).toEqual(buildSellForMePrefill());
  });

  it("#14: a reload puts back what was typed, not the template", async () => {
    const { useJobFormEffects } = await import("@/pages/post-job/useJobFormEffects");
    localStorage.setItem("helpr_draft_job", JSON.stringify({ title: "Help with my garage", description: "EDITED about 12 items", category: "declutter_help", savedAt: Date.now() }));
    const set = { setCategory: vi.fn(), setTitle: vi.fn(), setDescription: vi.fn() };
    renderHook(() => useJobFormEffects(effectParams(set) as never));
    expect(set.setCategory).toHaveBeenLastCalledWith("declutter_help");
    expect(set.setTitle).toHaveBeenLastCalledWith("Help with my garage");
    expect(set.setDescription).toHaveBeenLastCalledWith("EDITED about 12 items");
    localStorage.removeItem("helpr_draft_job");
  });

  it("#14: a kept draft from another kind of job never fills this one", async () => {
    const { useJobFormEffects } = await import("@/pages/post-job/useJobFormEffects");
    localStorage.setItem("helpr_draft_job", JSON.stringify({ title: "Mow my lawn", description: "Front and back", category: "yard_work", savedAt: Date.now() }));
    const set = { setCategory: vi.fn(), setTitle: vi.fn(), setDescription: vi.fn() };
    renderHook(() => useJobFormEffects(effectParams(set) as never));
    expect(set.setDescription).toHaveBeenLastCalledWith(buildSellForMePrefill().description);
    localStorage.removeItem("helpr_draft_job");
  });
});

// Audit 11-10 F325 (High): the explain sheet said "post the listings from your own account. A Helpr never gets into
// your account" while the job it prefills says the Helpr writes them "on my account" for the seller to approve (owner
// POST-H3). Both now say the same true thing.
// @mutate src/lib/i18n/enSellForm.ts | "sf.hl.r2Line": "Be there, and approve each listing before it goes on sale. | "sf.hl.r2Line": "Be there, and post the listings from your own account. A Helpr never gets into your account. Approve each listing before it goes on sale.
describe("F325: the explain sheet and the prefilled job agree on who writes the listings", () => {
  it("the sheet says the seller approves what the Helpr writes, never that the seller posts them alone", () => {
    const youDo = HELPR_LIST_ROWS.find((r) => r.title === "What you do")?.line ?? "";
    expect(HELPR_LIST_ROWS.length).toBeGreaterThan(3);
    expect(youDo).toMatch(/approve each listing/);
    expect(youDo).not.toMatch(/from your own account|never gets into your account/);
    expect(SELL_FOR_ME_NO_ACCOUNT_LINE).toMatch(/I approve each one/);
  });
});
