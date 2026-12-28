-- MON-02: a paid bump also starts when the listing went on hold while the seller was paying.
--
-- What was there: declutter_bump_paid (20261212044505) applied a bump only to a 'live' listing. A buyer can put an item on
-- hold while the seller is on Stripe's page; the payment then landed on a 'reserved' listing, was not applied, and had to
-- be refunded by hand. The Terms and Help (owner, 2026-12-27) say a bump does not start only when the item SELLS or COMES
-- DOWN before the payment goes through, and that the time keeps running while an item is on hold.
--
-- Decision: 'reserved' counts like 'live' here. The time starts when the payment lands and runs through the hold. Browse
-- still shows an item on hold after the ones for sale, bumped or not; if the hold ends first, the listing is on top until
-- the bump ends. Opening a bump is unchanged: declutter_bump_start still takes a live listing only.
--
-- Restated from 20261212044505 with that one line changed: still paid once per row (a repeated webhook answers 'already'),
-- still refused for a sold, paused, ended, withdrawn or removed listing, still service role only.
-- Replay-safe. Proof: src/test/pglite/declutterListingBump.pglite.mjs (BUMP_ON_HOLD=skip is red).

CREATE OR REPLACE FUNCTION public.declutter_bump_paid(p_bump_id uuid, p_session_id text, p_amount_cents integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  v_row public.declutter_bumps;
  v_until timestamptz;
BEGIN
  SELECT * INTO v_row FROM public.declutter_bumps WHERE id = p_bump_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('result', 'unknown'); END IF;
  IF v_row.stripe_session_id IS DISTINCT FROM p_session_id THEN RETURN jsonb_build_object('result', 'session_mismatch'); END IF;
  IF v_row.status = 'paid' THEN
    RETURN jsonb_build_object('result', 'already', 'bumped_until', v_row.bumped_until);
  END IF;
  IF p_amount_cents IS DISTINCT FROM v_row.amount_cents THEN RETURN jsonb_build_object('result', 'amount_mismatch'); END IF;
  IF v_row.item_id IS NULL THEN RETURN jsonb_build_object('result', 'item_gone'); END IF;
  -- Sold or taken down while the page was open (lh-money-escrow review #2): not applied; the webhook pages a refund.
  -- CHANGED: on hold for a buyer ('reserved') is neither, so the bump starts and its time runs, as the Terms say.
  IF NOT EXISTS (SELECT 1 FROM public.declutter_items WHERE id = v_row.item_id AND status IN ('live', 'reserved')) THEN
    RETURN jsonb_build_object('result', 'item_gone');
  END IF;
  UPDATE public.declutter_items i
     SET bumped_until = greatest(now(), coalesce(i.bumped_until, now())) + make_interval(days => v_row.days)
   WHERE i.id = v_row.item_id
  RETURNING i.bumped_until INTO v_until;
  IF v_until IS NULL THEN RETURN jsonb_build_object('result', 'item_gone'); END IF;
  UPDATE public.declutter_bumps SET status = 'paid', paid_at = now(), bumped_until = v_until WHERE id = p_bump_id;
  RETURN jsonb_build_object('result', 'paid', 'bumped_until', v_until, 'item_id', v_row.item_id, 'seller_id', v_row.seller_id);
END
$fn$;
REVOKE ALL ON FUNCTION public.declutter_bump_paid(uuid, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_bump_paid(uuid, text, integer) TO service_role;
