/**
 * DBU-02 / DBU-03 / DBU-05: the buyer's card on a porch pickup follows docs/specs/declutter-porch-pickup.md, state by
 * state: which list it is under, its one button and its line, by the window the buyer picked. Server half:
 * src/test/pglite/dbuPorchPickupStates.pglite.mjs.
 *
 * @mutate src/components/declutter/DeclutterPorchDay.tsx |   const end = booking.window_end ?? booking.slot_end ?? null; |   const end = booking.slot_end ?? null;
 * @mutate src/components/declutter/OrderSteps.tsx | ((!!f.out \|\| !!f.late) && !f.pickedUp) | (!!f.out && !f.pickedUp)
 * @mutate src/components/declutter/BuyingOrders.tsx | (f.late && !f.out ? "It wasn't put out" : "I got it") | "I got it"
 * @mutate src/components/declutter/problemReasons.ts |     porchOut: [["not_received", "It isn't there"], |     porchOut: [
 * @mutate src/lib/declutter/declutterTodos.ts |         : s.late_from && !s.picked_up_at && now >= Date.parse(s.late_from) |         : false
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { buyerNextAction, buyerNextStep, buyerOrderFacts } from "@/components/declutter/BuyingOrders";
import { orderBucket } from "@/components/declutter/OrderSteps";
import { noShowFrom, pickupTimeOver, porchBuyerWindowEnd } from "@/components/declutter/DeclutterPorchDay";
import { PROBLEM_REASONS } from "@/components/declutter/problemReasons";
import { declutterTodos } from "@/lib/declutter/declutterTodos";
import type { CartLine } from "@/lib/declutter/api";

const at = (hhmm: string) => Date.parse(`2026-12-05T${hhmm}:00-06:00`);
const iso = (ms: number) => new Date(ms).toISOString();
/** Booked Sat Dec 5, 9 to 11 AM; the booking row itself always ends 30 minutes in. */
const booking = { slot_start: iso(at("09:00")), slot_end: iso(at("09:30")), window_end: iso(at("11:00")), pickup_day: null, porch_until: null };
const order = { handover: "porch", status: "paid", lines: [{ price_cents: 1000, source: "buy_now" as const }] };
const row = (over: object = {}) => ({ set_out_at: null, picked_up_at: null, confirmed_at: null, seller_confirmed_at: null, ...over });
const facts = (now: number, handover = row(), b: typeof booking | null = booking) =>
  buyerOrderFacts(order as never, { slotStart: b?.slot_start ?? null, windowEnd: b ? porchBuyerWindowEnd(b) : null, handover }, now);
const said = (now: number, handover = row(), b: typeof booking | null = booking) => {
  const f = facts(now, handover, b);
  return [orderBucket(f), buyerNextAction(f), buyerNextStep(f, null, null, null, null, { chosen: b ? "Sat 12/5, 9–11 AM" : null, by: null }).text] as const;
};

describe("a porch pickup, state by state, on the buyer's card", () => {
  it("1, 2, 3 and 5: nothing booked, waiting, in the window, and out", () => {
    expect(said(at("08:00"), row(), null).slice(0, 2)).toEqual(["needs_you", "Pick a pickup time"]);
    for (const now of [at("08:00"), at("09:40"), at("10:59")]) {
      expect(said(now)).toEqual(["upcoming", null, "Pickup Sat 12/5, 9–11 AM · porch. Wait for the porch photo before you go."]);
    }
    expect(said(at("12:00"), row({ set_out_at: iso(at("10:30")) })).slice(0, 2)).toEqual(["needs_you", "I got it"]);
  });

  it("4: once the window ends with no photo it is the buyer's move, and the card says so", () => {
    const [bucket, action, line] = said(at("11:01"));
    expect([bucket, action]).toEqual(["needs_you", "It wasn't put out"]);
    expect(line).toMatch(/^The seller didn't put it out by Sat, Dec 5, 11:00 AM\.$/);
  });

  it("the clock is the window the buyer picked, never the booking's own 30 minutes, and a later 'out until' wins", () => {
    expect(porchBuyerWindowEnd(booking)).toBe(iso(at("11:00")));
    expect(porchBuyerWindowEnd({ ...booking, porch_until: iso(at("13:00")) })).toBe(iso(at("13:00")));
    expect(porchBuyerWindowEnd({ ...booking, porch_until: iso(at("10:00")) })).toBe(iso(at("11:00")));
    expect(pickupTimeOver(booking, at("10:59"), false, true)).toBe(false);
    expect(pickupTimeOver(booking, at("11:00"), false, true)).toBe(true);
    expect(noShowFrom(booking, false, true)).toBe(iso(at("10:45"))); // the button adds its own 15 minutes
  });

  it("5: with the photo in the buyer can say the item isn't there; a buyer with it in hand is not asked that", () => {
    expect(PROBLEM_REASONS.buyer.porchOut[0]).toEqual(["not_received", "It isn't there"]);
    expect(PROBLEM_REASONS.buyer.handover.map(([r]) => r)).not.toContain("not_received");
    expect(readFileSync("src/components/declutter/DeclutterHandoverViews.tsx", "utf8")).toContain('stage={atPorch ? "porchOut" : atHandover ? "handover" : "waiting"}');
  });

  it("4: Home's to-do and the badge count it from the same moment", () => {
    const line = (late: number) => ({ line_id: "l", order_id: "o", my_side: "buyer", status: "paid", order_status: "paid", handover: "porch", item_title: "Lamp", price_cents: 1000,
      pickup_booked: true, pickup_at: booking.slot_start, buyer_state: { set_out_at: null, picked_up_at: null, confirmed_at: null, seller_confirmed_at: null, no_show_reported_at: null,
        buyer_no_show_answer_by: null, needs_time: false, move_asked: false, delivered_at: null, late_from: iso(late) } }) as unknown as CartLine;
    expect(declutterTodos([line(at("11:00"))], [], at("10:59"))).toHaveLength(0);
    expect(declutterTodos([line(at("11:00"))], [], at("11:00"))[0]?.item.title).toBe("Was Lamp put out for you?");
  });
});
