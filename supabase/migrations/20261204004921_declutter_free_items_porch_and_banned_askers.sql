-- Fix queue 1203 Q4-64 (Declutter: free items). Four findings, no money moves, no fee or policy change.
--
-- DEC-387: declutter_auto_free_due made any priced live listing free but left its ways as they were. A listing whose ways
--   were only meetup, seller delivery or shipping became "free" with no way to collect it (a free order takes only porch
--   or pickup_home), so an asker could not finish and the item sat 48 hours in a cart. The item's ways now gain 'porch'
--   (porch_ok true) when it becomes free, the same rule as a new free listing. A listing that already allowed the porch
--   is unchanged. Restated VERBATIM from its newest definition, 20261120152652_declutter_haul_away_opt_in.sql, plus that
--   change (marked "CHANGED 20261204004921").
-- DEC-393: its "Now free" notice to a buyer whose offer closed said "You can claim it." Nobody claims a free item since
--   Q2487 (people ask, the giver picks). It now says "Open it to ask for it."
-- DEC-384: banned or 3-strike askers showed in the giver's list with a Pick button that always failed
--   (declutter_pick_free_request refuses declutter_member_out). declutter_free_requests_for_item now leaves them out, and a
--   member who is banned has their open free asks closed (status 'expired', no notice), so they stop counting in the
--   giver's "Requests (n)" and to-do. Restated VERBATIM from its newest definition,
--   20261112053500_declutter_free_asker_pickup_count.sql, plus the one WHERE line (same signature, so CREATE OR REPLACE).
-- DEC-385: a block closed the open offers and trade offers between the two members but left free asks open. The item
--   page hid the blocked asker while Selling's "Requests (n)", the "n asked" row and the Home to-do still counted them,
--   and the ask kept one of the blocked member's 3 slots. declutter_close_offers_across_block now also closes the open
--   free asks between the two (either way round) as 'withdrawn', with no notice. Restated VERBATIM from its newest
--   definition, 20261111195156_declutter_block_closes_open_offers.sql, plus that UPDATE.
--
-- DEC-384 (review pass): a 3-strike asker is out of Declutter without being banned, so nothing closed their asks and
--   Selling's counts still disagreed with the item page. The third active strike now closes them too (a trigger on
--   declutter_strikes, status 'expired', no notice), and a backfill closes the open asks of every member already out.
-- DEC-385 (review pass): a backfill closes the open free asks between members who blocked each other before this ran.
--   Both backfills only touch status 'open' rows, so a replay finds nothing left to change.
--
-- Replay-safe: CREATE OR REPLACE, DROP TRIGGER IF EXISTS + CREATE TRIGGER; grants restated by role name.
-- Proof: src/test/pglite/declutterFreeItemsPorchAndBannedAskers.pglite.mjs (3x replay, mutants must fail).

CREATE OR REPLACE FUNCTION public.declutter_auto_free_due()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_n integer := 0;
  it record;
  o record;
  v_days integer;
  v_buyers uuid[];
  b uuid;
