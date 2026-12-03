-- DEC-043 (Declutter deep audit 12-03, item page): a saver's "Price dropped" notice and email quoted the bare item
-- price ('"Lamp" dropped to $23.'), while the item they open shows buyers ONE price, fee included ($24.85; owner
-- 11-27 "One price, fee included", src/components/declutter/BuyerPrice.tsx). Every watcher is a buyer (the seller is
-- never told about their own item), so the notice now names the buyer's figure.
--
-- declutter_buyer_price_text(price): the one-item, free-pickup checkout total as exact dollars and cents ("$24.85",
-- "$28.00"), the same figure and format as BuyerPrice.tsx oneItemTotalDollars. The fee is NOT restated: it is the
-- server's own rule, declutter_buyer_fee_cents (20261015023613, what declutter_start_checkout freezes). Internal
-- (service_role only): read by the SECURITY DEFINER trigger below.
--
-- declutter_price_drop_alert: restated verbatim from 20261028171944 except the one message line. The "now free"
-- notice, the rate limits, the seed rule, the block check and the per-watcher error isolation are unchanged.
--
-- Display only: no amount charged changes. Proof: src/test/pglite/declutterPriceDropBuyerPrice.pglite.mjs (parity
-- with buyNowTotalCents from 1c to $2,000, the notice text, 3x replay, planted defect RED).
-- REPLAY-SAFE: CREATE OR REPLACE only; REVOKE/GRANT repeat.

CREATE OR REPLACE FUNCTION public.declutter_buyer_price_text(p_price_cents integer)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT CASE WHEN p_price_cents IS NULL THEN NULL
              ELSE '$' || to_char((p_price_cents + public.declutter_buyer_fee_cents(p_price_cents)) / 100.0, 'FM999999990.00') END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_buyer_price_text(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_buyer_price_text(integer) TO service_role;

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
  v_message := CASE WHEN v_free THEN format('"%s" is now free.', NEW.title)
                    ELSE format('"%s" dropped to %s.', NEW.title, public.declutter_buyer_price_text(NEW.current_price_cents)) END;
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
       -- At most 5 price notices per watcher a day, across items.
       AND (SELECT count(*) FROM public.declutter_price_alerts a
             WHERE a.user_id = wl.user_id AND a.sent_at > now() - interval '1 day') < 5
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
