/**
 * Fix queue 12-03, packet OWN-1: DEC-195 part 2 (owner 2026-12-11). No Helpr took the delivery and the seller only
 * offers meetups: the sale becomes a meetup set up in the order chat, never a pickup at the seller's home. The server's
 * behavior (money, notices, privacy, booking to payout) is proved by src/test/pglite/own1NoHelprMeetup.pglite.mjs.
 *
 * @mutate supabase/migrations/20261211170000_declutter_no_helpr_becomes_a_meetup.sql |       IF NOT v_home THEN |       IF false THEN
 * @mutate supabase/migrations/20261211170000_declutter_no_helpr_becomes_a_meetup.sql | NEW.handover IN ('pickup_home', 'meetup') | NEW.handover = 'pickup_home'
 * @mutate supabase/migrations/20261211170000_declutter_no_helpr_becomes_a_meetup.sql | NOT IN ('pickup_home', 'meetup') | NOT IN ('pickup_home')
 * @mutate supabase/migrations/20261211171158_declutter_rough_pickup_spot.sql | v_open AND (v_side = 'seller' OR COALESCE(o.handover, '') IN ('porch', 'pickup_home')); | v_open AND (v_side = 'seller' OR true);
 * @mutate supabase/migrations/20261211170000_declutter_no_helpr_becomes_a_meetup.sql | (o.seller_id, 'declutter_pickups', 'Set up a meetup | (o.seller_id, 'payment', 'Set up a meetup
 * @mutate src/components/declutter/paidOrders.ts | (order.handover === "pickup_home" \|\| order.handover === "meetup") && | order.handover === "pickup_home" &&
 * @mutate src/components/declutter/DeclutterNoHelpr.tsx | t(meet ? "dnh.bodyMeet" : "dnh.body", { | t("dnh.body", {
 * @mutate src/components/declutter/DeclutterMeetup.tsx |   if (m === null) { |   if (false) {
 * @mutate src/components/declutter/DeclutterPickupWindows.tsx | {chatMeet ? t("dpk.w.chatMeet") : | {false ? null :
 * @mutate src/components/declutter/BuyingOrders.tsx | if (at === 0 && f.chatMeet) return | if (false) return
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx |         {!meetsFromChat(order) && <><label | {<><label
 * @mutate src/components/declutter/DeclutterHandoverViews.tsx | noHelprFallback(order) && !booking?.slot_start | order.handover === "pickup_home" && !booking?.slot_start
 */
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const TO = { en: "2026-12-18T18:00:00Z" };
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock("@/lib/declutter/noHelpr", () => ({
  fetchNoHelprChoice: async () => ({ refund_cents: 4064, card_fee_cents: 206, delivery_refunded_cents: 1800, pickup_by: TO.en }),
  cancelAfterNoHelpr: async () => ({ result: "refunding" }), fetchHelprNoShowReport: async () => null,
}));
vi.mock("@/lib/declutter/meetup", async () => ({
  ...(await vi.importActual<typeof import("@/lib/declutter/meetup")>("@/lib/declutter/meetup")), fetchOrderMeetup: async () => null,
}));
vi.mock("@/lib/declutter/handover", async () => ({
  ...(await vi.importActual<typeof import("@/lib/declutter/handover")>("@/lib/declutter/handover")),
  fetchOrderPickupWindows: async () => ({
    windows: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, starts: "08:00", ends: "20:00" })),
    latestPickupAt: new Date(Date.now() + 5 * 86_400_000).toISOString(),
  }),
}));

import { NoHelprChoice } from "@/components/declutter/DeclutterNoHelpr";
import { MeetupPanel } from "@/components/declutter/DeclutterMeetup";
import { PickupSlotPicker } from "@/components/declutter/DeclutterPickupWindows";
import { buyerNextStep, buyerOrderFacts } from "@/components/declutter/BuyingOrders";
import { meetsFromChat, noHelprFallback } from "@/components/declutter/paidOrders";
import { enDeclBuy } from "@/lib/i18n/enDeclBuy";
import { enDeclDeliver } from "@/lib/i18n/enDeclDeliver";
import { esDeclPanels } from "@/lib/i18n/esDeclPanels";
import { esDeclDeliver } from "@/lib/i18n/esDeclDeliver";
import { blankSqlComments } from "@/test/helpers/blankNonCode";
import { newestFunction, readCode } from "@/test/helpers/parityReaders";

