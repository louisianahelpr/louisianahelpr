-- Social pages on shops (build spec "Shops shipping + social links", slice L1; owner 12-03).
--
-- The owner asked "Do they also have a place to add social media links so people can follow them". Decided
-- 12-03 by the plan's picks (owner rule 12-03 "whatever you recommend on all"):
--   Q2 YES: Instagram, Facebook and TikTok link boxes on a shop.
--   Q3 NO website for now: a shop's own site lets a buyer pay off the app, skipping the fee and buyer protection.
--      So there is NO website_url column, no website kind and no website refusal codes anywhere in this file.
-- Phone numbers, emails, link hubs (Linktree and the like), payment pages and short links stay refused.
--
-- Before this, owner decision L49 ("No phone, email or website on shop pages", docs/specs/local-shops-prep.md)
-- was enforced by shop_contact_leak_reason on ALL of a shop's free text. That filter stays EXACTLY as it is
-- (not restated here). What changes:
--
--   * shops gains instagram_url, facebook_url, tiktok_url (text NULL, up to 200 characters, canonical https
--     form only). Clients get NO grant on them at all, neither SELECT nor UPDATE (a deliberate break from the
--     build spec's "GRANT SELECT" line, review 12-03): the shops SELECT policy (shop_publicly_visible, newest
--     20261019042744) never checks paused, so a column grant would hand any member a paused shop's links straight
--     from the table. Links reach clients only through shops_get_shop and shops_public_shop, which gate on
--     paused and hidden (the owner reads their own through shops_get_shop). The only write path is
--     shops_set_my_links.
--   * shop_link_normalize(kind, raw): IMMUTABLE and pure. Returns the canonical URL, NULL for an empty box, or
--     raises a code. src/lib/shops/links.ts mirrors it for instant field errors (this function is the authority)
--     and both run src/test/fixtures/shopLinkCases.json.
--   * shops_set_my_links(instagram, facebook, tiktok): the caller's own shop only, behind the 'shops' switch and
--     the owner gate every shop write runs; refused while Louisiana Helpr has the shop hidden (like FAQs);
--     saves all three in one write. A separate setter, so shops_save_my_shop keeps its signature.
--   * shops_admin_clear_links(shop, kind, reason): admin only (the shops_admin_set_hidden gate), reason of at
--     least 3 characters; writes a shop_link_removals row per link taken off, the admin audit row, and tells the
--     owner (declutter_notify, kind shops_updates).
--   * shop_link_removals: admin only, RLS on, no client grants.
--   * Reads restated from their newest CREATE: shops_get_shop (20261203182427_shops_get_shop_takes_orders),
--     shops_public_shop (20261112210500_shops_public_items_from_price) and shops_admin_reported
--     (20261105225245_shops_talk_inbox_and_reports; DROP + CREATE, its RETURNS TABLE gains the three links).
--     A paused or hidden shop shows no links to anyone but its owner.
--   * Refusal wording: the shop text trigger (reject_contact_leak_in_shop, newest 20261019072541) and the two
--     FAQ refusals (shop_faq_clean_and_check, shop_faqs_check_joined, newest 20261019072541) now point at the
--     Social pages box. Same checks, same fields; only the sentence after the reason changes. Item and chat
--     wording stay as they are.
--
-- Rides the existing 'shops' switch; no new switch.
-- Replay-safe: ADD COLUMN IF NOT EXISTS, CREATE TABLE / INDEX IF NOT EXISTS, CREATE OR REPLACE, DROP FUNCTION
-- IF EXISTS right before its CREATE. Proof: src/test/pglite/shopsSocialPages.pglite.mjs (applied 3x).

-- ---------------------------------------------------------------------------
-- 1. The link columns. Canonical form only (shop_link_normalize writes nothing else).
ALTER TABLE public.shops ADD COLUMN IF NOT EXISTS instagram_url text
  CONSTRAINT shops_instagram_url_shape CHECK (instagram_url IS NULL
    OR (char_length(instagram_url) <= 200 AND instagram_url ~ '^https://www\.instagram\.com/'));
ALTER TABLE public.shops ADD COLUMN IF NOT EXISTS facebook_url text
  CONSTRAINT shops_facebook_url_shape CHECK (facebook_url IS NULL
    OR (char_length(facebook_url) <= 200 AND facebook_url ~ '^https://www\.facebook\.com/'));
