/**
 * FTU-1761 review: the paid checkout is priced and checked on the same lines declutter_start_checkout takes. When a
 * priced line waits, a free claim ($0, not a trade) has its own free card and is left out; trades stay; nothing is
 * dropped when no priced line waits. ship-rates saves only these lines' ids; declutter-checkout's pickup-way checks read
 * only these lines.
 *
 * @mutate supabase/functions/_shared/paidCheckoutLines.ts |   return lines.filter((l) => !hasPaid \|\| l.price_cents > 0 \|\| l.source === "swap"); |   return [...lines];
 * @mutate supabase/functions/_shared/paidCheckoutLines.ts |   const hasPaid = lines.some((l) => l.price_cents > 0 && live(l)); |   const hasPaid = lines.some((l) => l.price_cents > 0);
 * @mutate supabase/functions/ship-rates/index.ts |     const lines = paidCheckoutLines(cartLines ?? []); |     const lines = cartLines ?? [];
 * @mutate supabase/functions/declutter-checkout/index.ts |   const ids = paidCheckoutLines(( |   const ids = ((
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { paidCheckoutLines } from "../../supabase/functions/_shared/paidCheckoutLines";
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

describe("the edge functions use it", () => {
  it("ship-rates saves the paid checkout's lines only", () => {
    const code = blankComments(readFileSync("supabase/functions/ship-rates/index.ts", "utf8"));
    expect(code).toMatch(/const lines = paidCheckoutLines\(cartLines \?\? \[\]\);/);
    expect(code).toMatch(/cart_item_ids: lines\.map\(/);
  });
  it("porchRefused and handoverNotOffered read the same lines", () => {
    const code = blankComments(readFileSync("supabase/functions/declutter-checkout/index.ts", "utf8"));
    expect([...code.matchAll(/paidCheckoutLines\(/g)].length).toBe(2);
  });
});
