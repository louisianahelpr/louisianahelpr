-- DEC-521 (Declutter deep audit 12-03; owner "fix all, use your picks" 12-15): a moving sale's "Haul away what's left"
-- found nothing to haul on moving day, because every live item waits 14 days on sale first (the H1 lane default,
-- "owner to confirm"), and a moving sale is usually listed days before the move.
--
-- The pick: an item in a moving sale (declutter_items.in_moving_sale) can be hauled away from 2 days before its
-- move-out date (declutter_item_private.move_out_on, Chicago midnight), or after its 14 days, whichever comes first.
-- Every other rule is unchanged: paused items are still refused (haul_away_not_unsold), items in a sale or a cart still
-- refused, at most 10 a trip, haul-away stays a seller's own tap (owner 11-20 haul-away opt-in).
-- declutter_haul_away_state is restated from 20261103061500_homes_declutter_helpr_reads_not_found_is_404.sql and
-- declutter_link_haul_away from 20261209210000_q4_53_declutter_offers_bundles_recheck.sql, each changing only the
-- lines marked CHANGED 20261215091000. The client mirror is movingSaleHaulPlan (src/lib/declutter/haulAwayLink.ts).
--
-- MONEY: none. AUTHZ: unchanged (grants restated as they were). REPLAY-SAFE: CREATE OR REPLACE only.
-- Proof: src/test/pglite/movingDayHaulAway.pglite.mjs (3x replay; NEW_MIGRATION=skip red) and
-- src/test/dec521MovingDayHaulAway.test.ts.