BEGIN
  FOR it IN
    SELECT i.id, i.title, i.seller_id, COALESCE(i.live_at, i.submitted_at, i.created_at) AS started
      FROM public.declutter_items i
      JOIN public.declutter_item_private p ON p.item_id = i.id
     WHERE p.auto_free_days IS NOT NULL
       AND i.status = 'live'
       AND NOT i.seller_hidden
       AND i.current_price_cents > 0
       AND COALESCE(i.live_at, i.submitted_at, i.created_at) + make_interval(days => p.auto_free_days) <= now()
     ORDER BY i.id
       FOR UPDATE OF i
  LOOP
    -- One item at a time: a failure frees nothing for that item and never undoes the evening's other
    -- work (review #4); it is logged where ops sees it.
    BEGIN
      -- Claim with a fresh read of the day count, under the item lock: a seller who chose Never, or a
      -- later day, while the sweep waited on the lock is respected (review #3).
      SELECT p.auto_free_days INTO v_days FROM public.declutter_item_private p WHERE p.item_id = it.id FOR UPDATE;
      CONTINUE WHEN v_days IS NULL OR it.started + make_interval(days => v_days) > now();
      UPDATE public.declutter_item_private
         SET floor_price_cents = 0, drop_stop_cents = NULL, auto_free_days = NULL, auto_free_day12 = false, updated_at = now()
       WHERE item_id = it.id;
      -- Open offers close: an offer must be below the price, and the item is now free to claim.
      v_buyers := '{}';
      FOR o IN
        UPDATE public.declutter_offers
           SET status = 'voided', closed_at = now(), updated_at = now()
         WHERE item_id = it.id AND status = 'open'
        RETURNING id, buyer_id
      LOOP
        INSERT INTO public.declutter_offer_events (offer_id, actor_side, action) VALUES (o.id, 'system', 'void');
        v_buyers := v_buyers || o.buyer_id;
      END LOOP;
      -- The watchers' "now free" notice: trg_declutter_items_price_drop_alert (Q2429).
      -- CHANGED 20261204004921 (DEC-387): a free item is picked up from the porch (a new free listing is ['porch'] only,
      -- useSellFlowState), and a free order takes only porch or pickup_home. A listing whose ways had no porch (meetup,
      -- seller delivery or shipping only) became "free" with no way to get it; it now allows the porch too.
      UPDATE public.declutter_items
         SET price_cents = 0, current_price_cents = 0, updated_at = now(),
             handovers = CASE WHEN 'porch' = ANY (COALESCE(handovers, ARRAY['porch']::text[])) THEN handovers
                              ELSE array_append(handovers, 'porch') END,
             porch_ok = CASE WHEN 'porch' = ANY (COALESCE(handovers, ARRAY['porch']::text[])) THEN porch_ok ELSE true END
       WHERE id = it.id;
      -- Each buyer whose offer closed is told, unless the watchers' alert just told them (one notice,
      -- not two; and never none, e.g. a watcher over the daily alert cap: review #1).
      FOREACH b IN ARRAY v_buyers LOOP
        CONTINUE WHEN EXISTS (SELECT 1 FROM public.declutter_price_alerts a
                               WHERE a.item_id = it.id AND a.user_id = b AND a.sent_at = now());
        PERFORM public.declutter_notify(b, 'new_offers', 'Now free',
          -- CHANGED 20261204004921 (DEC-393): nobody claims a free item since Q2487; people ask and the giver picks.
          format('"%s" is now free, so your offer is closed. Nothing was charged. Open it to ask for it.', it.title),
          '/declutter/item/' || it.id::text, it.seller_id);
      END LOOP;
      PERFORM public.declutter_notify(it.seller_id, 'info', 'Your item is now free',
        format('"%s" didn''t sell in %s days, so it is now free, as you asked.%s', it.title, v_days,
          -- HAUL-OPT-IN: the haul-away line only for a seller who asked to be offered one.
          CASE WHEN v_days <= 14 AND public.declutter_haul_away_opted_in(it.id) THEN ' One more chance before haul-away.' ELSE '' END),
        '/declutter/item/' || it.id::text);
      v_n := v_n + 1;
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'declutter_auto_free_due: item % not made free: %', it.id, SQLERRM;
      PERFORM public.log_cron_defect('declutter_auto_free_due', it.id::text, SQLERRM, '{}'::jsonb);
    END;
  END LOOP;
  RETURN v_n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_auto_free_due() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_auto_free_due() TO service_role;

CREATE OR REPLACE FUNCTION public.declutter_free_requests_for_item(p_item_id uuid)
 RETURNS TABLE(request_id uuid, requester_id uuid, display_name text, avg_rating numeric, review_count integer, created_at timestamptz, pickup_at timestamptz,
                pickup_count integer)
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (SELECT 1 FROM public.declutter_items i WHERE i.id = p_item_id AND i.seller_id = v_uid) THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  RETURN QUERY
    SELECT r.id, r.requester_id,
           -- CHANGED 20261112023218: no name across a block or a ban (either side); the row's own fallback words instead.
           CASE WHEN public.declutter_names_hidden(v_uid, r.requester_id) THEN 'A neighbor'
                ELSE public.member_display_name(p.full_name, 'A neighbor') END,
           s.avg_rating, s.review_count, r.created_at, r.pickup_at,
           -- CHANGED 20261112053500 (F359d): how many Declutter pickups this asker completed as a buyer (handed_over
           -- orders, no test data, no test seller, not from their own second account). A count only. NULL across a
           -- block or a ban, for a test asker and for a deleted (anonymised) account, so the card shows no line.
           CASE WHEN public.declutter_names_hidden(v_uid, r.requester_id) OR public.is_test_member(r.requester_id)
                     OR p.anonymized_at IS NOT NULL THEN NULL
                ELSE (SELECT count(*)::integer
                        FROM public.declutter_orders o
                       WHERE o.buyer_id = r.requester_id
                         AND o.status = 'handed_over'
                         AND o.is_seed IS NOT TRUE
                         AND NOT public.is_test_member(o.seller_id)
                         AND NOT public.profile_review_same_person(o.buyer_id, o.seller_id)) END
      FROM public.declutter_free_requests r
      LEFT JOIN public.profiles p ON p.user_id = r.requester_id
      LEFT JOIN LATERAL (SELECT g.avg_rating, g.review_count FROM public.get_public_profile_stats(ARRAY[r.requester_id]) g LIMIT 1) s ON true
     WHERE r.item_id = p_item_id AND r.status = 'open'
       AND NOT public.are_users_blocked(v_uid, r.requester_id)
       -- CHANGED 20261204004921 (DEC-384): only people the giver can pick (declutter_pick_free_request refuses a banned
       -- or 3-strike member with requester_unavailable).
       AND NOT public.declutter_member_out(r.requester_id)
     ORDER BY r.created_at;
END;
$function$;

REVOKE ALL ON FUNCTION public.declutter_free_requests_for_item(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_free_requests_for_item(uuid) TO authenticated, service_role;

-- DEC-384: a member who is banned has their open free asks closed, with no notice (the offers rule on a block,
-- declutter_close_offers_across_block, closes without one too). A temp ban closes them as well: the asks were for
-- pickup times inside the next week, which the ban covers.
CREATE OR REPLACE FUNCTION public.declutter_close_free_asks_on_ban()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF NEW.ban_status IN ('banned', 'temp_banned', 'permanently_banned')
     AND OLD.ban_status IS DISTINCT FROM NEW.ban_status THEN
    UPDATE public.declutter_free_requests
       SET status = 'expired', closed_at = now()
     WHERE requester_id = NEW.user_id AND status = 'open';
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_close_free_asks_on_ban() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_close_free_asks_on_ban() TO service_role;

DROP TRIGGER IF EXISTS declutter_close_free_asks_on_ban ON public.profiles;
CREATE TRIGGER declutter_close_free_asks_on_ban
  AFTER UPDATE OF ban_status ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.declutter_close_free_asks_on_ban();

-- DEC-385: restated VERBATIM from 20261111195156_declutter_block_closes_open_offers.sql plus the free-asks UPDATE.
CREATE OR REPLACE FUNCTION public.declutter_close_offers_across_block()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  BEGIN
    -- voided_by_line cleared: declutter_reopen_voided_offers (20261101032626) reopens a voided offer by that pointer,
    -- so a stale line must never bring an offer between two blocked members back (authz review 11-11).
    UPDATE public.declutter_offers
       SET status = 'voided', closed_at = now(), updated_at = now(), voided_by_line = NULL
     WHERE status = 'open'
       AND ((buyer_id = NEW.blocker_id AND seller_id = NEW.blocked_id)
         OR (buyer_id = NEW.blocked_id AND seller_id = NEW.blocker_id));

    UPDATE public.declutter_swap_offers
       SET status = 'voided', closed_at = now(), updated_at = now()
     WHERE status = 'open'
       AND ((buyer_id = NEW.blocker_id AND seller_id = NEW.blocked_id)
         OR (buyer_id = NEW.blocked_id AND seller_id = NEW.blocker_id));

    -- CHANGED 20261204004921 (DEC-385): open free asks between the two close too (no notice), so every count of the
    -- giver's asks agrees with the item page, which already hides a blocked asker.
    UPDATE public.declutter_free_requests
       SET status = 'withdrawn', closed_at = now()
     WHERE status = 'open'
       AND ((requester_id = NEW.blocker_id AND seller_id = NEW.blocked_id)
         OR (requester_id = NEW.blocked_id AND seller_id = NEW.blocker_id));
  EXCEPTION WHEN OTHERS THEN
    BEGIN
      INSERT INTO public.error_logs (severity, message, tags, context)
      VALUES ('error', 'Declutter offers not closed across a block',
              jsonb_build_object('source', 'declutter_close_offers_across_block'),
              jsonb_build_object('blocker_id', NEW.blocker_id, 'blocked_id', NEW.blocked_id,
                                 'sqlstate', SQLSTATE, 'error', SQLERRM));
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'declutter_close_offers_across_block: % blocked %, offers not closed and the error_logs row failed: %',
        NEW.blocker_id, NEW.blocked_id, SQLERRM;
    END;
  END;
  RETURN NULL;
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_close_offers_across_block() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_declutter_close_offers_across_block ON public.user_blocks;
CREATE TRIGGER trg_declutter_close_offers_across_block
  AFTER INSERT ON public.user_blocks
  FOR EACH ROW EXECUTE FUNCTION public.declutter_close_offers_across_block();

-- DEC-384 (review pass): the third active strike closes the member's open free asks, as a ban does, so every count of a
-- giver's asks (Requests (n), "n asked", the Home to-do) leaves out an asker the giver can't pick. Never blocks the
-- strike itself: a failure is logged and the strike stands.
CREATE OR REPLACE FUNCTION public.declutter_close_free_asks_on_strike()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  BEGIN
    IF public.declutter_active_strike_count(NEW.user_id) >= 3 THEN
      UPDATE public.declutter_free_requests
         SET status = 'expired', closed_at = now()
       WHERE requester_id = NEW.user_id AND status = 'open';
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'declutter_close_free_asks_on_strike: asks of % not closed: %', NEW.user_id, SQLERRM;
    PERFORM public.log_cron_defect('declutter_close_free_asks_on_strike', NEW.user_id::text, SQLERRM, '{}'::jsonb);
  END;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_close_free_asks_on_strike() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_close_free_asks_on_strike() TO service_role;

DROP TRIGGER IF EXISTS declutter_close_free_asks_on_strike ON public.declutter_strikes;
CREATE TRIGGER declutter_close_free_asks_on_strike
  AFTER INSERT ON public.declutter_strikes
  FOR EACH ROW EXECUTE FUNCTION public.declutter_close_free_asks_on_strike();

-- DEC-384 backfill: open asks of members already out of Declutter (banned, or 3 active strikes).
UPDATE public.declutter_free_requests
   SET status = 'expired', closed_at = now()
 WHERE status = 'open'
   AND public.declutter_member_out(requester_id);

-- DEC-385 backfill: open asks between two members who blocked each other before this migration (either way round).
UPDATE public.declutter_free_requests r
   SET status = 'withdrawn', closed_at = now()
 WHERE r.status = 'open'
   AND EXISTS (SELECT 1 FROM public.user_blocks b
                WHERE (b.blocker_id = r.requester_id AND b.blocked_id = r.seller_id)
                   OR (b.blocker_id = r.seller_id AND b.blocked_id = r.requester_id));
