-- SHOPS: A NEW REVIEW TELLS THE OTHER SIDE, AND SENT PAPERWORK RINGS THE ADMIN
-- BELL (deep audit Shops 12-03: SHO-419, SHO-423).
--
-- SHO-419, what was broken: shops_leave_review inserted the row and returned.
-- Nobody was told: the shop did not learn it was reviewed, and the other side
-- was never nudged to review back, though a first review stays hidden until
-- both have reviewed or 14 days after the handover. Jobs sends "New review
-- from <name>". The fix: an AFTER INSERT trigger on shop_reviews sends the
-- reviewee one notice, "You got a review" ("Leave yours to see it now, or it
-- shows on <day>." while they have not reviewed; "See it on your order." once
-- they have). The shop's owner goes to /shops/dashboard, the buyer to
-- /shops/orders. A seed review, or a test reviewer or reviewee, sends nothing
-- (declutter_notify also drops a seed reviewer's notice to a real member).
-- A trigger rather than a restated shops_leave_review: the review's own
-- rules (window, block, one per buyer) stay byte-identical.
-- Not changed here: the buyer's "Order finished" notice (shop_complete_handover,
-- the order's money writer) is not restated just to add a review line.
--
-- SHO-423, what was broken: a sent permit (shops_submit_permit) or a new
-- Secretary of State number rang no admin, while the shop is told "Sent. We
-- check it within a few days." A permit waited until someone opened Admin >
-- Shops. The fix: AFTER triggers call admin_activity_notice (the admin bell's
-- one writer, which already skips test subjects and admins' own actions and
-- collapses repeats within 10 minutes) when a permit row becomes pending (a new
-- copy, or a renewal) and when a shop's sos_number is set or changed.
--
-- Replay-safe: CREATE OR REPLACE / DROP TRIGGER IF EXISTS; the triggers attach
-- only when their tables exist.

CREATE OR REPLACE FUNCTION public.shop_review_tell_reviewee()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o public.shop_orders%ROWTYPE;
  v_owner uuid;
  v_back boolean;
BEGIN
  IF NEW.is_seed OR NEW.reviewee_id IS NULL THEN
    RETURN NULL;
  END IF;
  IF public.is_test_subject(NEW.reviewee_id) OR (NEW.reviewer_id IS NOT NULL AND public.is_test_subject(NEW.reviewer_id)) THEN
    RETURN NULL;
  END IF;
  SELECT * INTO o FROM public.shop_orders WHERE id = NEW.order_id;
  SELECT owner_id INTO v_owner FROM public.shops WHERE id = NEW.shop_id;
  -- Has the reviewee already left theirs (the other side's row on this order)?
  v_back := EXISTS (SELECT 1 FROM public.shop_reviews r WHERE r.order_id = NEW.order_id AND r.reviewer_side <> NEW.reviewer_side);
  PERFORM public.declutter_notify(
    NEW.reviewee_id, 'info', 'You got a review',
    CASE WHEN v_back THEN 'See it on your order.'
         WHEN o.handed_over_at IS NOT NULL
           THEN format('Leave yours to see it now, or it shows on %s.',
                       to_char(((o.handed_over_at + interval '14 days') AT TIME ZONE 'America/Chicago')::date, 'FMMon FMDD'))
         ELSE 'Leave yours to see it now.' END,
    CASE WHEN NEW.reviewee_id = v_owner THEN '/shops/dashboard' ELSE '/shops/orders' END,
    NEW.reviewer_id);
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_review_tell_reviewee() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.shop_paperwork_ring_admins()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_name text;
BEGIN
  IF TG_TABLE_NAME = 'shop_permits' THEN
    IF NEW.is_seed OR NEW.status <> 'pending' THEN
      RETURN NULL;
    END IF;
    IF TG_OP = 'UPDATE' AND OLD.status = 'pending' AND OLD.document_path IS NOT DISTINCT FROM NEW.document_path THEN
      RETURN NULL;
    END IF;
    SELECT s.name INTO v_name FROM public.shops s WHERE s.id = NEW.shop_id;
    PERFORM public.admin_activity_notice(NEW.owner_id, NULL, 'shop_permit', 'Permit to check',
      format('%s sent a %s to check.', COALESCE(v_name, 'A shop'),
             CASE NEW.kind WHEN 'food_permit' THEN 'food permit' ELSE 'inflatable registration' END),
      '/admin?view=shops');
    RETURN NULL;
  END IF;
  -- shops: a new or changed Secretary of State number (OLD is NULL on INSERT).
  IF NEW.sos_number IS NULL OR NEW.sos_number IS NOT DISTINCT FROM OLD.sos_number OR COALESCE(NEW.is_seed, false) THEN
    RETURN NULL;
  END IF;
  PERFORM public.admin_activity_notice(NEW.owner_id, NULL, 'shop_sos', 'Registration to check',
    format('%s added a Secretary of State number to check.', NEW.name), '/admin?view=shops');
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_paperwork_ring_admins() FROM PUBLIC, anon, authenticated;

DO $attach$
BEGIN
  IF to_regclass('public.shop_reviews') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS shop_review_tell_reviewee ON public.shop_reviews;
    CREATE TRIGGER shop_review_tell_reviewee AFTER INSERT ON public.shop_reviews
      FOR EACH ROW EXECUTE FUNCTION public.shop_review_tell_reviewee();
  END IF;
  IF to_regclass('public.shop_permits') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS shop_permit_ring_admins ON public.shop_permits;
    CREATE TRIGGER shop_permit_ring_admins AFTER INSERT OR UPDATE OF status, document_path ON public.shop_permits
      FOR EACH ROW EXECUTE FUNCTION public.shop_paperwork_ring_admins();
  END IF;
  IF to_regclass('public.shops') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS shop_sos_ring_admins ON public.shops;
    CREATE TRIGGER shop_sos_ring_admins AFTER INSERT OR UPDATE OF sos_number ON public.shops
      FOR EACH ROW EXECUTE FUNCTION public.shop_paperwork_ring_admins();
  END IF;
END
$attach$;
