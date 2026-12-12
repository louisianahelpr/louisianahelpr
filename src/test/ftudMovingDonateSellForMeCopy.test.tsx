/**
 * Declutter first-time-user audit 12-11 (~/.lh-shots/ftu-declutter-1211/findings.md), LOW lane L2: moving, donate and
 * sell-for-me polish, EN + ES.
 *   FTUD-264  "Hire a local Helpr" gives a ballpark (from SELL_FOR_ME_PRICE_BANDS) and "You approve each one" up front.
 *   FTUD-265  Helpr vs friend leads with the money: pay for time and keep every sale, or nothing up front and a share.
 *   FTUD-266  The moving-day help card sits after the List step, not mid-listing.
 *   FTUD-267  Haul-away pay wording: the pay covers any dump fee, you aren't charged more; "Put it back on sale to add it."
 *   FTUD-349  The receipt PDF names the donor and says it is a record from Louisiana Helpr, not issued by the charity.
 *   FTUD-350  Spanish says "comprobante" for every donation receipt, and "a 1 milla".
 *   FTUD-351  The card heading is "Donate it or haul it away", and the sub line names the charity and its receipt.
 *   FTUD-352  The explain sheet says "You pay for the Helpr's time, not a share of your sales."
 *   FTUD-353  Each listed-for-you row: one Approve plus a "..." button (covered in fixQueue1203/q4-114.test.tsx).
 *
 * @mutate src/components/declutter/SellItForMe.tsx | {t("gh.hireBallpark", HIRE_BALLPARK)} | {null}
 * @mutate src/lib/i18n/enSellForm.ts | "gh.friendMoney": "Nothing to pay up front. They keep the share you set.", | "gh.friendMoney": "They keep the share you set.",
 * @mutate src/components/declutter/DeclutterBunchView.tsx |       <SellerPayoutPrompt />{/* F342 |       <SellerPayoutPrompt />{showMove && <BunchMovingDayHelp userId={user.id} date={moveDate} />}{/* F342
 * @mutate src/lib/i18n/enDeclSellTabs.ts | The pay covers any dump or drop-off fee. You won't be charged more. Once it's booked, it comes off sale. | Any dump or drop-off fee comes out of that pay. Once it's booked, it comes off sale.
 * @mutate src/lib/declutter/donationReceiptsDocument.ts |   if (donor) { |   if (false) {
 * @mutate src/lib/declutter/donationReceiptsDocument.ts | `${t("dsl.don.record")} ${t("dsl.don.pdfFrom")}` | t("dsl.don.record")
 * @mutate src/lib/i18n/esDeclSell.ts | "dsl.don.receipt": "Recibe un comprobante en su pestaña Vendiendo", | "dsl.don.receipt": "Recibe un recibo en su pestaña Vendiendo",
 * @mutate src/lib/i18n/enDeclSellTabs.ts | "dsl.haul.title": "Donate it or haul it away", | "dsl.haul.title": "Haul it away",
 * @mutate src/lib/i18n/enSellForm.ts | You pay for the Helpr's time, not a share of your sales. | It's a set price, not a share of your sales.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";

vi.mock("@/lib/shops/api", async (orig) => ({ ...(await orig<object>()), browseShops: async () => [] }));
vi.mock("@/components/declutter/useDeclutterOrigin", () => ({ useDeclutterOrigin: () => ({ origin: { status: "none" } }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: (k: string) => k === "declutter" || k === "declutter_manager" }));
vi.mock("@/hooks/useAgeGate", () => ({ useAgeGate: () => ({ underAge: false, explain: () => {}, gatedProps: () => ({}) }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: null, profile: null }) }));
vi.mock("@/hooks/useStripeConnectStatus", () => ({ useStripeConnectStatus: () => ({ payoutPrompt: { kind: "setup" }, refetchStatus: () => {} }) }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupBlock: () => null, usePayoutSetupPaused: () => false }));
vi.mock("@/lib/declutter/managerMode", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/managerMode")>()),
  useMyManagerGrants: () => ({ data: [], isError: false, refetch: () => {} }),
  useOrderManagerShares: () => ({ data: [] }),
  searchMembers: async () => [],
}));

import { SellItForMeEntry } from "@/components/declutter/SellItForMe";
import { SELL_FOR_ME_PRICE_BANDS } from "@/lib/declutter/sellForMe";
import { buildDonationReceiptsPdf } from "@/lib/declutter/donationReceiptsDocument";
import { enSellForm } from "@/lib/i18n/enSellForm";
import { esSellForm } from "@/lib/i18n/esSellForm";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";

const ROOT = join(__dirname, "..", "..");
const code = (rel: string) => blankComments(readFileSync(join(ROOT, rel), "utf8"));
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);

/** The text a jsPDF file draws: every "(...)" string, joined, so a wrapped line reads as one sentence. */
const pdfText = (base64: string) => (atob(base64).match(/\((?:[^()\\]|\\.)*\)\s*Tj/g) ?? []).map((m) => m.slice(1, m.lastIndexOf(")"))).join(" ").replace(/\s+/g, " ");

afterEach(cleanup);

