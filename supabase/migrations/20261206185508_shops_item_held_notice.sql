-- Fix queue 12-03, packet Q2-01, review round 2: SHO-112 (an owner whose item is held is never told why).
--
-- What was broken: shops_publish_item and shops_update_item answer pending_review when the word check, the photo
-- check or the 30-day check after a rejection holds an item. The app showed why on screen and in a toast
-- (20261206180247, ShopItemHeldNotice), but an owner who closed the app before the toast got nothing in the bell.
-- The photo check that holds a LIVE item already sends a bell notice (S009, 20261112222000); a held publish or a held
-- live edit did not.
--
-- The fix: shops_notify_item_held(item) sends one bell notice to the item's owner naming the reason, the word check's
-- own sentence first, then the photo check (a yes, never the AI's own words, as shops_my_item_review), then the
-- 30-day check. shops_publish_item (restated here from 20261108182917, its newest CREATE) calls it when it answers
-- pending_review; shops_update_item calls it from its own restatement in 20261206180247 (same packet, not yet on
-- main, so it is changed in place rather than restated a second time). The call resolves at run time, so that file
-- running first is fine. Test data never gets one: an
-- is_seed item, an item of an is_seed shop, or a test subject's item is skipped. declutter_notify never fails the
-- save it reports (it catches and logs its own errors).
-- Notice words are English, like every other server-written Shops notice; the title and the photo and 30-day
-- messages have Spanish shapes in supabase/functions/_shared/noticeEs.ts.
-- MONEY: none. AUTHZ: the helper is service_role only (REVOKE from PUBLIC, anon, authenticated); the two RPCs keep
-- their grants. Replay-safe: CREATE OR REPLACE throughout, same signatures.
-- Proof: src/test/pglite/shopsItemsQ201.pglite.mjs (this file applied 3x after 20261206180247; NEW_MIGRATION=skip red).

-- ---------------------------------------------------------------------------
-- 1. The notice.
CREATE OR REPLACE FUNCTION public.shops_notify_item_held(p_item_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_item public.shop_items%ROWTYPE;
  v_shop_seed boolean;
  v_priv public.shop_item_private%ROWTYPE;
  v_title text;
  v_message text;
BEGIN
  SELECT * INTO v_item FROM public.shop_items WHERE id = p_item_id;
  IF NOT FOUND OR v_item.status IS DISTINCT FROM 'pending_review' OR coalesce(v_item.is_seed, false) THEN
    RETURN;
  END IF;
  SELECT coalesce(s.is_seed, false) INTO v_shop_seed FROM public.shops s WHERE s.id = v_item.shop_id;
  IF coalesce(v_shop_seed, false) OR public.is_test_subject(v_item.owner_id) THEN
    RETURN;
  END IF;
  SELECT * INTO v_priv FROM public.shop_item_private WHERE item_id = p_item_id;
  v_title := left(v_item.title, 120);
  IF v_priv.text_flag_reason IS NOT NULL THEN
    v_message := format('"%s" is waiting for a check. %s Our team will look at it. Buyers can''t see it until then.',
                        v_title, v_priv.text_flag_reason);
  ELSIF v_priv.ai_flag_reason IS NOT NULL THEN
    v_message := format('"%s" is waiting for a check. Our photo check wants a person to look at a photo. Buyers can''t see it until then.',
                        v_title);
  ELSE
    v_message := format('"%s" is waiting for a check. An item of yours wasn''t approved lately, so our team checks new items for 30 days. Buyers can''t see it until then.',
                        v_title);
  END IF;
  PERFORM public.declutter_notify(v_item.owner_id,
    CASE WHEN v_priv.text_flag_reason IS NOT NULL OR v_priv.ai_flag_reason IS NOT NULL THEN 'warning' ELSE 'info' END,
    'Your item is waiting for a check', left(v_message, 1000), '/shops/mine');
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_notify_item_held(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shops_notify_item_held(uuid) TO service_role;

-- ---------------------------------------------------------------------------
-- 2. shops_publish_item, restated from 20261108182917_shops_digital_downloads.sql (its newest CREATE); only the
--    NEW (SHO-112) block differs.
CREATE OR REPLACE FUNCTION public.shops_publish_item(p_item_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_item public.shop_items%ROWTYPE;
  v_shop public.shops%ROWTYPE;
  v_priv public.shop_item_private%ROWTYPE;
  v_photos integer;
  v_text_flag text;
  v_status text;
  v_recent_rejection boolean;
BEGIN
  PERFORM public.require_feature('shops');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.shops_assert_owner_eligible();
  v_item := public.shops_lock_own_item(p_item_id, v_uid);
  IF v_item.status <> 'draft' THEN
    RAISE EXCEPTION 'item_not_a_draft' USING ERRCODE = '22023';
  END IF;
  IF v_item.kind NOT IN ('made', 'home_food', 'farm', 'service', 'rental', 'digital') THEN
    RAISE EXCEPTION 'invalid_kind' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_shop FROM public.shops WHERE id = v_item.shop_id;
  IF NOT v_shop.offers_selling THEN
    RAISE EXCEPTION 'shop_not_selling' USING ERRCODE = '22023', HINT = 'Turn on selling for your shop first.';
  END IF;
  -- L21: buyers pick a ready date from the shop's open days.
  -- CHANGED (digital): a download has no ready date, so it needs no order days.
  IF v_item.kind <> 'digital' AND NOT EXISTS (SELECT 1 FROM public.shop_hours h WHERE h.shop_id = v_shop.id) THEN
    RAISE EXCEPTION 'order_days_required' USING ERRCODE = '22023',
      HINT = 'Add the days your shop fills orders (opening hours) first.';
  END IF;

  SELECT count(*)::integer INTO v_photos FROM public.shop_item_photos WHERE item_id = p_item_id;
  IF v_photos < 3 OR v_photos > 12 THEN
    RAISE EXCEPTION 'photos_required' USING ERRCODE = '22023', HINT = 'Add at least 3 photos (up to 12).';
  END IF;
  -- CHANGED (digital): 1 to 5 files, every one checked (shop-digital confirmed its type from its first bytes), and
  -- none still waiting on its check.
  IF v_item.kind = 'digital' THEN
    IF (SELECT count(*) FROM public.shop_item_files f WHERE f.item_id = p_item_id AND f.checked_at IS NOT NULL) NOT BETWEEN 1 AND 5
       OR EXISTS (SELECT 1 FROM public.shop_item_files f WHERE f.item_id = p_item_id AND f.checked_at IS NULL) THEN
      RAISE EXCEPTION 'files_required' USING ERRCODE = '22023', HINT = 'Add 1 to 5 files for buyers to download.';
    END IF;
  END IF;

  IF NOT EXISTS (
       SELECT 1 FROM public.shop_item_attestations a
        WHERE a.item_id = p_item_id AND a.owner_id = v_uid
          AND a.statements = (SELECT array_agg(DISTINCT y ORDER BY y)
                                FROM unnest(public.shop_item_required_statements(v_item.kind, v_item.subtype)) y)) THEN
    RAISE EXCEPTION 'attestation_required' USING ERRCODE = '22023';
  END IF;

  IF v_item.kind = 'home_food' THEN
    -- L8: the yearly confirmation, and not at the limit.
    IF NOT EXISTS (SELECT 1 FROM public.shop_cottage_confirmations c
                    WHERE c.owner_id = v_uid AND c.limit_year = public.shop_cottage_year()) THEN
      RAISE EXCEPTION 'cottage_confirmation_required' USING ERRCODE = '22023';
    END IF;
    IF public.shop_cottage_cap_reached(v_uid) THEN
      RAISE EXCEPTION 'cottage_cap_reached' USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT * INTO v_priv FROM public.shop_item_private WHERE item_id = p_item_id FOR UPDATE;
  IF NOT FOUND THEN
    -- Every item is created with its private row (shops_create_item); a
    -- missing one is a bug, never a pass (lh-silent-failure review nit 11).
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- The option lists and choices are checked with the title and description (shop_item_option_words, above).
  v_text_flag := public.shop_item_text_flag(v_item.kind, v_item.title,
                   COALESCE(v_item.description, '') || ' ' || public.shop_item_option_words(v_item.id));

  -- Owner 2026-11-05 (answer 2, the 10-29 rule): live at once when the
  -- automatic checks pass. Only a failed check, or a past rejection, waits.
  -- Hold after a rejection (owner 2026-10-17): any of this owner's items
  -- rejected by an admin in the last 30 days sends every publish to an admin,
  -- so taking a rejected item down and listing it again never skips review.
  v_recent_rejection := EXISTS (
    SELECT 1 FROM public.admin_audit_log l
     WHERE l.action = 'shop_item_rejected'
       AND l.details->>'owner_id' = v_uid::text
       AND l.created_at > now() - interval '30 days');
  -- An AI check that never answered fails open to the word check, as
  -- declutter_publish_item does; one that answered "flagged" holds it.
  v_status := CASE
    WHEN v_priv.admin_rejected_at IS NOT NULL THEN 'pending_review'
    WHEN v_recent_rejection THEN 'pending_review'
    WHEN v_priv.ai_checked_at IS NOT NULL AND v_priv.ai_flag_reason IS NOT NULL THEN 'pending_review'
    WHEN v_text_flag IS NOT NULL THEN 'pending_review'
    ELSE 'live'
  END;

  UPDATE public.shop_item_private
     SET text_flag_reason = v_text_flag, review_note = NULL, updated_at = now()
   WHERE item_id = p_item_id;
  UPDATE public.shop_items
     SET status = v_status,
         submitted_at = now(),
         live_at = CASE WHEN v_status = 'live' THEN now() END,
         updated_at = now()
   WHERE id = p_item_id;
  -- NEW (SHO-112): a held item tells its owner why, in the bell too.
  IF v_status = 'pending_review' THEN
    PERFORM public.shops_notify_item_held(p_item_id);
  END IF;
  RETURN v_status;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_publish_item(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_publish_item(uuid) TO authenticated, service_role;
