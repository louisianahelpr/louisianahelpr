/**
 * Fix queue 12-03, packet Q3-47 (Shops: the Shops page, a shop's page and its order form; first-time clarity).
 *   V-437: Browse says in one line what Shops is, over the existing How Shops works steps.
 *   V-445: a dead shop link never says "Find another local shop" over a button that goes to Declutter; a member gets
 *          Browse shops AND Go home; the page is titled "Shop not found".
 *   V-446: the greyed-out send button says what is missing, and the item card's button starts the item at 1 (both
 *          built earlier as SHO-200 and SHO-154; confirmed here).
 *   V-449: the pickup box names the pickup spot (the shop's area) and says when the exact address shows.
 *   V-450: the pickup words say the buyer is protected, not "after that the shop is paid", under "Pickup and buyer
 *          protection".
 *   V-451: the item card's button reads "Add to order" (it adds to the one order below), and the form is "Your order".
 *
 * @mutate src/components/shops/ShopsHomeView.tsx | subtitle={tab === "browse" ? t("shb.subtitle") : undefined} | subtitle={undefined}
 * @mutate src/components/shops/shopsUi.tsx | body={sameAsTitle ? tr(member ? "shb.un.body" : "shb.un.bodyGuest") : body} | body={sameAsTitle ? tr("shb.un.body") : body}
 * @mutate src/components/shops/shopsUi.tsx |               <Button asChild variant="outline" size="sm" className="rounded-full">\n                <Link to="/">{tr("shb.un.goHome")}</Link>\n              </Button>\n            </div>\n          ) : ( |           ) : (
 * @mutate src/components/shops/PublicShopView.tsx | title={!isShopId(id) \|\| (shop.isSuccess && !shop.data) ? t("shb.un.pageTitle") : t("shb.pub.shop")} | title={t("shb.pub.shop")}
 * @mutate src/components/shops/ShopView.tsx |       // Q3-47 (V-445): a link to no shop is titled so.\n      <AppPage title={t("shb.un.pageTitle")} backTo="/shops"> |       // Q3-47 (V-445): a link to no shop is titled so.\n      <AppPage title={t("shv.title")} backTo="/shops">
 * @mutate src/components/shops/ShopHandoverModePicker.tsx | {area ? t("shb.hand.spot", { area }) : t("shb.hand.spotNoArea")} | {null}
 * @mutate src/components/shops/ShopHandoverModePicker.tsx | {mode.data === "in_person" ? t("shb.hand.head") : shopWords(HANDOVER_MODE_TEXT[mode.data].label)} | {shopWords(HANDOVER_MODE_TEXT[mode.data].label)}
 * @mutate src/components/shops/ShopView.tsx | <ShopOrderSheet shopId={s.id} hours={s.hours} areaLabel={s.area_label} /> | <ShopOrderSheet shopId={s.id} hours={s.hours} />
 * @mutate src/components/shops/ShopProfile.tsx |                     {t("shb.items.addToOrder")} |                     Order
 * @mutate src/components/shops/ShopOrderSheet.tsx | <div className="space-y-1">\n        <h2 id={headId} className="text-ds-13 font-semibold">{tr("sho.sheet.yourOrder")}</h2> | <div className="space-y-1">\n        <h2 id={headId} className="text-ds-13 font-semibold">{tr("sho.sheet.order")}</h2>
 */
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { ShopItem } from "@/lib/shops/items";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
const who = vi.hoisted(() => ({ user: { id: "member" } as null | { id: string }, shops: true }));
vi.mock("@/hooks/useAuthReady", () => ({ useAuthReady: () => ({ user: who.user, isReady: true }) }));
vi.mock("@/hooks/useFeature", async (orig) => ({ ...(await orig<object>()), useFeature: (k: string) => (k === "shops" ? who.shops : true) }));
const hand = vi.hoisted(() => ({ mode: "in_person" as "in_person" | "porch" }));
vi.mock("@/lib/shops/handover", async (orig) => ({ ...(await orig<typeof import("@/lib/shops/handover")>()), fetchHandoverMode: async () => hand.mode }));
vi.mock("@/components/shops/ShopReport", () => ({ ShopReportItem: () => null }));

import { ShopUnavailable } from "@/components/shops/shopsUi";
import { HandoverModeNote } from "@/components/shops/ShopHandoverModePicker";
import { ShopItemsGrid } from "@/components/shops/ShopProfile";
import { HowShopsWorks } from "@/components/shops/ShopsBrowseParts";
import { orderMissingLine } from "@/components/shops/shopOrderSheetWords";
import { enShopsBrowse } from "@/lib/i18n/enShopsBrowse";
import { esShopsBrowse } from "@/lib/i18n/esShopsBrowse";
import { enShopOrders } from "@/lib/i18n/enShopOrders";
import { esShopOrders } from "@/lib/i18n/esShopOrders";
import { __resetLangForTests, ensureLangLoaded, setLang } from "@/lib/i18n/language";