ALTER TABLE public.shops ADD COLUMN IF NOT EXISTS tiktok_url text
  CONSTRAINT shops_tiktok_url_shape CHECK (tiktok_url IS NULL
    OR (char_length(tiktok_url) <= 200 AND tiktok_url ~ '^https://www\.tiktok\.com/@'));
COMMENT ON COLUMN public.shops.instagram_url IS 'Social pages: canonical https://www.instagram.com/<handle>. Written only by shops_set_my_links.';
COMMENT ON COLUMN public.shops.facebook_url IS 'Social pages: canonical https://www.facebook.com/... Written only by shops_set_my_links.';
COMMENT ON COLUMN public.shops.tiktok_url IS 'Social pages: canonical https://www.tiktok.com/@<handle>. Written only by shops_set_my_links.';
-- No client grant on these three columns, on purpose (see the header): not SELECT, because the shops SELECT
-- policy lets members read paused shops' rows; not UPDATE, so a direct write is refused by privileges.
GRANT ALL ON TABLE public.shops TO service_role;

-- ---------------------------------------------------------------------------
-- 2. The link check. Every refusal is a code (MESSAGE) with the box it came from in DETAIL.
--    Order: trim and length; an email anywhere; a bare handle becomes its profile link; scheme (https only);
--    any '@' left (only TikTok's '/@handle' may carry one); short links; link hubs and payment pages; the
--    box's own site and path shape; a phone-shaped run in the handle or name (never in Facebook's numeric id).
CREATE OR REPLACE FUNCTION public.shop_link_normalize(p_kind text, p_raw text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v text;
  v_was_at boolean := false;
  v_rest text;
  v_auth text;
  v_path text;
  v_query text;
  v_host text;
  v_name text;
  v_id text;
  v_check text;
  v_out text;
BEGIN
  IF p_kind IS NULL OR p_kind NOT IN ('instagram', 'facebook', 'tiktok') THEN
    RAISE EXCEPTION 'invalid_link_kind' USING ERRCODE = '22023';
  END IF;
  -- Trim (spaces, tabs, line breaks). An empty box clears the link.
  v := btrim(COALESCE(p_raw, ''), E' \t\r\n');
  IF v = '' THEN
    RETURN NULL;
  END IF;
  IF char_length(v) > 200 THEN
    RAISE EXCEPTION 'link_too_long' USING ERRCODE = '22023', DETAIL = p_kind;
  END IF;
  IF v ~* '[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}' THEN
    RAISE EXCEPTION 'link_has_email' USING ERRCODE = '22023', DETAIL = p_kind;
  END IF;
  -- A bare handle or name becomes its profile link. Every box loses ONE leading '@' (most people write a
  -- Facebook name as "@yourshop" too); a handle that had one may have dots ("@your.shop"); without it, a dot
  -- means a web address ("linktr.ee/x"), not a handle.
  IF left(v, 1) = '@' THEN
    v := substr(v, 2);
    v_was_at := true;
  END IF;
  IF v !~ '[/:]' AND (v_was_at OR v !~ '\.') THEN
    v := CASE p_kind
           WHEN 'instagram' THEN 'https://www.instagram.com/' || v
           WHEN 'tiktok' THEN 'https://www.tiktok.com/@' || v
           ELSE 'https://www.facebook.com/' || v
         END;
  END IF;
  -- Scheme: https only. http:// is its own refusal; mailto:, tel:, sms:, javascript:, data: (any other scheme,
  -- or a host:port) fall to the box's own refusal below.
  IF v ~* '^https://' THEN
    v_rest := substr(v, 9);
  ELSIF v ~* '^http://' THEN
    RAISE EXCEPTION 'link_https_only' USING ERRCODE = '22023', DETAIL = p_kind;
  ELSIF v ~* '^[a-z][a-z0-9+.-]*:' THEN
    v_rest := NULL;
  ELSE
    v_rest := v;
  END IF;
  IF v_rest IS NOT NULL THEN
    -- The only '@' allowed is one that opens the path ('/@handle'). TikTok's paths need it; on Instagram or
    -- Facebook it is not an email, so it falls to the box's own refusal below (link_bad_instagram/_facebook).
    IF strpos(regexp_replace(v_rest, '^([^/?#]*)/@', '\1/'), '@') > 0 THEN
      RAISE EXCEPTION 'link_has_email' USING ERRCODE = '22023', DETAIL = p_kind;
    END IF;
    v_auth := COALESCE(substring(v_rest from '^[^/?#]*'), '');
    v_path := regexp_replace(COALESCE(substring(v_rest from '^[^/?#]*([^?#]*)'), ''), '/+$', '');
    v_query := COALESCE(substring(v_rest from '\?([^#]*)'), '');
    v_host := lower(rtrim(v_auth, '.'));
    -- Short links hide where they go; refused in every box (the host or any subdomain of it).
    IF EXISTS (SELECT 1 FROM unnest(ARRAY['bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'cutt.ly']) d
                WHERE v_host = d OR right(v_host, char_length(d) + 1) = '.' || d) THEN
      RAISE EXCEPTION 'link_shortener' USING ERRCODE = '22023', DETAIL = p_kind;
    END IF;
    -- Link hubs and direct-contact or payment pages.
    IF EXISTS (SELECT 1 FROM unnest(ARRAY['linktr.ee', 'beacons.ai', 'lnk.bio', 'campsite.bio', 'solo.to', 'carrd.co',
                                          'wa.me', 'whatsapp.com', 'cash.app', 'venmo.com', 'paypal.me']) d
                WHERE v_host = d OR right(v_host, char_length(d) + 1) = '.' || d) THEN
      RAISE EXCEPTION 'link_hub' USING ERRCODE = '22023', DETAIL = p_kind;
    END IF;
    IF p_kind = 'instagram' THEN
      IF v_host IN ('instagram.com', 'www.instagram.com') AND v_path ~ '^/[A-Za-z0-9._]{1,30}$'
         AND lower(substr(v_path, 2)) NOT IN ('p', 'reel', 'reels', 'explore', 'accounts', 'stories', 'direct') THEN
        v_check := substr(v_path, 2);
        v_out := 'https://www.instagram.com/' || v_check;
      END IF;
    ELSIF p_kind = 'tiktok' THEN
      IF v_host IN ('tiktok.com', 'www.tiktok.com') AND v_path ~ '^/@[A-Za-z0-9._]{2,24}$' THEN
        v_check := substr(v_path, 3);
        v_out := 'https://www.tiktok.com/@' || v_check;
      END IF;
    ELSIF v_host IN ('facebook.com', 'www.facebook.com', 'm.facebook.com', 'fb.com') THEN
      IF lower(v_path) = '/profile.php' THEN
        -- A numeric profile id: no phone check on it.
        v_id := substring(v_query from '(?:^|&)id=([0-9]{5,20})(?:&|$)');
        IF v_id IS NOT NULL THEN
          v_out := 'https://www.facebook.com/profile.php?id=' || v_id;
        END IF;
      -- No '%' in the name: a percent-encoded email or phone ('me%40gmail.com', '225%2D555%2D1234') would pass
      -- the '@' and phone checks. A name with accents can paste its profile.php?id= link instead.
      ELSIF v_path ~* '^/people/[A-Za-z0-9._-]{1,80}/[0-9]{5,20}$' THEN
        v_name := split_part(v_path, '/', 3);
        v_id := split_part(v_path, '/', 4);
        v_check := v_name;
        v_out := 'https://www.facebook.com/people/' || v_name || '/' || v_id;
      ELSIF v_path ~ '^/[A-Za-z0-9.-]{5,50}$' AND v_path !~* '\.php$'
            AND lower(substr(v_path, 2)) NOT IN ('sharer', 'login', 'dialog', 'groups', 'events', 'messages') THEN
        v_check := substr(v_path, 2);
        v_out := 'https://www.facebook.com/' || v_check;
      END IF;
    END IF;
  END IF;
  IF v_out IS NULL THEN
    IF p_kind = 'instagram' THEN
      RAISE EXCEPTION 'link_bad_instagram' USING ERRCODE = '22023', DETAIL = p_kind;
    ELSIF p_kind = 'tiktok' THEN
      RAISE EXCEPTION 'link_bad_tiktok' USING ERRCODE = '22023', DETAIL = p_kind;
    ELSE
      RAISE EXCEPTION 'link_bad_facebook' USING ERRCODE = '22023', DETAIL = p_kind;
    END IF;
  END IF;
  -- A phone-shaped run (7 or more digits, with - . _ ( ) or spaces between them) in the handle or name. '_' is
  -- the natural separator in an Instagram or TikTok handle ('call_225_555_1234').
  IF v_check ~ '[0-9]([ ._()-]*[0-9]){6,}' THEN
    RAISE EXCEPTION 'link_has_phone' USING ERRCODE = '22023', DETAIL = p_kind;
  END IF;
  RETURN v_out;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_link_normalize(text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_link_normalize(text, text) TO service_role;

-- ---------------------------------------------------------------------------
-- 3. The owner's setter. All three boxes in one write; an empty box clears its link.
CREATE OR REPLACE FUNCTION public.shops_set_my_links(p_instagram text, p_facebook text, p_tiktok text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid;
  v_shop uuid;
  v_hidden timestamptz;
  v_ig text;
  v_fb text;
  v_tt text;
BEGIN
  PERFORM public.require_feature('shops');
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  v_uid := public.shops_assert_owner_eligible();
  SELECT id, hidden_at INTO v_shop, v_hidden FROM public.shops WHERE owner_id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_hidden IS NOT NULL THEN
    RAISE EXCEPTION 'shop_hidden' USING ERRCODE = '42501', HINT = 'Louisiana Helpr hid this shop. Contact support.';
  END IF;
  -- Each box is checked before anything is written; a refusal names its box in DETAIL.
  v_ig := public.shop_link_normalize('instagram', p_instagram);
  v_fb := public.shop_link_normalize('facebook', p_facebook);
  v_tt := public.shop_link_normalize('tiktok', p_tiktok);
  UPDATE public.shops
     SET instagram_url = v_ig, facebook_url = v_fb, tiktok_url = v_tt, updated_at = now()
   WHERE id = v_shop;
  RETURN jsonb_build_object('instagram', v_ig, 'facebook', v_fb, 'tiktok', v_tt);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_set_my_links(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_set_my_links(text, text, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Links an admin took off, and why. Admin only: no client grants at all.
CREATE TABLE IF NOT EXISTS public.shop_link_removals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id uuid NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('instagram', 'facebook', 'tiktok')),
  url text NOT NULL CHECK (char_length(url) <= 200),
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 3 AND 500),
  removed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  removed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS shop_link_removals_shop_idx ON public.shop_link_removals (shop_id);
CREATE INDEX IF NOT EXISTS shop_link_removals_removed_by_idx ON public.shop_link_removals (removed_by);
ALTER TABLE public.shop_link_removals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.shop_link_removals FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.shop_link_removals TO service_role;
-- Q807: the new table refuses a write from a session whose email is not confirmed (writes come only through
-- shops_admin_clear_links).
SELECT public.attach_unconfirmed_email_gate();
COMMENT ON TABLE public.shop_link_removals IS
  'Social pages: each shop link an admin took off (shops_admin_clear_links), with the reason. Admin only.';

-- ---------------------------------------------------------------------------
-- 5. An admin takes one link, or all of them, off a shop. Same gate as shops_admin_set_hidden: an admin skips
--    the switch; anyone else meets require_feature, then not_admin.
CREATE OR REPLACE FUNCTION public.shops_admin_clear_links(p_shop_id uuid, p_kind text, p_reason text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_s public.shops%ROWTYPE;
  v_reason text := btrim(COALESCE(p_reason, ''));
  v_removed text[] := ARRAY[]::text[];
BEGIN
  IF v_uid IS NULL OR NOT public.has_role(v_uid, 'admin') THEN
    PERFORM public.require_feature('shops');
    RAISE EXCEPTION 'not_admin' USING ERRCODE = '42501';
  END IF;
  IF public.is_caller_banned() THEN
    RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501';
  END IF;
  IF p_kind IS NULL OR p_kind NOT IN ('instagram', 'facebook', 'tiktok', 'all') THEN
    RAISE EXCEPTION 'invalid_link_kind' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_reason) < 3 THEN
    RAISE EXCEPTION 'link_reason_required' USING ERRCODE = '22023';
  END IF;
  v_reason := left(v_reason, 500);
  SELECT * INTO v_s FROM public.shops WHERE id = p_shop_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';
  END IF;
  IF v_s.owner_id = v_uid THEN
    RAISE EXCEPTION 'own_shop' USING ERRCODE = '22023';
  END IF;
  IF p_kind IN ('instagram', 'all') AND v_s.instagram_url IS NOT NULL THEN
    INSERT INTO public.shop_link_removals (shop_id, kind, url, reason, removed_by)
    VALUES (v_s.id, 'instagram', v_s.instagram_url, v_reason, v_uid);
    v_removed := v_removed || 'instagram'::text;
  END IF;
  IF p_kind IN ('facebook', 'all') AND v_s.facebook_url IS NOT NULL THEN
    INSERT INTO public.shop_link_removals (shop_id, kind, url, reason, removed_by)
    VALUES (v_s.id, 'facebook', v_s.facebook_url, v_reason, v_uid);
    v_removed := v_removed || 'facebook'::text;
  END IF;
  IF p_kind IN ('tiktok', 'all') AND v_s.tiktok_url IS NOT NULL THEN
    INSERT INTO public.shop_link_removals (shop_id, kind, url, reason, removed_by)
    VALUES (v_s.id, 'tiktok', v_s.tiktok_url, v_reason, v_uid);
    v_removed := v_removed || 'tiktok'::text;
  END IF;
  -- Nothing set in that box (a second tap, or a link the owner already cleared): nothing to do, no notice.
  IF cardinality(v_removed) = 0 THEN
    RETURN 0;
  END IF;
  UPDATE public.shops
     SET instagram_url = CASE WHEN 'instagram' = ANY (v_removed) THEN NULL ELSE instagram_url END,
         facebook_url = CASE WHEN 'facebook' = ANY (v_removed) THEN NULL ELSE facebook_url END,
         tiktok_url = CASE WHEN 'tiktok' = ANY (v_removed) THEN NULL ELSE tiktok_url END,
         updated_at = now()
   WHERE id = v_s.id;
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details)
  VALUES (v_uid, 'shop_links_removed', 'shop', v_s.id::text,
          jsonb_build_object('reason', v_reason, 'kind', p_kind, 'removed', to_jsonb(v_removed)));
  -- One literal title per branch, so the notice's kind never rests on a title built at run time (AUD31-22,
  -- declutterNoticesNameTheItemSweepRemindTask).
  IF cardinality(v_removed) = 1 THEN
    PERFORM public.declutter_notify(v_s.owner_id, 'shops_updates', 'We took a link off your shop',
      v_reason || CASE WHEN v_reason ~ '[.!?]$' THEN '' ELSE '.' END || ' You can add a different one in Edit shop.',
      '/shops/mine', NULL);
  ELSE
    PERFORM public.declutter_notify(v_s.owner_id, 'shops_updates', 'We took links off your shop',
      v_reason || CASE WHEN v_reason ~ '[.!?]$' THEN '' ELSE '.' END || ' You can add different ones in Edit shop.',
      '/shops/mine', NULL);
  END IF;
  RETURN cardinality(v_removed);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_admin_clear_links(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_admin_clear_links(uuid, text, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. shops_get_shop, restated from 20261203182427_shops_get_shop_takes_orders.sql (keeps SHO-038's
--    'takes_orders'). NEW: 'links'. The owner
--    always sees their own (to edit them); anyone else only while the shop is open (not paused, not hidden).
CREATE OR REPLACE FUNCTION public.shops_get_shop(p_shop_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_s public.shops%ROWTYPE;
  v_mine boolean;
  v_rating numeric;
  v_count integer;
BEGIN
  PERFORM public.require_feature('shops');
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501';
  END IF;
  IF NOT public.shop_visible_to(p_shop_id, v_uid) THEN
    RAISE EXCEPTION 'shop_not_found' USING ERRCODE = 'PT404';
  END IF;
  SELECT * INTO v_s FROM public.shops WHERE id = p_shop_id;
  v_mine := v_s.owner_id = v_uid;
  SELECT r.rating, r.review_count INTO v_rating, v_count FROM public.shop_owner_rating(v_s.owner_id) r;
  RETURN jsonb_build_object(
    'id', v_s.id,
    'owner_id', v_s.owner_id,
    'name', v_s.name,
    'about', v_s.about,
    'category', v_s.category,
    'parishes_served', to_jsonb(v_s.parishes_served),
    'area_label', v_s.area_label,
    'storefront', v_s.storefront,
    'pin_lat', v_s.pin_lat,
    'pin_lng', v_s.pin_lng,
    'offers_selling', v_s.offers_selling,
    'offers_quotes', v_s.offers_quotes,
    -- SHO-322 (12-03): buyers can ask for a custom order (switch on, pickup address and an open day).
    'takes_custom', public.shop_takes_custom(v_s.id),
    -- SHO-038 (12-03): the shop can take an order at all. The same rule as trg_shop_orders_need_pickup_address,
    -- which refuses every shop_orders insert (downloads too) while the shop has no pickup address.
    'takes_orders', EXISTS (SELECT 1 FROM public.shop_pickup_addresses a WHERE a.shop_id = v_s.id),
    'paused', v_s.paused,
    'badges', public.shop_badges(v_s.id),
    'rating', v_rating,
    'review_count', COALESCE(v_count, 0),
    'follower_count', (SELECT count(*) FROM public.shop_follows f WHERE f.shop_id = v_s.id),
    'following', EXISTS (SELECT 1 FROM public.shop_follows f WHERE f.shop_id = v_s.id AND f.user_id = v_uid),
    'mine', v_mine,
    'sos_number', CASE WHEN v_mine THEN v_s.sos_number END,
    'hidden', CASE WHEN v_mine THEN v_s.hidden_at IS NOT NULL END,
    'hidden_reason', CASE WHEN v_mine THEN v_s.hidden_reason END,
    -- NEW (Social pages, 12-03): the shop's Instagram, Facebook and TikTok links (no website: owner Q3 no).
    'links', CASE WHEN v_mine OR (NOT v_s.paused AND v_s.hidden_at IS NULL)
                  THEN jsonb_build_object('instagram', v_s.instagram_url, 'facebook', v_s.facebook_url,
                                          'tiktok', v_s.tiktok_url) END,
    'hours', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                 'weekday', h.weekday, 'opens', to_char(h.opens_local, 'HH24:MI'), 'closes', to_char(h.closes_local, 'HH24:MI'))
               ORDER BY h.weekday, h.opens_local) FROM public.shop_hours h WHERE h.shop_id = v_s.id), '[]'::jsonb),
    'photos', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                 'id', ph.id, 'kind', ph.photo_kind, 'storage_path', ph.storage_path, 'position', ph.position)
               ORDER BY ph.photo_kind, ph.position) FROM public.shop_photos ph WHERE ph.shop_id = v_s.id), '[]'::jsonb),
    'created_at', v_s.created_at);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_get_shop(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.shops_get_shop(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 7. shops_public_shop, restated from 20261112210500_shops_public_items_from_price.sql. NEW: 'links' on the
--    full page only. A paused shop's short answer {id, name, paused} carries none; a hidden one is NULL.
CREATE OR REPLACE FUNCTION public.shops_public_shop(p_shop_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_s public.shops%ROWTYPE;
BEGIN
  IF p_shop_id IS NULL OR NOT public.shop_link_visible(p_shop_id) THEN
    -- NEW (S044): a PAUSED shop that is otherwise link-visible (the switch is on, not hidden, not a hidden test
    -- shop, the owner in good standing) answers its name and paused = true, nothing else, so a guest with a
    -- shared link reads "<Shop> is paused for now" instead of "not found". Every other refusal stays NULL.
    IF p_shop_id IS NOT NULL
       AND EXISTS (SELECT 1 FROM public.feature_switches f
                    WHERE f.key = 'shops' AND f.audience IN ('testers', 'everyone'))
       AND public.shop_state_ok(p_shop_id) THEN
      SELECT * INTO v_s FROM public.shops WHERE id = p_shop_id AND paused;
      IF FOUND THEN
        RETURN jsonb_build_object('id', v_s.id, 'name', v_s.name, 'paused', true);
      END IF;
    END IF;
    RETURN NULL;
  END IF;
  SELECT * INTO v_s FROM public.shops WHERE id = p_shop_id;
  RETURN jsonb_build_object(
    'id', v_s.id,
    'name', v_s.name,
    'about', v_s.about,
    'category', v_s.category,
    'category_label', (SELECT c.label FROM public.shop_categories c WHERE c.slug = v_s.category),
    'group_label', (SELECT c.group_label FROM public.shop_categories c WHERE c.slug = v_s.category),
    'parishes_served', to_jsonb(v_s.parishes_served),
    'area_label', v_s.area_label,
    'storefront', v_s.storefront,
    'offers_selling', v_s.offers_selling,
    'offers_quotes', v_s.offers_quotes,
    'badges', public.shop_badges(v_s.id),
    -- CHANGED (Shops H9, Q2207): the SHOP's own rating from its buyers' reviews, only at 3 or more reviews
    -- (shop_review_rating returns no average below that), never the owner's person rating.
    'rating', (SELECT rr.rating FROM public.shop_review_rating(v_s.id) rr),
    'review_count', (SELECT CASE WHEN rr.rating IS NULL THEN 0 ELSE rr.review_count END FROM public.shop_review_rating(v_s.id) rr),
    -- NEW (Social pages, 12-03): only while the shop is open (shop_link_visible already refuses a hidden or
    -- paused shop; said again here so a later change to that rule cannot show them).
    'links', CASE WHEN NOT v_s.paused AND v_s.hidden_at IS NULL
                  THEN jsonb_build_object('instagram', v_s.instagram_url, 'facebook', v_s.facebook_url,
                                          'tiktok', v_s.tiktok_url) END,
    'hours', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                 'weekday', h.weekday, 'opens', to_char(h.opens_local, 'HH24:MI'), 'closes', to_char(h.closes_local, 'HH24:MI'))
               ORDER BY h.weekday, h.opens_local) FROM public.shop_hours h WHERE h.shop_id = v_s.id), '[]'::jsonb),
    'photos', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                 'id', ph.id, 'kind', ph.photo_kind, 'position', ph.position)
               ORDER BY ph.photo_kind, ph.position) FROM public.shop_photos ph WHERE ph.shop_id = v_s.id), '[]'::jsonb),
    'items', CASE WHEN v_s.offers_selling THEN COALESCE((
               SELECT jsonb_agg(jsonb_build_object(
                        'id', i.id,
                        'kind', i.kind,
                        'subtype', i.subtype,
                        'status', 'live',
                        'title', i.title,
                        'description', i.description,
                        'price_cents', i.price_cents,
                        'lead_time_days', i.lead_time_days,
                        'stock_count', i.stock_count,
                        -- NEW (S2-038): the item has option lists, so price_cents is its lowest option ("From $18").
                        'has_options', cardinality(i.option_names) > 0,
                        'home_kitchen', i.kind = 'home_food',
                        'photos', COALESCE((SELECT jsonb_agg(jsonb_build_object('id', ph.id, 'position', ph.position)
                                                     ORDER BY ph.position)
                                              FROM public.shop_item_photos ph WHERE ph.item_id = i.id), '[]'::jsonb))
                      ORDER BY i.live_at DESC NULLS FIRST, i.created_at DESC, i.id)
                 FROM public.shop_items i
                WHERE i.shop_id = v_s.id AND i.status = 'live'), '[]'::jsonb)
             ELSE '[]'::jsonb END);
