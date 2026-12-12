-- DEC-534 (Declutter deep audit 12-03, fix queue Q4-49): a haul-away job and an "Add a Helpr" setup job never said, in
-- Jobs, which Declutter listings or order they came from. Nothing in the app could read the link: declutter_haul_aways
-- and declutter_order_jobs have no client grant (service_role only, 20261017070827 and 20261017073146).
--
-- declutter_job_origin(p_job_id) answers, to the job's poster and its hired Helpr ONLY, one of:
--   {"kind":"haul_away","order_id":null,"items":[{"id","title"}...]}  the listings the job hauls away
--   {"kind":"setup","order_id":<id or null>,"items":[{"id","title"}...]}  the Declutter purchase the job sets up
-- and NULL for anyone else, for a job with no Declutter link, or for a NULL argument.
--   - order_id is given only to the order's buyer (the poster of a setup job); the Helpr gets the titles, never the
--     buyer's order id.
--   - item ids are given only to the job's poster (the seller of a haul-away, the buyer of a setup); the Helpr gets
--     titles only.
-- Sell it for me already links back from its own card (CompletedStep "Your listings"), so it is not repeated here.
--
-- SECURITY DEFINER because the two link tables are service_role only; STABLE; search_path pinned. Reads only objects
-- that exist before this timestamp (jobs, declutter_items, declutter_haul_aways, declutter_order_jobs,
-- declutter_orders, declutter_cart_items). New function: CREATE OR REPLACE, grants restated, replay-safe.

CREATE OR REPLACE FUNCTION public.declutter_job_origin(p_job_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_poster uuid;
  v_helper uuid;
  v_is_poster boolean;
  v_order uuid;
  v_buyer uuid;
  v_items jsonb;
BEGIN
  IF p_job_id IS NULL THEN
    RETURN NULL;
  END IF;

  -- A caller with no uid matches no job, so it gets NULL below (an ownerless job's NULL poster must never equal a NULL uid).
  SELECT j.customer_id, j.helper_id INTO v_poster, v_helper
    FROM public.jobs j WHERE j.id = p_job_id AND v_uid IS NOT NULL;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  v_is_poster := v_poster IS NOT DISTINCT FROM v_uid;
  IF NOT v_is_poster AND v_helper IS DISTINCT FROM v_uid THEN
    RETURN NULL;
  END IF;

  -- Haul-away: the listings this job takes away.
  SELECT jsonb_agg(jsonb_build_object('id', CASE WHEN v_is_poster THEN i.id END, 'title', i.title) ORDER BY i.title, i.id)
    INTO v_items
    FROM public.declutter_haul_aways h
    JOIN public.declutter_items i ON i.id = h.item_id
   WHERE h.job_id = p_job_id;
  IF v_items IS NOT NULL THEN
    RETURN jsonb_build_object('kind', 'haul_away', 'order_id', NULL, 'items', v_items);
  END IF;

  -- Add a Helpr: the Declutter purchase this job sets up.
  SELECT l.order_id, o.buyer_id INTO v_order, v_buyer
    FROM public.declutter_order_jobs l
    JOIN public.declutter_orders o ON o.id = l.order_id
   WHERE l.job_id = p_job_id;
  IF v_order IS NULL THEN
    RETURN NULL;
  END IF;

  SELECT jsonb_agg(jsonb_build_object('id', CASE WHEN v_is_poster THEN i.id END, 'title', i.title) ORDER BY i.title, i.id)
    INTO v_items
    FROM public.declutter_cart_items c
    JOIN public.declutter_items i ON i.id = c.item_id
   WHERE c.order_id = v_order;

  RETURN jsonb_build_object(
    'kind', 'setup',
    'order_id', CASE WHEN v_is_poster AND v_buyer IS NOT DISTINCT FROM v_uid THEN v_order END,
    'items', COALESCE(v_items, '[]'::jsonb)
  );
END
$fn$;

REVOKE ALL ON FUNCTION public.declutter_job_origin(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_job_origin(uuid) TO authenticated, service_role;
COMMENT ON FUNCTION public.declutter_job_origin(uuid) IS
  'DEC-534: the Declutter listings (haul_away) or purchase (setup) a job came from, for the job''s poster and hired Helpr only; order_id to the buyer only, item ids to the poster only. NULL otherwise.';
