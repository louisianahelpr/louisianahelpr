-- FTU-0986: "Move it to my place" sends a Helpr to the seller's door in the buyer's place. DEC-520 tells the seller once,
-- in a notice; the sale's own card said nothing, so a seller who missed it met a stranger at pickup.
--
-- declutter_order_move_helpr_booked(p_order_id) answers the order's SELLER only: true when a moving job linked to the order
-- has a Helpr hired and is not cancelled. False for anyone else, for a caller with no uid, and for any other linked job
-- (assembly, mounting: those happen at the buyer's home, not the seller's). It never says who the Helpr is or which job.
--
-- SECURITY DEFINER because declutter_order_jobs has no client grant and the job is the buyer's; STABLE; search_path pinned.
-- New function: CREATE OR REPLACE, grants restated, replay-safe.

CREATE OR REPLACE FUNCTION public.declutter_order_move_helpr_booked(p_order_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT EXISTS (
    SELECT 1
      FROM public.declutter_orders o
      JOIN public.declutter_order_jobs l ON l.order_id = o.id
      JOIN public.jobs j ON j.id = l.job_id
     WHERE o.id = p_order_id
       AND o.seller_id = (SELECT auth.uid())
       AND j.category::text = 'moving'
       AND j.helper_id IS NOT NULL
       AND j.status::text <> 'cancelled'
  );
$fn$;

REVOKE ALL ON FUNCTION public.declutter_order_move_helpr_booked(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_order_move_helpr_booked(uuid) TO authenticated, service_role;
COMMENT ON FUNCTION public.declutter_order_move_helpr_booked(uuid) IS
  'FTU-0986: true to the order''s seller only, when a moving job linked to the order has a Helpr hired and is not cancelled.';