const wrap = (ui: ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const sql = (fn: string) => blankSqlComments(newestFunction(fn).body).replace(/\s+/g, " ");
const order = (handover: string, delivery_cents: number) => ({ handover, status: "paid", lines: [{ price_cents: 4000, source: "cart", delivery_cents }] }) as unknown as Parameters<typeof buyerOrderFacts>[0];
const HOME = /seller's home|your home|casa del vendedor/i;

describe("DEC-195: no Helpr took it and the seller only meets up", () => {
  it("DEC-195 server: the fallback is a meetup unless every item's listing allows a pickup at the seller's", () => {
    const body = sql("declutter_delivery_on_task_event");
    const at = body.indexOf("IF NOT v_home THEN");
    expect(at).toBeGreaterThan(0);
    const meet = body.slice(at, body.indexOf("END IF;", at));
    expect(meet).toContain("SET handover = 'meetup', book_by = COALESCE(book_by, paid_at + interval '7 days')");
    expect(meet).toContain("declutter_notify(o.seller_id, 'declutter_pickups', 'Set up a meetup with the buyer'");
    expect(meet).not.toMatch(/pick up at the seller's home|book a pickup at your home/);
    expect(body).toContain("i.handovers IS NOT NULL AND NOT (i.handovers && ARRAY['porch', 'pickup_home']::text[])");
    // The fee comes back before either branch, by the one refund path.
    expect(body.indexOf("declutter_delivery_refund(o.id, 'no_helpr')")).toBeLessThan(at);
    expect(sql("declutter_orders_fee_rule_frozen")).toContain("OLD.handover = 'delivery' AND NEW.handover IN ('pickup_home', 'meetup')");
    expect(sql("declutter_no_helpr_refusal")).toContain("NOT IN ('pickup_home', 'meetup')");
  });

  it("DEC-195 server: no read gives a delivery or meetup buyer the seller's address", () => {
    expect(sql("declutter_order_place")).toContain("(v_side = 'seller' OR COALESCE(o.handover, '') IN ('porch', 'pickup_home'))");
    expect(sql("declutter_address_access")).toMatch(/NOT IN \('seller_delivery', 'meetup', 'ship', 'delivery'\)/);
  });

  it("DEC-195 only an order that paid for a Helpr and fell through is the chat meetup", () => {
    expect([order("meetup", 1800), order("meetup", 0), order("pickup_home", 1800), order("delivery", 1800)].map(meetsFromChat)).toEqual([true, false, false, false]);
    expect([order("meetup", 1800), order("pickup_home", 1800), order("pickup_home", 0), order("delivery", 1800)].map(noHelprFallback)).toEqual([true, true, false, false]);
  });

  it("DEC-195 buyer: the choice says the money is back, meet up by chat or cancel, and never the seller's home", async () => {
    wrap(<NoHelprChoice orderId="o1" meet />);
    const line = await screen.findByText(/Your \$18 for delivery is coming back the way you paid\./);
    expect(line.textContent).toMatch(/Message them to agree on a public place and a time, then book that time by .+\. Or cancel the sale\./);
    expect(document.body.textContent).not.toMatch(HOME);
    expect(screen.getByRole("button", { name: "Cancel and get $40.64 back" })).toBeInTheDocument();
  });

  it("DEC-195 both sides: the card says where they'll meet is agreed in chat", async () => {
    for (const side of ["buyer", "seller"] as const) {
      const { unmount } = wrap(<MeetupPanel orderId="o1" side={side} slotStart={null} />);
      expect(await screen.findByText(enDeclBuy["dmt.chatPlace"])).toBeInTheDocument();
      unmount();
    }
  });

  it("DEC-195 buyer: the next step and the time chips speak of the time the two agreed on", async () => {
    const step = buyerNextStep(buyerOrderFacts(order("meetup", 1800), {}), null);
    expect(step).toMatchObject({ who: "you", text: "Message the seller to agree on a place and a time, then book it" });
    expect(buyerNextStep(buyerOrderFacts(order("meetup", 0), {}), null)).toMatchObject({ text: "Book a time to meet at the safe spot" });
    wrap(<PickupSlotPicker orderId="o1" value={null} onPick={() => {}} fallback={null} chatMeet />);
    expect(await screen.findByText("Pick the time you two agreed on")).toBeInTheDocument();
    expect(screen.queryByText(/The seller's pickup times/)).toBeNull();
  });

  it("DEC-195 the order card wires it: the choice shows on the meetup, and the seller is asked for no photo", () => {
    const card = readCode("src/components/declutter/DeclutterHandoverViews.tsx");
    expect(card).toContain("noHelprFallback(order) && !booking?.slot_start && !problem && <NoHelprChoice orderId={order.orderId} meet={meetsFromChat(order)} />");
    expect(card).toContain("{!meetsFromChat(order) && <><label htmlFor={fileId}");
    expect(readCode("src/components/declutter/DeclutterBookingPanel.tsx")).toContain("chatMeet={meetsFromChat(order)}");
  });

  it("DEC-195 every new line is in Spanish too, and the delivery step no longer promises a pickup at the seller's home", () => {
    for (const k of ["dmt.chatPlace", "dbuy.nx.chatMeet", "dpk.w.chatMeet"] as const) {
      expect(enDeclBuy[k]).toBeTruthy();
      expect((esDeclPanels as Record<string, string>)[k]).toBeTruthy();
    }
    expect(enDeclDeliver["dnh.bodyMeet"]).not.toMatch(HOME);
    expect((esDeclDeliver as Record<string, string>)["dnh.bodyMeet"]).toMatch(/\{delivery\}.*\{date\}/);
    expect(enDeclBuy["dbuy.q4.dFindingBy"]).toMatch(/pick it up or meet the seller instead/);
  });
});
