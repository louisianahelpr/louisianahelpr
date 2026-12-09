/**
 * Fix queue 1203, packet Q2-02 (reads and words): what the Shops order lists ask the database for.
 *
 * SHO-193  an order that never reached the shop (refused after it froze: 'cancelled' / buyer_cancelled with no hold;
 *          an abandoned Stripe page swept to expired / page_unpaid) shows on neither side. A hold that came back inside
 *          shop_mark_order_held before held_at was set (day_full, amount_mismatch, order_closed) shows to the buyer only.
 *          The filters are PostgREST `or` lists; evaluated here on the three rows the finding names.
 * SHO-295  both lists read the order's refund (shop_refunds), only columns in its authenticated column grant.
 * SHO-296  the contact-details sentence is shown whatever code rides on it (shop-checkout may send none).
 *
 * @mutate src/lib/shops/orders.ts |       .not("status", "in", "(awaiting_hold,superseded)").or(SHOP_SIDE_REACHED) |       .not("status", "in", "(awaiting_hold,superseded)")
 * @mutate src/lib/shops/orders.ts | export const BUYER_SIDE_REACHED = `${SHOP_SIDE_REACHED},close_reason.in.(day_full,amount_mismatch,order_closed)`; | export const BUYER_SIDE_REACHED = SHOP_SIDE_REACHED;
 * @mutate src/lib/shops/errors.ts |   if (/does not allow contact details in Shops\.$/.test(message)) return message; |   if (e.code === "23514" && /does not allow contact details in Shops\.$/.test(message)) return message;
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { blankSqlComments } from "@/test/helpers/blankNonCode";

const h = vi.hoisted(() => {
  const reads: { table: string; ops: [string, unknown[]][] }[] = [];
  const from = (table: string) => {
    const q = { table, ops: [] as [string, unknown[]][] };
    reads.push(q);
    const b: Record<string, (...a: unknown[]) => unknown> = {};
    for (const m of ["select", "eq", "not", "or", "order", "in"]) b[m] = (...a: unknown[]) => (q.ops.push([m, a]), b);
    b.limit = (...a: unknown[]) => (q.ops.push(["limit", a]), Promise.resolve({ data: [], error: null }));
    return b;
  };
  return { reads, supabase: { from } };
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: h.supabase }));

import { BUYER_SIDE_REACHED, SHOP_SIDE_REACHED, fetchMyOrders, fetchShopOrders } from "@/lib/shops/orders";
import { shopsErrorMessage } from "@/lib/shops/errors";

type Row = { held_at: string | null; accepted_at: string | null; close_reason: string | null };
/** A PostgREST `or` list of `<col>.not.is.null` and `<col>.in.(a,b)` terms, evaluated on a row. */
function passes(orList: string, row: Row): boolean {
  const terms = orList.match(/[a-z_]+\.(?:not\.is\.null|in\.\([^)]*\))/g) ?? [];
  expect(terms.join(",")).toBe(orList);
  return terms.some((t) => {
    const [col, ...rest] = t.split(".");
    const v = row[col as keyof Row];
    if (rest.join(".") === "not.is.null") return v !== null;
    const list = t.slice(t.indexOf("(") + 1, -1).split(",");
    return v !== null && list.includes(v);
  });
}

beforeEach(() => {
  h.reads.length = 0;
});

/** The newest migration's column grant on shop_refunds to authenticated (a later migration could narrow it). */
function newestShopRefundsGrant(): RegExpMatchArray | null {
  const dir = resolve(__dirname, "../../../supabase/migrations");
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort().reverse();
  expect(files.length).toBeGreaterThan(100);
  for (const f of files) {
    const sql = blankSqlComments(readFileSync(resolve(dir, f), "utf8"));
    const all = [...sql.matchAll(/GRANT SELECT \(([^)]*)\)\s*ON TABLE public\.shop_refunds TO authenticated/g)];
    if (all.length > 0) return all[all.length - 1];
  }
  return null;
}

describe("SHO-193: orders that never reached the shop", () => {
  const refusedAfterFreeze: Row = { held_at: null, accepted_at: null, close_reason: "buyer_cancelled" };
  const pageUnpaid: Row = { held_at: null, accepted_at: null, close_reason: "page_unpaid" };
  const dayFull: Row = { held_at: null, accepted_at: null, close_reason: "day_full" };
  const held: Row = { held_at: "2026-12-01T10:00:00Z", accepted_at: null, close_reason: null };

  it("SHO-193 both lists send the reached filter", async () => {
    await fetchMyOrders("u1");
    await fetchShopOrders("u1");
    expect(h.reads[0].ops).toContainEqual(["or", [BUYER_SIDE_REACHED]]);
    expect(h.reads[1].ops).toContainEqual(["or", [SHOP_SIDE_REACHED]]);
  });

  it("SHO-193 a cancelled-before-hold row and a page_unpaid row show on neither side; a day_full row shows to the buyer only", () => {
    for (const r of [refusedAfterFreeze, pageUnpaid]) {
      expect(passes(SHOP_SIDE_REACHED, r)).toBe(false);
      expect(passes(BUYER_SIDE_REACHED, r)).toBe(false);
    }
    expect(passes(SHOP_SIDE_REACHED, dayFull)).toBe(false);
    expect(passes(BUYER_SIDE_REACHED, dayFull)).toBe(true);
    expect(passes(SHOP_SIDE_REACHED, held)).toBe(true);
    expect(passes(BUYER_SIDE_REACHED, held)).toBe(true);
  });
});

describe("SHO-295: both lists read the order's refund, within its column grant", () => {
  it("SHO-295 the select embeds shop_refunds with only granted columns", async () => {
    await fetchMyOrders("u1");
    await fetchShopOrders("u1");
    const embed = /shop_refunds \(([^)]*)\)/;
    for (const q of h.reads) {
      const m = String(q.ops[0][1][0]).match(embed);
      expect(m, `no shop_refunds embed in ${q.ops[0][1][0]}`).not.toBeNull();
      const cols = m![1].split(",").map((c) => c.trim());
      expect(cols).toEqual(["refund_cents", "kept_cents", "tax_kept_cents", "status", "executed_at", "fee_policy", "card_fee_cents"]);
      const grant = newestShopRefundsGrant();
      expect(grant).not.toBeNull();
      const granted = grant![1].split(",").map((c) => c.trim());
      for (const c of cols) expect(granted, `${c} is not in the column grant`).toContain(c);
    }
  });
});

describe("SHO-296: the contact-details refusal reads as itself", () => {
  it("SHO-296 the sentence is shown with code 23514 and with no code at all, never Check your connection", () => {
    const sentence = "Phone number in the reason. Keep phone numbers, emails and websites out; Louisiana Helpr does not allow contact details in Shops.";
    expect(shopsErrorMessage(Object.assign(new Error(sentence), { code: "23514" }))).toBe(sentence);
    expect(shopsErrorMessage(new Error(sentence))).toBe(sentence);
  });
  it("SHO-260 the new no-show refusal has plain words", () => {
    expect(shopsErrorMessage(new Error("already_marked_handed_over"))).toBe("You said you handed it over. If the buyer says they didn't get it, Louisiana Helpr decides.");
  });
});
