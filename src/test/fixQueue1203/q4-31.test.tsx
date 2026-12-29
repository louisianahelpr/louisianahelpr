/**
 * Fix queue 12-03, packet Q4-31 (Declutter: seller payouts and fees). One test per finding, each named by its id.
 * The SQL fixes (DEC-471, DEC-294, DEC-290) run on a real database in
 * src/test/pglite/payoutNoticesSayWhatHappened.pglite.mjs (applied 3x; NEW_MIGRATION=skip RED); here the EFFECTIVE
 * (newest) definitions are checked to say the same, and the screens are mounted.
 *
 * @mutate src/components/declutter/DeclutterPorchHandover.tsx |   if (h.isError) return <ErrorState variant="inline" title={t("dho.statusErr")} body={declutterErrorMessage(h.error)} onRetry={() => void h.refetch()} />; |   if (h.isError) return null;
 * @mutate src/components/declutter/SellerPayoutPrompt.tsx |     hasRow.add(p.order_id); |
 * @mutate src/components/declutter/SellerPayoutPrompt.tsx | && (p.attempts ?? 0) < PAYOUT_TRIES; | ;
 * @mutate src/components/declutter/SellerPayoutPrompt.tsx |   if (checking) { |   if (false) {
 * @mutate src/components/declutter/declutterPayoutWords.ts |   if (ctx.payoutReady === false && ctx.payoutChecking) return t("dpo.onceChecked", { gets }); |
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx | usePayoutChecking(!payoutReady && orders.some((o) => o.side === "seller")) | usePayoutChecking(!payoutReady)
 * @mutate src/hooks/usePayoutChecking.ts | && (s.requirements?.length ?? 0) === 0; | ;
 * @mutate src/components/declutter/DeclutterPorchHandover.tsx |   const net = grossCents - share - debt; |   const net = grossCents;
 * @mutate src/components/declutter/declutterSaleMoney.ts |   return { total: ready + later, ready, later }; |   return { total: waitingCents, ready, later };
 * @mutate src/components/declutter/SellerPayoutPrompt.tsx |         {laterCents > 0 && ( |         {false && (
 * @mutate src/components/declutter/SellerPayoutPrompt.tsx | t(laterSales === 1 ? "dpo.allAfterHandoverOne" : "dpo.allAfterHandover") | t("dpo.allAfterHandover")
 * @mutate src/components/declutter/SellerPayoutPrompt.tsx | laterSales={before.length} | laterSales={2}
 * @mutate src/components/declutter/DeclutterPorchHandover.tsx |   if (h.isError && part === "money") return null; |
 * @mutate src/components/profile/earningsTab/salesComing.ts |   if (sales.cents <= 0) return money; |   return money;
 * @mutate src/components/profile/EarningsTab.tsx |   const hasSales = (salePayouts ?? []).length > 0 \|\| !!salesBeforeHandover; |   const hasSales = (salePayouts ?? []).length > 0;
 * @mutate src/components/profile/earningsTab/salesComing.ts |   const laterCents = before && before.cents > 0 ? before.cents : 0; |   const laterCents = 0;
 * @mutate src/components/profile/earningsTab/EarningsSummaryCard.tsx |   const sellerOnly = hasSales && jobCount === 0 && tipCount === 0; |   const sellerOnly = false;
 * @mutate src/pages/home/homeDashboard/HomeMoneyTiles.tsx |   if (!c.hasPayoutAccount) return t("mt.addPayout"); |   if (!c.hasPayoutAccount) return "Add your bank to get it";
 * @mutate src/components/declutter/DeclutterPorchHandover.tsx |   const debt = Math.min(byOrder.get(orderId) ?? 0, grossCents - share); |   const debt = Math.min(debtOpen, grossCents - share);
 * @mutate src/components/declutter/declutterSaleMoney.ts |       const delivery = l.handover === "seller_delivery" ? Math.max(0, l.delivery_cents ?? 0) : 0; |       const delivery = 0;
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx |       {!cancelled && order.side === "seller" && items > 0 && <ManagerSaleShareGate | {done && order.side === "seller" && items > 0 && <ManagerSaleShareGate
 * @mutate src/components/profile/earningsTab/salesComing.ts |   return { cents, count, titles, |   return { cents, count: titles.length, titles,
 * @mutate src/pages/home/homeDashboard/HomeMoneyTiles.tsx |     const one = c.sales.count <= 1; |     const one = c.sales.titles.length <= 1;
 * @mutate src/components/declutter/SellerPayoutPrompt.tsx |     titles.push(...(named?.length ? named : p.items ?? [])); |     titles.push(...(named?.length ? named : p.title ? [p.title] : []));
 * @mutate src/lib/i18n/enDeclPayout.ts | "We hold the money safely until you add your bank. | "We hold the money safely until then.
 * @mutate src/lib/i18n/esDeclPayout.ts | "Guardamos el dinero de forma segura hasta que agregue su banco. | "Guardamos el dinero de forma segura hasta entonces.
 * @mutate src/lib/i18n/enDeclPayout.ts | We send it once the sale is final." | We send your money 24 hours after the handover."
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import type { ReactNode } from "react";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankComments, blankSqlComments } from "../helpers/blankNonCode";

const st = vi.hoisted(() => ({
  handoverFails: false, shares: [] as unknown[], grants: [] as unknown[], owed: [] as unknown[], cart: [] as unknown[], payouts: [] as unknown[], booking: null as unknown, checking: false, checkingAsked: [] as boolean[], start: vi.fn(async () => {}),
}));

// W-MONEY3: no sale here has an open problem (moneyToComeIsOneFigure.test.ts has the ones that do).
vi.mock("@/lib/declutter/openProblemOrders", () => ({ fetchOpenProblemOrders: async () => [], openProblemOrdersKey: ["declutter", "problems", "open-orders"] }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), from: vi.fn(), functions: { invoke: vi.fn() } } }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "u1" }, profile: {}, isLoading: false }) }));
vi.mock("@/hooks/useFeature", () => ({ useFeature: () => false }));
vi.mock("@/hooks/usePayoutSetupHireAllowed", () => ({ usePayoutSetupHireAllowed: () => true }));
vi.mock("@/hooks/usePayoutSetupPaused", () => ({ usePayoutSetupBlock: () => null, usePayoutSetupPaused: () => false }));
vi.mock("@/hooks/useStripeConnectStatus", () => ({ useStripeConnectStatus: () => ({ payoutPrompt: { kind: "setup" } }) }));
vi.mock("@/hooks/usePayoutChecking", async (orig) => ({ ...(await orig<Record<string, unknown>>()), usePayoutChecking: (on: boolean) => { st.checkingAsked.push(on); return st.checking; } }));
vi.mock("@/hooks/useStartPayoutSetup", () => ({ useStartPayoutSetup: () => ({ start: st.start, loading: false, setupPaused: false }) }));
vi.mock("@/components/payouts/PayoutSetupPausedNotice", () => ({ PayoutSetupPausedNotice: () => <p>paused</p> }));
vi.mock("@/lib/declutter/api", () => ({ fetchMyCart: async () => st.cart }));
vi.mock("@/lib/declutter/myReads", () => ({ fetchMyCart: async () => st.cart }));
vi.mock("@/lib/declutter/salePayouts", () => ({ fetchMySalePayouts: async () => st.payouts, salePayoutsKey: (u: string) => ["declutter", "sale-payouts", u] }));
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  fetchMyHandover: async () => { if (st.handoverFails) throw new Error("network down"); return null; },
}));
vi.mock("@/lib/declutter/sellerDelivery", async (orig) => ({ ...(await orig<Record<string, unknown>>()), fetchSellerDeliveryBooking: async () => st.booking }));
vi.mock("@/lib/declutter/orderPickupTimes", async (orig) => ({ ...(await orig<Record<string, unknown>>()), fetchOrderPickupTimes: async () => [] }));
vi.mock("@/components/declutter/useOrderOtherPerson", () => ({ useOrderOtherPerson: () => ({ first: null }) }));
vi.mock("@/lib/declutter/managerMode", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  useOrderManagerShares: () => ({ data: st.shares }),
  useMyManagerGrants: () => ({ data: st.grants }),
}));
vi.mock("@/components/money/payoutProblems", async (orig) => ({ ...(await orig<Record<string, unknown>>()), useFeesOwed: () => ({ data: st.owed }) }));
vi.mock("@/components/declutter/useMyPaidCents", () => ({ useMyPaidCents: () => null }));

import { PickupStatus, SellerDeliveryMoney, SellerDeliveryStatus } from "@/components/declutter/DeclutterPorchHandover";
import { PaidOrdersSection } from "@/components/declutter/DeclutterHandoverViews";
import type { CartLine } from "@/lib/declutter/api";
import { SellerPayoutPrompt, declutterMoneyWaiting, declutterSalesBeforeHandover } from "@/components/declutter/SellerPayoutPrompt";
import { payoutLine } from "@/components/declutter/declutterPayoutWords";
import { payoutCheckingOf } from "@/hooks/usePayoutChecking";
import { enDeclPayout } from "@/lib/i18n/enDeclPayout";
import { esDeclPayout } from "@/lib/i18n/esDeclPayout";
import { enDeclSell } from "@/lib/i18n/enDeclSell";
import { esDeclSell } from "@/lib/i18n/esDeclSell";
import { enMoneyTiles } from "@/lib/i18n/enMoneyTiles";
import type { MyPayout } from "@/lib/declutter/payoutReads";
import { salesBeforeHandoverNet, withSalesComing } from "@/components/profile/earningsTab/salesComing";
import { useSalesBeforeHandover } from "@/components/profile/earningsTab/useSalesBeforeHandover";
import type { HomeMoney } from "@/pages/home/homeDashboard/homeMoney";
import type { SalePayout } from "@/lib/declutter/salePayouts";
import { HomeMoneyTiles } from "@/pages/home/homeDashboard/HomeMoneyTiles";
import { EarningsSummaryCard } from "@/components/profile/earningsTab/EarningsSummaryCard";
import { esMoneyTiles } from "@/lib/i18n/esMoneyTiles";

const ROOT = resolve(__dirname, "../../..");
const DEFS = effectiveDefs(resolve(ROOT, "supabase/migrations"));
const flat = (name: string) => blankSqlComments(DEFS.get(name)?.stmt ?? "").replace(/\s+/g, " ");
const src = (p: string) => blankComments(readFileSync(resolve(ROOT, p), "utf8"));

function wrap(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
}

const SOLD = {
  line_id: "l1", item_id: "i1", item_title: "Oak chair", my_side: "seller", seller_id: "u1", price_cents: 4000, status: "paid",
  checkout_by: "2026-10-28", order_id: "o1", order_status: "paid", handover: "porch", premium_cents: null, total_cents: null, porch_ok: true,
};
const PAYOUT = { order_id: "o9", items_cents: 4000, delivery_cents: 0, refunded_cents: 0, debt_cents: 0, amount_cents: 4000, status: "pending", executed_at: null, attempts: 0, title: "Blue mug", items: ["Blue mug"] };

beforeEach(() => {
  st.handoverFails = false;
  st.shares = [];
  st.grants = [];
  st.owed = [];
  st.cart = [];
  st.payouts = [];
  st.booking = null;
  st.checking = false;
  st.checkingAsked = [];
  st.start.mockClear();
});

describe("fix queue 12-03 Q4-31", () => {
  it("DEC-184: a failed handover read says so with a retry, instead of dropping the tracker, Next line and money note", async () => {
    st.handoverFails = true;
    wrap(<PickupStatus orderId="o1" handover="porch" side="seller" slot={null} itemsCents={4000} />);
    expect(await screen.findByText("We couldn't load where this order stands.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(esDeclSell["dho.statusErr"]).toBeTruthy();
  });

  it("DEC-184 review: a seller card with the status part and the money part apart shows the error once", async () => {
    st.handoverFails = true;
    wrap(<>
      <PickupStatus orderId="o1" handover="porch" side="seller" slot={null} itemsCents={4000} part="status" />
      <PickupStatus orderId="o1" handover="porch" side="seller" slot={null} itemsCents={4000} part="money" />
    </>);
    expect(await screen.findByText("We couldn't load where this order stands.")).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getAllByText("We couldn't load where this order stands.")).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Try again" })).toHaveLength(1);
  });

  it("FTU-0976: the Helpr-delivery money note and the picked-up line give the real payout time", () => {
    wrap(<SellerDeliveryMoney itemsCents={4000} />);
    const note = document.querySelector("[data-money-note]")?.textContent ?? "";
    expect(note).toBe("You get $40 a day after the buyer taps \"I got it\". If they don't tap it, about 48 hours after the drop-off.");
    expect(document.querySelector("[data-money-note] strong")?.textContent).toBe("$40");
    expect(esDeclSell["dsl.getAfterGotIt"]).toContain("\"Lo recibí\"");
    const views = src("src/components/declutter/DeclutterDeliveryViews.tsx");
    expect(views).not.toContain("You're paid when the buyer has it.");
    // The picked-up line (train DEC-212) says the same rule through ddv.q4.ruleDelivery.
    expect((views.match(/rule: tl\("ddv\.q4\.ruleDelivery"\)/g) ?? []).length).toBe(2);
    expect(enDeclSell["ddv.q4.ruleDelivery"]).toContain("24 hours after the buyer taps \"I got it\"");
    expect(enDeclSell["ddv.q4.ruleDelivery"]).toContain("about 48 hours after the drop-off");
  });

  it("DEC-275: a payout still owed counts even after its cart line left the 30-day cart; a given-up one does not", () => {
    const owed = declutterMoneyWaiting([] as never, [PAYOUT] as never, []);
    expect(owed).toEqual({ cents: 4000, titles: ["Blue mug"] });
    expect(declutterMoneyWaiting([] as never, [{ ...PAYOUT, attempts: 12 }] as never, []).cents).toBe(0);
    expect(declutterMoneyWaiting([] as never, [{ ...PAYOUT, status: "held_for_review" }] as never, []).cents).toBe(0);
    // A cart line with no payout row yet still counts its price; one with a row counts the row once.
    expect(declutterMoneyWaiting([SOLD] as never, [PAYOUT] as never, [])).toEqual({ cents: 8000, titles: ["Blue mug", "Oak chair"] });
    expect(declutterMoneyWaiting([SOLD] as never, [{ ...PAYOUT, order_id: "o1", amount_cents: 3800 }] as never, [])).toEqual({ cents: 3800, titles: ["Oak chair"] });
    // The prompt reads every payout row (Money > Earned's all-time read), not the cart's payouts.
    expect(src("src/components/declutter/SellerPayoutPrompt.tsx")).toContain("queryKey: salePayoutsKey(userId), queryFn: () => fetchMySalePayouts(userId)");
  });

  it("DEC-288 FTU-0871 FTU-1252: the first-sale prompt says what setup asks, is calm, opens Stripe in one tap; no 'in Settings'", async () => {
    st.cart = [SOLD];
    wrap(<SellerPayoutPrompt />);
    expect(await screen.findByText("You sold Oak chair. Add your bank to get your $40.")).toBeInTheDocument();
    expect(screen.getByText(/Stripe, our payment partner, asks for your name, birthday, address, the last 4 of your Social Security number, your phone and your bank\. The law requires this, and it goes to Stripe, not us\. It takes about 5 minutes, once\. We send it once the sale is final\./)).toBeInTheDocument();
    // Q4-31 review: no clock in this sentence (a bank-only wait pays within about an hour, a Helpr delivery 24 hours after "I got it").
    expect(enDeclPayout["dpo.whatSetupAsks"]).not.toMatch(/24 hours/);
    expect(esDeclPayout["dpo.whatSetupAsks"]).toMatch(/Se lo enviamos cuando la venta sea definitiva\.$/);
    expect(esDeclPayout["dpo.whatSetupAsks"]).not.toMatch(/24 horas/);
    // DEC-288 review: "until then" pointed at the handovers in the split line; it names the bank it waits on.
    expect(enDeclPayout["dpo.whatSetupAsks"]).toMatch(/^We hold the money safely until you add your bank\. /);
    expect(esDeclPayout["dpo.whatSetupAsks"]).toMatch(/^Guardamos el dinero de forma segura hasta que agregue su banco\. /);
    expect(enDeclPayout["dpo.whatSetupAsks"]).not.toMatch(/until then/);
    const notice = document.querySelector("[data-notice]")!;
    expect(notice.getAttribute("data-notice")).toBe("info");
    expect(notice.getAttribute("role")).toBe("status");
    fireEvent.click(screen.getByRole("button", { name: "Add my bank with Stripe" }));
    expect(st.start).toHaveBeenCalledTimes(1);
    // The seller's sale prompt only: dpo.hiredDelivery.* is the delivery Helpr's prompt (DEC-210 / FTU-0974, another packet).
    const sellerOnly = (d: Record<string, string>) => Object.entries(d).filter(([k]) => !k.startsWith("dpo.hiredDelivery.")).map(([, v]) => v);
    const words = [...sellerOnly(enDeclPayout), ...sellerOnly(esDeclPayout), enDeclSell["dsl.getOnceSetup"], esDeclSell["dsl.getOnceSetup"]].join(" | ");
    expect(words).not.toMatch(/one short step|paso corto|in Settings|en Ajustes/);
  });

  it("DEC-287: while Stripe checks a bank the seller just added, nothing tells them to add your bank again", async () => {
    const cases: [Parameters<typeof payoutCheckingOf>[0], boolean][] = [
      [{ connected: true, details_submitted: true, payouts_enabled: false, requirements: [] }, true],
      [{ connected: true, details_submitted: true, payouts_enabled: false, requirements: ["external_account"] }, false],
      [{ connected: true, details_submitted: false, payouts_enabled: false, requirements: [] }, false],
      [{ connected: true, details_submitted: true, payouts_enabled: true, requirements: [] }, false],
      [null, false],
    ];
    for (const [s, want] of cases) expect(payoutCheckingOf(s), JSON.stringify(s)).toBe(want);
    const row = { order_id: "o1", items_cents: 4000, delivery_cents: 0, refunded_cents: 0, debt_cents: 0, amount_cents: 4000, status: "pending", executed_at: null, attempts: 0 } as MyPayout;
    expect(payoutLine(row, false, { payoutReady: false, setupPaused: false, payoutChecking: true })).toBe("You get $40 as soon as Stripe finishes checking your bank.");
    expect(payoutLine(row, false, { payoutReady: false, setupPaused: false })).toBe("You get $40 once you add your bank.");
    st.checking = true;
    st.cart = [SOLD];
    wrap(<SellerPayoutPrompt />);
    expect(await screen.findByText("Stripe is checking your bank")).toBeInTheDocument();
    expect(screen.getByText("You sold Oak chair. Your $40 goes out as soon as Stripe finishes. Nothing to do.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(src("src/components/declutter/DeclutterPorchHandover.tsx")).toContain('if (!payoutReady && payoutChecking) return <>{strongAmount(t("dsl.getOnceChecked"');
    expect(src("src/components/profile/earningsTab/DeclutterSalesEarned.tsx")).toContain('checking ? t("mny.saleChecking")');
    expect(src("src/components/profile/EarningsTab.tsx")).toContain("payoutChecking={salesPayoutChecking}");
  });

  it("DEC-287 review: a buyer's paid orders never ask Stripe whether a bank is being checked; a seller's do", () => {
    const bought = { ...SOLD, my_side: "buyer", seller_id: "u2" } as unknown as CartLine;
    const first = wrap(<PaidOrdersSection cart={[bought]} />);
    expect(st.checkingAsked.length).toBeGreaterThan(0);
    expect(st.checkingAsked.every((on) => on === false), JSON.stringify(st.checkingAsked)).toBe(true);
    first.unmount();
    st.checkingAsked = [];
    wrap(<PaidOrdersSection cart={[SOLD as unknown as CartLine]} />);
    expect(st.checkingAsked[0]).toBe(true);
  });

  it("DEC-471: a shop delivery's chat notice goes to the buyer and the shop as shops_messages", () => {
    const f = flat("helpr_task_send_message");
    // Q4-99 (20261211190100) restates it after Q4-31 (chat alerts name the item); the shop-delivery routing stays.
    expect(DEFS.get("helpr_task_send_message")?.file).toBe("20261221210904_shops_notices_name_and_open_the_order.sql"); // FTUD M8, then SHO-488 (the link opens the order), restated it
    expect(f).toContain("CASE WHEN t.source_kind = 'shop_delivery' AND v_to IS DISTINCT FROM t.helpr_id THEN 'shops_messages' ELSE 'declutter_sales' END");
  });

  it("DEC-294: a payout settled by hand tells its payee it was sent", () => {
    const f = flat("admin_payout_settle_by_hand");
    expect(DEFS.get("admin_payout_settle_by_hand")?.file).toBe("20261228093308_given_up_sale_refunds_are_held.sql");
    expect(f).toContain("PERFORM public.declutter_notify(v_payee, 'payment', 'Your payout was sent',");
    expect(f).toContain("public.declutter_order_items_named(v_paid_order)");
  });

  it("DEC-290: the payout reminder names You › Money, tells a newcomer to add a bank, and never says right away", () => {
    const f = flat("payout_payee_wait_seen");
    expect(DEFS.get("payout_payee_wait_seen")?.file).toBe("20261222070202_ftu1456_add_your_bank_notice_words.sql");
    expect(f).toContain("WHEN 'no_account' THEN format('Add your bank to get your $%s', v_amount)");
    expect(f).not.toContain("Earnings tab");
    expect(f).not.toContain("Finish with Stripe in your profile");
    expect(f).toContain("Add your bank with Stripe in You › Money (about 5 minutes) and we send it within about an hour.");
    expect(f).toContain("in You › Money");
    // DEC-290 review: only a seller's payout is "from your sale"; a delivery Helpr's pay or a manager's share is not.
    expect(f).toContain("WHEN 'no_account' THEN CASE WHEN p_kind IN ('declutter', 'shop') THEN format('$%s from your sale is waiting for you.");
    expect(f).toContain("ELSE format('$%s is waiting for you. Add your bank with Stripe in You › Money (about 5 minutes) and we send it within about an hour.', v_amount) END");
    // DEC-290 review: the identity body never says "right away" either, and a cleared account is told why.
    expect(f).not.toContain("right away");
    expect(f).toContain("Verify your ID once with Stripe and we send it within about an hour.");
    expect(f).toContain("el.tags ->> 'kind' = 'stale-clear'");
    expect(f).toContain("Your old payout account stopped working. Add your bank again in You › Money and we send your $%s within about an hour.");
  });

  it("FTU-0105: Home's Coming tile states the plain fact instead of a second payout ask", () => {
    expect(enMoneyTiles["mt.addPayout"]).toBe("Kept for you until you add your bank");
    // The tile itself: job pay with no payout account reads the plain state, not a second ask.
    const jobOnly: HomeMoney = { coming: { cents: 5000, at: null, overdue: false, severalDates: false, hasPayoutAccount: false }, held: null, pending: false, failed: false };
    const a = wrap(<HomeMoneyTiles money={jobOnly} placement="main" />);
    expect(screen.getByText("Kept for you until you add your bank")).toBeInTheDocument();
    expect(screen.queryByText(/Add your bank/)).toBeNull();
    a.unmount();
  });

  it("DEC-289: before the handover, 'You get' already takes off the manager's share and an amount owed, on the card and in the prompt", async () => {
    const share = { order_id: "o1", seller_id: "u1", manager_id: "m1", share_type: "percent", share_pct: 20, share_cents: null, paid_cents: null, payout_status: null };
    st.shares = [share];
    st.grants = [{ manager_id: "m1", manager_first_name: "Dana" }];
    const a = wrap(<PickupStatus orderId="o1" handover="porch" side="seller" slot={null} itemsCents={4000} />);
    expect((await screen.findByText(/after the handover/)).closest("[data-money-note]")?.textContent)
      .toBe("You get $32 ($40 minus $8 to Dana) 24 hours after the handover, if the buyer reports no problem. Details");
    a.unmount();
    st.shares = [];
    st.owed = [{ id: "d1", kind: "seller", cents: 150 }, { id: "f1", kind: "fault", cents: 999 }];
    st.cart = [SOLD];
    const b = wrap(<PickupStatus orderId="o1" handover="porch" side="seller" slot={null} itemsCents={4000} />);
    expect((await screen.findByText(/you owe from an earlier refund/)).closest("[data-money-note]")?.textContent)
      .toBe("You get $38.50 ($40 minus $1.50 you owe from an earlier refund) 24 hours after the handover, if the buyer reports no problem. Details");
    b.unmount();
    // Nothing to take off: the old line, word for word.
    st.owed = [];
    st.cart = [];
    const c = wrap(<PickupStatus orderId="o1" handover="porch" side="seller" slot={null} itemsCents={4000} />);
    expect((await screen.findByText(/after the handover/)).closest("[data-money-note]")?.textContent).toBe("You get $40 24 hours after the handover, if the buyer reports no problem. Details");
    c.unmount();
    // The prompt says the same net figure.
    st.shares = [share];
    st.cart = [SOLD];
    wrap(<SellerPayoutPrompt />);
    expect(await screen.findByText("You sold Oak chair. Add your bank to get your $32.")).toBeInTheDocument();
    for (const k of ["dsl.minusShare", "dsl.minusOwed", "dsl.minusShareOwed", "dsl.yourManager"] as const) expect(esDeclSell[k], k).toBeTruthy();
  });

  it("DEC-289 review: two sales waiting on a handover and one debt: only the oldest card takes it off, and the cards add up to the prompt", async () => {
    const newer = { ...SOLD, line_id: "l2", item_id: "i2", item_title: "Lamp", order_id: "o2", price_cents: 2500, checkout_by: "2026-10-29" };
    // The cart read lists the newer sale first: the oldest is picked by its checkout_by, not by the list's order.
    st.cart = [newer, SOLD];
    st.owed = [{ id: "d1", kind: "seller", cents: 150 }];
    const cards = wrap(<><PickupStatus orderId="o1" handover="porch" side="seller" slot={null} itemsCents={4000} /><PickupStatus orderId="o2" handover="porch" side="seller" slot={null} itemsCents={2500} /></>);
    await screen.findByText(/minus \$1\.50 you owe/);
    const notes = [...document.querySelectorAll("[data-money-note]")].map((n) => n.textContent ?? "");
    expect(notes).toEqual([
      "You get $38.50 ($40 minus $1.50 you owe from an earlier refund) 24 hours after the handover, if the buyer reports no problem. Details",
      "You get $25 24 hours after the handover, if the buyer reports no problem. Details",
    ]);
    expect(notes.filter((n) => /you owe/.test(n))).toHaveLength(1);
    const sum = [...document.querySelectorAll("[data-money-note] strong")].reduce((n, el) => n + Math.round(Number((el.textContent ?? "").replace("$", "")) * 100), 0);
    cards.unmount();
    wrap(<SellerPayoutPrompt />);
    expect(await screen.findByText("You sold Lamp and Oak chair. Add your bank to get your $63.50.")).toBeInTheDocument();
    expect(sum).toBe(6350);
  });

  it("DEC-289 review: a sale the seller delivers says the same 'You get' (items + delivery) on the card, in the prompt and on You › Money", async () => {
    const delivered = { ...SOLD, handover: "seller_delivery", delivery_cents: 1000, price_cents: 4500 };
    st.cart = [delivered];
    st.booking = { order_id: "o1", side: "seller", order_status: "paid", status: "booked", slot_start: "2026-12-10T15:00:00Z", slot_end: "2026-12-10T16:00:00Z",
      delivery_cents: 1000, dropoff_area: "Lafayette", handoff: "leave", dropoff_address: null, proposed_start: null, proposed_by: null, proposals_left: 2,
      delivered_at: null, delivered_photo_path: null, confirmed_at: null, not_delivered_from: null };
    const card = wrap(<SellerDeliveryStatus orderId="o1" side="seller" itemsCents={4500} />);
    expect((await screen.findByText(/after the handover/)).closest("[data-money-note]")?.textContent)
      .toBe("You get $55 ($45 + $10 delivery) 24 hours after the handover, if the buyer reports no problem. Details");
    card.unmount();
    const prompt = wrap(<SellerPayoutPrompt />);
    expect(await screen.findByText("You sold Oak chair. Add your bank to get your $55.")).toBeInTheDocument();
    prompt.unmount();
    // You › Money's figure: the same sums (salesBeforeHandoverNet over the cart read).
    const none: HomeMoney = { coming: null, held: null, pending: false, failed: false };
    function MoneyTop() {
      const before = useSalesBeforeHandover("u1", []);
      return <HomeMoneyTiles money={withSalesComing(none, [], true, before, [])} placement="money" />;
    }
    wrap(<MoneyTop />);
    expect(await screen.findByText("$55.00")).toBeInTheDocument();
    // A Helpr-delivered sale (pickup_home with a Helpr fee) pays the seller the items only.
    expect(declutterSalesBeforeHandover([{ ...delivered, handover: "pickup_home" }] as never, [], [])).toEqual([{ orderId: "o1", cents: 4500, itemsCents: 4500, count: 1 }]);
    // Two lines of one delivered order count the delivery once.
    expect(declutterSalesBeforeHandover([delivered, { ...delivered, line_id: "l2", price_cents: 500 }] as never, [], [])).toEqual([{ orderId: "o1", cents: 6000, itemsCents: 5000, count: 2 }]);
  });

  it("DEC-289 review: the manager's sale split shows from paid, not only after the handover", () => {
    const views = src("src/components/declutter/DeclutterHandoverViews.tsx");
    // Shown on every seller sale with money that is not cancelled, done or not.
    const gate = views.indexOf("{!cancelled && order.side === \"seller\" && items > 0 && <ManagerSaleShareGate orderId={order.orderId} itemsCents={items} itemCount={order.lines.length} />}");
    expect(gate).toBeGreaterThan(0);
    expect(gate).toBeLessThan(views.indexOf("{done ? ("));
  });

  it("FTU-1772: the prompt's total splits into what the Money page lists now and what comes after the handovers", async () => {
    st.cart = [SOLD];
    st.payouts = [PAYOUT];
    const a = wrap(<SellerPayoutPrompt />);
    expect(await screen.findByText("You sold Blue mug and Oak chair. Add your bank to get your $80.")).toBeInTheDocument();
    // Q4-31 review: one sale waits on its handover, so the line says "the handover", not "the handovers".
    expect(document.querySelector("[data-payout-split]")?.textContent).toBe("$40 of it is ready to send. The other $40 comes after the handover.");
    a.unmount();
    // Two sales (two orders) waiting: the plural line.
    st.cart = [SOLD, { ...SOLD, line_id: "l10", order_id: "o10", item_title: "Pine shelf" }];
    const two = wrap(<SellerPayoutPrompt />);
    await screen.findByText(/Add your bank to get your \$120\.$/);
    expect(document.querySelector("[data-payout-split]")?.textContent).toBe("$40 of it is ready to send. The other $80 comes after the handovers.");
    two.unmount();
    st.cart = [SOLD];
    // Only sales not handed over yet: say the money comes after the handovers (You › Money already lists it, DEC-293).
    // FTU-1772 review: the old line sent the seller to Money "once the handover is done".
    st.payouts = [];
    const b = wrap(<SellerPayoutPrompt />);
    await screen.findByText("You sold Oak chair. Add your bank to get your $40.");
    expect(document.querySelector("[data-payout-split]")?.textContent).toBe("All of it comes after the handover.");
    b.unmount();
    // Two sales waiting and nothing ready: the plural line, which must not send the seller to Money (FTU-1772 review).
    st.cart = [SOLD, { ...SOLD, line_id: "l11", order_id: "o11", item_title: "Pine shelf" }];
    const c = wrap(<SellerPayoutPrompt />);
    await screen.findByText(/Add your bank to get your \$80\.$/);
    expect(document.querySelector("[data-payout-split]")?.textContent).toBe("All of it comes after the handovers.");
    c.unmount();
    st.cart = [SOLD];
    // Only payout rows: the total is what the Money page lists, no extra line.
    st.cart = [];
    st.payouts = [PAYOUT];
    wrap(<SellerPayoutPrompt />);
    await screen.findByText("You sold Blue mug. Add your bank to get your $40.");
    expect(document.querySelector("[data-payout-split]")).toBeNull();
    expect(esDeclPayout["dpo.splitNowLater"]).toContain("{later}");
    expect(esDeclPayout["dpo.allAfterHandover"]).toBe("Todo llega después de las entregas.");
    expect(esDeclPayout["dpo.allAfterHandoverOne"]).toBe("Todo llega después de la entrega.");
    expect(esDeclPayout["dpo.splitNowLaterOne"]).toContain("{later}");
  });

  it("DEC-293: You › Money's top tile counts a seller's waiting sale, and the Earned card drops '0 jobs' and the empty tips column", () => {
    const rows = [
      { ...PAYOUT, order_id: "o1", title: "Oak chair", items: ["Oak chair"] },
      { ...PAYOUT, order_id: "o2", title: "Lamp", items: ["Lamp"], status: "succeeded" },
      { ...PAYOUT, order_id: "o3", title: "Rug", items: ["Rug"], attempts: 12 },
    ] as never;
    const none = { coming: null, held: null, pending: false, failed: false };
    const m = withSalesComing(none, rows, false, null, []);
    expect(m.coming).toMatchObject({ cents: 4000, hasPayoutAccount: false, sales: { cents: 4000, count: 1, titles: ["Oak chair"] } });
    expect(withSalesComing(none, [] as never, false, null, [])).toBe(none);
    const a = wrap(<HomeMoneyTiles money={m} placement="money" />);
    expect(screen.getByText("$40.00")).toBeInTheDocument();
    expect(screen.getByText("From Oak chair. Kept for you until you add your bank.")).toBeInTheDocument();
    a.unmount();
    const b = wrap(<HomeMoneyTiles money={withSalesComing(none, rows, true, null, [])} placement="money" />);
    expect(screen.getByText("From Oak chair. It goes out once the sale is final.")).toBeInTheDocument();
    b.unmount();
    // Several sales: "once each sale is final", never the singular "the sale".
    const two = [...(rows as unknown as object[]), { ...PAYOUT, order_id: "o4", title: "Desk", items: ["Desk"] }] as never;
    const b2 = wrap(<HomeMoneyTiles money={withSalesComing(none, two, true, null, [])} placement="money" />);
    expect(screen.getByText("From 2 sales. It goes out once each sale is final.")).toBeInTheDocument();
    expect(screen.queryByText(/once the sale is final/)).toBeNull();
    b2.unmount();
    // With job pay too: one sum, and a caption true for both.
    const jobs = { ...none, coming: { cents: 2500, at: "2026-12-10T00:00:00Z", overdue: false, severalDates: false, hasPayoutAccount: true } };
    const c = wrap(<HomeMoneyTiles money={withSalesComing(jobs, rows, true, null, [])} placement="money" />);
    expect(screen.getByText("$65.00")).toBeInTheDocument();
    expect(screen.getByText("From your jobs and sales")).toBeInTheDocument();
    c.unmount();
    // The Earned card for a seller with no jobs and no tips (DEC-293, 2026-12-05): no "· 0 jobs", no "$0.00 in tips" column.
    const props = { loading: false, range: "lifetime" as const, onRangeChange: () => {}, earnedDollars: 0, jobCount: 0, saleCount: 0, tipsDollars: 0, tipCount: 0, inProgressCount: 0 };
    const d = wrap(<EarningsSummaryCard {...props} hasSales />);
    expect(d.container.textContent).not.toMatch(/0 jobs/);
    expect(d.container.textContent).not.toMatch(/tips/);
    expect(d.container.querySelector("[data-earned-seller-only]")).not.toBeNull();
    d.unmount();
    // A member who never sold keeps the old card.
    const e = wrap(<EarningsSummaryCard {...props} />);
    expect(e.container.textContent).toMatch(/0 jobs/);
    expect(e.container.querySelector("[data-earned-seller-only]")).toBeNull();
    for (const k of ["mt.salesN", "mt.saleSoon", "mt.salesSoon", "mt.saleKept", "mt.jobsAndSales"] as const) expect(esMoneyTiles[k], k).toBeTruthy();
  });

  it("DEC-293 review: a seller with a paid sale not handed over yet (no payout row) sees it coming on You › Money, never '0 jobs'", async () => {
    const none: HomeMoney = { coming: null, held: null, pending: false, failed: false };
    const props = { loading: false, range: "lifetime" as const, onRangeChange: () => {}, earnedDollars: 0, jobCount: 0, saleCount: 0, tipsDollars: 0, tipCount: 0, inProgressCount: 0 };
    // The same read and sums EarningsTab uses for its top tile and Earned card (useEarningsData's salesBeforeHandover).
    function MoneyTop({ rows, ready }: { rows: SalePayout[]; ready: boolean }) {
      const before = useSalesBeforeHandover("u1", rows);
      const money = withSalesComing(none, rows, ready, before, []);
      const hasSales = rows.length > 0 || !!before;
      return <><HomeMoneyTiles money={money} placement="money" /><EarningsSummaryCard {...props} hasSales={hasSales} /></>;
    }
    st.cart = [SOLD] as unknown as CartLine[];
    const a = wrap(<MoneyTop rows={[]} ready />);
    await screen.findByText("From Oak chair. It goes out after the handover.");
    expect(screen.getByText("$40.00")).toBeInTheDocument();
    expect(a.container.textContent).not.toMatch(/0 jobs/);
    expect(a.container.querySelector("[data-earned-seller-only]")).not.toBeNull();
    a.unmount();
    // Less a $5 card-fee debt, as the prompt and the handover pay it.
    st.owed = [{ id: "d1", kind: "seller", cents: 500 }];
    const b = wrap(<MoneyTop rows={[]} ready />);
    await screen.findByText("$35.00");
    b.unmount();
    st.owed = [];
    // Once the handover wrote its payout row, the sale counts once (from the row), not twice.
    const handed = [{ ...PAYOUT, order_id: "o1", title: "Oak chair", items: ["Oak chair"] }] as unknown as SalePayout[];
    const c = wrap(<MoneyTop rows={handed} ready />);
    await screen.findByText("From Oak chair. It goes out once the sale is final.");
    expect(screen.getByText("$40.00")).toBeInTheDocument();
    c.unmount();
    // No sale at all: no tile, and the old Earned card.
    st.cart = [];
    const d = wrap(<MoneyTop rows={[]} ready />);
    await new Promise((r) => setTimeout(r, 0));
    expect(d.container.textContent).toMatch(/0 jobs/);
    d.unmount();
    const tab = src("src/components/profile/EarningsTab.tsx");
    expect(tab).toMatch(/hasSales=\{hasSales\}/);
    expect(tab).toContain("const hasSales = (salePayouts ?? []).length > 0 || !!salesBeforeHandover;");
    // DEC-293 review: Home's account rule (a Stripe account exists), pinned on the mounted page in q4-31-money.test.tsx.
    expect(tab).toContain("withSalesComing(money, salePayouts ?? [], !!profile?.stripe_account_id, salesBeforeHandover ?? null, openProblemOrders)");
    expect(src("src/components/profile/earningsTab/useEarningsData.ts")).toMatch(/salesBeforeHandover = useSalesBeforeHandover\(helperId, sales\.data\)/);
    for (const k of ["mt.saleAfterHandover", "mt.salesAfterHandover"] as const) {
      expect(enMoneyTiles[k], k).toBeTruthy();
      expect(esMoneyTiles[k], k).toBeTruthy();
    }
  });

  it("DEC-293 Q4-31 review: the caption counts sales, not items, and never shows a row's shortened English label", () => {
    const none: HomeMoney = { coming: null, held: null, pending: false, failed: false };
    // One paid order with two items, not handed over yet: one sale, named, in the singular.
    const lamp = { ...SOLD, line_id: "l2", item_id: "i2", item_title: "Lamp", price_cents: 1000 };
    const before = salesBeforeHandoverNet([SOLD, lamp] as never, [], [], [], []);
    expect(before).toEqual({ cents: 5000, count: 1, titles: ["Oak chair", "Lamp"] });
    const a = wrap(<HomeMoneyTiles money={withSalesComing(none, [], true, before, [])} placement="money" />);
    expect(screen.getByText("From Oak chair and 1 more. It goes out after the handover.")).toBeInTheDocument();
    expect(screen.queryByText(/2 sales/)).toBeNull();
    a.unmount();
    // One payout row for a three-item sale: one sale, named from its items, never "Desk and 2 more" as an item.
    const desk = [{ ...PAYOUT, order_id: "o5", title: "Desk and 2 more", items: ["Desk", "Lamp", "Rug"] }] as never;
    const m = withSalesComing(none, desk, true, null, []);
    expect(m.coming?.sales).toMatchObject({ count: 1, titles: ["Desk", "Lamp", "Rug"] });
    const b = wrap(<HomeMoneyTiles money={m} placement="money" />);
    expect(screen.getByText("From Desk and 2 more. It goes out once the sale is final.")).toBeInTheDocument();
    b.unmount();
    // A row with no item titles (label "Declutter sale") names nothing in the prompt and reads "your Declutter sale".
    const unnamed = [{ ...PAYOUT, order_id: "o6", title: "Declutter sale", items: [] }] as never;
    expect(declutterMoneyWaiting([] as never, unnamed, [])).toEqual({ cents: 4000, titles: [] });
    expect(declutterMoneyWaiting([] as never, desk, []).titles).toEqual(["Desk", "Lamp", "Rug"]);
    const c = wrap(<HomeMoneyTiles money={withSalesComing(none, unnamed, true, null, [])} placement="money" />);
    expect(screen.getByText("From your Declutter sale. It goes out once the sale is final.")).toBeInTheDocument();
    c.unmount();
    // A row and an unhanded order: two sales, the plural.
    const d = wrap(<HomeMoneyTiles money={withSalesComing(none, desk, true, before, [])} placement="money" />);
    expect(screen.getByText("From 2 sales. It goes out once each sale is final.")).toBeInTheDocument();
    d.unmount();
    expect(esMoneyTiles["mt.saleItemsMore"]).toBe("{item} y {n} más");
    expect(esMoneyTiles["mt.yourSale"]).toBe("su venta de Declutter");
    expect(src("src/components/declutter/SellerPayoutPrompt.tsx")).not.toContain("p.title ? [p.title]");
  });
});
