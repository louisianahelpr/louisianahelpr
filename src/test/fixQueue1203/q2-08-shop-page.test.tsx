/**
 * Fix queue 12-03, packet Q2-08, SHO-511 (slice 3): the rest of Shops a buyer reads and the open-a-shop / Edit my shop
 * form, rendered in Spanish. A shop's page (its policies, Report, a visitor's item sheet, Ask for a custom order,
 * Downloads and its billing step), the Shops gate's loading line, the open-a-shop form with its title, and Edit my
 * shop's sections (pickup address, permit, questions, daily limit, pause, notifications, the cancel rule and its
 * "ready early" choice) show no English sentence; English is word for word what it was; every new key has its Spanish.
 * spanishScreensUseDictionary.test.ts now lists these files, so a new English literal in them fails CI.
 *
 * @mutate src/components/shops/ShopPolicies.tsx | <ShopCard id={headId} title={t("shb.sp.policies")}>\n      <ul | <ShopCard id={headId} title="Shop policies">\n      <ul
 * @mutate src/lib/shops/faqs.ts | text: shopWords(ORDER_HOLD_TEXT) | text: ORDER_HOLD_TEXT
 * @mutate src/lib/shops/faqs.ts | label: wordInLang("shb.sp.cancelling", "Cancelling") | label: "Cancelling"
 * @mutate src/components/shops/ShopReport.tsx |         {t("shb.sp.reportShop")} |         Report this shop
 * @mutate src/components/shops/ShopReport.tsx | aria-label={t("shb.sp.reportItem", { title })} | aria-label={`Report ${title}`}
 * @mutate src/components/shops/PublicShopItemSheet.tsx | >{t("shb.sp.signUpToOrder")}</SheetPrimaryAction> | >Sign up to order</SheetPrimaryAction>
 * @mutate src/components/shops/PublicShopItemSheet.tsx | t("shb.sp.from", { price: formatItemPrice(item.price_cents) }) | `From ${formatItemPrice(item.price_cents)}`
 * @mutate src/components/shops/ShopCustomRequestSheet.tsx | <ShopCard id="shop-custom-request" title={t("shb.sp.cr.title")}> | <ShopCard id="shop-custom-request" title="Ask for a custom order">
 * @mutate src/components/shops/ShopCustomRequestSheet.tsx |             {t("shb.sp.cr.intro")}\n |             Describe what you&apos;d like. If you order the shop&apos;s price, it&apos;s paid like any other order.\n
 * @mutate src/components/shops/ShopDigitalBuy.tsx | <Label htmlFor="dl-city">{t("shb.sp.dl.city")}</Label> | <Label htmlFor="dl-city">City</Label>
 * @mutate src/components/shops/ShopDigitalBuy.tsx |     return t(setupFeeKnown ? "shb.sp.dl.pay" : "shb.sp.dl.payMaybe", vars); |     return `You pay ${vars.total} plus sales tax where you live`;
 * @mutate src/lib/shops/digitalFiles.ts | return wordInLang("shb.sp.dl.errCity", "Type your city."); | return "Type your city.";
 * @mutate src/components/shops/ShopReadyTapCancelPicker.tsx | label: shopWords(READY_TAP_CANCEL_TEXT[c].label), | label: READY_TAP_CANCEL_TEXT[c].label,
 * @mutate src/components/shops/ShopCancelPolicyPicker.tsx | label: shopWords(CANCEL_POLICY_TEXT[p].shop.label), | label: CANCEL_POLICY_TEXT[p].shop.label,
 * @mutate src/components/shops/shopsUi.tsx | <p className="sr-only" role="status">{tr("shb.sp.loading")}</p> | <p className="sr-only" role="status">Loading</p>
 * @mutate src/pages/shops/ShopEditPage.tsx | <ShopsGate title={t("shb.tab.myShop")} backTo="/shops"> | <ShopsGate title="My shop" backTo="/shops">
 * @mutate src/components/shops/ShopItemsList.tsx | aria-label={t("shb.sp.loadingItems")} | aria-label="Loading items"
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { ShopItem } from "@/lib/shops/items";
import type { PublicShop } from "@/lib/shops/publicShop";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const feature = vi.hoisted(() => ({ on: true }));
vi.mock("@/hooks/useFeature", () => ({
  useFeature: () => feature.on,
  useFeatureStatus: () => ({ on: feature.on, settled: feature.on, lastAnswer: feature.on, failed: false, tryAgain: () => undefined }),
}));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: { id: "u1" }, isReady: true }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: { parish: null, onboarding_fee_paid: true }, isLoading: false }) }));
vi.mock("@/hooks/useFirstPayoutFee", () => ({ useFirstPayoutFeeCents: () => fee.cents, useFirstPayoutFeeKnown: () => fee.known }));
const fee = vi.hoisted(() => ({ cents: 0, known: true }));
vi.mock("@/components/AppPage", () => ({
  default: ({ title, children }: { title: string; children: ReactNode }) => <main><h1>{title}</h1>{children}</main>,
}));
const toast = vi.hoisted(() => Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), dismiss: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
const shopApi = vi.hoisted(() => ({ myId: null as string | null }));
vi.mock("@/lib/shops/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/api")>()),
  fetchMyShopId: async () => shopApi.myId,
  fetchShopCategories: async () => [{ slug: "bakery", label: "Bakery and cakes", group_slug: "food_to_order", group_label: "Food to order" }],
  fetchShop: async () => ({ id: "s1", name: "Mae", paused: false, hidden: false, category: "bakery", area_label: "Broussard" }),
}));
const items = vi.hoisted(() => ({ list: [] as unknown[] }));
vi.mock("@/lib/shops/items", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/items")>()),
  fetchShopItems: async () => items.list,
  fetchDailyOrderCap: async () => null,
}));
vi.mock("@/lib/shops/orders", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/orders")>()),
  fetchCustomOrders: async () => "full_hold",
  fetchCancelPolicy: async () => "until_handover",
  fetchReadyTapCancel: async () => "from_day_before",
}));
vi.mock("@/lib/shops/faqs", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/faqs")>()),
  fetchShopPolicies: async () => ({ cancel_policy: "until_24h_before_ready", ready_tap_cancel: "from_day_before" }),
  fetchShopFaqs: async () => [],
}));
vi.mock("@/lib/shops/pickupAddress", async (orig) => ({
  ...(await orig<typeof import("@/lib/shops/pickupAddress")>()),
  fetchMyPickupAddress: async () => null,
  fetchMyPickupAddressProblem: async () => null,
}));
vi.mock("@/lib/shops/permits", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/permits")>()), fetchMyPermits: async () => [] }));

import ShopPolicies from "@/components/shops/ShopPolicies";
import { ShopReportItem, ShopReportShop } from "@/components/shops/ShopReport";
import PublicShopItemSheet from "@/components/shops/PublicShopItemSheet";
import ShopCustomRequestSheet from "@/components/shops/ShopCustomRequestSheet";
import ShopDigitalBuy from "@/components/shops/ShopDigitalBuy";
import ShopEditPage from "@/pages/shops/ShopEditPage";
import ShopPickupAddressSection from "@/components/shops/ShopPickupAddressSection";
import ShopPermitSection from "@/components/shops/ShopPermitSection";
import ShopFaqsEditor from "@/components/shops/ShopFaqsEditor";
import ShopDailyCap from "@/components/shops/ShopDailyCap";
import ShopPauseRow from "@/components/shops/ShopPauseRow";
import { ShopNotificationsRow } from "@/components/shops/ShopNotificationsRow";
import CancelPolicyPicker from "@/components/shops/ShopCancelPolicyPicker";
import { ShopsGate } from "@/components/shops/shopsUi";
import { billingAddressProblem } from "@/lib/shops/digitalFiles";
import { shopPolicyLines } from "@/lib/shops/faqs";
import { CANCEL_POLICY_TEXT, ORDER_HOLD_TEXT, READY_TAP_CANCEL_TEXT } from "@/lib/shops/orders";
import { shopWordKey } from "@/lib/shops/shopWords";
import { enShopsBrowse } from "@/lib/i18n/enShopsBrowse";
import { esShopsBrowse } from "@/lib/i18n/esShopsBrowse";
import { enShopWords } from "@/lib/i18n/enShopWords";
import { esShopWords } from "@/lib/i18n/esShopWords";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";

/** English words no Spanish sentence on these screens holds (Shops, Helpr, Louisiana and Instagram read the same). */
const ENGLISH = /(?<!\p{L})(the|your|you|shop|shops|open|name|town|hours|add|and|items?|order|orders|pickup|address|business|days?|change|save|my|what|when|loading|report|sign|policies|cancelling|paying|cancel|refund|ready|buy|download|downloads|city|state|zip|billing|continue|payment|sales|tax|ask|custom|send|need|questions?|limit|pause|notifications|permit|photos?|from|item)(?!\p{L})/iu;
const readAll = (root: ParentNode) => [
  ...[...root.querySelectorAll("*")].flatMap((el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent ?? "")),
  ...[...root.querySelectorAll("[aria-label],[placeholder],[title]")].flatMap((el) => ["aria-label", "placeholder", "title"].map((a) => el.getAttribute(a) ?? "")),
].filter((x) => ENGLISH.test(x));

