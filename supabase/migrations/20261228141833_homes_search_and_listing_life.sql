-- HOM-19, HOM-20, HOM-27, HOM-37 (homes audit 12-27).
--
-- WHAT WAS WRONG
--   HOM-19  "Most rent per month: $500" showed a home at $450 a week, which is about $1,950 a month.
--   HOM-20  "Lafayette, LA", "Lafay" and "St Martinville" found nothing, and a city the owner misspelled hid that home
--           from everyone.
--   HOM-27  A home stayed in Browse after its lease was signed here, and a listing vanished after 30 days with no word.
--   HOM-37  Homes that are no longer listed filled the 100 a member may save.
--
-- FIX
--   1. rentals_monthly_cents: a rent as an amount a month (weekly x 52/12, every 2 weeks x 26/12). The filter reads it.
--   2. rentals_place_matches: the start of the name is enough; ", LA", accents, dots and Saint/St don't matter; and the
--      town the ZIP code belongs to finds the home too.
--   3. Signing a lease marks that unit's rent listing as rented. The owner is told 3 days before a listing ends and on
--      its last day (rentals_listing_end_notices, run by the daily rent sweep, so there is no new job to watch).
--   4. Only homes still listed count toward the 100.
--
-- MONEY: none. AUTHZ: no new member function. REPLAY-SAFE: applied 3x.
-- Proof: src/test/pglite/homesAudit1227.pglite.mjs (HOM-19, HOM-20, HOM-27, HOM-37).
-- Guard: src/test/homesAudit1227/browse.test.tsx.