CREATE OR REPLACE FUNCTION public.declutter_haul_away_state(p_item_ids uuid[] DEFAULT NULL)
RETURNS TABLE(item_id uuid, title text, description text, delivery_size text, item_status text,
              state text, eligible_at timestamptz, job_id uuid, pickup_group text, photo_paths text[],
              job_hold text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  PERFORM public.require_feature('declutter');
  PERFORM public.require_feature('declutter_haul_away');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_item_ids IS NOT NULL AND cardinality(p_item_ids) > 10 THEN
    RAISE EXCEPTION 'haul_away_too_many' USING ERRCODE = '22023';
  END IF;
  -- Asked for by id: every id must be the caller's (never "exists but not yours").
  IF p_item_ids IS NOT NULL AND EXISTS (
       SELECT 1 FROM unnest(p_item_ids) x(id)
        WHERE NOT EXISTS (SELECT 1 FROM public.declutter_items i WHERE i.id = x.id AND i.seller_id = v_uid)) THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;

  RETURN QUERY
    WITH mine AS (
      -- CHANGED 20261215091000 (DEC-521): an item in a moving sale opens 2 days before the move-out date (Chicago
      -- midnight), if that comes before its 14 days. LEAST skips the NULL of an item that is not in one.
      SELECT i.*, LEAST(COALESCE(i.live_at, i.submitted_at, i.created_at) + interval '14 days',
                        CASE WHEN i.in_moving_sale THEN
                          (SELECT ((ip.move_out_on - 2)::timestamp AT TIME ZONE 'America/Chicago')
                             FROM public.declutter_item_private ip WHERE ip.item_id = i.id) END) AS due
        FROM public.declutter_items i
       WHERE i.seller_id = v_uid
         AND (CASE WHEN p_item_ids IS NULL THEN i.status IN ('live', 'ended') ELSE i.id = ANY (p_item_ids) END)
    ),
    held AS (
      SELECT m.*, h.item_id AS linked, h.job_id AS link_job,
             CASE
               WHEN h.item_id IS NULL THEN NULL
               WHEN j.id IS NULL THEN 'none'
               WHEN COALESCE(j.payment_status, 'unpaid') = 'refunded' AND j.status IN ('completed', 'disputed') THEN 'none'
               WHEN j.status = 'completed' THEN 'hauled'
               WHEN j.status = 'cancelled' AND COALESCE(j.payment_status, 'unpaid') IN ('unpaid', 'abandoned', 'failed', 'refunded', 'cancelled') THEN 'none'
               WHEN j.status = 'open' AND COALESCE(j.payment_status, 'unpaid') IN ('unpaid', 'abandoned', 'failed')
                 THEN CASE WHEN j.stripe_session_id IS NOT NULL AND COALESCE(j.payment_status, 'unpaid') <> 'abandoned' THEN 'paying'
                           WHEN j.payment_status = 'failed' THEN 'job_stuck'
                           ELSE 'job_open' END
               ELSE 'booked'
             END AS hold
        FROM mine m
        LEFT JOIN public.declutter_haul_aways h ON h.item_id = m.id
        LEFT JOIN public.jobs j ON j.id = h.job_id
    )
    SELECT m.id, m.title, m.description, m.delivery_size, m.status,
           CASE
             WHEN m.hold = 'hauled' THEN 'hauled'
             WHEN m.hold = 'booked' THEN 'booked'
             WHEN m.hold = 'paying' THEN 'paying'
             WHEN m.hold IN ('none', 'job_open', 'job_stuck') AND m.status = 'ended' THEN 'unpaid'
             WHEN m.status IN ('reserved', 'sold', 'completed')
                  OR EXISTS (SELECT 1 FROM public.declutter_cart_items c
                              WHERE c.item_id = m.id AND c.status IN ('in_cart', 'paid')) THEN 'in_sale'
             WHEN m.linked IS NOT NULL THEN 'not_unsold'
             WHEN m.status = 'ended' THEN 'eligible'
             WHEN m.status = 'live' AND m.due <= now() THEN 'eligible'
             WHEN m.status = 'live' THEN 'too_soon'
             ELSE 'not_unsold'
           END,
           CASE WHEN m.status = 'live' THEN m.due END,
           m.link_job,
           -- Salted with the seller's id: never a fingerprint of a home address.
           md5(v_uid::text || ':' || lower(regexp_replace(COALESCE(p.pickup_address, ''), '\s+', '', 'g'))),
           COALESCE((SELECT array_agg(ph.storage_path ORDER BY ph.position)
                       FROM public.declutter_item_photos ph WHERE ph.item_id = m.id), ARRAY[]::text[]),
           m.hold
      FROM held m
      LEFT JOIN public.declutter_item_private p ON p.item_id = m.id
     ORDER BY m.due, m.id;
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_haul_away_state(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_haul_away_state(uuid[]) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.declutter_link_haul_away(p_item_ids uuid[], p_job_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_ids uuid[];
  v_id uuid;
  v_item public.declutter_items%ROWTYPE;
  v_link public.declutter_haul_aways%ROWTYPE;
  v_hold text;
  v_addresses integer;
  r record;
BEGIN
  PERFORM public.require_feature('declutter');
  PERFORM public.require_feature('declutter_haul_away');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  SELECT COALESCE(array_agg(DISTINCT x ORDER BY x), ARRAY[]::uuid[]) INTO v_ids
    FROM unnest(COALESCE(p_item_ids, ARRAY[]::uuid[])) x WHERE x IS NOT NULL;
  IF cardinality(v_ids) = 0 THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF cardinality(v_ids) > 10 THEN
    RAISE EXCEPTION 'haul_away_too_many' USING ERRCODE = '22023';
  END IF;

  -- Lock order everywhere: items, then jobs, then link rows (undo and a job
  -- DELETE's SET NULL take the same order), so two tabs never deadlock.
  PERFORM 1 FROM public.declutter_items i WHERE i.id = ANY (v_ids) AND i.seller_id = v_uid ORDER BY i.id FOR UPDATE;

  -- Already done: every item is the caller's and already linked to this very
  -- job (Post a Job re-links before every retry of the payment hand-off).
  -- Answered as success BEFORE the job-state check, because by then the job
  -- may be funded (a gift card settles it inside create-payment, whose answer
  -- was lost): refusing would tell the app the booking failed for a job that
  -- holds money (re-review 2026-10-17, finding 1). Changes nothing; the job
  -- row is locked (items, then job: the lock order below), as the checks below lock it.
  -- '=' (never IS NOT DISTINCT FROM): a NULL job id, or a link whose job was
  -- deleted (job_id SET NULL), never counts as linked.
  IF p_job_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.jobs j WHERE j.id = p_job_id AND j.customer_id = v_uid FOR UPDATE)
     AND (SELECT count(*) FROM public.declutter_haul_aways h
            JOIN public.declutter_items i ON i.id = h.item_id AND i.seller_id = v_uid
           WHERE h.item_id = ANY (v_ids) AND h.job_id = p_job_id) = cardinality(v_ids)
     -- ... and the job hauls nothing else (else haul_away_job_taken below).
     AND NOT EXISTS (SELECT 1 FROM public.declutter_haul_aways h
                      WHERE h.job_id = p_job_id AND NOT (h.item_id = ANY (v_ids))) THEN
    -- Q2418: the re-link is recorded (link rows last, the lock order below), so the daily sweep, which undoes only
    -- a link untouched for 7 days, never puts the items back on sale under a retry that is about to pay.
    UPDATE public.declutter_haul_aways SET updated_at = now() WHERE item_id = ANY (v_ids) AND job_id = p_job_id;
    RETURN cardinality(v_ids);
  END IF;

  -- The caller's own OPEN, never-paid job (the link is made before payment;
  -- a funded job is never one), locked FOR UPDATE: it cannot be paid,
  -- cancelled or deleted under us, and two links to one job run one at a time
  -- (so "one job, one address" holds).
  IF NOT EXISTS (SELECT 1 FROM public.jobs j
                  WHERE j.id = p_job_id AND j.customer_id = v_uid AND j.status = 'open'
                    AND COALESCE(j.payment_status, 'unpaid') IN ('unpaid', 'abandoned', 'failed')
                  FOR UPDATE) THEN
    RAISE EXCEPTION 'haul_away_job_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- One haul-away per job: a job already hauling OTHER items is refused.
  IF EXISTS (SELECT 1 FROM public.declutter_haul_aways h
              WHERE h.job_id = p_job_id AND NOT (h.item_id = ANY (v_ids))) THEN
    RAISE EXCEPTION 'haul_away_job_taken' USING ERRCODE = '22023';
  END IF;

  -- One trip, one address.
  SELECT count(DISTINCT lower(regexp_replace(p.pickup_address, '\s+', '', 'g')))::integer INTO v_addresses
    FROM public.declutter_item_private p WHERE p.item_id = ANY (v_ids) AND p.seller_id = v_uid;
  IF v_addresses > 1 THEN
    RAISE EXCEPTION 'haul_away_addresses_differ' USING ERRCODE = '22023';
  END IF;

  -- Items in id order (one lock order for every caller), each re-checked
  -- under its row lock: the screen's state is never trusted.
  FOREACH v_id IN ARRAY v_ids LOOP
    SELECT * INTO v_item FROM public.declutter_items i
     WHERE i.id = v_id AND i.seller_id = v_uid FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
    END IF;

    -- Lock order: item, then job, then link row (as a job DELETE's ON DELETE
    -- SET NULL does: job, then link). The item lock already serializes every
    -- writer of this item's link; only that SET NULL can change it meanwhile.
    SELECT * INTO v_link FROM public.declutter_haul_aways h WHERE h.item_id = v_item.id;
    IF FOUND THEN
      IF v_link.job_id = p_job_id THEN
        -- Q2418: touched, as above.
        UPDATE public.declutter_haul_aways SET updated_at = now() WHERE item_id = v_item.id;
        CONTINUE;  -- this same post, linked again (retry)
      END IF;
      v_hold := public.declutter_haul_job_hold(v_link.job_id);
      IF v_hold = 'paying' THEN
        RAISE EXCEPTION 'haul_away_checkout_open' USING ERRCODE = '22023';
      ELSIF v_hold IN ('job_open', 'job_stuck') THEN
        RAISE EXCEPTION 'haul_away_job_open' USING ERRCODE = '22023';
      ELSIF v_hold <> 'none' THEN
        RAISE EXCEPTION 'haul_away_already_booked' USING ERRCODE = '22023';
      END IF;
      PERFORM 1 FROM public.declutter_haul_aways h WHERE h.item_id = v_item.id FOR UPDATE;
      -- The old job holds nothing: point the item at the new post. It stays
      -- off sale and keeps the status it had before.
      UPDATE public.declutter_haul_aways SET job_id = p_job_id, updated_at = now() WHERE item_id = v_item.id;
      CONTINUE;
    END IF;

    IF v_item.status IN ('reserved', 'sold', 'completed')
       OR EXISTS (SELECT 1 FROM public.declutter_cart_items c
                   WHERE c.item_id = v_item.id AND c.status IN ('in_cart', 'paid')) THEN
      RAISE EXCEPTION 'haul_away_in_sale' USING ERRCODE = '22023';
    END IF;
    IF v_item.status = 'live' THEN
      -- CHANGED 20261215091000 (DEC-521): the same moving-day opening as declutter_haul_away_state.
      IF LEAST(COALESCE(v_item.live_at, v_item.submitted_at, v_item.created_at) + interval '14 days',
               CASE WHEN v_item.in_moving_sale THEN
                 (SELECT ((ip.move_out_on - 2)::timestamp AT TIME ZONE 'America/Chicago')
                    FROM public.declutter_item_private ip WHERE ip.item_id = v_item.id) END) > now() THEN
        RAISE EXCEPTION 'haul_away_too_soon' USING ERRCODE = '22023';
      END IF;
    ELSIF v_item.status <> 'ended' THEN
      RAISE EXCEPTION 'haul_away_not_unsold' USING ERRCODE = '22023';
    END IF;

    -- Its open offers close now (buyers told, nothing charged), as when the
    -- seller takes an item down (B46).
    FOR r IN
      UPDATE public.declutter_offers
         SET status = 'voided', close_reason = 'taken_down', closed_at = now(), updated_at = now()
       WHERE item_id = v_item.id AND status = 'open'
      RETURNING id, buyer_id
    LOOP
      INSERT INTO public.declutter_offer_events (offer_id, actor_side, action) VALUES (r.id, 'system', 'void');
      PERFORM public.declutter_notify(r.buyer_id, 'new_offers', 'Item off sale',
        format('"%s" is off sale now, so your offer is closed. Nothing was charged.', v_item.title),
        '/declutter?tab=buying', v_uid);
    END LOOP;

    INSERT INTO public.declutter_haul_aways (item_id, job_id, prior_status)
    VALUES (v_item.id, p_job_id, v_item.status);
    UPDATE public.declutter_items SET status = 'ended', updated_at = now() WHERE id = v_item.id;
  END LOOP;

  RETURN cardinality(v_ids);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_link_haul_away(uuid[], uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_link_haul_away(uuid[], uuid) TO authenticated, service_role;
