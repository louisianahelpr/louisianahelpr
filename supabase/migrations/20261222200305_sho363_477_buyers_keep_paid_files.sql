-- SHO-363 + SHO-477 (owner 2026-12-22: "Buyers keep files they paid for even if the shop closes").
-- A download order read the item's files as they were at the moment of the download: a shop that swapped a file,
-- removed one, or deleted its account took it from buyers who had already paid. Now the checked files are written
-- down on the order when the money is captured, and those are what the buyer downloads, for good.
-- The bytes stay in Storage while a paid order still names them; when none does, a daily sweep takes them.

CREATE TABLE IF NOT EXISTS public.shop_order_digital_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.shop_orders(id) ON DELETE CASCADE,
  -- The shop_item_files id at the time of sale. No foreign key on purpose: that row may be removed later.
  file_id uuid NOT NULL,
  storage_path text NOT NULL,
  file_name text NOT NULL,
  ext text NOT NULL,
  byte_size bigint NOT NULL,
  position smallint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, file_id)
);
CREATE INDEX IF NOT EXISTS shop_order_digital_files_path_idx ON public.shop_order_digital_files (storage_path);
CREATE INDEX IF NOT EXISTS shop_order_digital_files_file_idx ON public.shop_order_digital_files (file_id);
ALTER TABLE public.shop_order_digital_files ENABLE ROW LEVEL SECURITY;
DO $gate$
BEGIN
  IF to_regprocedure('public.attach_unconfirmed_email_gate()') IS NOT NULL THEN
    PERFORM public.attach_unconfirmed_email_gate();
  END IF;
END $gate$;
-- No client reads or writes it: shops_my_digital_files and shop_digital_download_path answer for it.
REVOKE ALL ON TABLE public.shop_order_digital_files FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.shop_order_digital_files TO service_role;

CREATE OR REPLACE FUNCTION public.shop_order_keep_digital_files()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  IF NEW.is_digital AND NEW.captured_at IS NOT NULL
     AND (TG_OP = 'INSERT' OR OLD.captured_at IS NULL) THEN
    INSERT INTO public.shop_order_digital_files (order_id, file_id, storage_path, file_name, ext, byte_size, position)
    SELECT NEW.id, f.id, f.storage_path, f.file_name, f.ext, f.byte_size, f.position
      FROM public.shop_item_files f
     WHERE f.checked_at IS NOT NULL
       AND f.item_id IN (SELECT l.item_id FROM public.shop_order_lines l
                          WHERE l.order_id = NEW.id AND l.kind = 'digital')
       -- shop_digital_file_remove holds the row FOR UPDATE: a removal in flight finishes first, one after it sees the sale.
       FOR SHARE OF f
    ON CONFLICT (order_id, file_id) DO NOTHING;
  END IF;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_order_keep_digital_files() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS shop_order_keep_digital_files ON public.shop_orders;
CREATE TRIGGER shop_order_keep_digital_files
  AFTER INSERT OR UPDATE OF captured_at ON public.shop_orders
  FOR EACH ROW EXECUTE FUNCTION public.shop_order_keep_digital_files();

-- Orders paid before today keep the files their item has now (only orders with nothing written down yet).
INSERT INTO public.shop_order_digital_files (order_id, file_id, storage_path, file_name, ext, byte_size, position)
SELECT DISTINCT o.id, f.id, f.storage_path, f.file_name, f.ext, f.byte_size, f.position
  FROM public.shop_orders o
  JOIN public.shop_order_lines l ON l.order_id = o.id AND l.kind = 'digital'
  JOIN public.shop_item_files f ON f.item_id = l.item_id AND f.checked_at IS NOT NULL
 WHERE o.is_digital AND o.captured_at IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM public.shop_order_digital_files d WHERE d.order_id = o.id)
ON CONFLICT (order_id, file_id) DO NOTHING;

