-- Shops reports queue (Shops audit 12-03, lane ml-1216 sho-06):
--
--   SHO-470  shops_admin_reported decided is_seed from profiles.is_seed only, so a report on a shop whose owner is a
--            test account only through test_accounts (or a fixture email) reached the owner's Reports queue. It now
--            also uses is_test_subject, as shops_admin_pending_items and the paperwork queue do. Same for
--            shops_admin_reported_reviews (both review parties).
--   SHO-473  shops_admin_reported_reviews returns the shop the review is about (shop_id, shop_name), so the card says
--            "Review of <Shop>" and offers View Shop.
--   SHO-439/SHO-467  shops_admin_remove_review tells the reviewer their review was removed and the admin's reason
--            (the admin's dialog already requires one, DEC-575), as declutter_admin_remove_review does.
--
--   shops_admin_reported          VERBATIM from 20261203192627 plus is_test_subject (NEW below).
--   shops_admin_reported_reviews  VERBATIM from 20261112094500 plus is_test_subject and the shop (NEW below); a return
--                                 type change, so DROP + CREATE, same grants.
--   shops_admin_remove_review     VERBATIM from 20261112094500 plus the reviewer notice (NEW below).
--
-- Admin reads and one notice; no money, no gate. REPLAY-SAFETY: CREATE OR REPLACE / DROP IF EXISTS, grants restated.

CREATE OR REPLACE FUNCTION public.shops_admin_reported(p_ids uuid[])
 RETURNS TABLE(reported_id uuid, kind text, shop_id uuid, owner_id uuid, label text, status text, shop_hidden boolean,
               is_seed boolean, instagram_url text, facebook_url text, tiktok_url text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM public.require_feature('shops');
  IF NOT public.has_role((SELECT auth.uid()), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT s.id, 'shop'::text, s.id, s.owner_id, s.name,
           CASE WHEN s.hidden_at IS NOT NULL THEN 'hidden' WHEN s.paused THEN 'paused' ELSE 'open' END,
           s.hidden_at IS NOT NULL,
           (COALESCE(s.is_seed, false)
            OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = s.owner_id AND p.is_seed IS TRUE)
            -- NEW (SHO-470): test_accounts rows and fixture or reserved emails too.
            OR public.is_test_subject(s.owner_id)),
           s.instagram_url, s.facebook_url, s.tiktok_url
      FROM public.shops s
     WHERE s.id = ANY (COALESCE(p_ids, ARRAY[]::uuid[]))
    UNION ALL
    SELECT i.id, 'shop_item'::text, i.shop_id, i.owner_id, i.title, i.status,
           s.hidden_at IS NOT NULL,
           (COALESCE(i.is_seed, false) OR COALESCE(s.is_seed, false)
            OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = i.owner_id AND p.is_seed IS TRUE)
            -- NEW (SHO-470)
            OR public.is_test_subject(i.owner_id)),
           s.instagram_url, s.facebook_url, s.tiktok_url
      FROM public.shop_items i
      JOIN public.shops s ON s.id = i.shop_id
     WHERE i.id = ANY (COALESCE(p_ids, ARRAY[]::uuid[]))
    UNION ALL
    -- Q1947: a reported shop-chat message. owner_id is the person who wrote it (the queue's subject); label the shop's
    -- name; status which side wrote it ('buyer' or 'shop').
    SELECT m.id, 'shop_talk_message'::text, s.id, m.sender_id, s.name, m.sender_side,
           s.hidden_at IS NOT NULL,
           (COALESCE(s.is_seed, false)
            OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id IN (t.buyer_id, s.owner_id) AND p.is_seed IS TRUE)
            -- NEW (SHO-470): both chat parties.
            OR public.is_test_subject(t.buyer_id) OR public.is_test_subject(s.owner_id)),
           s.instagram_url, s.facebook_url, s.tiktok_url
      FROM public.shop_talk_messages m
      JOIN public.shop_talks t ON t.id = m.talk_id
      JOIN public.shops s ON s.id = t.shop_id
     WHERE m.id = ANY (COALESCE(p_ids, ARRAY[]::uuid[]))
     LIMIT 500;
END;
$function$;
REVOKE ALL ON FUNCTION public.shops_admin_reported(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_admin_reported(uuid[]) TO authenticated, service_role;

-- CHANGED (SHO-473): two new OUT columns (the shop the review is about), so it is dropped and created again.
DROP FUNCTION IF EXISTS public.shops_admin_reported_reviews(uuid[]);
CREATE FUNCTION public.shops_admin_reported_reviews(p_review_ids uuid[])
 RETURNS TABLE(review_id uuid, reviewer_id uuid, reviewee_id uuid, reviewer_side text, stars smallint, comment text,
               removed boolean, is_seed boolean, shop_id uuid, shop_name text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF NOT public.has_role((SELECT auth.uid()), 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
    SELECT r.id, r.reviewer_id, r.reviewee_id, r.reviewer_side, r.stars, r.comment, r.removed_at IS NOT NULL,
           (COALESCE(r.is_seed, false) OR COALESCE(o.is_seed, false)
            OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id IN (r.reviewer_id, r.reviewee_id) AND p.is_seed IS TRUE)
            -- NEW (SHO-470): the same test check as the paperwork and held-item cards.
            OR public.is_test_subject(r.reviewer_id) OR public.is_test_subject(r.reviewee_id)),
           -- NEW (SHO-473): which shop, so the card can say it and link to the shop.
           r.shop_id, sh.name
      FROM public.shop_reviews r
      LEFT JOIN public.shop_orders o ON o.id = r.order_id
      LEFT JOIN public.shops sh ON sh.id = r.shop_id
     WHERE r.id = ANY (COALESCE(p_review_ids, ARRAY[]::uuid[]))
     LIMIT 500;
END;
$function$;
REVOKE ALL ON FUNCTION public.shops_admin_reported_reviews(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_admin_reported_reviews(uuid[]) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.shops_admin_remove_review(p_review_id uuid, p_note text, p_report_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_note text := btrim(COALESCE(p_note, ''));
  r public.shop_reviews%ROWTYPE;
BEGIN
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin'::public.app_role) THEN
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  IF char_length(v_note) > 500 THEN
    RAISE EXCEPTION 'review_note_too_long' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO r FROM public.shop_reviews WHERE id = p_review_id FOR UPDATE;
  IF NOT FOUND OR r.removed_at IS NOT NULL THEN
    RAISE EXCEPTION 'review_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF r.reviewer_id = v_uid OR r.reviewee_id = v_uid THEN
    RAISE EXCEPTION 'own_review' USING ERRCODE = '42501';
  END IF;
  IF p_report_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.reports rp
        WHERE rp.id = p_report_id AND rp.reported_type = 'shop_review' AND rp.reported_id = p_review_id) THEN
    RAISE EXCEPTION 'report_not_for_review' USING ERRCODE = '22023';
  END IF;
  UPDATE public.shop_reviews SET removed_at = now() WHERE id = p_review_id;
  IF p_report_id IS NOT NULL THEN
    UPDATE public.reports SET status = 'resolved' WHERE id = p_report_id;
  END IF;
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'shop_review_removed', 'shop_review', p_review_id::text,
          jsonb_build_object('note', NULLIF(v_note, ''), 'report_id', p_report_id, 'order_id', r.order_id,
                             'stars', r.stars, 'comment', r.comment));
  -- NEW (SHO-439/SHO-467): the reviewer is told their review was removed and why, as Declutter does (DEC-575). A test
  -- review tells nobody. A buyer's review names the shop; a shop's review of its buyer opens the shop's dashboard.
  IF r.reviewer_id IS NOT NULL AND NOT COALESCE(r.is_seed, false) THEN
    PERFORM public.declutter_notify(r.reviewer_id, 'info', 'Your review was removed',
      CASE WHEN r.reviewer_side = 'buyer'
        THEN format('Louisiana Helpr removed your review of "%s".',
                    COALESCE((SELECT sh.name FROM public.shops sh WHERE sh.id = r.shop_id), 'a shop'))
        ELSE 'Louisiana Helpr removed your review of a buyer.' END
        || CASE WHEN v_note <> '' THEN ' Why: ' || v_note ELSE '' END,
      CASE WHEN r.reviewer_side = 'buyer' THEN '/shops/orders' ELSE '/shops/dashboard' END);
  END IF;
  RETURN 'removed';
END;
$function$;
REVOKE ALL ON FUNCTION public.shops_admin_remove_review(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_admin_remove_review(uuid, text, uuid) TO authenticated, service_role;
