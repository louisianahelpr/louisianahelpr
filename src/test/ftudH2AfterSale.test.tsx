/**
 * Declutter first-time-user audit 12-11 (~/.lh-shots/ftu-declutter-1211/findings.md), after-sale money and problems:
 * FTUD-7   a seller-agreed full refund gives back everything; the card fee is the seller's; the return trip is said.
 * FTUD-8   paid orders can't be cancelled: said at checkout, in Help, on the paid card and in the error.
 * FTUD-9   a shipped order's "Something's wrong" is a problem report with a free return label, never a refund request.
 * FTUD-10  one payout-timing sentence (dpo.when) everywhere a seller is told when they get paid; bank only.
 * FTUD-11  "Mark picked up" / "Mark handed over", the step that gets the seller paid on the card, and a reminder.
 * FTUD-45  a trade never offers "Refund me" or a 24-hour window the server refuses; it says what to do instead.
 * SQL proof: src/test/pglite/ftudH2RefundShipReminders.pglite.mjs (RED with NEW_MIGRATION=skip).
 *
 * @mutate supabase/migrations/20261211233922_ftud_h2_full_refund_ship_returns_trade_reports_mark_reminders.sql | p_reason IN ('seller_backed_out', 'seller_out', 'seller_no_show', 'not_as_described', 'helpr_fault', 'ship_lost', 'refund_request_full') THEN 'full_seller_pays_fee' | p_reason IN ('seller_backed_out', 'seller_out', 'seller_no_show', 'not_as_described', 'helpr_fault', 'ship_lost') THEN 'full_seller_pays_fee'
 * @mutate supabase/migrations/20261211233922_ftud_h2_full_refund_ship_returns_trade_reports_mark_reminders.sql |   IF o.handover = 'ship' THEN\n    RAISE EXCEPTION 'ship_refund_by_report' |   IF false THEN\n    RAISE EXCEPTION 'ship_refund_by_report'
 * @mutate supabase/migrations/20261211233922_ftud_h2_full_refund_ship_returns_trade_reports_mark_reminders.sql |        AND b.slot_start <= now() - interval '3 hours' |        AND b.slot_start <= now() - interval '30 hours'
 * @mutate src/components/declutter/DeclutterRefundRequest.tsx |     if (shipped) { |     if (false) {
 * @mutate src/components/declutter/DeclutterProblemForm.tsx | side === "buyer" && !trade && !!reason | side === "buyer" && !!reason
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx | {order.status === "paid" && !isFreeClaim(order) && !trade && !problem && <PaidOrderNoCancel title={title} />} | {null}
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx | {order.side === "buyer" && !trade && !refundRequests && !problem && <BuyerCheckWindow | {order.side === "buyer" && !refundRequests && !problem && <BuyerCheckWindow
 * @mutate src/components/declutter/BuyingOrders.tsx | facts.checkOpen = !!checkUntil && !isTradeOrder(o); | facts.checkOpen = !!checkUntil;
 * @mutate src/components/declutter/DeclutterTradeViews.tsx | <p className="text-ds-13 font-semibold text-foreground" data-checkout-no-cancel="">{t(shipping ? "dbuy.co.noCancelShip" : "dbuy.co.noCancel")}</p> | {null}
 * @mutate src/components/declutter/DeclutterPorchHandover.tsx | {(kind === "pickup_home" \|\| kind === "meetup") && <><span data-mark-to-get-paid=""> | {false && <><span data-mark-to-get-paid="">
 * @mutate src/lib/i18n/enDeclRefund.ts | "drf.fullWhy": "That's everything you paid. | "drf.fullWhy": "That's all you paid, less the small part the card network kept.
 * @mutate src/lib/i18n/enDeclPayout.ts | "dpo.st.succeeded": "Sent to your bank through Stripe. Your bank usually shows it in about 2 business days. Your very first payout can take up to 2 weeks.", | "dpo.st.succeeded": "Sent to your bank through Stripe. A first payout can take 7 to 14 days.",
 * @mutate src/lib/i18n/enDeclSell.ts | "dho.pickedUp": "Mark picked up", | "dho.pickedUp": "Picked up",
 * @mutate src/pages/info/helpCenter/helpCenterContent.ts | q: "Can I cancel after I pay?", | q: "Can I change my order?",
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { readdirSync } from "@/test/helpers/trackedFiles";
import { resolve } from "node:path";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "@/test/helpers/blankNonCode";
import type { RefundRequestView } from "@/lib/declutter/refundRequests";

const state = vi.hoisted(() => ({ view: null as unknown }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/declutter/confirmSpot", () => ({ UNCONFIRMED_SPOTS_KEY: ["declutter", "unconfirmed-spots"], fetchUnconfirmedSpots: async () => [], confirmPickupSpot: async () => undefined }));
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<object>()),
  fetchMyHandover: async (orderId: string) => ({ order_id: orderId, confirmed_by: "buyer", picked_up_at: null }),
}));
vi.mock("@/lib/declutter/refundRequests", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/refundRequests")>()),
  fetchRefundRequestView: async () => state.view,
}));

import { DeclutterRefundPanel } from "@/components/declutter/DeclutterRefundRequest";
import { ProblemForm } from "@/components/declutter/DeclutterProblemForm";
import { PaidOrderNoCancel } from "@/components/declutter/DeclutterOrderNoCancel";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { FAQ_SECTIONS } from "@/pages/info/helpCenter/helpCenterContent";
import { FAQ_SECTIONS_ES } from "@/pages/info/helpCenter/helpCenterContentEs";
import { enDeclRefund } from "@/lib/i18n/enDeclRefund";
import { esDeclRefund } from "@/lib/i18n/esDeclRefund";
import { enDeclPayout } from "@/lib/i18n/enDeclPayout";
import { esDeclPayout } from "@/lib/i18n/esDeclPayout";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { esDeclutter } from "@/lib/i18n/esDeclutter";
import { enSellForm } from "@/lib/i18n/enSellForm";
import { esSellForm } from "@/lib/i18n/esSellForm";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { enDeclErrors } from "@/lib/i18n/enDeclErrors";
import { esDeclErrors } from "@/lib/i18n/esDeclErrors";
import { enItemPage } from "@/lib/i18n/enItemPage";
import { esItemPage } from "@/lib/i18n/esItemPage";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";

const ROOT = resolve(__dirname, "../..");
const read = (p: string) => readFileSync(resolve(ROOT, p), "utf8");
const defs = effectiveDefs(resolve(ROOT, "supabase/migrations"));
const fn = (name: string) => blankSqlComments(defs.get(name)?.stmt ?? "");

const WHEN = "We send it 24 hours after the handover. Your bank usually shows it in about 2 business days. Your very first payout can take up to 2 weeks.";

function wrap(node: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{node}</MemoryRouter></QueryClientProvider>);
}

beforeEach(() => { state.view = null; });

describe("FTUD-7 a seller-agreed full refund gives back everything", () => {
  it("the newest declutter_record_refund books the card fee to the seller on 'refund_request_full'", () => {
    const rec = fn("declutter_record_refund").replace(/\s+/g, " ");
    expect(rec).toMatch(/WHEN p_reason IN \([^)]*'refund_request_full'\) THEN 'full_seller_pays_fee'/);
    expect(rec).not.toMatch(/WHEN p_reason IN \([^)]*'refund_request_full'[^)]*\) THEN 'keep_card_fee'/);
    // The screens' amount is the whole paid amount unless a whole refund already kept the fee.
    const full = fn("declutter_full_refund_cents").replace(/\s+/g, " ");
    expect(full).toContain("ELSE (SELECT greatest(0, o.total_cents - public.declutter_delivery_reserved_cents(o.id))");
    expect(readdirSync(resolve(ROOT, "src/test/pglite"))).toContain("ftudH2RefundShipReminders.pglite.mjs");
  });

  it("no refund line says the buyer loses a card part; the seller is told it comes out of their payout; the return trip is said", () => {
    for (const k of ["drf.fullWhy", "drf.fullWhyItem", "drf.fullSubItem", "drf.fullSubAll", "drf.bodyFull"] as const) {
      expect(enDeclRefund[k]).not.toMatch(/less the|card network/i);
      expect(esDeclRefund[k]).not.toMatch(/menos la pequeña parte|red de la tarjeta/i);
    }
    expect(enDeclRefund["drf.fullSubAll"]).toContain("comes out of your next sale's payout");
    expect(esDeclRefund["drf.fullSubAll"]).toContain("sale del pago de su próxima venta");
    expect(enDeclRefund["drf.giveBackFirst"]).toContain("pickup address");
    expect(esDeclRefund["drf.giveBackFirst"]).toContain("dirección de recogida");
    expect(enItemPage["ip.protected"]).toContain("give it back and you get everything you paid");
    expect(esItemPage["ip.protected"]).toContain("lo devuelve y le devolvemos todo lo que pagó");
  });

  it("Help says the same rule, with the return trip", () => {
    const decl = FAQ_SECTIONS.find((s) => s.topic === "Declutter")!;
    const wrong = decl.items.find((i) => i.q === "What if something's wrong with my item?")!.a;
    expect(wrong).toContain("you get back everything you paid");
    expect(wrong).toContain("The small card cost comes out of the seller's payout, not your refund.");
    expect(wrong).toContain("take it to the seller's pickup address");
    expect(wrong).not.toContain("at the seller's cost");
  });
});

describe("FTUD-8 paid orders can't be cancelled, and every place says so", () => {
  it("checkout, the error and Help say it; the error never sends anyone to cancel", () => {
    expect(enDeclBuy["dbuy.co.noCancel"]).toBe("Once you pay, you can't cancel. You can move the time once.");
    expect(esDeclPanels["dbuy.co.noCancel"]).toBe("Una vez que paga, no puede cancelar. Puede cambiar la hora una vez.");
    expect(declutterErrorMessage(new Error("sale_already_paid"))).not.toMatch(/to cancel/);
    expect(enDeclErrors["de.sale_already_paid"]).toContain("can't be cancelled");
    expect(esDeclErrors["de.sale_already_paid"]).toContain("no se puede cancelar");
    const decl = FAQ_SECTIONS.find((s) => s.topic === "Declutter")!;
    expect(decl.items.find((i) => i.q === "Can I cancel after I pay?")?.a).toMatch(/^No\. Once you pay, neither you nor the seller can cancel\./);
  });

  it("the paid card's line names the rule and opens support with the order named", () => {
    wrap(<PaidOrderNoCancel title="Oak chair" />);
    expect(screen.getByText(/Paid orders can't be cancelled, but you can move the time once\./)).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Can't go through with it? Tell us" });
    expect(decodeURIComponent(link.getAttribute("href") ?? "")).toBe("/support?topic=message&subject=Can't go through with my Declutter order: Oak chair");
    const card = blankComments(read("src/components/declutter/DeclutterHandoverViews.tsx"));
    expect(card).toContain('{order.status === "paid" && !isFreeClaim(order) && !trade && !problem && <PaidOrderNoCancel title={title} />}');
    expect(blankComments(read("src/components/declutter/DeclutterTradeViews.tsx"))).toContain('data-checkout-no-cancel="">{t(shipping ? "dbuy.co.noCancelShip" : "dbuy.co.noCancel")}');
  });
});

const BASE: RefundRequestView = {
  order_id: "o1", side: "buyer", handed_over: true, window_ends_at: "2026-10-24T18:00:00Z",
  can_ask: true, can_report: true, items_cents: 4000, full_refund_cents: 4270, delivery_kept_cents: 0, request: null,
};

describe("FTUD-9 a shipped order goes back by mail", () => {
  it("the server refuses a refund request on a shipped order", () => {
    expect(fn("declutter_ask_refund")).toMatch(/IF o\.handover = 'ship' THEN\s+RAISE EXCEPTION 'ship_refund_by_report'/);
    expect(declutterErrorMessage(new Error("ship_refund_by_report"))).toContain("free return label");
  });

  it("the buyer of a shipped order gets the problem report with a return label, never Ask for a refund", async () => {
    state.view = BASE;
    wrap(<DeclutterRefundPanel orderId="o1" who="Nikki" shipped />);
    expect(await screen.findByText("It came by mail, so it goes back by mail. Tell us what's wrong and we send you a free return label.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Ask for a refund" })).toBeNull();
    expect(screen.getByRole("button", { name: "Report a problem" })).toBeInTheDocument();
  });

  it("control: a door pickup still asks the seller", async () => {
    state.view = BASE;
    wrap(<DeclutterRefundPanel orderId="o1" who="Nikki" />);
    expect(await screen.findByRole("button", { name: "Ask for a refund" })).toBeInTheDocument();
  });
});

describe("FTUD-10 one payout-timing sentence", () => {
  it("dpo.when is the owner's sentence, and every seller-facing payout line carries it (EN and ES)", () => {
    expect(enDeclPayout["dpo.when"]).toBe(WHEN);
    const whenEs = esDeclPayout["dpo.when"];
    expect(whenEs).toMatch(/24 horas/);
    for (const [en, es] of [
      [enDeclutter["decl.sl.how3"], esDeclutter["decl.sl.how3"]],
      [enDeclPayout["dpo.whatSetupAsks"], esDeclPayout["dpo.whatSetupAsks"]],
      [enDeclPayout["dpo.st.pending"], esDeclPayout["dpo.st.pending"]],
      [enSellForm["sf.howPaid"], esSellForm["sf.howPaid"]],
    ]) {
      expect(en).toContain(WHEN);
      expect(es).toContain(whenEs);
    }
    expect(enDeclPayout["dpo.st.succeeded"]).not.toMatch(/7 to 14/);
    expect(enDeclutter["decl.pay.pending"]).not.toMatch(/final/);
    expect(enDeclRefund["drf.withdrawBody"]).not.toMatch(/final/);
    const decl = FAQ_SECTIONS.find((s) => s.topic === "Declutter")!;
    const pay = decl.items.find((i) => i.q === "When do I get paid for a sale?")!.a;
    expect(pay.startsWith(WHEN)).toBe(true);
    expect(pay).not.toMatch(/instant/i);
    expect(FAQ_SECTIONS_ES.find((s) => s.topic === "Declutter")!.items.length).toBe(decl.items.length);
  });
});

describe("FTUD-11 the step that pays the seller is a button that says so", () => {
  it("the buttons read as actions, and the card says to tap them", () => {
    expect(enDeclSell["dho.pickedUp"]).toBe("Mark picked up");
    expect(enDeclSell["dho.handedOver"]).toBe("Mark handed over");
    expect(esDeclSell["dho.pickedUp"]).toBe("Marcar como recogido");
    expect(enDeclSell["dsl.tapPicked"]).toBe("After they take it, tap Mark picked up so you get paid.");
    expect(blankComments(read("src/components/declutter/DeclutterPorchHandover.tsx")))
      .toContain('{(kind === "pickup_home" || kind === "meetup") && <><span data-mark-to-get-paid="">{t(kind === "meetup" ? "dsl.tapHanded" : "dsl.tapPicked")}</span>');
  });

  it("a reminder goes to the seller 3 hours after the time, once per booked time", () => {
    const sweep = fn("declutter_mark_handover_reminders");
    expect(sweep).toContain("AND b.slot_start <= now() - interval '3 hours'");
    expect(sweep).toContain("AND b.mark_reminded_slot_start IS DISTINCT FROM b.slot_start");
    expect(sweep).toContain('"Mark picked up"');
    const mig = read("supabase/migrations/20261211233922_ftud_h2_full_refund_ship_returns_trade_reports_mark_reminders.sql");
    expect(mig).toContain("cron.schedule('declutter-mark-handover-reminders'");
  });
});

describe("FTUD-45 a trade never offers money back or a window the server refuses", () => {
  it("Refund me is not a choice on a trade; it still is on a sale", () => {
    wrap(<ProblemForm orderId="o1" side="buyer" stage="handover" open trade />);
    fireEvent.click(screen.getByText("It's damaged"));
    expect(screen.queryByText("Refund me")).toBeNull();
  });
  it("control: on a sale the buyer is asked what would make it right", () => {
    wrap(<ProblemForm orderId="o1" side="buyer" stage="handover" open />);
    fireEvent.click(screen.getByText("It's damaged"));
    expect(screen.getByText("Refund me")).toBeInTheDocument();
  });
  it("the card shows the trade note, not the 24-hour report block, and the steps never say Checking it", () => {
    const card = blankComments(read("src/components/declutter/DeclutterHandoverViews.tsx"));
    expect(card).toContain('{order.side === "buyer" && trade && !problem && <TradeAfterNote orderId={order.orderId} who={who} title={title} />}');
    expect(card).toContain('{order.side === "buyer" && !trade && !refundRequests && !problem && <BuyerCheckWindow');
    expect(blankComments(read("src/components/declutter/BuyingOrders.tsx"))).toContain("facts.checkOpen = !!checkUntil && !isTradeOrder(o);");
    expect(enDeclRefund["drf.trade.noMoney"]).toBe("This was a trade, so no money comes back.");
    expect(esDeclRefund["drf.trade.noMoney"]).toBe("Esto fue un intercambio, así que no se devuelve dinero.");
  });
});
