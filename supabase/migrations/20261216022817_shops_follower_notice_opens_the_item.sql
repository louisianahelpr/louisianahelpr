-- Shops deep audit 12-03, SHO-149 (Medium/Low lane ml-sho-04): the follower notice opens the new item.
--
-- shop_items_tell_followers (20261112070000, its only definition) linked "New from <shop>" to /shops/<shop id>, and the
-- follower had to hunt for the item. It now links to /shops/<shop id>?item=<item id>; the shop page (member and
-- shared link) opens that item's sheet. The 24-hour collapse into "<shop> added new items." keeps working across old
-- and new links and points the collapsed notice at the shop. Nothing else changes; the trigger is unchanged.
-- Restated verbatim with only those lines changed. Replay-safe: CREATE OR REPLACE, same signature, grants restated.
-- PGlite proof: src/test/pglite/shopsFollowerNoticeOpensItem.pglite.mjs.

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
    -- Collapse: an unread notice for this shop from the last 24 hours becomes "added new items".
    UPDATE public.notifications n
       SET message = v_shop.name || ' added new items.', read = false, link = v_shop_link
      FROM public.shop_follows f
     WHERE f.shop_id = v_shop.id
       AND n.user_id = f.user_id
       AND n.type = 'shops_following' AND (n.link = v_shop_link OR n.link LIKE v_shop_link || '?item=%') AND NOT n.read
       AND n.created_at > now() - interval '24 hours'
       AND f.user_id <> v_shop.owner_id
       AND NOT public.are_users_blocked(f.user_id, v_shop.owner_id)
       AND public.feature_enabled_for_user('shops', f.user_id);
    INSERT INTO public.notifications (user_id, title, message, type, link, actor_id)
    SELECT f.user_id, left('New from ' || v_shop.name, 200), v_shop.name || ' added ' || NEW.title || '.',
           'shops_following', v_link, v_shop.owner_id
      FROM public.shop_follows f
     WHERE f.shop_id = v_shop.id
       AND f.user_id <> v_shop.owner_id
       AND NOT public.are_users_blocked(f.user_id, v_shop.owner_id)
       AND public.feature_enabled_for_user('shops', f.user_id)
       AND NOT EXISTS (
         SELECT 1 FROM public.notifications n
          WHERE n.user_id = f.user_id AND n.type = 'shops_following' AND (n.link = v_shop_link OR n.link LIKE v_shop_link || '?item=%') AND NOT n.read
            AND n.created_at > now() - interval '24 hours');
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'shop_items_tell_followers: %', SQLERRM;
  END;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_items_tell_followers() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_items_tell_followers() TO service_role;
