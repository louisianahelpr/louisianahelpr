-- SHO-359: the "Digital download" kind waits behind its own switch until the download fixes that need an owner answer
-- (SHO-363, SHO-477) are in, so Shops can open without it.
--
-- New switch shop_downloads, born testers. While it is off for a member, their shop cannot add a download or turn
-- another item into one: the item editor leaves the kind out, and trg_shop_items_downloads_wait refuses it here with
-- downloads_not_open. A trigger, not shops_check_item_fields: that check never learns which item is being saved, so it
-- could not tell an edit of an existing download (still allowed) from a new one.
-- Server work with no signed-in member (service_role, cron) is not held back. Nothing about buying or downloading what
-- was already sold changes.
--
-- MONEY: none. AUTHZ: one more refusal; no new reader, no new grant.
-- REPLAY-SAFE: ON CONFLICT DO NOTHING, CREATE OR REPLACE, DROP TRIGGER IF EXISTS.
-- Proof: src/test/pglite/sho359DownloadsSwitch.pglite.mjs (NEW_MIGRATION=skip red).

INSERT INTO public.feature_switches (key, audience, description)
VALUES ('shop_downloads', 'testers',
        'Shops: selling digital downloads. Off for a member: their shop cannot add a download or change an item into one.')
ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.shop_items_downloads_wait()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $fn$
BEGIN
  IF NEW.kind = 'digital'
     AND (TG_OP = 'INSERT' OR OLD.kind IS DISTINCT FROM NEW.kind)
     AND auth.uid() IS NOT NULL
     AND NOT public.feature_enabled_for('shop_downloads') THEN
    RAISE EXCEPTION 'downloads_not_open' USING ERRCODE = '22023',
      HINT = 'Digital downloads are not open yet. Pick another kind.';
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_items_downloads_wait() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_shop_items_downloads_wait ON public.shop_items;
CREATE TRIGGER trg_shop_items_downloads_wait BEFORE INSERT OR UPDATE OF kind ON public.shop_items
  FOR EACH ROW EXECUTE FUNCTION public.shop_items_downloads_wait();
