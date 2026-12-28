/**
 * Fix queue 12-03 Q3-26 (Shops: PublicShopView, ShopEditView, the no-shop dashboard).
 *
 * FTU-0884 (merged FTU-1593, FTU-0889): while Shops is not open to everyone a guest on a shared shop link is never
 * promised ordering for signing up. The hero says ordering opens soon, offers "Join Louisiana Helpr free", says once what
 * Louisiana Helpr is (linked to /), keeps "Already a member? Sign in"; an item's sheet has a note and no "Sign up to
 * order"; the Shop policies card (its "Paying" line) waits. Once 'shops' is open to everyone the old words come back.
 * V-458, V-461: the no-shop dashboard is a short welcome (what sells, what it costs, how buyers get it, how the shop is
 * paid) with "Open a shop". The setup fee is named only when it is really due (known, unpaid, identity_check on).
 * V-466, V-467, V-468, V-469, V-470: the open-a-shop form's category hint, what-happens-next line, "(optional)" marks, a
 * plain business-number link with its help line, and an About example with a kinder contact rule.
 *
 * @mutate src/components/shops/PublicShopView.tsx |           ) : !ordersOpen ? ( |           ) : false ? (
 * @mutate src/components/shops/PublicShopView.tsx | signupTo={!signedIn && ordersOpen ? `/signup?redirect=${back}` : null} | signupTo={!signedIn ? `/signup?redirect=${back}` : null}
 * @mutate src/components/shops/PublicShopView.tsx |       {ordersOpen && <>\n |       {true && <>\n
 * @mutate src/components/shops/ShopDashboardView.tsx | <ShopsNotice title={tr("shb.dash.welcomeTitle")} empty> | <ShopsNotice title={tr("shb.dash.noShop")} empty>
 * @mutate src/components/shops/ShopEditView.tsx |       <p className="text-ds-11 text-muted-foreground">{t("sed.categoryHint")}</p>\n |
 * @mutate src/components/shops/ShopEditView.tsx | {!myId.data && !paused && <p | {false && <p
 * @mutate src/components/shops/ShopParishesField.tsx | <legend className={SHOP_FORM_LEGEND}>{t("sed.parishes")} <OptionalMark /></legend> | <legend className={SHOP_FORM_LEGEND}>{t("sed.parishes")}</legend>
 * @mutate src/components/shops/ShopEditView.tsx |         <p className="text-ds-11 text-muted-foreground">{t("sed.sosHelp")}</p>\n |
 * @mutate src/components/shops/ShopEditView.tsx |  placeholder={t("sed.aboutPlaceholder")} |
 * @mutate src/components/shops/ShopOffersFields.tsx | {t("shb.edit.quotesServicesHint")} | {t("shb.edit.quotesHint")}
 * @mutate src/components/shops/ShopDashboardView.tsx | {` ${tr("shb.dash.welcomeCardFee")}`} | {""}
 * @mutate src/hooks/useSellerSetupFeeDue.ts | due: known && cents > 0 && idCheck.settled && idCheck.on, | due: known && cents > 0,
 * @mutate src/components/shops/ShopDashboardView.tsx |         <li>{tr(setupPaused ? "shb.dash.welcomePaidPaused" : "shb.dash.welcomePaid")}</li>\n |
 * @mutate src/components/shops/ShopHoursFields.tsx | {t("sed.hoursLegend")} <OptionalMark /> | {t("sed.hoursLegend")}
 * V-464: without "storefront" ticked the open days fold to one line ("Monday to Friday, 9 AM to 5 PM") with a Change
 * button; ticking storefront, tapping Change, or a problem with the hours shows the day rows.
 * @mutate src/components/shops/ShopHoursFields.tsx |   if (!storefront && !showDays && !errors.hours) { |   if (false) {
 * @mutate src/components/shops/ShopHoursFields.tsx |     if (prevOpen && last && last.opens === h.opens && last.closes === h.closes) last.days.push(d); |     if (prevOpen && last) last.days.push(d);
 * @mutate src/components/shops/ShopEditView.tsx | <Label htmlFor="shop-about">{t("sed.about")} <OptionalMark /></Label> | <Label htmlFor="shop-about">{t("sed.about")}</Label><OptionalMark />
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { enShopEdit } from "@/lib/i18n/enShopEdit";
import { esShopEdit } from "@/lib/i18n/esShopEdit";
import { enShopsBrowse } from "@/lib/i18n/enShopsBrowse";
import { esShopsBrowse } from "@/lib/i18n/esShopsBrowse";

const ID = "00000000-0000-4000-8000-00000000a326";
const fx = vi.hoisted(() => ({ open: null as ReadonlySet<string> | null, user: null as { id: string } | null, fee: 0, feeKnown: true, idOn: true }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/userRealtimeBus", () => ({ subscribeUserRealtime: () => () => {} })); // SHO-267: the Shops live refresh opens no channel here
// SHO-278: the Shops views follow new notices on the realtime bus; these screens test the cards, not the bus.
vi.mock("@/lib/shops/useShopOrdersFollowNotices", () => ({ useShopOrdersFollowNotices: () => undefined }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: fx.user, isReady: true }) }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => undefined }));
vi.mock("@/hooks/useFeature", () => ({
  useFeature: () => true,
  useFeatureStatus: (key: string) => {
    const on = key === "identity_check" ? fx.idOn : true;
    return { on, settled: true, lastAnswer: on };
  },
}));
vi.mock("@/hooks/useFirstPayoutFee", async (orig) => ({
  ...(await orig<typeof import("@/hooks/useFirstPayoutFee")>()),
  useFirstPayoutFeeCents: () => fx.fee,
  useFirstPayoutFeeKnown: () => fx.feeKnown,
}));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: { parish: null, onboarding_fee_paid: true }, isLoading: false }) }));
vi.mock("@/components/AppPage", () => ({
  default: ({ title, children }: { title: string; children: ReactNode }) => <main><h1>{title}</h1>{children}</main>,
}));
vi.mock("@/components/landing/useSectionsOpen", async (orig) => ({
  ...(await orig<typeof import("@/components/landing/useSectionsOpen")>()),
  useOpenToEveryoneAnswer: () => fx.open,
}));
vi.mock("@/components/shops/ShopFaqs", () => ({ default: () => null }));
vi.mock("@/components/shops/ShopPolicies", () => ({ default: () => <section data-testid="shop-policies">Paying</section> }));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());
vi.mock("@/lib/toastPolicy", () => ({ confirmConsequential: vi.fn() }));
vi.mock("@/lib/shops/publicShop", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/publicShop")>()),
  fetchPublicShop: async () => ({
    id: ID, name: "TEST Mae's Bakery", about: "", category: "bakery", category_label: "Bakery and cakes", group_label: null,
    parishes_served: [], area_label: "Broussard", storefront: false, offers_selling: true, offers_quotes: false,
    badges: { id_checked: false, licensed: false, insured: false, registered: false, permit: false },
    rating: null, review_count: 0, hours: [], photos: [],
    items: [{ id: "i1", shop_id: "x", kind: "made", subtype: "candles", status: "live", title: "Soy candle", description: "About Soy candle",
      price_cents: 1800, lead_time_days: 2, stock_count: null, home_kitchen: false, photos: [], has_options: false }],
  }),
}));
vi.mock("@/lib/shops/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/api")>()),
  fetchMyShopId: async () => null,
  fetchOwnShopIdWhilePaused: async () => null,
  fetchShopCategories: async () => [
    { slug: "bakery", label: "Bakery and cakes", group_slug: "food_to_order", group_label: "Food to order" },
    { slug: "cleaning", label: "Cleaning", group_slug: "services", group_label: "Services" },
  ],
}));

import PublicShopView from "@/components/shops/PublicShopView";
import ShopEditPage from "@/pages/shops/ShopEditPage";
import ShopDashboardView from "@/components/shops/ShopDashboardView";
import { hoursSummary } from "@/components/shops/ShopHoursFields";
import { t as tr } from "@/lib/i18n/language";

function mount(path: string, route: string, el: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes><Route path={route} element={el} /></Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => { fx.open = null; fx.user = null; fx.fee = 0; fx.feeKnown = true; fx.idOn = true; });

describe("Q3-26 shared shop link for a guest", () => {
  it.each([["no answer yet", null], ["Shops not open to everyone", new Set<string>(["declutter"])]])(
    "FTU-0884 FTU-1593 FTU-0889: %s: no sign-up promise, Join free, what Louisiana Helpr is, Sign in kept, no Paying card",
    async (_label, open) => {
      fx.open = open;
      mount(`/s/${ID}`, "/s/:id", <PublicShopView />);
      const join = await screen.findByRole("link", { name: "Join Louisiana Helpr free" });
      expect(join.getAttribute("href")).toBe("/signup");
      expect(screen.queryByRole("link", { name: "Sign up to order or message" })).toBeNull();
      expect(screen.getByText("Ordering from shops opens to everyone soon.")).toBeTruthy();
      expect(screen.getByRole("link", { name: "Louisiana Helpr" }).getAttribute("href")).toBe("/");
      expect(document.querySelector("[data-public-shop-guest-soon]")?.textContent).toContain("hire help, find work, or buy and sell. One account, real neighbors.");
      expect(screen.getByRole("link", { name: "Log in" }).getAttribute("href")).toBe(`/login?redirect=${encodeURIComponent(`/shops/${ID}`)}`);
      expect(screen.queryByTestId("shop-policies")).toBeNull();
      // An item's sheet: a note, never a "Sign up to order" button.
      fireEvent.click(screen.getByRole("button", { name: "Soy candle" }));
      await screen.findByText("About Soy candle");
      expect(screen.queryByRole("button", { name: "Sign up to order" })).toBeNull();
      expect(document.querySelector("[data-public-item-soon]")?.textContent).toBe("Ordering from shops opens to everyone soon.");
    },
  );

  it("FTU-0884: once Shops is open to everyone the sign-up words, the item's Sign up to order and the Paying card come back", async () => {
    fx.open = new Set(["shops"]);
    mount(`/s/${ID}`, "/s/:id", <PublicShopView />);
    expect(await screen.findByRole("link", { name: "Sign up to order or message" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Join Louisiana Helpr free" })).toBeNull();
    expect(screen.getByTestId("shop-policies")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Soy candle" }));
    expect(await screen.findByRole("button", { name: "Sign up to order" })).toBeTruthy();
  });

  it("FTU-0884: the new guest words are in English and Spanish", () => {
    for (const k of ["shb.pub.join", "shb.pub.whatIsBefore", "shb.pub.whatIsAfter"] as const) {
      expect(enShopsBrowse[k].length).toBeGreaterThan(1);
      expect(esShopsBrowse[k].length).toBeGreaterThan(1);
      expect(esShopsBrowse[k]).not.toBe(enShopsBrowse[k]);
    }
  });
});

describe("Q3-26 no-shop dashboard", () => {
  it.each([true, false])("V-458 V-461: embedded=%s is a short welcome with what, cost and how, and one Open a shop", async (embedded) => {
    mount("/shops/dashboard", "/shops/dashboard", <ShopDashboardView embedded={embedded} />);
    // The loading placeholder is the same panel, hidden from assistive tech; the settled one is what a reader gets.
    const points = (await screen.findAllByRole("listitem")).map((li) => li.textContent);
    expect(screen.getByText("Sell what you make to neighbors near you")).toBeTruthy();
    expect(points).toEqual([
      // SMA-07: only what a shop can list, and where the bank really is.
      "Cakes, crafts, candles, gifts: things you make or grow, or a service you do.",
      "Free to open, and you keep the full price you set. If you cancel an order after you accept it, the card cost comes out of your next payout.",
      "Buyers order and message you in the app. You choose pickup or delivery.",
      "We send your money to your bank after the buyer gets their order. You add your bank in You > Money after your first sale.",
    ]);
    expect(points.join(" ")).not.toMatch(/Payouts start with your first sale/);
    expect(screen.getByText("Once you open, orders from buyers will show up here.")).toBeTruthy();
    expect(screen.queryByText(/Its orders show here/)).toBeNull();
    expect(screen.queryByText("You don't have a shop yet.")).toBeNull();
    expect(screen.getAllByRole("button", { name: enShopsBrowse["shb.openShop"] })).toHaveLength(1);
    for (const k of ["shb.dash.welcomeTitle", "shb.dash.welcomeWhat", "shb.dash.welcomeHow", "shb.dash.welcomeKeep", "shb.dash.welcomeSetupFee", "shb.dash.welcomeCardFee", "shb.dash.welcomePaid"] as const) {
      expect(esShopsBrowse[k]).not.toBe(enShopsBrowse[k]);
      expect(enShopsBrowse[k]).not.toMatch(/—/);
      expect(esShopsBrowse[k]).not.toMatch(/—/);
    }
    expect(esShopsBrowse["shb.dash.welcomeSetupFee"]).toContain("{fee}");
  });

  it("V-458 V-461: an owed setup fee is named at the platform's live amount, from the first payout", async () => {
    fx.fee = 250;
    mount("/shops/dashboard", "/shops/dashboard", <ShopDashboardView embedded={false} />);
    const feeNodes = await screen.findAllByTestId("shop-welcome-fees");
    const fees = feeNodes[feeNodes.length - 1];
    expect(fees.textContent).toContain("A one-time $2.50 account setup fee comes out of your first payout.");
    expect(fees.textContent).toContain("you keep the full price you set");
    expect(fees.textContent).toContain("the card cost comes out of your next payout");
    // Members never read a fee name (membersSeeNoFeeWords, owner 2026-10-25); Shops has no service-fee exception.
    expect(fees.textContent).not.toMatch(/service fee|card fee/);
  });

  it.each([
    ["already paid or none due", { fee: 0, feeKnown: true, idOn: true }],
    ["fee not known yet", { fee: 200, feeKnown: false, idOn: true }],
    ["identity_check switch off (the server takes no setup fee)", { fee: 200, feeKnown: true, idOn: false }],
  ])("V-458 V-461: %s: no setup fee is promised", async (_label, st) => {
    Object.assign(fx, st);
    mount("/shops/dashboard", "/shops/dashboard", <ShopDashboardView embedded={false} />);
    const feeNodes = await screen.findAllByTestId("shop-welcome-fees");
    const fees = feeNodes[feeNodes.length - 1];
    expect(fees.textContent).not.toMatch(/setup fee/);
    expect(fees.textContent).toContain("you keep the full price you set");
  });
});

describe("Q3-26 open-a-shop form", () => {
  async function form() {
    mount("/shops/mine", "/shops/mine", <ShopEditPage />);
    return screen.findByRole("button", { name: "Open my shop" });
  }

  it("V-466: Category says to pick what you mostly sell and that it can change later", async () => {
    await form();
    expect(screen.getByText("Buyers browse shops by this. Pick what you mostly sell; you can change it later.")).toBeTruthy();
  });

  it("V-467: under Open my shop, a line says what happens next", async () => {
    const button = await form();
    const next = screen.getByTestId("shop-open-next");
    expect(next.textContent).toBe(enShopEdit["sed.openNext"]);
    expect(button.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("V-466: a service chip (Cleaning) shows with the existing boxes naming services, and no second box for one setting", async () => {
    await form();
    expect(screen.getByRole("radio", { name: "Cleaning" })).toBeTruthy();
    expect(screen.getByText("Buyers browse shops by this. Pick what you mostly sell; you can change it later.")).toBeTruthy();
    // A set-price service is on the price list; a job with no set price is the custom box, whose hint names services.
    expect(screen.getByRole("checkbox", { name: /Buy from your price list/ })).toBeTruthy();
    const custom = screen.getByRole("checkbox", { name: /Ask you for something custom/ });
    expect((custom.closest("div") as HTMLElement).textContent).toContain(enShopsBrowse["shb.edit.quotesServicesHint"]);
    expect(enShopsBrowse["shb.edit.quotesServicesHint"]).toMatch(/house cleaning or a yard job/);
    expect(screen.queryByRole("checkbox", { name: /Book you for a service/ })).toBeNull();
    expect(document.getElementById("shop-services")).toBeNull();
    expect(screen.queryByText(/both turn on or off together/)).toBeNull();
    const group = custom.closest("fieldset") as HTMLElement;
    expect(group.querySelectorAll('[role="checkbox"]').length).toBe(2);
    expect(esShopsBrowse["shb.edit.quotesServicesHint"]).not.toBe(enShopsBrowse["shb.edit.quotesServicesHint"]);
    expect(enShopsBrowse["shb.edit.quotesServicesHint"]).not.toMatch(/—/);
    expect(esShopsBrowse["shb.edit.quotesServicesHint"]).not.toMatch(/—/);
  });

  it("V-468: About, Parishes, Social pages and Open days and hours say (optional); name, category and town do not", async () => {
    await form();
    const marks = [...document.querySelectorAll("[data-optional-mark]")];
    expect(marks.length).toBe(4);
    // The mark is inside the About label, so the box's name says it.
    expect(screen.getByRole("textbox", { name: "About (optional)" })).toBeTruthy();
    // Q4-75 SHO-056 renamed the legend to say what the days do.
    expect(screen.getByRole("group", { name: "Days and hours buyers can get their orders (optional)" })).toBeTruthy();
    expect(screen.getByRole("group", { name: /Parishes you serve \(optional\)/ })).toBeTruthy();
    expect(screen.getByRole("group", { name: /Social pages \(optional\)/ })).toBeTruthy();
    for (const label of ["Shop or business name", "Town or neighborhood"]) {
      expect((screen.getByLabelText(label).closest("div") as HTMLElement).querySelector("[data-optional-mark]")).toBeNull();
    }
  });

  it("V-469: the business number is a plain text link that says it is optional, who it is for and what it adds", async () => {
    await form();
    const ask = screen.getByRole("button", { name: "Registered with the Louisiana Secretary of State? Add the number (optional)" });
    expect(ask.className).toContain("link-standard");
    expect(ask.className).toContain("min-h-11");
    expect(screen.getByText(enShopEdit["sed.sosHelp"])).toBeTruthy();
    expect(enShopEdit["sed.sosHelp"]).toMatch(/Registered business/);
    expect(enShopEdit["sed.sosHelp"]).toMatch(/don't need one to open/);
    fireEvent.click(ask);
    expect(screen.getByLabelText(/Secretary of State number/)).toBeTruthy();
  });

  it("V-470: About has an example, and the contact rule says why without scolding", async () => {
    await form();
    expect(screen.getByLabelText("About (optional)").getAttribute("placeholder")).toBe(enShopEdit["sed.aboutPlaceholder"]);
    // Q4-75 SHO-053: the rule now names everything the filter refuses (social names, payment apps, "cash only").
    expect(screen.getByText(enShopEdit["sed.aboutRules"])).toBeTruthy();
    expect(screen.queryByText(/Shops does not allow contact details/)).toBeNull();
  });

  it("V-466 V-467 V-468 V-469 V-470: every new form word is in Spanish, with no em dash in either language", () => {
    for (const k of ["sed.optional", "sed.categoryHint", "sed.aboutPlaceholder", "sed.sosHelp", "sed.openNext", "sed.aboutHint", "sed.sosAsk"] as const) {
      expect(esShopEdit[k]).not.toBe(enShopEdit[k]);
      expect(enShopEdit[k]).not.toMatch(/—/);
      expect(esShopEdit[k]).not.toMatch(/—/);
    }
  });

  it("V-464: with no storefront the open days are one line with a Change button, not seven rows of times", async () => {
    await form();
    expect(screen.queryAllByTestId("shop-hours-day")).toHaveLength(0);
    expect(document.querySelectorAll('#shop-hours input[type="time"]')).toHaveLength(0);
    expect(screen.getByTestId("shop-hours-summary").textContent).toBe("Monday to Friday, 9 AM to 5 PM");
    expect(screen.getByText(enShopEdit["sed.hoursSummaryHint"])).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Change days and hours" }));
    expect(screen.getAllByTestId("shop-hours-day")).toHaveLength(7);
    expect(screen.queryByTestId("shop-hours-summary")).toBeNull();
  });

  it("V-464: ticking 'I have a storefront' shows the day rows at once", async () => {
    await form();
    fireEvent.click(document.getElementById("shop-storefront") as HTMLElement);
    expect(screen.getAllByTestId("shop-hours-day")).toHaveLength(7);
    expect(screen.queryByRole("button", { name: "Change days and hours" })).toBeNull();
  });

  it("V-464: the one-line summary groups days with the same times and says when no day is set", () => {
    const h = (open: number[], times: Record<number, [string, string]> = {}) =>
      Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, { open: open.includes(d), opens: times[d]?.[0] ?? "09:00", closes: times[d]?.[1] ?? "17:00" }]));
    expect(hoursSummary(tr, h([1, 2, 3, 4, 5]))).toBe("Monday to Friday, 9 AM to 5 PM");
    expect(hoursSummary(tr, h([1, 2, 3, 6], { 3: ["10:00", "14:30"] }))).toBe("Monday, Tuesday, 9 AM to 5 PM; Wednesday, 10 AM to 2:30 PM; Saturday, 9 AM to 5 PM");
    expect(hoursSummary(tr, h([6, 0]))).toBe("Saturday, Sunday, 9 AM to 5 PM");
    expect(hoursSummary(tr, h([]))).toBe("");
  });

  it("V-464: the new hours words are in Spanish, with no em dash in either language", () => {
    for (const k of ["sed.hoursDays", "sed.hoursSummaryHint", "sed.hoursChange", "sed.hoursNoneSet"] as const) {
      expect(esShopEdit[k]).toBeTruthy();
      expect(esShopEdit[k]).not.toBe(enShopEdit[k]);
      expect(enShopEdit[k]).not.toMatch(/—/);
      expect(esShopEdit[k]).not.toMatch(/—/);
    }
  });
});