const EN: Record<string, string> = { ...enShopsBrowse, ...enShopOrders };
const ES: Record<string, string> = { ...esShopsBrowse, ...esShopOrders };
const NEW_KEYS = [
  "shb.subtitle", "shb.un.bodyGuest", "shb.un.pageTitle", "shb.items.addToOrder", "shb.items.addToOrderAria",
  "shb.hand.head", "shb.hand.spot", "shb.hand.spotNoArea", "shb.hand.in_person", "shb.hand.porch", "sho.sheet.yourOrder",
];
const src = (f: string) => readFileSync(resolve(__dirname, "../../components/shops", f), "utf8");
const wrap = (ui: ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>,
);
const spanish = () => act(async () => { setLang("es"); await ensureLangLoaded(); });
const item = (id: string) => ({
  id, kind: "made", subtype: "crafts", status: "live", title: `Mug ${id}`, description: "", price_cents: 2000,
  lead_time_days: 1, stock_count: null, home_kitchen: false, photos: [],
}) as unknown as ShopItem;

afterEach(() => {
  cleanup();
  who.user = { id: "member" };
  who.shops = true;
  hand.mode = "in_person";
  __resetLangForTests();
});

describe("Q3-47 copy: every new string is in English and Spanish and reads like a person wrote it", () => {
  it("V-437 V-445 V-449 V-450 V-451: new keys exist in both languages, no em dash, no AI words", () => {
    for (const k of NEW_KEYS) {
      expect(EN[k], k).toBeTruthy();
      expect(ES[k], k).toBeTruthy();
      expect(ES[k], k).not.toBe(EN[k]);
      for (const w of [EN[k], ES[k]]) {
        expect(w).not.toMatch(/—|seamless|effortless|elevate|unlock|empower|journey|Whether you/i);
      }
    }
    expect(NEW_KEYS.length).toBeGreaterThan(10);
  });
});

describe("V-437: the Shops page says what Shops is", () => {
  it("V-437: Browse wears a one-line subtitle under Shops; How Shops works keeps the three steps", () => {
    expect(EN["shb.subtitle"]).toBe("Order ahead from Louisiana makers and small businesses near you.");
    expect(src("ShopsHomeView.tsx")).toContain('subtitle={tab === "browse" ? t("shb.subtitle") : undefined}');
    wrap(<HowShopsWorks userId="q347-user" hasShop />);
    const how = screen.getByTestId("how-shops-works");
    expect(how.querySelectorAll("li").length).toBe(3);
    expect(how.textContent).toMatch(/hold your card until the shop says yes/);
  });
});

describe("V-445: a dead shop link offers what it says", () => {
  it("V-445: a member gets Find another local shop with Browse shops and Go home", () => {
    wrap(<ShopUnavailable />);
    expect(screen.getByText("The shop may have closed, or the link may be wrong. Find another local shop.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Browse shops" }).getAttribute("href")).toBe("/shops");
    expect(screen.getByRole("link", { name: "Go home" }).getAttribute("href")).toBe("/");
  });

  it("V-445: a signed-out visitor whose button goes to Declutter is never told to find another shop", () => {
    who.user = null;
    wrap(<ShopUnavailable />);
    expect(screen.getByText("The shop may have closed, or the link may be wrong.")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/another local shop/);
    expect(screen.getByRole("link", { name: "Browse Declutter" }).getAttribute("href")).toBe("/declutter");
  });

  it("V-445: a member whose Shops is still closed is not told to find another shop either", () => {
    who.shops = false;
    wrap(<ShopUnavailable />);
    expect(document.body.textContent).not.toMatch(/another local shop/);
  });

  it("V-445: the page over a link to no shop is titled Shop not found (a failed read keeps Shop)", () => {
    expect(EN["shb.un.pageTitle"]).toBe("Shop not found");
    expect(src("PublicShopView.tsx")).toContain('title={!isShopId(id) || (shop.isSuccess && !shop.data) ? t("shb.un.pageTitle") : t("shb.pub.shop")}');
    // SHO-157: a failed read has its own Try again screen titled "Shop"; only a link to no shop reaches this one.
    expect(src("ShopView.tsx")).toContain('// Q3-47 (V-445): a link to no shop is titled so.\n      <AppPage title={t("shb.un.pageTitle")} backTo="/shops">');
  });
});

