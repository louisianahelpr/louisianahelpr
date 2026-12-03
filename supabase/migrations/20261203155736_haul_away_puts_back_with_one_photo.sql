-- A HAUL-AWAY THAT IS UNDONE, REFUNDED OR SWEPT PUTS A 1-2 PHOTO LISTING BACK ON SALE (fix queue 12-03, DEC-518).
--
-- What was broken: declutter_publish_item takes 1-12 photos (20261031152545), but every haul-away path that puts an
-- item back still used the old 3-12 rule: declutter_cancel_haul_away (newest 20261103173728), the refund trigger
-- declutter_haul_away_job_refunded (newest 20261017070827) and declutter_haul_away_sweep part C (newest
-- 20261120152652). A listing posted with 1 or 2 photos (valid today) goes to 'ended' when a haul-away is linked, and
-- when that haul-away was undone, refunded or swept it stayed 'ended', with a notice telling the seller to "add them
-- in My listings", where an ended row has no way to edit.
--
-- The fix: the three newest bodies verbatim, with the photo rule BETWEEN 1 AND 12 (publish's rule) and the two
-- "stays off sale" notices saying only what is true ("until it has a photo"). Nothing else changes. The trigger
-- itself (trg_declutter_haul_away_job_refunded) already points at the function and is not recreated.
--
-- Replay-safe: CREATE OR REPLACE of the same signatures. Grants restated as the newest files left them.

CREATE OR REPLACE FUNCTION public.declutter_cancel_haul_away(p_item_id uuid, p_job_id uuid DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_status text;
  v_hold text;
  v_link public.declutter_haul_aways%ROWTYPE;
BEGIN
  PERFORM public.require_feature('declutter');
  PERFORM public.require_feature('declutter_haul_away');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT i.status INTO v_status FROM public.declutter_items i
   WHERE i.id = p_item_id AND i.seller_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- Lock order: item, job, link row (see the link function).
  SELECT * INTO v_link FROM public.declutter_haul_aways h WHERE h.item_id = p_item_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'haul_away_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- Post a Job undoing its own failed booking: only a link to THAT job, or
  -- one whose job is already gone (Post a Job deletes it first).
  IF p_job_id IS NOT NULL AND v_link.job_id IS NOT NULL AND v_link.job_id <> p_job_id THEN
    RETURN v_status;
  END IF;
  -- Money held, a checkout that can still be paid, or a job that could still
  -- open one: the haul-away stands.
  v_hold := public.declutter_haul_job_hold(v_link.job_id);
  IF v_hold = 'paying' THEN
    RAISE EXCEPTION 'haul_away_checkout_open' USING ERRCODE = '22023';
  ELSIF v_hold IN ('job_open', 'job_stuck') THEN
    RAISE EXCEPTION 'haul_away_job_open' USING ERRCODE = '22023';
  ELSIF v_hold <> 'none' THEN
    RAISE EXCEPTION 'haul_away_already_booked' USING ERRCODE = '22023';
  END IF;
  PERFORM 1 FROM public.declutter_haul_aways h WHERE h.item_id = p_item_id FOR UPDATE;

  DELETE FROM public.declutter_haul_aways WHERE item_id = p_item_id;
  -- Only an item the haul-away left off sale comes back; anything an admin
  -- did since (removed) stays. Back on sale only with the 1-12 photos a live
  -- listing needs (CHANGED DEC-518: publish's rule, 20261031152545; was 3-12):
  -- taking it down meanwhile removed them, and it stays off sale
  -- (lh-authz-rls review 2026-10-16 #4).
  IF v_status = 'ended' AND v_link.prior_status = 'live'
     AND (SELECT count(*) FROM public.declutter_item_photos ph WHERE ph.item_id = p_item_id) BETWEEN 1 AND 12 THEN
    UPDATE public.declutter_items SET status = 'live', updated_at = now() WHERE id = p_item_id;
    v_status := 'live';
  END IF;
  RETURN v_status;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_cancel_haul_away(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_cancel_haul_away(uuid, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_haul_away_job_refunded()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
SET lock_timeout TO '1s'
AS $fn$
DECLARE
  r record;
  v_status text;
BEGIN
  BEGIN
    FOR r IN
      SELECT h.item_id, h.prior_status FROM public.declutter_haul_aways h
       WHERE h.job_id = NEW.id ORDER BY h.item_id
    LOOP
      SELECT i.status INTO v_status FROM public.declutter_items i WHERE i.id = r.item_id FOR UPDATE;
      PERFORM 1 FROM public.declutter_haul_aways h WHERE h.item_id = r.item_id AND h.job_id = NEW.id FOR UPDATE;
      DELETE FROM public.declutter_haul_aways WHERE item_id = r.item_id AND job_id = NEW.id;
      IF NOT FOUND THEN
        CONTINUE;  -- moved by a concurrent undo meanwhile
      END IF;
      IF v_status = 'ended' AND r.prior_status = 'live'
         AND (SELECT count(*) FROM public.declutter_item_photos ph WHERE ph.item_id = r.item_id) BETWEEN 1 AND 12 THEN
        UPDATE public.declutter_items SET status = 'live', updated_at = now() WHERE id = r.item_id;
        PERFORM public.declutter_notify(i.seller_id, 'info', 'Back on sale',
          format('Your haul-away job was refunded in full, so "%s" is back on sale. If it is gone, take it down in My listings.', i.title),
          '/declutter?view=mine')
          FROM public.declutter_items i WHERE i.id = r.item_id;
      ELSIF v_status = 'ended' AND r.prior_status = 'live' THEN
        -- It was for sale before, but it cannot go back without the 1-12
        -- photos a listing needs (CHANGED DEC-518: was 3-12): say so (lh-silent-failure review of
        -- bf3cd5730 #4), never leave the seller guessing.
        PERFORM public.declutter_notify(i.seller_id, 'info', 'Haul-away refunded',
          format('Your haul-away job was refunded in full. "%s" stays off sale until it has a photo.', i.title),
          '/declutter?view=mine')
          FROM public.declutter_items i WHERE i.id = r.item_id;
      END IF;
    END LOOP;
  EXCEPTION WHEN OTHERS THEN
    -- The refund must land: record why the items were not put back, keep them as they were.
    -- A seed (test) job's failure is logged under a '-seed' source, which
    -- never pages (lh-silent-failure review of bf3cd5730 #5).
    PERFORM public.log_cron_defect(
      'declutter_haul_away_job_refunded' || CASE WHEN COALESCE((to_jsonb(NEW) ->> 'is_seed')::boolean, false) THEN '-seed' ELSE '' END,
      NEW.id::text,
      format('could not put the haul-away items of refunded job %s back on sale: %s (%s)', NEW.id, SQLERRM, SQLSTATE));
  END;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_haul_away_job_refunded() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_haul_away_job_refunded() TO service_role;

CREATE OR REPLACE FUNCTION public.declutter_haul_away_sweep()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
SET lock_timeout TO '1s'
AS $fn$
DECLARE
  r record;
  v_ids uuid[];
  v_n integer;
  v_title text;
  v_status text;
  v_seller uuid;
  v_hold text;
  v_pay text;
  v_job_touched timestamptz;
  v_pi text;
  v_photos integer;
  v_link public.declutter_haul_aways%ROWTYPE;
  v_sellers integer := 0;
  v_items integer := 0;
  v_abandoned integer := 0;
  v_undone integer := 0;
  v_back integer := 0;
  v_errors integer := 0;
  v_locked integer := 0;
BEGIN
  -- A. One notice per seller for the listings that reached 14 days unsold.
  FOR r IN
    SELECT i.seller_id, array_agg(i.id ORDER BY i.id) AS ids
      FROM public.declutter_items i
     WHERE i.status = 'live'
       AND COALESCE(i.live_at, i.submitted_at, i.created_at) + interval '14 days' <= now()
       -- HAUL-OPT-IN (owner 2026-11-20): only a listing whose seller chose "If it doesn't sell, offer me a haul-away".
       AND public.declutter_haul_away_opted_in(i.id)
       AND NOT EXISTS (SELECT 1 FROM public.declutter_haul_away_notices n WHERE n.item_id = i.id)
       AND NOT EXISTS (SELECT 1 FROM public.declutter_haul_aways h WHERE h.item_id = i.id)
       AND NOT EXISTS (SELECT 1 FROM public.declutter_cart_items c
                        WHERE c.item_id = i.id AND c.status IN ('in_cart', 'paid'))
       AND public.feature_enabled_for_user('declutter', i.seller_id)
       AND public.feature_enabled_for_user('declutter_haul_away', i.seller_id)
       AND NOT public.declutter_member_out(i.seller_id)
     GROUP BY i.seller_id
     ORDER BY i.seller_id
     LIMIT 500
  LOOP
    BEGIN
      -- Claim first: an item another run already marked is never told twice.
      WITH claimed AS (
        INSERT INTO public.declutter_haul_away_notices (item_id)
        SELECT x FROM unnest(r.ids) x
         WHERE public.declutter_haul_away_opted_in(x)  -- HAUL-OPT-IN: switched off since the scan, never told
        ON CONFLICT (item_id) DO NOTHING
        RETURNING item_id
      )
      SELECT array_agg(item_id ORDER BY item_id) INTO v_ids FROM claimed;
      v_n := COALESCE(cardinality(v_ids), 0);
      IF v_n > 0 THEN
        IF v_n = 1 THEN
          SELECT i.title INTO v_title FROM public.declutter_items i WHERE i.id = v_ids[1];
          PERFORM public.declutter_notify(r.seller_id, 'info', 'Haul-away is open',
            format('"%s" hasn''t sold in 2 weeks. You can book a Helpr to take it to donation or the dump from My listings.', v_title),
            '/declutter?view=mine', r.seller_id);
        ELSE
          PERFORM public.declutter_notify(r.seller_id, 'info', 'Haul-away is open',
            format('%s of your items haven''t sold in 2 weeks. You can book a Helpr to take them to donation or the dump from My listings.', v_n),
            '/declutter?view=mine', r.seller_id);
        END IF;
        v_sellers := v_sellers + 1;
        v_items := v_items + v_n;
      END IF;
    EXCEPTION WHEN lock_not_available THEN
      v_locked := v_locked + 1;
    WHEN OTHERS THEN
      v_errors := v_errors + 1;
      PERFORM public.log_cron_defect('declutter_haul_away_sweep', r.seller_id::text,
        format('haul-away notice for seller %s failed: %s (%s)', r.seller_id, SQLERRM, SQLSTATE));
    END;
  END LOOP;

  -- B. A declined card's haul-away job whose checkout is gone: 'failed' -> 'abandoned'.
  FOR r IN
    SELECT j.id, COALESCE(j.is_seed, false) AS is_seed
      FROM public.jobs j
     WHERE j.status = 'open'
       AND j.payment_status = 'failed'
       AND j.stripe_session_id IS NULL
       AND j.stripe_payment_intent_id IS NULL
       AND j.updated_at <= now() - interval '1 day'
       AND EXISTS (SELECT 1 FROM public.declutter_haul_aways h WHERE h.job_id = j.id)
     ORDER BY j.id
     LIMIT 200
     -- The rows it is about to update (race-class guard); one a payment
     -- holds right now is left for the next day.
     FOR UPDATE OF j SKIP LOCKED
  LOOP
    BEGIN
      UPDATE public.jobs j
         SET payment_status = 'abandoned'
       WHERE j.id = r.id
         AND j.status = 'open'
         AND j.payment_status = 'failed'
         AND j.stripe_session_id IS NULL
         AND j.stripe_payment_intent_id IS NULL
         AND j.updated_at <= now() - interval '1 day'
         AND NOT EXISTS (SELECT 1 FROM public.gift_cards g
                          WHERE g.job_id = j.id AND g.status IN ('reserved', 'redeemed'));
      GET DIAGNOSTICS v_n = ROW_COUNT;
      v_abandoned := v_abandoned + v_n;
    EXCEPTION WHEN lock_not_available THEN
      v_locked := v_locked + 1;
    WHEN OTHERS THEN
      v_errors := v_errors + 1;
      PERFORM public.log_cron_defect('declutter_haul_away_sweep' || CASE WHEN r.is_seed THEN '-seed' ELSE '' END,
        r.id::text, format('could not mark haul-away job %s abandoned: %s (%s)', r.id, SQLERRM, SQLSTATE));
    END;
  END LOOP;

  -- C. Links at least 7 days old whose job holds nothing: the items come back.
  FOR r IN
    SELECT c.item_id FROM public.declutter_haul_away_sweep_candidates(500) c
  LOOP
    BEGIN
      -- Lock order: item, then job (the hold rule locks it), then link row,
      -- as declutter_link_haul_away and declutter_cancel_haul_away take them.
      SELECT i.status, i.seller_id, i.title INTO v_status, v_seller, v_title
        FROM public.declutter_items i WHERE i.id = r.item_id FOR UPDATE;
      SELECT * INTO v_link FROM public.declutter_haul_aways h WHERE h.item_id = r.item_id;
      IF NOT FOUND OR v_link.updated_at > now() - interval '7 days' THEN
        CONTINUE;  -- undone, re-pointed or re-made meanwhile
      END IF;
      v_hold := public.declutter_haul_job_hold(v_link.job_id);
      IF v_hold = 'job_open' THEN
        -- Part B's money guards too (lh-money-escrow review 2026-10-27 #2): an
        -- 'abandoned' job is never funded today, but the webhooks would fund one.
        SELECT j.payment_status, j.updated_at, j.stripe_payment_intent_id INTO v_pay, v_job_touched, v_pi
          FROM public.jobs j WHERE j.id = v_link.job_id FOR UPDATE;  -- already locked by the hold rule
        IF v_pay IS DISTINCT FROM 'abandoned' OR v_job_touched > now() - interval '1 day' OR v_pi IS NOT NULL
           OR EXISTS (SELECT 1 FROM public.gift_cards g
                       WHERE g.job_id = v_link.job_id AND g.status IN ('reserved', 'redeemed')) THEN
          CONTINUE;
        END IF;
      ELSIF v_hold <> 'none' THEN
        CONTINUE;  -- paying, booked, hauled, job_stuck: the haul-away stands
      END IF;
      PERFORM 1 FROM public.declutter_haul_aways h WHERE h.item_id = r.item_id FOR UPDATE;
      DELETE FROM public.declutter_haul_aways WHERE item_id = r.item_id AND job_id IS NOT DISTINCT FROM v_link.job_id;
      IF NOT FOUND THEN
        CONTINUE;
      END IF;
      v_undone := v_undone + 1;
      IF v_status = 'ended' AND v_link.prior_status = 'live' THEN
        SELECT count(*) INTO v_photos FROM public.declutter_item_photos ph WHERE ph.item_id = r.item_id;
        IF v_photos BETWEEN 1 AND 12 THEN
          UPDATE public.declutter_items SET status = 'live', updated_at = now() WHERE id = r.item_id;
          v_back := v_back + 1;
          PERFORM public.declutter_notify(v_seller, 'info', 'Back on sale',
            format('Your haul-away for "%s" didn''t go ahead, so it is back on sale. If it is gone, take it down in My listings.', v_title),
            '/declutter?view=mine', v_seller);
        ELSE
          PERFORM public.declutter_notify(v_seller, 'info', 'Haul-away not booked',
            format('Your haul-away for "%s" didn''t go ahead. It stays off sale until it has a photo.', v_title),
            '/declutter?view=mine', v_seller);
        END IF;
      END IF;
    EXCEPTION WHEN lock_not_available THEN
      v_locked := v_locked + 1;
    WHEN OTHERS THEN
      v_errors := v_errors + 1;
      PERFORM public.log_cron_defect('declutter_haul_away_sweep', r.item_id::text,
        format('could not put haul-away item %s back on sale: %s (%s)', r.item_id, SQLERRM, SQLSTATE));
    END;
  END LOOP;

  RETURN jsonb_build_object(
    'notified_sellers', v_sellers, 'notified_items', v_items, 'jobs_abandoned', v_abandoned,
    'links_undone', v_undone, 'items_back_on_sale', v_back, 'skipped_locked', v_locked, 'errors', v_errors);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_haul_away_sweep() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_haul_away_sweep() TO service_role;
