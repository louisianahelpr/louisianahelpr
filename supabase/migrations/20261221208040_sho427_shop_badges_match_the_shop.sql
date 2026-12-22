-- SHO-427 (Shops audit): "Licensed" and "Insured" came from any verified Helpr trade license or insurance on the
-- owner, whatever the shop sells: an electrician's license showed on a bakery, a handyman's policy on a bounce house
-- shop (where R.S. 40:1484.4 insurance is its own legal requirement).
--
-- Now both count only when the shop sells the kind of work a Helpr credential is checked for (category groups
-- trades, home_services, auto_marine), and a credential that names another trade does not count for this shop.
-- Everything else in shop_badges is verbatim from its newest CREATE (20261110195956). ID checked is untouched.
--
-- Replay-safe: CREATE OR REPLACE, grants restated. Proof: src/test/pglite/sho427ShopBadges.pglite.mjs.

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
                       WHERE sp.shop_id = s.id AND sp.status = 'verified' AND sp.expires_on >= current_date))
  FROM public.shops s
  WHERE s.id = p_shop_id;
$fn$;
REVOKE ALL ON FUNCTION public.shop_badges(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.shop_badges(uuid) TO service_role;