const qc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const wrap = (ui: ReactNode, entry = "/shops/s1") => render(
  <QueryClientProvider client={qc()}><MemoryRouter initialEntries={[entry]}><Routes><Route path="*" element={ui} /></Routes></MemoryRouter></QueryClientProvider>,
);
const spanish = () => act(async () => { setLang("es"); await ensureLangLoaded(); });
const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const digital = { id: "d1", kind: "digital", subtype: "digital_download", status: "live", title: "Patrón", description: "", price_cents: 500,
  lead_time_days: 0, stock_count: null, home_kitchen: false, photos: [] } as unknown as ShopItem;
const publicItem = { id: "p1", title: "Vela", description: "", price_cents: 1200, subtype: "candles", has_options: true, photos: [],
  home_kitchen: false, stock_count: null, lead_time_days: 2 } as unknown as PublicShop["items"][number];

beforeEach(() => {
  feature.on = true;
  shopApi.myId = null;
  items.list = [];
  fee.cents = 0;
  fee.known = true;
});
afterEach(() => {
  cleanup();
  __resetLangForTests();
  vi.clearAllMocks();
});

describe("SHO-511: a shop's page in Spanish", () => {
  it("SHO-511: policies, Report, a visitor's item sheet, Ask for a custom order and Downloads show no English sentence", async () => {
    items.list = [digital];
    await spanish();
    wrap(<>
      <ShopPolicies shopId="s1" />
      <ShopCustomRequestSheet shopId="s1" />
      <ShopDigitalBuy shopId="s1" />
      <ShopReportShop shopId="s1" />
      <ShopReportShop shopId="s1" signedIn={false} />
      <ShopReportItem itemId="p1" title="Vela" />
    </>);
    expect(await screen.findByRole("heading", { name: "Reglas de la tienda" })).toBeTruthy();
    expect(screen.getByTestId("shop-policy-cancel").textContent).toBe("Cancelar: Cancele con devolución hasta 24 horas antes de la fecha de entrega");
    expect(screen.getByTestId("shop-policy-payment").textContent).toMatch(/^Pagar: Su tarjeta queda retenida/);
    expect(await screen.findByRole("heading", { name: "Pedir algo a la medida" })).toBeTruthy();
    expect(screen.getByLabelText("Lo que quiere").getAttribute("placeholder")).toBe("Tamaño, colores, sabores y para cuándo lo necesita");
    expect(screen.getByText("0/1000. Sin teléfonos, correos ni enlaces.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reportar esta tienda" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Inicie sesión para reportarlo" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Reportar Vela" }).textContent).toBe("Reportar");
    fireEvent.click(await screen.findByRole("button", { name: "Comprar · $5" }));
    expect(screen.getByRole("heading", { name: "Comprar “Patrón”" })).toBeTruthy();
    expect(screen.getByTestId("shop-digital-billing").textContent).toMatch(/^Comprar “Patrón”Usted paga \$5\.\d\d más el impuesto de ventas de donde vive\. .+ Su descarga aparece en Tiendas > Mis pedidos en cuanto pague\./);
    expect(screen.getByLabelText("Ciudad")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Seguir al pago" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Seguir al pago" }));
    expect(toast.error).toHaveBeenCalledWith("Escriba su calle y número.");
    expect(readAll(document.body)).toEqual([]);
  });

  it("SHO-511: a visitor's item sheet and the Shops gate's loading line", async () => {
    await spanish();
    wrap(<PublicShopItemSheet item={publicItem} signupTo="/signup" onClose={() => undefined} />);
    expect(await screen.findByRole("button", { name: "Regístrese para pedir" })).toBeTruthy();
    expect(screen.getByText("Desde $12")).toBeTruthy();
    expect(readAll(document.body)).toEqual([]);
    cleanup();

    feature.on = false;
    wrap(<ShopsGate title="Tiendas"><p>x</p></ShopsGate>);
    expect(screen.getByRole("status").textContent).toBe("Cargando");
  });
});