END;
$fn$;
REVOKE ALL ON FUNCTION public.shops_public_shop(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.shops_public_shop(uuid) TO anon, authenticated, service_role;
COMMENT ON FUNCTION public.shops_public_shop(uuid) IS
  'SH2b: the public shop page for anyone with the link (anon included): only what the page shows, never the owner id, '
  'pin, SoS number, hidden reason or pickup address. NULL for any shop shop_link_visible refuses, except a paused shop '
  'that is otherwise visible: {id, name, paused: true} only (S044). Social pages links only while open (12-03).';

-- ---------------------------------------------------------------------------
-- 8. shops_admin_reported, restated from 20261105225245_shops_talk_inbox_and_reports.sql. NEW: the reported
--    row's shop links (admins cannot read shop tables directly, so ShopReportPanel sees them only here). The
--    RETURNS TABLE changes, so the function is dropped and created again (grants re-stated below).
DROP FUNCTION IF EXISTS public.shops_admin_reported(uuid[]);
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
            OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = s.owner_id AND p.is_seed IS TRUE)),
           s.instagram_url, s.facebook_url, s.tiktok_url
      FROM public.shops s
     WHERE s.id = ANY (COALESCE(p_ids, ARRAY[]::uuid[]))
    UNION ALL
    SELECT i.id, 'shop_item'::text, i.shop_id, i.owner_id, i.title, i.status,
           s.hidden_at IS NOT NULL,
           (COALESCE(i.is_seed, false) OR COALESCE(s.is_seed, false)
            OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = i.owner_id AND p.is_seed IS TRUE)),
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
            OR EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id IN (t.buyer_id, s.owner_id) AND p.is_seed IS TRUE)),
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

