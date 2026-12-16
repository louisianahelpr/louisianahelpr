-- DEC-140 (Declutter deep audit 12-03; owner Q23 pick A, 2026-12-15 "fix all 35, use your picks"): a refund back to
-- gift balance folds into the card it came from, so the buyer's balance stays on ONE card.
--
-- Before: restore_gift_card_for_declutter_order (20261105030604) minted every give-back as a new 'sent' child card.
-- Checkout takes one card (DeclutterGiftPicker, redeem_gift_card_for_declutter_order), so a buyer with $30 left on a
-- card and a $20 refund held $50 but could put only $30 on a $45 order.
--
-- After: when the buyer still holds a spendable card from the SAME donation (same root of the parent_credit_id tree:
-- the leftover a redeem split off, or an earlier give-back), the refund is added to that card's amount. No new card.
-- Only when no such card is left (the gift was spent in full) is a child minted, as before.
--   * Same tree only: a refund of that donation then revokes the folded value with the rest of the tree
--     (money-reconciliation's giftRevokedChildSpendable walks parent_credit_id), and a donation that was refunded
--     ('refunded' payment_status) never folds: its give-back is still an unspendable child, as before.
--   * The give-back is still recorded once per refund key, now in public.declutter_gift_restores when it folded, so
--     declutter_order_gift_net_cents (the payout queues' "what the gift still paid") subtracts both kinds and a
--     retry under the same key answers 'already_restored', never a second credit.
--   * Value is conserved: the card grows by exactly the restored cents, and the cap (the order's gift net) is unchanged.
--   * Review fix (lh-money-escrow MUST-FIX, 2026-12-15): only a card no refund minted is folded into
--     (restored_from_declutter_order_id IS NULL AND restored_from_job_id IS NULL). Folding into a card an earlier refund
--     of the order minted counted those cents twice in the gift net ($50 gift, $10 back minted a card, $5 folded into
--     it: net 3000, not 3500); folding into a job-refund card changed the cents restore_gift_card_for_job reports on a
--     retry (process-scheduled-payouts compares them).
--   * Every new give-back, minted or folded, is one ledger row with the cents restored. The gift net subtracts the
--     ledger plus only the cards minted before this change (no ledger row), so a buyer spending a minted card never
--     raises the net (which reopened the cap), and a retry answers 'already_restored' with the cents restored, never
--     the card's amount now.
-- Callers (declutter-money's two refund steps) read only `outcome`; 'restored' and 'already_restored' are unchanged.
-- Replay-safe: CREATE TABLE IF NOT EXISTS, CREATE OR REPLACE.
--
-- PGlite proof: src/test/pglite/declutterGiftRestoreFolds.pglite.mjs.

CREATE TABLE IF NOT EXISTS public.declutter_gift_restores (
  refund_key text PRIMARY KEY,
  order_id uuid NOT NULL,
  credit_id uuid NOT NULL,
  restore_cents integer NOT NULL CHECK (restore_cents > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.declutter_gift_restores IS
  'DEC-140: a Declutter refund given back to gift balance: the cents restored and the card they went to (credit_id: a spendable card of the same donation they were added to, or the card minted for them). One row per refund key. Service role only.';
ALTER TABLE public.declutter_gift_restores ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.declutter_gift_restores FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.declutter_gift_restores TO service_role;
CREATE INDEX IF NOT EXISTS declutter_gift_restores_order_idx ON public.declutter_gift_restores (order_id);
-- Q807: refuse writes from an unconfirmed email on the new table (standard guarded attach).
DO $gate$
BEGIN
  IF to_regprocedure('public.attach_unconfirmed_email_gate()') IS NOT NULL THEN
    PERFORM public.attach_unconfirmed_email_gate();
  END IF;
END
$gate$;

CREATE OR REPLACE FUNCTION public.declutter_order_gift_net_cents(p_order_id uuid)
RETURNS integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT greatest(0, o.gift_cents
    -- Review fix: only cards minted before the ledger (no ledger row for their key); every newer give-back is a row.
    - COALESCE((SELECT sum(round(g.amount * 100))::integer FROM public.gift_cards g
                 WHERE g.restored_from_declutter_order_id = o.id
                   AND NOT EXISTS (SELECT 1 FROM public.declutter_gift_restores x
                                    WHERE x.refund_key = g.restored_declutter_refund_key)), 0)
    - COALESCE((SELECT sum(r.restore_cents)::integer FROM public.declutter_gift_restores r
                 WHERE r.order_id = o.id), 0))
    FROM public.declutter_orders o WHERE o.id = p_order_id;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_order_gift_net_cents(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_order_gift_net_cents(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.restore_gift_card_for_declutter_order(p_order_id uuid, p_refund_key text, p_cents integer)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o record;
  v_credit record;
  v_existing record;
  v_cents integer;
  v_new uuid;
  v_root uuid;
  v_fold record;
BEGIN
  IF p_order_id IS NULL OR p_refund_key IS NULL OR p_refund_key = '' THEN
    RAISE EXCEPTION 'p_order_id and p_refund_key are required' USING ERRCODE = '22023';
  END IF;
  SELECT id, gift_card_id, gift_cents INTO o FROM public.declutter_orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'order_not_found');
  END IF;
  -- Review fix: the ledger first: the cents this key restored, whatever the card holds now.
  SELECT credit_id, restore_cents INTO v_existing FROM public.declutter_gift_restores WHERE refund_key = p_refund_key;
  IF FOUND THEN
    RETURN jsonb_build_object('outcome', 'already_restored', 'credit_id', v_existing.credit_id,
                              'restore_cents', v_existing.restore_cents);
  END IF;
  -- A card minted before the ledger: its amount is the only record of it.
  SELECT id, amount INTO v_existing FROM public.gift_cards WHERE restored_declutter_refund_key = p_refund_key;
  IF FOUND THEN
    RETURN jsonb_build_object('outcome', 'already_restored', 'credit_id', v_existing.id,
                              'restore_cents', round(v_existing.amount * 100)::integer);
  END IF;
  SELECT id, donor_id, recipient_id, recipient_email, category, message, occasion, design_id, expires_at, payment_status,
         parent_credit_id
    INTO v_credit FROM public.gift_cards
   WHERE id = o.gift_card_id AND declutter_order_id = p_order_id AND status = 'redeemed' FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'no_credit');
  END IF;
  v_cents := least(greatest(COALESCE(p_cents, 0), 0), public.declutter_order_gift_net_cents(p_order_id));
  IF v_cents <= 0 THEN
    RETURN jsonb_build_object('outcome', 'nothing_to_restore', 'credit_id', v_credit.id, 'restore_cents', 0);
  END IF;

  -- DEC-140: the buyer's spendable card from the same donation, if any (bounded walks: a bad parent chain never hangs).
  IF COALESCE(v_credit.payment_status, 'paid') = 'paid' AND v_credit.recipient_id IS NOT NULL THEN
    WITH RECURSIVE up AS (
      SELECT g.id, g.parent_credit_id, 0 AS depth FROM public.gift_cards g WHERE g.id = v_credit.id
      UNION ALL
      SELECT p.id, p.parent_credit_id, up.depth + 1 FROM public.gift_cards p JOIN up ON p.id = up.parent_credit_id
       WHERE up.depth < 50
    )
    SELECT id INTO v_root FROM up ORDER BY depth DESC LIMIT 1;

    SELECT g.id, g.amount INTO v_fold
      FROM public.gift_cards g
     WHERE g.id IN (
             WITH RECURSIVE down AS (
               SELECT v_root AS id, 0 AS depth
               UNION ALL
               SELECT c.id, down.depth + 1 FROM public.gift_cards c JOIN down ON c.parent_credit_id = down.id
                WHERE down.depth < 50
             )
             SELECT id FROM down)
       AND g.recipient_id = v_credit.recipient_id
       AND g.status IN ('sent', 'available')
       AND g.payment_status = 'paid'
       AND g.declutter_order_id IS NULL
       AND g.job_id IS NULL
       -- Review fix: never a card a refund minted (this order's earlier give-back, or a job refund's).
       AND g.restored_from_declutter_order_id IS NULL
       AND g.restored_from_job_id IS NULL
     ORDER BY g.created_at DESC, g.id
     LIMIT 1
     FOR UPDATE OF g;

    IF FOUND THEN
      UPDATE public.gift_cards SET amount = amount + v_cents::numeric / 100
       WHERE id = v_fold.id AND status IN ('sent', 'available');
      IF FOUND THEN
        INSERT INTO public.declutter_gift_restores (refund_key, order_id, credit_id, restore_cents)
        VALUES (p_refund_key, p_order_id, v_fold.id, v_cents);
        RETURN jsonb_build_object('outcome', 'restored', 'credit_id', v_fold.id, 'parent_credit_id', v_credit.id,
                                  'restore_cents', v_cents, 'payment_status', 'paid', 'folded', true);
      END IF;
    END IF;
  END IF;

  INSERT INTO public.gift_cards (donor_id, recipient_id, recipient_email, amount, status, payment_status, category,
                                 message, occasion, design_id, parent_credit_id, restored_from_declutter_order_id,
                                 restored_declutter_refund_key, expires_at)
  VALUES (v_credit.donor_id, v_credit.recipient_id, v_credit.recipient_email, v_cents::numeric / 100, 'sent',
          COALESCE(v_credit.payment_status, 'paid'), v_credit.category, v_credit.message, v_credit.occasion,
          v_credit.design_id, v_credit.id, p_order_id, p_refund_key, NULL)
  RETURNING id INTO v_new;
  -- Review fix: a minted give-back is a ledger row too (the cents restored, never the card's later amount).
  INSERT INTO public.declutter_gift_restores (refund_key, order_id, credit_id, restore_cents)
  VALUES (p_refund_key, p_order_id, v_new, v_cents);
  RETURN jsonb_build_object('outcome', 'restored', 'credit_id', v_new, 'parent_credit_id', v_credit.id,
                            'restore_cents', v_cents, 'payment_status', COALESCE(v_credit.payment_status, 'paid'));
END;
$fn$;
REVOKE ALL ON FUNCTION public.restore_gift_card_for_declutter_order(uuid, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.restore_gift_card_for_declutter_order(uuid, text, integer) TO service_role;
