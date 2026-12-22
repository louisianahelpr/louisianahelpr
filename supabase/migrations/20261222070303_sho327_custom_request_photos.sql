-- SHO-327: a buyer adds up to 3 photos of what they want to a custom request; only that buyer and the shop's owner
-- can see them.
--
-- The files sit in a PRIVATE bucket with no storage policy: no member token reads, lists or writes it. The
-- shop-request-photos edge function hands out one signed upload link per slot (shops_custom_request_photo_slot picks
-- the path), checks the file's own bytes, and signs short view links for the paths shop_custom_request_photo_paths
-- allows. Files go when the buyer's account goes (<uid>/shop-requests/ in purgeBuckets.ts) and 90 days after the
-- request closes (shop_request_photos_due, read by the declutter-photo-purge cron).

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('shop-request-photos', 'shop-request-photos', false, 15 * 1024 * 1024, ARRAY['image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO UPDATE
  SET public = false, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

-- checked_at is set only after the edge function read the file's bytes; a row without it is never shown to anyone.
CREATE TABLE IF NOT EXISTS public.shop_custom_request_photos (
  path text PRIMARY KEY,
  request_id uuid NOT NULL REFERENCES public.shop_custom_requests(id) ON DELETE CASCADE,
  checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS shop_custom_request_photos_request_idx ON public.shop_custom_request_photos (request_id, created_at);
ALTER TABLE public.shop_custom_request_photos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.shop_custom_request_photos FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.shop_custom_request_photos TO service_role;

-- Every member table carries the same write gate.
DO $do$
BEGIN
  IF to_regprocedure('public.attach_unconfirmed_email_gate()') IS NOT NULL THEN
    PERFORM public.attach_unconfirmed_email_gate();
  END IF;
END
$do$;

-- When a request ended: an accepted one ends when its order closes, so the shop keeps the photos while it works.
CREATE OR REPLACE FUNCTION public.shop_custom_request_ended_at(p_request_id uuid)
RETURNS timestamptz
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT CASE WHEN r.status = 'accepted' AND r.order_id IS NOT NULL
              THEN (SELECT o.closed_at FROM public.shop_orders o WHERE o.id = r.order_id)
              WHEN r.status IN ('requested', 'quoted') THEN NULL
              ELSE COALESCE(r.closed_at, r.updated_at) END
    FROM public.shop_custom_requests r
   WHERE r.id = p_request_id;
$fn$;
REVOKE ALL ON FUNCTION public.shop_custom_request_ended_at(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_custom_request_ended_at(uuid) TO service_role;

-- The buyer asks for one upload slot. The server picks the path; the request must be theirs and still unanswered.
CREATE OR REPLACE FUNCTION public.shops_custom_request_photo_slot(p_request_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_status text;
  v_path text;
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501',
      HINT = 'This account is suspended or banned. See /account-banned for details.';
  END IF;
  -- The row lock makes two uploads at once count each other.
  SELECT r.status INTO v_status
    FROM public.shop_custom_requests r
   WHERE r.id = p_request_id AND r.buyer_id = v_uid
     FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'request_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_status <> 'requested' THEN
    RAISE EXCEPTION 'request_closed' USING ERRCODE = '55000', HINT = 'Photos can only be added before the shop answers.';
  END IF;
  -- An upload that never finished gives its slot back after an hour.
  DELETE FROM public.shop_custom_request_photos p
   WHERE p.request_id = p_request_id AND p.checked_at IS NULL AND p.created_at < now() - interval '1 hour';
  IF (SELECT count(*) FROM public.shop_custom_request_photos p WHERE p.request_id = p_request_id) >= 3 THEN
    RAISE EXCEPTION 'too_many_photos' USING ERRCODE = '54000', HINT = 'A request takes up to 3 photos.';
  END IF;
  v_path := v_uid::text || '/shop-requests/' || p_request_id::text || '/' || gen_random_uuid()::text;
  INSERT INTO public.shop_custom_request_photos (path, request_id) VALUES (v_path, p_request_id);
  RETURN v_path;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_custom_request_photo_slot(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_custom_request_photo_slot(uuid) TO authenticated, service_role;

-- The one answer to "whose photos are these": the request's buyer and the shop's owner, never across a block, checked
-- photos only, until 90 days after the request ended.
CREATE OR REPLACE FUNCTION public.shop_custom_request_photo_paths(p_user uuid, p_request_ids uuid[])
RETURNS TABLE (request_id uuid, path text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT p.request_id, p.path
    FROM public.shop_custom_request_photos p
    JOIN public.shop_custom_requests r ON r.id = p.request_id
    JOIN public.shops s ON s.id = r.shop_id
   WHERE p_user IS NOT NULL
     AND p.request_id = ANY (p_request_ids)
     AND p.checked_at IS NOT NULL
     AND (r.buyer_id = p_user OR s.owner_id = p_user)
     AND NOT public.are_users_blocked(r.buyer_id, s.owner_id)
     AND COALESCE(public.shop_custom_request_ended_at(r.id), now()) > now() - interval '90 days'
   ORDER BY p.request_id, p.created_at, p.path;
$fn$;
REVOKE ALL ON FUNCTION public.shop_custom_request_photo_paths(uuid, uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_custom_request_photo_paths(uuid, uuid[]) TO service_role;

-- Files to remove: the request ended 90 days ago, or no row names the file and it is a day old (an upload still
-- running is never listed). p_paths re-asks for a batch right before it is removed.
CREATE OR REPLACE FUNCTION public.shop_request_photos_due(p_limit integer DEFAULT 200, p_paths text[] DEFAULT NULL)
RETURNS TABLE (storage_path text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT o.name
    FROM storage.objects o
    LEFT JOIN public.shop_custom_request_photos p ON p.path = o.name
   WHERE o.bucket_id = 'shop-request-photos'
     AND (p_paths IS NULL OR o.name = ANY (p_paths))
     AND CASE WHEN p.path IS NULL OR p.checked_at IS NULL THEN o.created_at <= now() - interval '1 day'
              ELSE public.shop_custom_request_ended_at(p.request_id) <= now() - interval '90 days' END
   ORDER BY o.created_at, o.name
   LIMIT LEAST(GREATEST(COALESCE(p_limit, 200), 1), 1000);
$fn$;
REVOKE ALL ON FUNCTION public.shop_request_photos_due(integer, text[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_request_photos_due(integer, text[]) TO service_role;

-- shops_my_custom_requests from its newest body (20261221212003), plus photo_count.
CREATE OR REPLACE FUNCTION public.shops_my_custom_requests()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(x.j ORDER BY x.created_at DESC)
      FROM (
        SELECT r.created_at, jsonb_build_object(
                 'id', r.id, 'shop_id', r.shop_id, 'shop_name', s.name,
                 'role', CASE WHEN r.buyer_id = v_uid THEN 'buyer' ELSE 'shop' END,
                 'description', r.description, 'wanted_date', r.wanted_date, 'payment_plan', r.payment_plan,
                 -- A quote past its 7 days reads as expired here; shop_custom_request_sweep stores it and tells the buyer.
                 'status', CASE WHEN r.status = 'quoted' AND r.expires_at <= now() THEN 'expired' ELSE r.status END,
                 'quote_cents', r.quote_cents, 'quote_note', r.quote_note, 'ready_from', r.ready_from,
                 'quoted_at', r.quoted_at, 'expires_at', r.expires_at, 'created_at', r.created_at,
                 -- CHANGED (SHO-036 review): 'shop_closed' when the shop's close withdrew it.
                 'closed_reason', r.closed_reason,
                 -- SHO-343: the priced kind, so the order form says "Pickup only" for goods and not a service.
                 'subtype', r.subtype,
                 'kind', (SELECT st.kind FROM public.shop_item_subtypes st WHERE st.slug = r.subtype),
                 -- SHO-328, SHO-350 (20261221210901): where the work is done, and when a price came back.
                 'at_buyer', r.at_buyer, 'reopened_at', r.reopened_at,
                 -- NEW (SHO-334): the buyer's first name, for the shop's side only, under the shop chat's rule
                 -- (shops_talk_view: none across a block or a ban, declutter_names_hidden) and none for a deleted buyer.
                 'buyer_first_name', CASE WHEN r.buyer_id = v_uid OR public.declutter_names_hidden(s.owner_id, r.buyer_id) THEN NULL
                                          ELSE NULLIF(split_part((SELECT public.member_display_name(p.full_name, NULL) FROM public.profiles p
                                                                    WHERE p.user_id = r.buyer_id AND p.anonymized_at IS NULL), ' ', 1), '') END,
                 -- NEW (SHO-350): true when an order of this price closed without a charge and the price is good again.
                 'reopened', r.reopened_at IS NOT NULL AND r.status = 'quoted' AND r.expires_at > now(),
                 -- NEW (SHO-327): how many photos came with it; the shop-request-photos edge function signs their links.
                 'photo_count', (SELECT count(*) FROM public.shop_custom_request_photo_paths(v_uid, ARRAY[r.id]))) AS j
          FROM public.shop_custom_requests r
          JOIN public.shops s ON s.id = r.shop_id
         WHERE (r.buyer_id = v_uid OR s.owner_id = v_uid)
           AND NOT public.are_users_blocked(r.buyer_id, s.owner_id)
         ORDER BY r.created_at DESC
         LIMIT 100) x), '[]'::jsonb);
END;
$function$;
REVOKE ALL ON FUNCTION public.shops_my_custom_requests() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_my_custom_requests() TO authenticated, service_role;
