/**
 * DEC-140 (owner Q23 pick A, 2026-12-15): a Declutter refund back to gift balance folds into the buyer's spendable
 * card from the same donation, so checkout (one card) can spend the whole balance. Reads the definitions the
 * migrations actually leave (effectiveDefs: newest CREATE, any dollar-quote tag, comments blanked).
 * Behaviour proof: src/test/pglite/declutterGiftRestoreFolds.pglite.mjs (red on the 20261105030604 definitions).
 *
 * @mutate supabase/migrations/20261215194701_declutter_gift_restore_folds_into_card.sql | UPDATE public.gift_cards SET amount = amount + v_cents::numeric / 100 | UPDATE public.gift_cards SET amount = amount
 * @mutate supabase/migrations/20261215194701_declutter_gift_restore_folds_into_card.sql |     - COALESCE((SELECT sum(r.restore_cents)::integer FROM public.declutter_gift_restores r |     - 0 * COALESCE((SELECT sum(r.restore_cents)::integer FROM public.declutter_gift_restores r
 * @mutate supabase/migrations/20261215194701_declutter_gift_restore_folds_into_card.sql |   SELECT credit_id, restore_cents INTO v_existing FROM public.declutter_gift_restores WHERE refund_key = p_refund_key; |   SELECT credit_id, restore_cents INTO v_existing FROM public.declutter_gift_restores WHERE false;
 * @mutate supabase/migrations/20261215194701_declutter_gift_restore_folds_into_card.sql |        AND g.payment_status = 'paid' |        AND true
 */
import { describe, it, expect } from "vitest";
import { resolve } from "node:path";
import { blankSqlComments } from "./helpers/blankNonCode";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";

const MIGRATIONS = resolve(__dirname, "../../supabase/migrations");
const flat = (s: string) => blankSqlComments(s).replace(/\s+/g, " ");

describe("DEC-140 a Declutter gift give-back stays on one card", () => {
  const defs = effectiveDefs(MIGRATIONS);
  const restore = flat(defs.get("restore_gift_card_for_declutter_order")?.stmt ?? "");
  const net = flat(defs.get("declutter_order_gift_net_cents")?.stmt ?? "");

  it("inventory floor: both definitions are found", () => {
    expect(restore.length).toBeGreaterThan(500);
    expect(net.length).toBeGreaterThan(100);
  });

  it("adds the give-back to the buyer's paid, unreserved card of the same donation and records it once per key", () => {
    expect(restore).toContain("UPDATE public.gift_cards SET amount = amount + v_cents::numeric / 100");
    expect(restore).toContain("AND g.payment_status = 'paid'");
    expect(restore).toContain("AND g.declutter_order_id IS NULL AND g.job_id IS NULL");
    expect(restore).toContain("AND g.recipient_id = v_credit.recipient_id");
    expect(restore).toMatch(/INSERT INTO public\.declutter_gift_restores \(refund_key, order_id, credit_id, restore_cents\)/);
    expect(restore).toContain("FROM public.declutter_gift_restores WHERE refund_key = p_refund_key");
  });

  it("the gift net subtracts folded give-backs too, so payouts never also pay out restored gift", () => {
    expect(net).toContain("FROM public.declutter_gift_restores r WHERE r.order_id = o.id");
    expect(net).toMatch(/- COALESCE\(\(SELECT sum\(r\.restore_cents\)/);
  });
});
