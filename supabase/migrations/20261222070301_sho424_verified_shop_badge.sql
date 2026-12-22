-- SHO-424 (Shops audit): the "Verified shop" badge (local-shops-prep.md O11, decided 2026-10-17) had no code.
--
-- O11 asked for ID checked + payouts on + 5 completed orders + no active strike. The owner's 2026-11-20 ruling took ID
-- checks out of Shops, so the ID part drops out: payouts on, 5 handed-over orders from 5 different buyers (one friend
-- buying five times is not five customers), and no active Shops strike. A refunded, cancelled or lapsed order never
-- counts. Everything else in shop_badges is verbatim from its newest CREATE (20261221210840).
--
-- Replay-safe: CREATE OR REPLACE, grants restated. Proof: src/test/pglite/sho424VerifiedShop.pglite.mjs.

CREATE OR REPLACE FUNCTION public.shop_badges(p_shop_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
SET "TimeZone" TO 'America/Chicago'
AS $fn$
  SELECT jsonb_build_object(
    'id_checked', COALESCE((SELECT (p.idv_status IS NOT DISTINCT FROM 'verified')
                              FROM public.profiles p WHERE p.user_id = s.owner_id), false),
    'licensed', EXISTS (SELECT 1 FROM public.helper_credentials c
                          JOIN public.shop_categories k ON k.slug = s.category
                         WHERE c.user_id = s.owner_id AND c.credential_type = 'trade_license'
                           AND c.status = 'verified'
                           AND (c.expiration_date IS NULL OR c.expiration_date >= current_date)
                           -- SHO-427: a trade license speaks for trade work, and for its own trade when it names one.
                           AND k.group_slug IN ('trades', 'home_services', 'auto_marine')
                           AND (NULLIF(btrim(c.trade_category), '') IS NULL
                                OR lower(btrim(c.trade_category)) IN (k.slug, lower(k.label)))),
    'insured', EXISTS (SELECT 1 FROM public.helper_credentials c
                         JOIN public.shop_categories k ON k.slug = s.category
                        WHERE c.user_id = s.owner_id AND c.credential_type = 'insurance'
                          AND c.status = 'verified'
                          AND (c.expiration_date IS NULL OR c.expiration_date >= current_date)
                          -- SHO-427: a Helpr's policy never vouches for food, party rentals or goods.
                          AND k.group_slug IN ('trades', 'home_services', 'auto_marine')
                          AND (NULLIF(btrim(c.trade_category), '') IS NULL
                               OR lower(btrim(c.trade_category)) IN (k.slug, lower(k.label)))),
    'registered', s.sos_verified_at IS NOT NULL,
    'permit', EXISTS (SELECT 1 FROM public.shop_permits sp
                       WHERE sp.shop_id = s.id AND sp.status = 'verified' AND sp.expires_on >= current_date),
    -- SHO-424: "Verified shop" (O11), computed on every read and never stored. No ID check is part of it.
    'verified',
      EXISTS (SELECT 1 FROM public.profiles pay
               WHERE pay.user_id = s.owner_id AND pay.stripe_payouts_enabled IS TRUE)
      AND (SELECT count(DISTINCT o.buyer_id) FROM public.shop_orders o
            WHERE o.shop_id = s.id AND o.status = 'handed_over'
              AND COALESCE(o.is_seed, false) = false) >= 5
      AND public.shop_active_strike_count(s.owner_id) = 0)
  FROM public.shops s
  WHERE s.id = p_shop_id;
$fn$;
REVOKE ALL ON FUNCTION public.shop_badges(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_badges(uuid) TO service_role;
