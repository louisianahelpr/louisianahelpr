-- Q5-32: DEC-407 (a watcher's "Now free" alert says how to get the item and is never swallowed by the 5-a-day cap)
-- and DEC-397 (free asks reopen on back-up without the identity_check gate, and only while the pickup can still happen).
-- The price-drop alert restates 20261203181503; the reopen function restates 20261211210100 (DEC-398 swap_id count fix kept). Triggers are unchanged.

-- DEC-407
CREATE OR REPLACE FUNCTION public.declutter_price_drop_alert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  w record;
  v_free boolean := NEW.current_price_cents = 0;
  v_title text;
  v_message text;
  v_link text := '/declutter/item/' || NEW.id::text;
  v_notified uuid;
BEGIN
  -- A seller out of Declutter keeps 'live' rows hidden (seller_hidden): their watchers cannot open them (review #3).
  IF NEW.status <> 'live' OR NEW.seller_hidden OR NEW.current_price_cents >= OLD.current_price_cents THEN
    RETURN NEW;
  END IF;
  v_title := CASE WHEN v_free THEN 'Now free' ELSE 'Price dropped' END;
  v_message := CASE WHEN v_free THEN format('"%s" is now free. Open it to ask for it: pick a pickup time, and the giver picks who gets it.', NEW.title)
                    -- CHANGED 20261203181503 (FTU-1760): the price the watcher would pay, as the item card shows it
                    -- (item + buyer fee). The alert ledger below keeps the item price.
                    ELSE format('"%s" dropped to %s.', NEW.title,
                                public.declutter_price_text(NEW.current_price_cents + public.declutter_buyer_fee_cents(NEW.current_price_cents))) END;
  FOR w IN
    SELECT wl.user_id
      FROM public.declutter_watchlist wl
      LEFT JOIN public.profiles wp ON wp.user_id = wl.user_id
     WHERE wl.item_id = NEW.id
       AND wl.user_id IS DISTINCT FROM NEW.seller_id
       -- Q137: a seed (test) listing never alerts a real watcher.
       AND (NOT NEW.is_seed OR COALESCE(wp.is_seed, false))
       AND NOT public.are_users_blocked(wl.user_id, NEW.seller_id)
       -- One per item per watcher every 3 days ("now free" always goes: it is the last drop).
       AND (v_free OR NOT EXISTS (SELECT 1 FROM public.declutter_price_alerts a
                                   WHERE a.item_id = NEW.id AND a.user_id = wl.user_id AND a.sent_at > now() - interval '3 days'))
       -- At most 5 price notices per watcher a day, across items. "Now free" is exempt: it is the last drop (DEC-407).
       AND (v_free OR (SELECT count(*) FROM public.declutter_price_alerts a
                        WHERE a.user_id = wl.user_id AND a.sent_at > now() - interval '1 day') < 5)
  LOOP
    BEGIN
      v_notified := NULL;
      INSERT INTO public.notifications (user_id, type, title, message, link)
      VALUES (w.user_id, 'declutter_price_drops', v_title, v_message, v_link)
      RETURNING id INTO v_notified;
      -- The seed boundary trigger can suppress the bell: then nothing was told, nothing is counted, no email (review #4).
      IF v_notified IS NOT NULL THEN
        INSERT INTO public.declutter_price_alerts (item_id, user_id, price_cents) VALUES (NEW.id, w.user_id, NEW.current_price_cents);
        -- The email in its own block: a failed email never takes the bell and the ledger with it (review #1).
        BEGIN
          IF to_regnamespace('net') IS NOT NULL THEN
            PERFORM net.http_post(
              url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'supabase_url' LIMIT 1) || '/functions/v1/send-notification-email',
              headers := jsonb_build_object(
                'Content-Type', 'application/json',
                'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'service_role_key' LIMIT 1)),
              body := jsonb_build_object('user_id', w.user_id, 'title', v_title, 'message', v_message, 'type', 'declutter_price_drops', 'link', v_link));
          END IF;
        EXCEPTION WHEN OTHERS THEN
          RAISE WARNING 'declutter_price_drop_alert: item % watcher % email not queued: %', NEW.id, w.user_id, SQLERRM;
          PERFORM public.log_cron_defect('declutter_price_drop_alert', NEW.id::text, SQLERRM,
            jsonb_build_object('watcher', w.user_id, 'step', 'email'));
        END;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      -- A price change never fails because a watcher could not be told; the defect is logged where ops sees it (review #2).
      RAISE WARNING 'declutter_price_drop_alert: item % watcher % not told: %', NEW.id, w.user_id, SQLERRM;
      PERFORM public.log_cron_defect('declutter_price_drop_alert', NEW.id::text, SQLERRM,
        jsonb_build_object('watcher', w.user_id, 'step', 'notice'));
    END;
  END LOOP;
  RETURN NEW;
END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_price_drop_alert() FROM PUBLIC, anon, authenticated;

-- DEC-397
CREATE OR REPLACE FUNCTION public.declutter_free_asks_reopen_on_back_up()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  r record;
  v_reopened integer := 0;
  v_limit integer := (public.declutter_free_rules() ->> 'max_open_claims')::integer;
BEGIN
  FOR r IN
    SELECT q.id, q.requester_id
      FROM public.declutter_free_requests q
     WHERE q.item_id = NEW.id AND q.status = 'not_picked'
       -- DEC-397: an ask whose pickup time has (nearly) passed would be closed by the sweep within minutes.
       AND (q.pickup_at IS NULL OR q.pickup_at > now() + interval '30 minutes')
       AND NOT public.declutter_member_out(q.requester_id)
       AND NOT EXISTS (SELECT 1 FROM public.user_blocks b
                        WHERE (b.blocker_id = NEW.seller_id AND b.blocked_id = q.requester_id)
                           OR (b.blocker_id = q.requester_id AND b.blocked_id = NEW.seller_id))
       AND NOT EXISTS (SELECT 1 FROM public.declutter_free_pauses p
                        WHERE p.user_id = q.requester_id AND p.free_blocked_until > now())
       AND NOT EXISTS (SELECT 1 FROM public.declutter_free_requests o
                        WHERE o.item_id = NEW.id AND o.requester_id = q.requester_id AND o.status = 'open')
     ORDER BY q.created_at
  LOOP
    -- The same 3 the ask itself counts.
    IF (SELECT count(*) FROM public.declutter_free_requests o WHERE o.requester_id = r.requester_id AND o.status = 'open')
       + (SELECT count(*) FROM public.declutter_cart_items c
           WHERE c.buyer_id = r.requester_id AND c.price_cents = 0 AND c.swap_id IS NULL AND c.status = 'in_cart' AND c.checkout_by > now())
       + (SELECT count(*) FROM public.declutter_cart_items c JOIN public.declutter_orders o ON o.id = c.order_id
           WHERE c.buyer_id = r.requester_id AND c.status = 'paid' AND c.swap_id IS NULL AND o.status = 'paid' AND o.paid_with = 'free') >= v_limit THEN
      CONTINUE;
    END IF;
    UPDATE public.declutter_free_requests SET status = 'open', closed_at = NULL WHERE id = r.id;
    v_reopened := v_reopened + 1;
    PERFORM public.declutter_notify(r.requester_id, 'declutter_offers', 'Free item is open again',
      format('"%s" is free again and your ask still stands. The giver can pick you now.', NEW.title),
      '/declutter/item/' || NEW.id::text, NEW.seller_id);
  END LOOP;
  IF v_reopened > 0 THEN
    PERFORM public.declutter_notify(NEW.seller_id, 'declutter_offers', 'Pick someone else',
      format('Others still want "%s". Open it to pick someone else.', NEW.title),
      '/declutter/item/' || NEW.id::text || '#free-requests');
  END IF;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_free_asks_reopen_on_back_up() FROM PUBLIC, anon, authenticated;