describe("SHO-511: open a shop and Edit my shop in Spanish", () => {
  it("SHO-511: the open-a-shop form and its title", async () => {
    await spanish();
    wrap(<ShopEditPage />, "/shops/mine");
    expect(await screen.findByRole("button", { name: "Abrir mi tienda" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Abrir una tienda");
    expect(readAll(document.body)).toEqual([]);
    cleanup();
    // While the Shops switch is still being read, the page keeps its title: "Mi tienda", with its loading line.
    feature.on = false;
    wrap(<ShopEditPage />, "/shops/mine");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Mi tienda");
    expect(screen.getByRole("status").textContent).toBe("Cargando");
  });

  it("SHO-511: Edit my shop's sections: pickup address, permit, questions, daily limit, pause, notifications, cancel rule", async () => {
    await spanish();
    wrap(<>
      <ShopPickupAddressSection />
      <ShopPermitSection userId="u1" />
      <ShopFaqsEditor shopId="s1" />
      <ShopDailyCap shopId="s1" />
      <ShopPauseRow shopId="s1" />
      <ShopNotificationsRow className="" />
      <CancelPolicyPicker shopId="s1" />
    </>, "/shops/mine");
    expect(await screen.findByText("Si marca un pedido listo antes de tiempo", { selector: "h3" })).toBeTruthy();
    expect(await screen.findByText("Marcarlo listo cuenta desde el día antes (lo normal)")).toBeTruthy();
    expect(await screen.findByText("Devolución hasta 24 horas antes de la fecha de entrega")).toBeTruthy();
    await settle();
    expect(readAll(document.body)).toEqual([]);
  });
});

describe("SHO-511: English is unchanged, and every new key has its Spanish", () => {
  it("SHO-511: English words, word for word", async () => {
    items.list = [digital];
    wrap(<>
      <ShopPolicies shopId="s1" />
      <ShopCustomRequestSheet shopId="s1" />
      <ShopDigitalBuy shopId="s1" />
      <ShopReportShop shopId="s1" signedIn={false} />
      <ShopReportItem itemId="p1" title="Fig candle" />
    </>);
    expect(await screen.findByRole("heading", { name: "Shop policies" })).toBeTruthy();
    expect(screen.getByTestId("shop-policy-payment").textContent).toBe(`Paying: ${ORDER_HOLD_TEXT}`);
    expect(await screen.findByRole("heading", { name: "Ask for a custom order" })).toBeTruthy();
    expect(screen.getByText("Describe what you'd like. If you order the shop's price, it's paid like any other order.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Report Fig candle" }).textContent).toBe("Report");
    expect(screen.getByText((_, el) => el?.tagName === "P" && el.textContent === "Something wrong with this shop? Sign in to report it")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Buy · $5" }));
    expect(screen.getByTestId("shop-digital-billing").textContent).toMatch(/You pay \$5\.\d\d plus sales tax where you live\. Includes a small Louisiana Helpr service fee\. Your download is in Shops > Orders as soon as you pay\./);
    expect(shopPolicyLines({ cancel_policy: "until_accept", ready_tap_cancel: "ends_at_tap" }).map((l) => l.label)).toEqual(["Cancelling", "Paying"]);
    expect(billingAddressProblem({ line1: "1 Main St", city: "", state: "LA", postal_code: "70508" })).toBe("Type your city.");
    expect(billingAddressProblem({ line1: "1 Main St", city: "Broussard", state: "L", postal_code: "70508" })).toBe("Type your state as two letters, like LA.");
  });

  it("SHO-511: the download's pay line keeps each setup-fee case word for word", async () => {
    items.list = [digital];
    fee.cents = 2500;
    wrap(<ShopDigitalBuy shopId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Buy · $5" }));
    expect(screen.getByTestId("shop-digital-billing").textContent).toMatch(/You pay \$30\.\d\d \(\$5\.\d\d and a \$25\.00 account setup fee, charged once per account\) plus sales tax where you live\. /);
    cleanup();
    fee.cents = 0;
    fee.known = false;
    wrap(<ShopDigitalBuy shopId="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Buy · $5" }));
    expect(screen.getByTestId("shop-digital-billing").textContent).toMatch(/You pay \$5\.\d\d plus sales tax where you live and any one-time account setup fee\. /);
  });

  it("SHO-511: every new shb.sp / shb.set.tap key and every shop-side rule sentence has its Spanish", () => {
    const EN: Record<string, string> = enShopsBrowse;
    const ES: Record<string, string> = esShopsBrowse;
    const keys = Object.keys(EN).filter((k) => k.startsWith("shb.sp.") || k.startsWith("shb.set.tap"));
    expect(keys.length).toBeGreaterThan(45);
    for (const k of keys) {
      expect(ES[k], k).toBeTruthy();
      expect(ES[k], k).not.toBe(EN[k]);
      expect(ES[k].match(/\{\w+\}/g) ?? [], k).toEqual(EN[k].match(/\{\w+\}/g) ?? []);
    }
    const W_EN: Record<string, string> = enShopWords;
    const W_ES: Record<string, string> = esShopWords;
    const sentences = [...Object.values(CANCEL_POLICY_TEXT).flatMap((x) => [x.shop.label, x.shop.hint]), ...Object.values(READY_TAP_CANCEL_TEXT).flatMap((x) => [x.label, x.hint])];
    expect(sentences.length).toBe(12);
    for (const s of sentences) {
      expect(W_EN[shopWordKey(s)], s).toBe(s);
      expect(W_ES[shopWordKey(s)], s).toBeTruthy();
    }
  });
});