describe("FTUD L2: moving, donate and sell-for-me copy", () => {
  it("FTUD-264 + FTUD-265: the hire choice gives a ballpark and the approve line; the friend choice leads with the money", () => {
    wrap(<SellItForMeEntry />);
    fireEvent.click(screen.getByTestId("sell-it-for-me-entry"));
    const hire = screen.getByTestId("sell-for-me-hire-helpr");
    const b = SELL_FOR_ME_PRICE_BANDS[0];
    expect(hire.textContent).toContain(`About $${b.low} to $${b.high} for up to ${b.upTo} items. You approve each one before it goes on sale.`);
    expect(hire.textContent).toContain("You pay for their time and keep every sale.");
    expect(screen.getByTestId("get-help-friend").textContent).toContain("Nothing to pay up front. They keep the share you set.");
    expect(esSellForm["gh.hireBallpark"]).toBe("Más o menos {low} a {high} por hasta {n} artículos. Usted aprueba cada uno antes de que salga a la venta.");
    expect(esSellForm["gh.friendMoney"]).toMatch(/^No paga nada por adelantado\./);
  });

  it("FTUD-266: the moving-day help card comes after the List step", () => {
    const view = code("src/components/declutter/DeclutterBunchView.tsx");
    const help = view.indexOf("<BunchMovingDayHelp");
    expect(help).toBeGreaterThan(0);
    expect(help).toBeGreaterThan(view.indexOf("<BunchListStep"));
    expect(view.match(/<BunchMovingDayHelp\b/g)?.length).toBe(1);
  });

  it("FTUD-267: the haul-away pay covers the dump fee, and a paused item is put back on sale to add it", () => {
    for (const k of ["dsl.haul.jobOne", "dsl.haul.jobMany"] as const) {
      expect(enDeclSell[k], k).toContain("The pay covers any dump or drop-off fee. You won't be charged more.");
      expect(enDeclSell[k], k).not.toContain("comes out of");
      expect(esDeclSell[k], k).toContain("El pago cubre cualquier cargo del basurero o de entrega. No se le cobra más.");
    }
    expect(enDeclSell["dsl.haul.pausedItem"]).toBe("Paused items can't be hauled away. Put it back on sale to add it.");
    expect(enDeclSell["dsl.haul.pausedCard"]).toBe("Paused items can't be hauled away. Put an item back on sale to add it.");
  });

  it("FTUD-349: the receipt PDF names the donor and says Louisiana Helpr made it, with no tax words", async () => {
    const rows = [{ item_id: "i1", item_title: "Oak dresser", partner_name: "St. Vincent de Paul", partner_address: "100 Main St, Mandeville",
      chosen_at: "", donated_at: "2026-11-17T18:00:00Z", receipt: true }];
    const text = pdfText((await buildDonationReceiptsPdf(rows as never, new Date("2026-12-11T12:00:00Z"), "Ann Guidry")).base64);
    expect(text).toContain("Given by Ann Guidry");
    expect(text).toContain("This is a record from Louisiana Helpr. It was not issued by the charity.");
    expect(text).not.toMatch(/\btax|deduct|fair market/i);
    // No name on the profile: no empty "Given by" line.
    const noName = pdfText((await buildDonationReceiptsPdf(rows as never, new Date("2026-12-11T12:00:00Z"), "  ")).base64);
    expect(noName).not.toContain("Given by");
    expect(esDeclSell["dsl.don.pdfFrom"]).toBe("Este es un registro de Louisiana Helpr. No lo emitió la organización benéfica.");
    expect(enDeclSell["dsl.don.saveMany"]).toBe("Save receipts");
    expect(esDeclSell["dsl.don.saveMany"]).toBe("Guardar comprobantes");
  });

  it("FTUD-350: Spanish says comprobante for every donation receipt, and a 1 milla", () => {
    const don = Object.entries(esDeclSell).filter(([k]) => k.startsWith("dsl.don.") || k.startsWith("dsl.haul."));
    expect(don.length).toBeGreaterThan(20);
    for (const [k, v] of don) expect(v, k).not.toMatch(/\brecibos?\b/i);
    expect(esDeclSell["dsl.don.receipt"]).toBe("Recibe un comprobante en su pestaña Vendiendo");
    expect(esDeclSell["dsl.don.aboutMile"]).toBe("{address} · a {n} milla");
  });

  it("FTUD-351: the card heading names donating first", () => {
    expect(enDeclSell["dsl.haul.title"]).toBe("Donate it or haul it away");
    expect(esDeclSell["dsl.haul.title"]).toBe("Donarlo o que se lo lleven");
    expect(enDeclSell["dsl.haul.subJob"]).toContain("Donate it to a charity (with a receipt)");
  });

  it("FTUD-352: the explain sheet says you pay for the Helpr's time, not a share", () => {
    expect(enSellForm["sf.hl.r3Line"]).toMatch(/You pay for the Helpr's time, not a share of your sales\.$/);
    expect(enSellForm["sf.hl.r3Line"]).not.toContain("Helpr gets that price");
    expect(esSellForm["sf.hl.r3Line"]).toMatch(/Usted paga por el tiempo del Helpr, no una parte de sus ventas\.$/);
  });
});
