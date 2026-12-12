/**
 * FTU-1761 review: the paid checkout is priced and checked on the same lines declutter_start_checkout takes. When a
 * priced line waits, a free claim ($0, not a trade) has its own free card and is left out; trades stay; nothing is
 * dropped when no priced line waits. ship-rates saves only these lines' ids; declutter-checkout's pickup-way checks read
 * only these lines.
 *
 * @mutate supabase/functions/_shared/paidCheckoutLines.ts |   return lines.filter((l) => !hasPaid \|\| l.price_cents > 0 \|\| l.source === "swap"); |   return [...lines];
 * @mutate supabase/functions/_shared/paidCheckoutLines.ts |   const hasPaid = lines.some((l) => l.price_cents > 0 && live(l)); |   const hasPaid = lines.some((l) => l.price_cents > 0);
 * @mutate supabase/functions/_shared/paidCheckoutLines.ts |     \|\| nowMs <= Date.parse(l.created_at) | \|\| true \|\| nowMs <= Date.parse(l.created_at)
 * @mutate supabase/functions/ship-rates/index.ts |     const lines = paidCheckoutLines(cartLines ?? []); |     const lines = cartLines ?? [];
 * @mutate supabase/functions/declutter-checkout/index.ts |   const ids = paidCheckoutLines(( |   const ids = ((
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { insideStartWindow, paidCheckoutLines } from "../../supabase/functions/_shared/paidCheckoutLines";
import { blankComments } from "./helpers/blankNonCode";

const NOW = Date.parse("2026-12-11T12:00:00Z");
const later = "2026-12-12T12:00:00Z";
const past = "2026-12-10T12:00:00Z";
const L = (id: string, price_cents: number, source: string | null = "offer", checkout_by: string | null = later) =>
  ({ id, price_cents, source, checkout_by });

describe("paidCheckoutLines (FTU-1761)", () => {
  it("leaves a free claim out when a priced line waits", () => {
    const out = paidCheckoutLines([L("free", 0, "free"), L("paid", 4000)], NOW);
    expect(out.map((l) => l.id)).toEqual(["paid"]);
  });
  it("keeps a trade beside a priced line, as the SQL does", () => {
    const out = paidCheckoutLines([L("trade", 0, "swap"), L("free", 0, "free"), L("paid", 4000)], NOW);
    expect(out.map((l) => l.id)).toEqual(["trade", "paid"]);
  });
  it("keeps every line when no priced line waits", () => {
    const lines = [L("a", 0, "free"), L("b", 0, "free")];
    expect(paidCheckoutLines(lines, NOW)).toEqual(lines);
  });
  it("an expired priced line does not count as waiting", () => {
    const lines = [L("free", 0, "free"), L("old", 4000, "offer", past)];
    expect(paidCheckoutLines(lines, NOW).map((l) => l.id)).toEqual(["free", "old"]);
  });
});

describe("insideStartWindow (DEC-141)", () => {
  const W = (id: string, created_at: string, price_cents = 4000, source: string | null = "buy", order_id: string | null = null) =>
    ({ id, price_cents, source, checkout_by: later, created_at, order_id });
  it("drops a line off the order whose hold + 10 min is over, though a handover talk pushed its time out", () => {
    const out = insideStartWindow([W("late", "2026-12-11T11:00:00Z")], "ord", NOW); // Buy now: 30 + 10 min, over
    expect(out).toEqual([]);
  });
  it("keeps a line off the order still inside its hold + 10 min", () => {
    expect(insideStartWindow([W("fresh", "2026-12-11T11:30:00Z")], "ord", NOW).map((l) => l.id)).toEqual(["fresh"]);
  });
  it("keeps a line already on the open order even when its window is over", () => {
    expect(insideStartWindow([W("on", "2026-12-11T09:00:00Z", 4000, "buy", "ord")], "ord", NOW).map((l) => l.id)).toEqual(["on"]);
  });
  it("uses 24 h for an accepted offer and 48 h for a free claim", () => {
    expect(insideStartWindow([W("o", "2026-12-10T13:00:00Z", 4000, "offer")], "ord", NOW)).toHaveLength(1);
    expect(insideStartWindow([W("o2", "2026-12-10T11:00:00Z", 4000, "offer")], "ord", NOW)).toHaveLength(0);
    expect(insideStartWindow([W("f", "2026-12-09T13:00:00Z", 0, "free")], "ord", NOW)).toHaveLength(1);
  });
  it("the edge compares the windowed lines", () => {
    const code = blankComments(readFileSync("supabase/functions/declutter-checkout/index.ts", "utf8"));
    expect(code).toMatch(/insideStartWindow\(\s*paidCheckoutLines\(/);
  });
});

describe("the edge functions use it", () => {
  it("ship-rates saves the paid checkout's lines only", () => {
    const code = blankComments(readFileSync("supabase/functions/ship-rates/index.ts", "utf8"));
    expect(code).toMatch(/const lines = paidCheckoutLines\(cartLines \?\? \[\]\);/);
    expect(code).toMatch(/cart_item_ids: lines\.map\(/);
  });
  it("porchRefused and handoverNotOffered read the same lines", () => {
    const code = blankComments(readFileSync("supabase/functions/declutter-checkout/index.ts", "utf8"));
    expect([...code.matchAll(/paidCheckoutLines\(/g)].length).toBe(3); // porchRefused, handoverNotOffered, linesChangedSinceOrder
  });
});