-- ---------------------------------------------------------------------------
-- 9. The refusal wording. Restated from 20261019072541_shops_faqs.sql (the newest CREATE of all three); the
--    checks are unchanged, only the sentence after the reason now points at the Social pages box.
CREATE OR REPLACE FUNCTION public.reject_contact_leak_in_shop()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_reason text;
  v_where text;
BEGIN
  IF TG_OP = 'INSERT' OR NEW.name IS DISTINCT FROM OLD.name THEN
    v_reason := public.shop_contact_leak_reason(NEW.name); v_where := 'name';
  END IF;
  IF v_reason IS NULL AND (TG_OP = 'INSERT' OR NEW.about IS DISTINCT FROM OLD.about) THEN
    v_reason := public.shop_contact_leak_reason(NEW.about); v_where := 'about';
  END IF;
  IF v_reason IS NULL AND (TG_OP = 'INSERT' OR NEW.area_label IS DISTINCT FROM OLD.area_label) THEN
    v_reason := public.shop_contact_leak_reason(NEW.area_label); v_where := 'area';
  END IF;
  IF v_reason IS NOT NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = 'check_violation',
      MESSAGE = v_reason || ' in the ' || v_where || '. Keep phone numbers, emails, websites and social accounts out of your shop''s text. Add your social pages under Social pages instead.';
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.reject_contact_leak_in_shop() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.shop_faq_clean_and_check()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_reason text;
BEGIN
  NEW.question := btrim(public.shop_text_clean(NEW.question));
  NEW.answer := btrim(public.shop_text_clean(NEW.answer));
  v_reason := COALESCE(public.shop_contact_leak_reason(NEW.question), public.shop_contact_leak_reason(NEW.answer));
  IF v_reason IS NOT NULL THEN
    RAISE EXCEPTION USING
      ERRCODE = 'check_violation',
      MESSAGE = v_reason || ' in a question or answer. Keep phone numbers, emails, websites and social accounts off your questions and answers. Add your social pages under Social pages instead.';
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_faq_clean_and_check() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.shop_faqs_check_joined()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_shop uuid;
  v_spaced text;
  v_tight text;
  v_q_spaced text;
  v_q_tight text;
  v_a_spaced text;
  v_a_tight text;
  v_reason text;
