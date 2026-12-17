-- SHO-490 + SHO-494 (Shops deep audit 12-03, lane sho-07 12-16): restate shop_items_tell_followers.
-- SHO-490: the Shops-you-follow row promises "at most one notice per shop a day", but the 24-hour guard and the
--   collapse only looked at UNREAD notices, so a follower who opened each alert got a new row and a new push for every
--   item listed that day. Now any notice for the shop in the last 24 hours blocks a new insert and is rewritten instead.
-- SHO-494: 'New from ' || a 60-character shop name ran past the 40-character lock-screen title budget.
-- REPLAY-SAFE: CREATE OR REPLACE, REVOKE/GRANT.

CREATE OR REPLACE FUNCTION public.shop_items_tell_followers()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_shop public.shops%ROWTYPE;
  v_link text;
  v_shop_link text;
BEGIN
  IF NEW.status IS DISTINCT FROM 'live' OR NEW.followers_told_at IS NOT NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'live' THEN
    RETURN NEW;
  END IF;
  -- Stamped even when nobody is told (a test item, a paused shop): the first time live is the only time.
  NEW.followers_told_at := now();
  IF coalesce(NEW.is_seed, false) THEN
    RETURN NEW;
  END IF;
  BEGIN
    SELECT * INTO v_shop FROM public.shops s WHERE s.id = NEW.shop_id;
    IF NOT FOUND OR coalesce(v_shop.is_seed, false) OR coalesce(v_shop.paused, false) OR NOT coalesce(v_shop.offers_selling, true)
       OR NOT public.shop_state_ok(v_shop.id) OR public.is_test_subject(v_shop.owner_id) THEN
      RETURN NEW;
    END IF;
    -- CHANGED (SHO-149): the notice opens the new item (?item=<id> opens its sheet on the shop page). The
    -- 24-hour collapse still matches any notice of this shop, old (/shops/<id>) or new (/shops/<id>?item=...), and a
    -- collapsed "added new items" notice links to the shop itself.
    v_shop_link := '/shops/' || v_shop.id::text;
    v_link := v_shop_link || '?item=' || NEW.id::text;
    -- Collapse (SHO-490): ANY notice for this shop from the last 24 hours, read or not, becomes "added new items" and
    -- unread again. A rewrite is an UPDATE, so no new push: at most one notice (and one push) per shop a day.
    UPDATE public.notifications n
       SET message = v_shop.name || ' added new items.', read = false, link = v_shop_link
      FROM public.shop_follows f
     WHERE f.shop_id = v_shop.id
       AND n.user_id = f.user_id
       AND n.type = 'shops_following' AND (n.link = v_shop_link OR n.link LIKE v_shop_link || '?item=%')
       AND n.created_at > now() - interval '24 hours'
       AND f.user_id <> v_shop.owner_id
       AND NOT public.are_users_blocked(f.user_id, v_shop.owner_id)
       AND public.feature_enabled_for_user('shops', f.user_id);
    INSERT INTO public.notifications (user_id, title, message, type, link, actor_id)
    -- SHO-494: the title fits the 40-character lock-screen budget (F508); the message already names the shop.
    SELECT f.user_id,
           CASE WHEN char_length('New from ' || v_shop.name) <= 40 THEN 'New from ' || v_shop.name ELSE 'New from a shop you follow' END,
           v_shop.name || ' added ' || NEW.title || '.',
           'shops_following', v_link, v_shop.owner_id
      FROM public.shop_follows f
     WHERE f.shop_id = v_shop.id
       AND f.user_id <> v_shop.owner_id
       AND NOT public.are_users_blocked(f.user_id, v_shop.owner_id)
       AND public.feature_enabled_for_user('shops', f.user_id)
       AND NOT EXISTS (
         SELECT 1 FROM public.notifications n
          WHERE n.user_id = f.user_id AND n.type = 'shops_following' AND (n.link = v_shop_link OR n.link LIKE v_shop_link || '?item=%')
            AND n.created_at > now() - interval '24 hours');
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'shop_items_tell_followers: %', SQLERRM;
  END;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_items_tell_followers() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_items_tell_followers() TO service_role;
