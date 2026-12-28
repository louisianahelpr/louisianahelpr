/**
 * Fix queue 1203, Q4-18 second pass (Declutter: after payment, order status and handover). One test per finding,
 * named by its id. The SQL behaviour is proved red/green in PGlite (each applies its migration 3x; NEW_MIGRATION=skip
 * runs the old bodies and fails):
 *   DEC-162, DEC-163, DEC-164  src/test/pglite/declutterRemindersMeetupOpenOrder.pglite.mjs (skip -> 14 FAIL)
 *   DEC-168                    src/test/pglite/declutterAdminProblemTalkPhoto.pglite.mjs (skip -> red)
 *   DEC-172                    src/test/pglite/declutterOrderOtherFirstName.pglite.mjs (skip -> 11 FAIL)
 * Here: the newest bodies keep those lines, and the screens say and show what the server now does.
 *
 * @mutate supabase/migrations/20261228061307_dbu_porch_pickup_one_table_of_states.sql |        -- CHANGED (Q4-18, DEC-162): a booked safe-spot meetup is reminded too.\n       AND o.handover IN ('pickup_home', 'porch', 'meetup') |        AND o.handover IN ('pickup_home', 'porch')
 * @mutate supabase/migrations/20261228061307_dbu_porch_pickup_one_table_of_states.sql |     PERFORM public.declutter_notice_about(r.order_id);\n |
 * @mutate supabase/migrations/20261208010000_declutter_reminders_meetup_open_the_order.sql | 'type', 'declutter_pickups', 'link', public.declutter_notice_order_link(p_user, p_other, public.declutter_notice_link(p_link))) | 'type', 'declutter_pickups', 'link', public.declutter_notice_link(p_link))
 * @mutate supabase/migrations/20261208010000_declutter_reminders_meetup_open_the_order.sql | and it counts as a strike on your account. | .
 * @mutate supabase/migrations/20261208010100_declutter_admin_problem_talk_photo.sql |                om.id, om.photo_path |                om.id, NULL::text
 * @mutate src/components/admin/settings/DeclutterProblemTalk.tsx |                 {o.photo_path ? <OrderTalkMessagePhoto path={o.photo_path} /> : null} |
 * @mutate src/components/declutter/useOrderOtherPerson.ts |   const named = allowed.isSuccess && (allowed.data === null \|\| allowed.data.first !== null); |   const named = true;
 * @mutate src/components/declutter/CancelledOrderNote.tsx | {owed > 0 ? ` ${t("drf.cx.feeDebt", { amount: formatPrice(owed) })}` : ""} |
 * @mutate src/components/declutter/DeclutterEndedSales.tsx | {owed(l) > 0 ? ` ${t("dsl.end.feeDebt", { amount: formatPrice(owed(l)) })}` : ""} |
 * @mutate src/components/declutter/BuyingOrders.tsx |   return back != null && back > 0 ? t( |   return false ? t(
 * @mutate src/components/declutter/BuyingOrders.tsx |  : by && orderStepAt(f) === 0 ? { body: t(f.free ? "dbuy.nx.byStrike" : "dbuy.nx.byStrikePaid") } : {}) }); |  : {}) });
 * @mutate src/components/declutter/BuyingOrders.tsx | t(f.free ? "dbuy.nx.byStrike" : "dbuy.nx.byStrikePaid") | t("dbuy.nx.byStrike")
 */
import { resolve } from "node:path";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { blankSqlComments } from "@/test/helpers/blankNonCode";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import type { CartLine } from "@/lib/declutter/api";
import type { OrderFacts } from "@/components/declutter/OrderSteps";

const state = vi.hoisted(() => ({
  firstName: null as { first: string | null } | null,
  card: vi.fn(async () => ({ name: "Ann S.", avatarUrl: "https://a.test/ann.jpg", joinedAt: null })),
  debts: new Map<string, number>(),
  tables: {} as Record<string, unknown[]>,
}));
vi.mock("@/lib/declutter/reviews", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/reviews")>()),
  fetchOrderOtherPerson: async () => "u2",
  fetchOrderOtherFirstName: async () => state.firstName,
}));
vi.mock("@/lib/declutter/api", async (orig) => ({ ...(await orig<typeof import("@/lib/declutter/api")>()), fetchSellerCard: state.card }));
vi.mock("@/lib/declutter/adminProblemCase", () => ({
  fetchProblemTalk: async () => [
    { kind: "order_chat", side: "buyer", body: "", said_at: "2026-12-01T15:00:00Z", answer: null, answered_at: null, removed: false, photo_path: "o1/talk/crack.jpg" },
  ],
}));
vi.mock("@/lib/declutter/handover", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/handover")>()),
  handoverPhotoUrl: async (p: string) => `https://signed.test/${p}`,
}));
vi.mock("@/lib/declutter/orderFeeDebts", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/orderFeeDebts")>()),
  fetchOrderFeeDebts: async () => state.debts,
}));
vi.mock("@/components/declutter/myItemsQuery", () => ({ myItemsQuery: () => ({ queryKey: ["mine"], queryFn: async () => [] }) }));
vi.mock("@/hooks/useCurrentUser", () => ({ useCurrentUser: () => ({ user: { id: "s1" } }) }));

