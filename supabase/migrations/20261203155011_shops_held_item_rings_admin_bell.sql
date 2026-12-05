-- A SHOP ITEM HELD FOR A CHECK RINGS THE ADMIN BELL (fix queue 12-03, Q1-04: SHO-443).
--
-- What was broken: an item caught by the photo or word check, or by the 30-day
-- hold after a rejection, goes to status 'pending_review' and the seller is
-- told "Our team will look at it. Buyers can't see it until then." No admin
-- was told: shops_publish_item, shops_update_item, shops_record_item_ai_check
-- and the check sweep write no admin notice, and no trigger on shop_items did.
-- The only queue (ShopItemsReviewCard) sat at the bottom of Admin > Settings,
-- so a newcomer's item could wait forever. Held items are failed automatic
-- checks, which is exactly when the owner wants the admin told
-- (admin reviews only on reports or failed auto-checks).
--
-- The fix: an AFTER INSERT OR UPDATE OF status trigger on shop_items. When an
-- item ENTERS pending_review (an insert in that status, or a change into it),
-- admin_activity_notice rings the admin bell once, linking /admin?view=shops,
-- where the card now sits (AdminShopsOrders). Test data never rings it: an
-- is_seed item or an item of an is_seed shop is skipped here, and the helper
-- skips a test subject and an admin's own action. A notice never fails the
-- write it reports: the trigger catches its own errors, as every
-- admin_activity_on_* trigger does (20261112061000).
--
-- Replay-safe: CREATE OR REPLACE, DROP TRIGGER IF EXISTS then CREATE.
-- PGlite proof: src/test/pglite/shopsHeldItemRingsAdminBell.pglite.mjs.

CREATE OR REPLACE FUNCTION public.admin_activity_on_shop_item_held()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_shop text;
  v_shop_seed boolean;
BEGIN
  IF NEW.status = 'pending_review'
     AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'pending_review')
     AND NOT coalesce(NEW.is_seed, false) THEN
    SELECT s.name, coalesce(s.is_seed, false) INTO v_shop, v_shop_seed FROM public.shops s WHERE s.id = NEW.shop_id;
    IF NOT coalesce(v_shop_seed, false) THEN
      PERFORM public.admin_activity_notice(NEW.owner_id, NULL, 'shop_item_held', 'Shops item waiting for a check',
        coalesce(v_shop, 'A shop') || ': "' || left(NEW.title, 80) || '" is off the shop until you look.',
        '/admin?view=shops', 'has %s Shops items waiting for a check');
    END IF;
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'admin_activity_on_shop_item_held: %', SQLERRM;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.admin_activity_on_shop_item_held() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_activity_on_shop_item_held() TO service_role;

DROP TRIGGER IF EXISTS trg_admin_activity_shop_item_held ON public.shop_items;
CREATE TRIGGER trg_admin_activity_shop_item_held
  AFTER INSERT OR UPDATE OF status ON public.shop_items
  FOR EACH ROW EXECUTE FUNCTION public.admin_activity_on_shop_item_held();