CREATE OR REPLACE FUNCTION public.rentals_monthly_cents(p_cents integer, p_frequency text)
RETURNS integer
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $fn$
  SELECT round(p_cents * CASE p_frequency WHEN 'weekly' THEN 52.0 / 12 WHEN 'biweekly' THEN 26.0 / 12 ELSE 1 END)::integer;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_monthly_cents(integer, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rentals_monthly_cents(integer, text) TO service_role;

-- One spelling of a town: no accents or punctuation, "Saint" and "St." alike, no "LA" at the end.
CREATE OR REPLACE FUNCTION public.rentals_town_key(p_town text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $fn$
  SELECT regexp_replace(regexp_replace(btrim(regexp_replace(
           translate(lower(COALESCE(p_town, '')), 'áàâäéèêëíìîïóòôöúùûüñç', 'aaaaeeeeiiiioooouuuunc'),
           '[^a-z0-9]+', ' ', 'g')),
         ' (la|louisiana)$', ''), '^saint ', 'st ');
$fn$;
REVOKE ALL ON FUNCTION public.rentals_town_key(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rentals_town_key(text) TO service_role;

-- Does a home in this city and ZIP answer what was typed in "City or ZIP"? Nothing typed is every home.
CREATE OR REPLACE FUNCTION public.rentals_place_matches(p_typed text, p_city text, p_zip text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  WITH k AS (SELECT public.rentals_town_key(p_typed) AS typed)
  SELECT CASE
    WHEN btrim(COALESCE(p_typed, '')) = '' THEN true
    WHEN k.typed = '' THEN false
    -- "70501", or "Lafayette 70501".
    WHEN k.typed ~ '(^| )[0-9]{5}$' THEN right(k.typed, 5) = p_zip
    WHEN k.typed ~ '^[0-9]+$' THEN starts_with(p_zip, k.typed)
    ELSE starts_with(public.rentals_town_key(p_city), k.typed)
      OR EXISTS (SELECT 1 FROM public.louisiana_zip_parishes z
                  WHERE z.zip_code = p_zip AND starts_with(public.rentals_town_key(z.city), k.typed)) END
    FROM k;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_place_matches(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rentals_place_matches(text, text, text) TO service_role;

-- Tells an owner a listing is about to end. Once for "in 3 days" and once for "today", per 30-day run.
ALTER TABLE public.rental_listings ADD COLUMN IF NOT EXISTS end_told_for timestamptz;
ALTER TABLE public.rental_listings ADD COLUMN IF NOT EXISTS end_told_stage smallint;

CREATE OR REPLACE FUNCTION public.rentals_listing_end_notices()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  l record;
  v_today date := public.shop_local_today();
  v_day date;
  v_stage smallint;
  v_sent integer := 0;
BEGIN
  FOR l IN
    SELECT rl.id, rl.owner_id, rl.headline, rl.expires_at, rl.end_told_for, rl.end_told_stage
      FROM public.rental_listings rl
     WHERE rl.status = 'live' AND rl.expires_at > now() - interval '1 day' AND rl.expires_at < now() + interval '4 days'
     FOR UPDATE SKIP LOCKED
  LOOP
    CONTINUE WHEN NOT public.feature_enabled_for_user('rentals', l.owner_id);
    v_day := (l.expires_at AT TIME ZONE 'America/Chicago')::date;
    v_stage := CASE WHEN v_day <= v_today THEN 2 WHEN v_day <= v_today + 3 THEN 1 END;
    CONTINUE WHEN v_stage IS NULL
      OR (l.end_told_for IS NOT DISTINCT FROM l.expires_at AND l.end_told_stage >= v_stage);
    UPDATE public.rental_listings SET end_told_for = expires_at, end_told_stage = v_stage WHERE id = l.id;
    PERFORM public.rentals_notify(l.owner_id,
      CASE v_stage WHEN 2 THEN 'Last day for your listing' ELSE 'Your listing ends soon' END,
      '"' || l.headline || '" stops showing ' || CASE v_stage WHEN 2 THEN 'today' ELSE to_char(v_day, 'FMDy, FMMon FMDD') END
        || '. Tap Renew to show it for 30 more days.',
      '/rentals/listings/' || l.id::text || '/edit', true);
    v_sent := v_sent + 1;
  END LOOP;
  RETURN v_sent;
END;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_listing_end_notices() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rentals_listing_end_notices() TO service_role;

DO $migrate$
DECLARE
  r        record;
  v_def    text;
  v_new    text;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      (10, 'public.rentals_browse_listings(text, numeric, integer, integer, integer)',
$p$     AND (p_city IS NULL OR btrim(p_city) = '' OR lower(rp.city) = lower(btrim(p_city)) OR rp.zip_code = btrim(p_city))
$p$,
$q$     AND public.rentals_place_matches(p_city, rp.city, rp.zip_code) -- CHANGED 20261228141833 (HOM-20)
$q$),
      (20, 'public.rentals_browse_listings(text, numeric, integer, integer, integer)',
$p$     AND (p_max_rent_cents IS NULL OR l.rent_cents <= p_max_rent_cents)
$p$,
$q$     AND (p_max_rent_cents IS NULL OR public.rentals_monthly_cents(l.rent_cents, l.rent_frequency) <= p_max_rent_cents) -- CHANGED 20261228141833 (HOM-19)
$q$),
      (30, 'public.rentals_browse_sale_listings(text, numeric, bigint, integer, integer)',
$p$     AND (p_city IS NULL OR btrim(p_city) = '' OR lower(rp.city) = lower(btrim(p_city)) OR rp.zip_code = btrim(p_city))
$p$,
$q$     AND public.rentals_place_matches(p_city, rp.city, rp.zip_code) -- CHANGED 20261228141833 (HOM-20)
$q$),
      (40, 'public.rentals_set_saved_home(uuid, boolean)',
$p$(SELECT count(*) FROM public.saved_homes WHERE user_id = v_uid) >= 100$p$,
$q$(SELECT count(*) FROM public.saved_homes s WHERE s.user_id = v_uid AND public.rentals_listing_visible(s.listing_id)) >= 100$q$),
      (50, 'public.rentals_lease_sign(uuid, timestamp with time zone, text, text, boolean, text[])',
$p$  SELECT * INTO v_t FROM public.rental_tenancies WHERE id = v_l.tenancy_id;
  PERFORM public.rentals_notify(v_t.landlord_id, 'Lease signed',$p$,
$q$  SELECT * INTO v_t FROM public.rental_tenancies WHERE id = v_l.tenancy_id;
  -- CHANGED 20261228141833 (HOM-27, owner answer 64): a home with a signed lease is not for rent any more.
  UPDATE public.rental_listings SET status = 'leased', updated_at = now()
   WHERE unit_id = v_t.unit_id AND kind = 'rent' AND status IN ('live', 'paused');
  PERFORM public.rentals_notify(v_t.landlord_id, 'Lease signed',$q$),
      (60, 'public.rentals_rent_sweep()',
$p$  RETURN jsonb_build_object('rent_rows', v_rents, 'late_fees', v_fees, 'reminders', v_reminders, 'skipped', v_skipped);
$p$,
$q$  -- CHANGED 20261228141833 (HOM-27): listings about to end, in their own block so a fault there never stops the rent.
  BEGIN
    v_listings := public.rentals_listing_end_notices();
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.log_cron_defect('rentals_rent_sweep', 'rentals_listing_end_notices', SQLERRM, NULL);
  END;
  RETURN jsonb_build_object('rent_rows', v_rents, 'late_fees', v_fees, 'reminders', v_reminders, 'skipped', v_skipped,
                            'listings_ending', v_listings);
$q$),
      -- First: the variable the block above uses.
      (55, 'public.rentals_rent_sweep()',
$p$  v_skipped integer := 0;
$p$,
$q$  v_skipped integer := 0;
  v_listings integer;
$q$)
    ) AS t(ord, fn, old_text, new_text)
    ORDER BY ord
  LOOP
    IF to_regprocedure(r.fn) IS NULL THEN
      RAISE WARNING 'homes search %: % does not exist, skipped', r.ord, r.fn;
      CONTINUE;
    END IF;
    v_def := pg_get_functiondef(to_regprocedure(r.fn));
    -- Already in (a replay): nothing is written twice.
    CONTINUE WHEN position(r.new_text in v_def) > 0;
    v_new := replace(v_def, r.old_text, r.new_text);
    IF v_new = v_def THEN
      RAISE EXCEPTION 'homes search %: the text to change is not in %', r.ord, r.fn;
    END IF;
    EXECUTE v_new;
  END LOOP;
END
$migrate$;