import { useOrderOtherPerson } from "@/components/declutter/useOrderOtherPerson";
import { ProblemTalk } from "@/components/admin/settings/DeclutterProblemTalk";
import { CancelledOrderNote } from "@/components/declutter/CancelledOrderNote";
import { EndedSaleRows } from "@/components/declutter/DeclutterEndedSales";
import { EndedLine, buyerNextStep } from "@/components/declutter/BuyingOrders";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";
import { enDeclRefund } from "@/lib/i18n/enDeclRefund";
import { esDeclRefund } from "@/lib/i18n/esDeclRefund";
import { enDeclutter } from "@/lib/i18n/enDeclutter";
import { esDeclutter } from "@/lib/i18n/esDeclutter";

afterEach(cleanup);

const DEFS = effectiveDefs(resolve(process.cwd(), "supabase/migrations"));
/** The newest definition of a function in the migration tree (effectiveDefs: any dollar-quote tag), comments blanked. */
const newest = (name: string): string => blankSqlComments(DEFS.get(name)?.stmt ?? "");
const wrap = (ui: ReactNode) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{ui}</QueryClientProvider>;
};

describe("Q4-18 second pass: reminders", () => {
  it("DEC-162: the 1-hour sweep reminds a booked meetup, naming its spot", () => {
    const sweep = newest("declutter_pickup_reminder_sweep");
    expect(sweep.length).toBeGreaterThan(1000);
    expect(sweep).toMatch(/o\.handover IN \('pickup_home', 'porch', 'meetup'\)/);
    expect(sweep).toMatch(/'Meetup in 1 hour'/);
    expect(sweep).toMatch(/FROM public\.declutter_order_meetups m WHERE m\.order_id = r\.order_id/);
  });

  it("DEC-163: both sweeps say which order the reminders are about, and the reminder email opens it", () => {
    expect(newest("declutter_pickup_reminder_sweep")).toMatch(/PERFORM public\.declutter_notice_about\(r\.order_id\)/);
    expect(newest("declutter_book_by_reminder_sweep")).toMatch(/PERFORM public\.declutter_notice_about\(r\.id\)/);
    expect(newest("declutter_pickup_remind")).toMatch(/'link', public\.declutter_notice_order_link\(p_user, p_other, public\.declutter_notice_link\(p_link\)\)/);
  });

  it("DEC-164: the book-by reminder says the fee is kept and it is a strike; the card says it under the picker", () => {
    const book = newest("declutter_book_by_reminder_sweep");
    expect(book).toMatch(/it counts as a strike on your account/);
    expect(book).toMatch(/you get the item price back,/);
    // Owner 2026-10-25: members see only the amount, never a fee name. The reminder's words are the format string.
    const words = book.match(/format\('%s for %s by %s\.[\s\S]*?'\/declutter\?tab=buying'/)?.[0] ?? "";
    expect(words).toMatch(/it counts as a strike/);
    expect(words).not.toMatch(/\bfee\b/);
    expect(book).toMatch(/'Book a time to meet: 2 hours left'/);
    expect(book).not.toMatch(/or the order is cancelled and the item price refunded/);
    const next = buyerNextStep({ handover: "pickup_home" } as OrderFacts, null, null, null, null, { chosen: null, by: "Fri 12/11, 5:00 PM" });
    expect(next.by).toBe("Fri 12/11, 5:00 PM");
    // FTU-0804: a paid order's card says what comes back, like the reminder; a free claim says only the strike.
    expect(next.body).toBe(enDeclBuy["dbuy.nx.byStrikePaid"]);
    expect(next.body).toContain("you get the item price back");
    expect(buyerNextStep({ handover: "pickup_home", free: true } as OrderFacts, null, null, null, null, { chosen: null, by: "Fri 12/11, 5:00 PM" }).body).toBe(enDeclBuy["dbuy.nx.byStrike"]);
    // Once a time is booked there is no deadline line.
    expect(buyerNextStep({ handover: "pickup_home", booked: true } as OrderFacts, null).body ?? null).toBeNull();
  });
});

describe("Q4-18 second pass: the card and the admin case", () => {
  it("DEC-168: the admin case shows a photo-only order-chat message's photo", async () => {
    expect(newest("declutter_admin_problem_talk")).toMatch(/om\.id, om\.photo_path/);
    const { container } = render(wrap(<ProblemTalk problemId="p1" />));
    // The signed photo arrives and becomes the thumb the two sides see (it opens in the app's viewer).
    await waitFor(() => expect(container.querySelector("button[data-order-talk-msg-photo]")).not.toBeNull());
    expect(screen.getByRole("button", { name: "Open the photo" })).toBeTruthy();
  });

  it("DEC-172: after a block or a ban the order card names nobody and shows no photo", async () => {
    state.firstName = { first: null };
    state.card.mockClear();
    const hidden = renderHook(() => useOrderOtherPerson("o1", "u1", "buyer"), { wrapper: ({ children }) => wrap(children) });
    await waitFor(() => expect(hidden.result.current.otherId).toBe("u2"));
    await new Promise((r) => setTimeout(r, 20));
    expect(hidden.result.current).toMatchObject({ who: "the seller", first: null, name: null, avatarUrl: null });
    expect(state.card).not.toHaveBeenCalled();
    hidden.unmount();
    state.firstName = { first: "Ann" };
    const shown = renderHook(() => useOrderOtherPerson("o2", "u1", "buyer"), { wrapper: ({ children }) => wrap(children) });
    await waitFor(() => expect(shown.result.current.who).toBe("Ann"));
    await waitFor(() => expect(shown.result.current.avatarUrl).toBe("https://a.test/ann.jpg"));
    shown.unmount();
  });

  it("DEC-174: the seller's cancelled note and ended row say the amount owed comes out of the next payout", async () => {
    state.debts = new Map([["o1", 310]]);
    render(wrap(<CancelledOrderNote side="seller" userId="s1" orderId="o1" itemIds={["i1"]} />));
    expect(await screen.findByText(/Since the sale fell through on your side, \$3\.10 comes out of your next Declutter payout\./)).toBeTruthy();
    cleanup();
    const line = {
      line_id: "l1", item_id: "i1", item_title: "Wicker basket", my_side: "seller", seller_id: "s1", price_cents: 2000,
      status: "cancelled_by_seller", checkout_by: null, order_id: "o1", order_status: "refunded", handover: "porch",
      premium_cents: 150, total_cents: 2150, porch_ok: true,
    } as unknown as CartLine;
    render(wrap(<ul><EndedSaleRows lines={[line]} /></ul>));
    expect(await screen.findByText(/Since the sale fell through on your side, \$3\.10 comes out of your next Declutter payout\./)).toBeTruthy();
    cleanup();
    // A seller who is out (banned, suspended, 3 strikes) has the order closed as 'missed' with the fee as their debt.
    state.debts = new Map([["o2", 120]]);
    const out = { ...line, line_id: "l2", order_id: "o2", status: "missed" } as unknown as CartLine;
    render(wrap(<ul><EndedSaleRows lines={[out]} /></ul>));
    expect(await screen.findByText(/Since the sale fell through on your side, \$1\.20 comes out of your next Declutter payout\./)).toBeTruthy();
  });

  it("DEC-174: a refunded paid order's ended line says how much comes back, and a no-show says the strike", () => {
    const line = {
      line_id: "l1", item_id: "i1", item_title: "Wicker basket", my_side: "buyer", seller_id: "s1", price_cents: 2000,
      status: "missed", checkout_by: null, order_id: "o1", order_status: "refunded", handover: "porch",
      premium_cents: 150, total_cents: 2150, porch_ok: true,
    } as unknown as CartLine;
    const { container, rerender } = render(<ul><EndedLine line={line} back={2000} /></ul>);
    expect(container.textContent).toContain("This sale was cancelled. $20 is coming back to you the way you paid.");
    rerender(<ul><EndedLine line={line} back={2000} struck /></ul>);
    expect(container.textContent).toContain("is coming back to you the way you paid. This counted as a strike.");
    expect(container.textContent).not.toMatch(/fee/i);
    rerender(<ul><EndedLine line={{ ...line, status: "cancelled_by_seller" }} back={2150} /></ul>);
    expect(container.textContent).toContain("The seller cancelled this sale. $21.50 is coming back to you the way you paid.");
  });

  it("DEC-164 / DEC-174: every new string has its Spanish twin and reads plain", () => {
    const pairs: [Record<string, string>, Record<string, string>, string[]][] = [
      [enDeclBuy, esDeclPanels, ["dbuy.end.saleCancelledBack", "dbuy.end.saleCancelledByBack", "dbuy.end.saleCancelledBackStruck", "dbuy.nx.byStrike", "dbuy.nx.byStrikePaid"]],
      [enDeclRefund, esDeclRefund, ["drf.cx.feeDebt"]],
      [enDeclutter, esDeclutter, ["dsl.end.feeDebt"]],
    ];
    // DEC-174 (review): the seller's debt line says why, and never right after "no payout" without a reason.
    const debt: [Record<string, string>, Record<string, string>, string][] = [[enDeclRefund, esDeclRefund, "drf.cx.feeDebt"], [enDeclutter, esDeclutter, "dsl.end.feeDebt"]];
    for (const [en, es, k] of debt) {
      expect(en[k]).toBe("Since the sale fell through on your side, {amount} comes out of your next Declutter payout.");
      expect(es[k]).toBe("Como la venta no se hizo por su parte, se descuentan {amount} de su próximo pago de Declutter.");
    }
    for (const [en, es, keys] of pairs) {
      for (const k of keys) {
        expect(en[k], k).toBeTruthy();
        expect(es[k], k).toBeTruthy();
        expect(es[k]).not.toBe(en[k]);
        expect(en[k]).not.toMatch(/—|!/);
        // Owner 2026-10-25: members never see a fee name, only the amount.
        expect(en[k], k).not.toMatch(/\bfees?\b/i);
        expect(es[k], k).not.toMatch(/comisi[oó]n|tarifa|cargo/i);
      }
    }
  });
});