describe("V-446: the order button says why it is greyed out (SHO-200, SHO-154)", () => {
  const base = {
    preorder: false, preorderMixed: false, items: 0, service: false, anyOpenDay: true, readyDate: "", dateProblem: null,
    atHome: false, atHomeMixed: false, workAddressOk: false, addressProblem: null, needsHelprPrice: false, noteTooLong: false,
  } as const;
  it("V-446: no item names the item; an item and no day names the day; the line is under the button", () => {
    expect(orderMissingLine(base)).toBe("Pick at least one item.");
    expect(orderMissingLine({ ...base, items: 1 })).toBe(EN["sho.need.date"]);
    const sheet = src("ShopOrderSheet.tsx");
    expect(sheet).toContain('aria-describedby={missing ? "shop-order-missing" : undefined}');
    expect(sheet).toMatch(/\{missing && <p id="shop-order-missing"/);
  });
  it("V-446: the item sheet the card opens starts the item at 1", () => {
    expect(src("ShopItemSheet.tsx")).toContain("(preorder ? preorderMax(preorder) : maxFor(item)) >= 1 ? { [item.id]: 1 } : held");
  });
});

describe("V-449, V-450: the pickup box", () => {
  it("V-449 V-450: in person, the heading is Pickup and buyer protection, with the pickup spot and the protection", async () => {
    wrap(<HandoverModeNote shopId="s1" areaLabel="Lafayette" />);
    const box = await screen.findByTestId("shop-order-handover-mode");
    expect(box.querySelector("p")?.textContent).toBe("Pickup and buyer protection");
    expect(screen.getByTestId("shop-order-pickup-spot").textContent).toBe("Pickup spot: Lafayette. You'll see the exact address on your order once the shop accepts.");
    expect(box.textContent).toContain("Didn't get it? Tell us within 48 hours and the shop isn't paid while we sort it out.");
    expect(box.textContent).not.toMatch(/after that the shop is paid/);
  });

  it("V-449: with no area it still says when the address shows", async () => {
    wrap(<HandoverModeNote shopId="s1" areaLabel={null} />);
    expect((await screen.findByTestId("shop-order-pickup-spot")).textContent).toBe("You'll see the exact pickup address on your order once the shop accepts.");
  });

  it("V-450: left out for pickup keeps its own heading and the same protection words", async () => {
    hand.mode = "porch";
    wrap(<HandoverModeNote shopId="s1" areaLabel="Lafayette" />);
    const box = await screen.findByTestId("shop-order-handover-mode");
    expect(box.querySelector("p")?.textContent).toBe("Left out for pickup");
    expect(box.textContent).toContain("the shop isn't paid while we sort it out");
    expect(box.textContent).not.toMatch(/after that the shop is paid/);
  });

  it("V-449 V-450: in Spanish the box is Spanish", async () => {
    await spanish();
    wrap(<HandoverModeNote shopId="s1" areaLabel="Lafayette" />);
    const box = await screen.findByTestId("shop-order-handover-mode");
    expect(box.textContent).toMatch(/^Recogida y protección del comprador/);
    expect(box.textContent).toContain("Lugar de recogida: Lafayette.");
    expect(box.textContent).not.toMatch(/shop|pickup|Didn't/i);
  });

  it("V-449: the shop page hands the shop's area to the order form", () => {
    expect(src("ShopView.tsx")).toContain("<ShopOrderSheet shopId={s.id} hours={s.hours} areaLabel={s.area_label} />");
    expect(src("ShopOrderSheet.tsx")).toContain("<HandoverModeNote shopId={shopId} areaLabel={areaLabel} />");
  });
});

describe("V-451: one way to order", () => {
  it("V-451: the item card's button reads Add to order, never a second Order", () => {
    wrap(<ShopItemsGrid items={[item("a")]} onOrder={() => {}} />);
    expect(screen.getByRole("button", { name: "Add Mug a to your order" }).textContent).toBe("Add to order");
    expect(screen.queryByRole("button", { name: /^Order/ })).toBeNull();
  });

  it("V-451: in Spanish the card's button is Spanish", async () => {
    await spanish();
    wrap(<ShopItemsGrid items={[item("a")]} onOrder={() => {}} />);
    expect(screen.getByRole("button", { name: "Agregar Mug a a su pedido" }).textContent).toBe("Agregar al pedido");
  });

  it("V-451: the order form is headed Your order in every state", () => {
    const sheet = src("ShopOrderSheet.tsx");
    expect(sheet.split('{tr("sho.sheet.yourOrder")}</h2>').length - 1).toBe(3);
    expect(sheet).not.toContain('{tr("sho.sheet.order")}</h2>');
    expect(EN["sho.sheet.yourOrder"]).toBe("Your order");
  });
});
