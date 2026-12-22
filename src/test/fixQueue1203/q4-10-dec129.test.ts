/**
 * Fix queue 1203, packet Q4-10, DEC-129: "Remove" on a cart line was refused for up to 35 minutes after the buyer
 * backed out of the Stripe page, though the hold line says "Not ready? Remove it anytime, no strike."
 *
 * App half: removeCartItem asks declutter-checkout's remove_line (closes the page on Stripe, then removes) only when
 * the RPC answers checkout_open. SQL half (20261209140000): the RPC reads the page's own open window, which
 * declutter_checkout_page_closed ends. Backend proof: src/test/pglite/declutterRemoveAfterPageClosed.pglite.mjs
 * (9 PASS after; 6 FAIL on the 20261108195151 RPC; measured 2026-12-09). Edge half: src/test/fixQueue1203/q4-10.edge.test.ts.
 *
 * @mutate src/lib/declutter/api.ts |   if (first.error?.message !== "checkout_open") { |   if (true) {
 * @mutate supabase/migrations/20261221204002_ftu1062_seller_told_when_payment_page_opens.sql |      AND COALESCE(o.checkout_page_open_until, o.created_at + interval '35 minutes') > now() THEN |      AND o.created_at > now() - interval '35 minutes' THEN
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resolve } from "node:path";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankSqlComments } from "@/test/helpers/blankNonCode";

const rpc = vi.fn();
const invoke = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a), functions: { invoke: (...a: unknown[]) => invoke(...a) } } }));

import { removeCartItem } from "@/lib/declutter/api";

const LINE = "0000000c-0000-4000-8000-0000000000c1";
const refused = (message: string) => ({ data: null, error: { message, code: "55000", details: null, hint: null }, status: 400 });

beforeEach(() => {
  rpc.mockReset();
  invoke.mockReset();
});

describe("DEC-129: Remove works after the buyer left the payment page", () => {
  it("DEC-129: a line with no open page is removed by the RPC alone, no edge call", async () => {
    rpc.mockResolvedValueOnce({ data: "removed", error: null, status: 200 });
    await expect(removeCartItem(LINE)).resolves.toBe("removed");
    expect(invoke).not.toHaveBeenCalled();
  });

  it("DEC-129: checkout_open asks declutter-checkout to close the page and remove the line", async () => {
    rpc.mockResolvedValueOnce(refused("checkout_open"));
    invoke.mockResolvedValueOnce({ data: { result: "removed" }, error: null });
    await expect(removeCartItem(LINE)).resolves.toBe("removed");
    expect(invoke).toHaveBeenCalledWith("declutter-checkout", { body: { action: "remove_line", line_id: LINE } });
  });

  it("DEC-129: a page paid meanwhile says the item is not in the cart any more", async () => {
    rpc.mockResolvedValueOnce(refused("checkout_open"));
    invoke.mockResolvedValueOnce({ data: { paid: true, order_id: "o" }, error: null });
    await expect(removeCartItem(LINE)).rejects.toThrow("not_in_cart");
  });

  it("DEC-129: other refusals never call the edge function", async () => {
    rpc.mockResolvedValueOnce(refused("not_in_cart"));
    await expect(removeCartItem(LINE)).rejects.toThrow();
    expect(invoke).not.toHaveBeenCalled();
  });

  it("DEC-129: the RPC reads the page's own window, ended early by declutter_checkout_page_closed", () => {
    const defs = effectiveDefs(resolve(__dirname, "../../../supabase/migrations"));
    const flat = (fn: string) => blankSqlComments(defs.get(fn)?.stmt ?? "").replace(/\s+/g, " ");
    const remove = flat("declutter_remove_cart_item");
    expect(remove.length).toBeGreaterThan(800);
    expect(remove).toContain("AND COALESCE(o.checkout_page_open_until, o.created_at + interval '35 minutes') > now() THEN RAISE EXCEPTION 'checkout_open'");
    expect(remove).not.toMatch(/AND o\.created_at > now\(\) - interval '35 minutes'/);
    const closed = flat("declutter_checkout_page_closed");
    expect(closed).toContain("UPDATE public.declutter_orders SET checkout_page_open_until = now() WHERE id = p_order_id AND status = 'awaiting_payment' AND stripe_checkout_session_id = p_session_id;");
    expect(flat("declutter_orders_page_open_until")).toContain("NEW.checkout_page_open_until := now() + interval '35 minutes';");
  });
});
