/**
 * Fix queue 1203 OWN-4, FTU-0843: one "Get help selling" entry in place of "Sell it for me", "A Helpr lists it" and
 * "Let a friend sell for you". It opens one sheet with a money line per choice. Prices and shares are unchanged.
 *
 * @mutate src/components/declutter/SellItForMe.tsx | {friendOn && ( | {false && (
 * @mutate src/components/declutter/SellItForMe.tsx | {t("gh.hireMoney")} | {t("sf.hl.hireBody")}
 * @mutate src/components/declutter/DeclutterSellChooser.tsx | <GetHelpSellingSheet open={gettingHelp} onOpenChange={setGettingHelp} /> | <span />
 * @mutate src/components/declutter/ManagerPanel.tsx | mineAsSeller && (status \|\| startOpen) ? | mineAsSeller && status ?
 * @mutate src/components/declutter/SellItForMe.tsx | return shopsOn ? t("gh.sub") : t("gh.subFriend"); | return t("gh.sub");
 * @mutate src/components/declutter/ManagerPanel.tsx | onClick={() => setHelpOpen(true)}>{t("sf.hl.title")} | onClick={() => setOpenState(true)}>{t("sf.hl.title")}
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";

const sw = vi.hoisted(() => ({ on: { declutter: true, shops: false, declutter_manager: true } as Record<string, boolean> }));
const gr = vi.hoisted(() => ({ data: [] as unknown[] | undefined, isError: false }));
const shopRows = vi.hoisted(() => ({ list: [] as unknown[] }));
vi.mock("@/lib/shops/api", async (orig) => ({ ...(await orig<object>()), browseShops: async () => shopRows.list, fetchMyShopId: async () => null }));
vi.mock("@/components/declutter/useDeclutterOrigin", () => ({ useDeclutterOrigin: () => ({ origin: { status: "none" } }) }));
vi.mock("@/components/shops/ShopBrowseCard", () => ({ ShopBrowseCard: ({ shop }: { shop: { name: string } }) => <p>{shop.name}</p> }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: (k: string) => !!sw.on[k] }));
vi.mock("@/lib/analytics", async (orig) => ({ ...(await orig<object>()), track: () => {} }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false, explain: () => {}, gatedProps: () => ({}) }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: null }) }));
vi.mock("@/hooks/useStripeConnectStatus", () => ({ useStripeConnectStatus: () => ({ payoutPrompt: { kind: "setup" }, refetchStatus: () => {} }) }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupBlock: () => null, usePayoutSetupPaused: () => false }));
vi.mock("@/lib/declutter/managerMode", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/managerMode")>()),
  useMyManagerGrants: () => ({ data: gr.data, isError: gr.isError, refetch: () => {} }),
  useOrderManagerShares: () => ({ data: [] }),
  searchMembers: async () => [],
}));

import DeclutterSellChooser from "@/components/declutter/DeclutterSellChooser";
import ManagerPanel from "@/components/declutter/ManagerPanel";
import { SellItForMeEntry } from "@/components/declutter/SellItForMe";
import { enSellForm } from "@/lib/i18n/enSellForm";
import { esSellForm } from "@/lib/i18n/esSellForm";
import { enDeclSell } from "@/lib/i18n/enDeclSell";

const ROOT = join(__dirname, "..", "..");
const wrap = (ui: React.ReactNode) =>
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);

afterEach(() => { cleanup(); sw.on.shops = false; sw.on.declutter_manager = true; gr.data = []; gr.isError = false; shopRows.list = []; });

describe("FTU-0843 Get help selling", () => {
  it("FTU-0843: the sell screen row is named Get help selling and its sheet gives each choice a money line", () => {
    wrap(<SellItForMeEntry />);
    const row = screen.getByTestId("sell-it-for-me-entry");
    expect(row.textContent).toContain("Get help selling");
    fireEvent.click(row);
    const sheet = screen.getByTestId("sell-it-for-me-sheet");
    expect(sheet.textContent).toContain("Hire a local Helpr");
    expect(sheet.textContent).toContain("You pay for their time and keep every sale.");
    expect(sheet.textContent).toContain("Ask a friend");
    expect(sheet.textContent).toContain("They keep the share you set.");
    expect(sheet.textContent).not.toContain("Ask a local business");
  });

  it("FTU-0843: the friend choice is not offered while the manager switch is off", () => {
    sw.on.declutter_manager = false;
    wrap(<SellItForMeEntry />);
    fireEvent.click(screen.getByTestId("sell-it-for-me-entry"));
    expect(screen.queryByTestId("get-help-friend")).toBeNull();
    expect(screen.getByTestId("sell-for-me-hire-helpr")).toBeTruthy();
  });

  it("FTU-0843: with Shops on, a local business is the third choice, with its money line", async () => {
    sw.on.shops = true;
    shopRows.list = [{ id: "s1", name: "Bayou Consignment", category: "declutter_estate_sales" }];
    wrap(<SellItForMeEntry />);
    fireEvent.click(screen.getByTestId("sell-it-for-me-entry"));
    expect(await screen.findByText("Bayou Consignment")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Ask a local business" })).toBeTruthy();
    expect(screen.getByTestId("sell-for-me-businesses").textContent).toContain("Each one sets its own terms (often a share of the sale), so ask about it in your quote.");
  });

  it.each([
    [true, true, "Hire a local Helpr, ask a friend, or ask a local business."],
    [true, false, "Hire a local Helpr or ask a friend."],
    [false, true, "Hire a local Helpr or ask a local business."],
    [false, false, "A local Helpr comes over and helps take the photos and write the listings. You set what you pay them."],
  ])("FTU-0843: the line under the button names only the choices that are on (friend %s, Shops %s)", (friend, shops, line) => {
    sw.on.declutter_manager = friend;
    sw.on.shops = shops;
    wrap(<SellItForMeEntry />);
    expect(screen.getByTestId("sell-it-for-me-entry").textContent).toBe(`Get help selling${line}`);
    cleanup();
    wrap(<DeclutterSellChooser />);
    expect(document.querySelector('[data-sell-choice="helpr"]')!.textContent).toBe(`Get help selling ${line}`);
  });

  it("FTU-0843: Ask a friend never opens a blank sheet (already has someone, or the read failed)", async () => {
    gr.data = [{ id: "g1", role: "seller", status: "active", seller_id: "me", manager_id: "d1", manager_first_name: "Dana", seller_first_name: "Me",
      share_type: "percent", share_value: 20, can_list: true, can_messages: true, can_offers: false }];
    wrap(<SellItForMeEntry />);
    fireEvent.click(screen.getByTestId("sell-it-for-me-entry"));
    fireEvent.click(screen.getByTestId("get-help-friend"));
    expect(await screen.findByText("Managed by Dana")).toBeTruthy();
    cleanup();
    gr.data = undefined; gr.isError = true;
    wrap(<SellItForMeEntry />);
    fireEvent.click(screen.getByTestId("sell-it-for-me-entry"));
    fireEvent.click(screen.getByTestId("get-help-friend"));
    expect(await screen.findByText("We couldn't load this.")).toBeTruthy();
  });

  it("FTU-0843: canceling the friend form closes the sheet, and the next open starts at the choices", async () => {
    wrap(<SellItForMeEntry />);
    fireEvent.click(screen.getByTestId("sell-it-for-me-entry"));
    fireEvent.click(screen.getByTestId("get-help-friend"));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    expect(screen.queryByTestId("sell-it-for-me-sheet")).toBeNull();
    fireEvent.click(screen.getByTestId("sell-it-for-me-entry"));
    expect(screen.getByTestId("sell-for-me-hire-helpr")).toBeTruthy();
  });

  it("FTU-0843: the sell chooser has one Get help selling row in place of the Helpr and friend rows", () => {
    wrap(<DeclutterSellChooser />);
    const rows = document.querySelectorAll('[data-sell-choice="helpr"]');
    expect(rows.length).toBe(1);
    expect(rows[0].textContent).toContain("Get help selling");
    expect(document.querySelector('[data-sell-choice="friend"]')).toBeNull();
    fireEvent.click(rows[0]);
    expect(screen.getByTestId("sell-it-for-me-sheet").textContent).toContain("Ask a friend");
  });

  it("FTU-0843: Selling Tools shows Get help selling and the friend choice opens the share form", async () => {
    wrap(<ManagerPanel only="setup" />);
    const btn = screen.getByRole("button", { name: "Get help selling" });
    fireEvent.click(btn);
    fireEvent.click(screen.getByTestId("get-help-friend"));
    expect(await screen.findByText("Their share")).toBeTruthy();
  });

  it("FTU-0843: the old three labels are gone from the screens and both languages carry the new words", () => {
    const old = ["Sell it for me", "Have a Helpr list it", "Let a friend sell for you", "Let a friend sell it", "A Helpr lists it", "a Helpr lists it", "having a Helpr list it"];
    for (const f of ["lib/i18n/enSellForm.ts", "lib/i18n/enDeclSell.ts", "lib/i18n/enDeclutter.ts"]) {
      const src = blankComments(readFileSync(join(ROOT, f), "utf8"));
      for (const o of old) expect(src, `${f} still says ${o}`).not.toContain(o);
    }
    for (const f of ["SellItForMe.tsx", "ManagerPanel.tsx", "DeclutterSellChooser.tsx"]) {
      const code = blankComments(readFileSync(join(ROOT, "components/declutter", f), "utf8"));
      for (const o of old) expect(code).not.toContain(o);
    }
    expect(enSellForm["sf.hl.title"]).toBe("Get help selling");
    expect(enDeclSell["dsl.mgr.title"]).toBe("Ask a friend");
    for (const k of ["gh.hire", "gh.hireMoney", "gh.friend", "gh.friendMoney", "gh.sub", "gh.subFriend", "gh.subBusiness", "gh.businessMoney", "gh.friendLoadFailed"] as const) {
      expect(enSellForm[k]).toBeTruthy();
      expect(esSellForm[k]).toBeTruthy();
    }
    expect(esSellForm["sf.hl.title"]).toBe("Pedir ayuda para vender");
  });
});
