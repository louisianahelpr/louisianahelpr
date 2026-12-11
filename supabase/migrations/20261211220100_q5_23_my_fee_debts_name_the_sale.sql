-- THE "YOU OWE" LINE ON MONEY NAMES WHAT THE DEBT IS FOR (fix queue 12-5, Q5-23, DEC-299).
--
-- Money showed "Amount owed from a sale that was refunded" and nothing else, so a seller weeks after the bell
-- ("This refund on Blue lamp leaves you owing $1.50") could not tell what it was for. The table's grant lets a seller
-- read id and remaining_cents only, so the item names come from this read-only RPC: each of the caller's own open
-- debts (remaining_cents > 0) with its source_kind and, for a refund debt, the named items of the refunded order
-- (declutter_order_items_named, 20261028210552). Shipping debts (ship_*) and shop debts carry no items: the app says
-- what kind of debt they are. Only the caller's own rows. No boolean function, so no null-arg classification.
-- Replay-safe: CREATE OR REPLACE, grants restated.
-- Proof: src/test/pglite/myFeeDebtsNameTheSale.pglite.mjs.
CREATE OR REPLACE FUNCTION public.declutter_my_fee_debts()
RETURNS TABLE (id uuid, remaining_cents integer, source_kind text, items text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT d.id, d.remaining_cents, d.source_kind,
         CASE WHEN d.source_kind = 'refund_card_fee' AND r.order_id IS NOT NULL
              THEN public.declutter_order_items_named(r.order_id) END
    FROM public.declutter_seller_fee_debts d
    LEFT JOIN public.declutter_refunds r ON r.id = d.refund_id
   WHERE d.seller_id = (SELECT auth.uid())
     AND d.remaining_cents > 0
   ORDER BY d.created_at, d.id;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_my_fee_debts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_my_fee_debts() TO authenticated, service_role;
