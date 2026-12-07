/**
 * Fix queue 12-03 Q3-26 (Shops: PublicShopView, ShopEditView, the no-shop dashboard).
 *
 * FTU-0884 (merged FTU-1593, FTU-0889): while Shops is not open to everyone a guest on a shared shop link is never
 * promised ordering for signing up. The hero says ordering opens soon, offers "Join Louisiana Helpr free", says once what
 * Louisiana Helpr is (linked to /), keeps "Already a member? Sign in"; an item's sheet has a note and no "Sign up to
 * order"; the Shop policies card (its "Paying" line) waits. Once 'shops' is open to everyone the old words come back.
 * V-458, V-461: the no-shop dashboard is a short welcome (what sells, free to open, how buyers get it) with "Open a shop".
 * V-466, V-467, V-468, V-469, V-470: the open-a-shop form's category hint, what-happens-next line, "(optional)" marks, a
 * plain business-number link with its help line, and an About example with a kinder contact rule.
 *
 * @mutate src/components/shops/PublicShopView.tsx |           ) : !ordersOpen ? ( |           ) : false ? (
 * @mutate src/components/shops/PublicShopView.tsx | signupTo={ordersOpen ? `/signup?redirect=${back}` : null} | signupTo={`/signup?redirect=${back}`}
 * @mutate src/components/shops/PublicShopView.tsx |       {ordersOpen && <>\n |       {true && <>\n
 * @mutate src/components/shops/ShopDashboardView.tsx | <ShopsNotice title={tr("shb.dash.welcomeTitle")}> | <ShopsNotice title={tr("shb.dash.noShop")}>
 * @mutate src/components/shops/ShopEditView.tsx |       <p className="text-ds-11 text-muted-foreground">{t("sed.categoryHint")}</p>\n |
 * @mutate src/components/shops/ShopEditView.tsx | {!myId.data && !paused && <p | {false && <p
 * @mutate src/components/shops/ShopEditView.tsx | <legend className="text-ds-13 font-medium">{t("sed.parishes")} <OptionalMark /></legend> | <legend className="text-ds-13 font-medium">{t("sed.parishes")}</legend>
 * @mutate src/components/shops/ShopEditView.tsx |         <p className="text-ds-11 text-muted-foreground">{t("sed.sosHelp")}</p>\n |
 * @mutate src/components/shops/ShopEditView.tsx |  placeholder={t("sed.aboutPlaceholder")} |
 * @mutate src/components/shops/ShopOffersFields.tsx | <Checkbox id="shop-services" checked={form.offersQuotes} | <Checkbox id="shop-services" checked={false}
 * @mutate src/components/shops/ShopHoursFields.tsx | {t("sed.hours")} <OptionalMark /> | {t("sed.hours")}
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
const fx = vi.hoisted(() => ({ open: null as ReadonlySet<string> | null, user: null as { id: string } | null }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: fx.user, isReady: true }) }));
vi.mock("@/hooks/usePageMeta", () => ({ usePageMeta: () => undefined }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => true, useFeatureStatus: () => ({ on: true, settled: true, lastAnswer: true }) }));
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
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() } }));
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

beforeEach(() => { fx.open = null; fx.user = null; });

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
      expect(screen.getByRole("link", { name: "Sign in" }).getAttribute("href")).toBe(`/login?redirect=${encodeURIComponent(`/shops/${ID}`)}`);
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
      "Cakes, crafts, plants, gifts: anything you make or sell locally.",
      "Free to open. Payouts start with your first sale.",
      "Buyers order and message you in the app. You choose pickup or delivery.",
    ]);
    expect(screen.getByText("Once you open, orders from buyers will show up here.")).toBeTruthy();
    expect(screen.queryByText(/Its orders show here/)).toBeNull();
    expect(screen.queryByText("You don't have a shop yet.")).toBeNull();
    expect(screen.getAllByRole("button", { name: enShopsBrowse["shb.openShop"] })).toHaveLength(1);
    for (const k of ["shb.dash.welcomeTitle", "shb.dash.welcomeWhat", "shb.dash.welcomeFree", "shb.dash.welcomeHow"] as const) {
      expect(esShopsBrowse[k]).not.toBe(enShopsBrowse[k]);
    }
  });
});

describe("Q3-26 open-a-shop form", () => {
  async function form() {
    mount("/shops/mine", "/shops/mine", <ShopEditPage />);
    return screen.findByRole("button", { name: "Open my shop" });
  }

  it("V-466: Category says to pick what you mostly sell and that it can change later", async () => {
    await form();
    expect(screen.getByText("Pick what you mostly sell. You can change this later.")).toBeTruthy();
  });

  it("V-467: under Open my shop, a line says what happens next", async () => {
    const button = await form();
    const next = screen.getByTestId("shop-open-next");
    expect(next.textContent).toBe(enShopEdit["sed.openNext"]);
    expect(button.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("V-466: a service chip (Cleaning) never shows without a way to sell a service, and that way is the custom-order switch", async () => {
    await form();
    expect(screen.getByRole("radio", { name: "Cleaning" })).toBeTruthy();
    const services = screen.getByRole("checkbox", { name: /Book you for a service, like cleaning or yard work/ });
    const custom = screen.getByRole("checkbox", { name: /Ask you for something custom/ });
    expect(services.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(services);
    expect(services.getAttribute("aria-checked")).toBe("true");
    expect(custom.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(custom);
    expect(services.getAttribute("aria-checked")).toBe("false");
    expect(esShopsBrowse["shb.edit.services"]).not.toBe(enShopsBrowse["shb.edit.services"]);
    expect(esShopsBrowse["shb.edit.servicesHint"]).not.toBe(enShopsBrowse["shb.edit.servicesHint"]);
    for (const k of ["shb.edit.services", "shb.edit.servicesHint"] as const) {
      expect(enShopsBrowse[k]).not.toMatch(/—/);
      expect(esShopsBrowse[k]).not.toMatch(/—/);
    }
  });

  it("V-468: About, Parishes, Social pages and Open days and hours say (optional); name, category and town do not", async () => {
    await form();
    const marks = [...document.querySelectorAll("[data-optional-mark]")];
    expect(marks.length).toBe(4);
    // The mark is inside the About label, so the box's name says it.
    expect(screen.getByRole("textbox", { name: "About (optional)" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Open days and hours (optional)" })).toBeTruthy();
    expect(screen.getByRole("group", { name: /Parishes you serve \(optional\)/ })).toBeTruthy();
    expect(screen.getByRole("group", { name: /Social pages \(optional\)/ })).toBeTruthy();
    for (const label of ["Shop or business name", "Town or neighborhood"]) {
      expect((screen.getByLabelText(label).closest("div") as HTMLElement).querySelector("[data-optional-mark]")).toBeNull();
    }
  });

  it("V-469: the business number is a plain text link that says it is optional, who it is for and what it adds", async () => {
    await form();
    const ask = screen.getByRole("button", { name: "Add your Louisiana business number (optional)" });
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
    expect(screen.getByText("Please leave out your phone, email and website. Buyers can message you right here in the app.")).toBeTruthy();
    expect(screen.queryByText(/Shops does not allow contact details/)).toBeNull();
  });

  it("V-466 V-467 V-468 V-469 V-470: every new form word is in Spanish, with no em dash in either language", () => {
    for (const k of ["sed.optional", "sed.categoryHint", "sed.aboutPlaceholder", "sed.sosHelp", "sed.openNext", "sed.aboutHint", "sed.sosAsk"] as const) {
      expect(esShopEdit[k]).not.toBe(enShopEdit[k]);
      expect(enShopEdit[k]).not.toMatch(/—/);
      expect(esShopEdit[k]).not.toMatch(/—/);
    }
  });
});