BEGIN
  FOR v_shop IN SELECT DISTINCT n.shop_id FROM new_rows n LOOP
    -- Everything in order, and the questions alone and the answers alone (so
    -- no words sit between the pieces), each with a space and with nothing.
    SELECT string_agg(f.question || ' ' || f.answer, ' ' ORDER BY f.position),
           string_agg(f.question || f.answer, '' ORDER BY f.position),
           string_agg(f.question, ' ' ORDER BY f.position),
           string_agg(f.question, '' ORDER BY f.position),
           string_agg(f.answer, ' ' ORDER BY f.position),
           string_agg(f.answer, '' ORDER BY f.position)
      INTO v_spaced, v_tight, v_q_spaced, v_q_tight, v_a_spaced, v_a_tight
      FROM public.shop_faqs f WHERE f.shop_id = v_shop;
    v_reason := COALESCE(public.shop_contact_leak_reason(v_spaced), public.shop_contact_leak_reason(v_tight),
                         public.shop_contact_leak_reason(v_q_spaced), public.shop_contact_leak_reason(v_q_tight),
                         public.shop_contact_leak_reason(v_a_spaced), public.shop_contact_leak_reason(v_a_tight));
    IF v_reason IS NOT NULL THEN
      RAISE EXCEPTION USING
        ERRCODE = 'check_violation',
        MESSAGE = v_reason || ' across your questions and answers. Keep phone numbers, emails, websites and social accounts off your questions and answers. Add your social pages under Social pages instead.';
    END IF;
  END LOOP;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.shop_faqs_check_joined() FROM PUBLIC, anon, authenticated;