-- Is this stored file still owed to a buyer who paid for it? A refund or a deleted buyer ends it. A chargeback stops the
-- download but can still be won, so its file is kept for 180 days before it counts as nobody's.
CREATE OR REPLACE FUNCTION public.shop_digital_path_sold(p_path text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT EXISTS (
    SELECT 1
      FROM public.shop_order_digital_files d
      JOIN public.shop_orders o ON o.id = d.order_id
     WHERE d.storage_path = p_path
       AND o.captured_at IS NOT NULL
       AND o.buyer_id IS NOT NULL
       AND o.status IN ('accepted', 'handed_over')
       AND (o.digital_access_revoked_at IS NULL OR o.digital_access_revoked_at > now() - interval '180 days')
       AND NOT EXISTS (SELECT 1 FROM public.shop_hand_refunds hr WHERE hr.order_id = o.id AND hr.failed_at IS NULL));
$fn$;
REVOKE ALL ON FUNCTION public.shop_digital_path_sold(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_digital_path_sold(text) TO service_role;

-- Account deletion (accountPurge.ts) erases a seller's whole shop-digital folder except these.
CREATE OR REPLACE FUNCTION public.shop_digital_sold_paths(p_owner uuid)
RETURNS text[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT COALESCE(array_agg(DISTINCT d.storage_path), ARRAY[]::text[])
    FROM public.shop_order_digital_files d
   WHERE split_part(d.storage_path, '/', 1) = p_owner::text
     AND public.shop_digital_path_sold(d.storage_path);
$fn$;
REVOKE ALL ON FUNCTION public.shop_digital_sold_paths(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_digital_sold_paths(uuid) TO service_role;

-- Stored downloads nobody can reach any more: no listing has the file and no paid order names it. A day old at least,
-- so an upload in progress is never taken. listing-photo-purge deletes them through the Storage API each day.
CREATE OR REPLACE FUNCTION public.shop_digital_orphans(p_limit integer DEFAULT 200)
RETURNS TABLE (storage_path text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT s.name
    FROM storage.objects s
   WHERE s.bucket_id = 'shop-digital'
     AND s.created_at < now() - interval '1 day'
     AND NOT EXISTS (SELECT 1 FROM public.shop_item_files f WHERE f.storage_path = s.name)
     AND NOT public.shop_digital_path_sold(s.name)
   ORDER BY s.created_at
   LIMIT LEAST(GREATEST(COALESCE(p_limit, 200), 1), 1000);
$fn$;
REVOKE ALL ON FUNCTION public.shop_digital_orphans(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_digital_orphans(integer) TO service_role;

-- Restated from 20261108182917. NEW: NULL (nothing for shop-digital to delete) when a buyer still has the file.
CREATE OR REPLACE FUNCTION public.shop_digital_file_remove(p_file_id uuid, p_owner uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  f public.shop_item_files%ROWTYPE;
  v_status text;
BEGIN
  SELECT * INTO f FROM public.shop_item_files WHERE id = p_file_id AND owner_id = p_owner FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'file_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT status INTO v_status FROM public.shop_items WHERE id = f.item_id FOR UPDATE;
  IF f.checked_at IS NOT NULL AND v_status <> 'draft'
     AND (SELECT count(*) FROM public.shop_item_files x WHERE x.item_id = f.item_id AND x.checked_at IS NOT NULL) <= 1 THEN
    RAISE EXCEPTION 'last_file' USING ERRCODE = '22023', HINT = 'Add the new file first, then remove this one.';
  END IF;
  DELETE FROM public.shop_item_files WHERE id = f.id;
  IF public.shop_digital_path_sold(f.storage_path) THEN
    RETURN NULL;
  END IF;
  RETURN f.storage_path;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_digital_file_remove(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_digital_file_remove(uuid, uuid) TO service_role;

-- Restated from 20261208005306. NEW: a buyer is answered from what their order kept, not from the listing.
CREATE OR REPLACE FUNCTION public.shop_digital_download_path(p_file_id uuid, p_user uuid)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  f public.shop_item_files;
  d public.shop_order_digital_files;
BEGIN
  IF p_file_id IS NULL OR p_user IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT * INTO d FROM public.shop_order_digital_files x
   WHERE x.file_id = p_file_id AND public.shop_digital_access_ok(x.order_id, p_user)
   ORDER BY x.created_at LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('storage_path', d.storage_path, 'file_name', d.file_name);
  END IF;
  SELECT * INTO f FROM public.shop_item_files x WHERE x.id = p_file_id AND x.checked_at IS NOT NULL;
  IF f.id IS NOT NULL AND f.owner_id = p_user THEN
    RETURN jsonb_build_object('storage_path', f.storage_path, 'file_name', f.file_name);
  END IF;
  -- SHO-372: an admin, logged. A sold file the shop has since removed opens too, so a report can still be checked.
  IF public.has_role(p_user, 'admin') THEN
    IF f.id IS NULL THEN
      SELECT * INTO d FROM public.shop_order_digital_files x
       WHERE x.file_id = p_file_id AND public.shop_digital_path_sold(x.storage_path) ORDER BY x.created_at LIMIT 1;
      IF NOT FOUND THEN
        RETURN NULL;
      END IF;
    END IF;
    INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
    VALUES (p_user, 'shop_digital_file_opened', 'shop_item_file', p_file_id::text,
            jsonb_build_object('item_id', f.item_id, 'order_id', d.order_id, 'file_name', COALESCE(f.file_name, d.file_name)));
    RETURN jsonb_build_object('storage_path', COALESCE(f.storage_path, d.storage_path), 'file_name', COALESCE(f.file_name, d.file_name));
  END IF;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_digital_download_path(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_digital_download_path(uuid, uuid) TO service_role;

-- Restated from 20261108185110. NEW: the files the order kept.
CREATE OR REPLACE FUNCTION public.shops_my_digital_files(p_order_id uuid)
RETURNS TABLE (file_id uuid, file_name text, ext text, byte_size bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT d.file_id, d.file_name, d.ext, d.byte_size
    FROM public.shop_order_digital_files d
   WHERE d.order_id = p_order_id
     AND public.shop_digital_access_ok(p_order_id, (SELECT auth.uid()))
   ORDER BY d.position;
$fn$;
REVOKE ALL ON FUNCTION public.shops_my_digital_files(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_my_digital_files(uuid) TO authenticated, service_role;
