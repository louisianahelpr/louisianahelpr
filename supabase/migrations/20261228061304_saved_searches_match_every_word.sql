-- JFI-07 (Jobs find audit 12-27): saved-search alerts and "N new" counts needed the whole phrase exactly as typed, so an
-- alert for "clean garage" never fired for "Clean out a garage" and "mowing" never for "Mow my yard". Every word counts on
-- its own now, in any order and form, in English and Spanish: the rule Browse, the map, the count and /search use
-- (src/lib/jobSearchWords.ts, the source of the word list; edit both together).
--   job_search_stem      one word without its everyday ending
--   job_search_patterns  a query as one regular expression per word, the very strings the TypeScript builds
--   job_search_hits      whether a job's words match every one
-- notify_saved_searches_on_new_job (20261222070101) and saved_search_new_counts (20261221202003) are restated verbatim but
-- for their search lines. Same signatures, same grants. Replay-safe.
-- PROOF: src/test/pglite/jobsFind1227.pglite.mjs.

CREATE OR REPLACE FUNCTION public.job_search_stem(p_word text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE PARALLEL SAFE
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  w text := p_word;
BEGIN
  IF length(w) > 4 AND right(w, 3) = 'ies' THEN w := left(w, -3) || 'y';
  ELSIF length(w) > 3 AND right(w, 1) = 's' AND right(w, 2) <> 'ss' THEN w := left(w, -1);
  END IF;
  IF right(w, 3) = 'ing' AND length(w) > 5 AND left(w, -3) ~ '[aeiouy]' THEN w := left(w, -3);
  ELSIF right(w, 2) = 'ed' AND length(w) > 4 AND right(w, 3) <> 'eed' AND left(w, -2) ~ '[aeiouy]' THEN w := left(w, -2);
  ELSIF length(w) > 3 AND right(w, 1) = 'e' THEN w := left(w, -1);
  END IF;
  IF w ~ '([b-df-hj-np-tv-z])\1$' THEN w := left(w, -1); END IF;
  RETURN w;
END;
$function$;

CREATE OR REPLACE FUNCTION public.job_search_patterns(p_query text)
 RETURNS text[]
 LANGUAGE plpgsql
 IMMUTABLE PARALLEL SAFE
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  -- One meaning a line: SAME_WORDS in src/lib/jobSearchWords.ts.
  c_same constant text[] := ARRAY[
    'clean limpi housekeeping maid',
    'mow mower lawn grass cesped zacate pasto',
    'yard jardin',
    'move mover mudar mudanza',
    'haul acarrear',
    'trash junk garbage debris basura escombro',
    'couch sofa loveseat sillon',
    'furniture mueble',
    'paint pintar pintura',
    'repair fix arreglar reparar',
    'assemble assembly armar ensamblar',
    'plumbing plumber plomero plomeria',
    'electric electrical electrician',
    'roof techo',
    'fence cerca valla',
    'floor piso',
    'concrete cement concreto cemento',
    'weld soldar soldadura',
    'carpentry carpenter carpinter',
    'pressure presion',
    'wash lavar lavado',
    'errand mandado',
    'deliver entrega',
    'pet mascota',
    'dog perro',
    'cat gato',
    'garage garaje cochera',
    'house home casa',
    'kitchen cocina',
    'bathroom bano',
    'window ventana',
    'door puerta',
    'wall pared',
    'tree arbol',
    'leaf leaves hojas',
    'trim podar',
    'hedge bush shrub arbusto',
    'gutter canaleta',
    'pool piscina alberca',
    'faucet grifo',
    'sink fregadero lavabo',
    'toilet inodoro',
    'fridge refrigerator refrigerador nevera',
    'washer lavadora',
    'dryer secadora',
    'appliance electrodomestico',
    'tv television televisor',
    'box caja',
    'bed cama',
    'dresser comoda',
    'table mesa',
    'chair silla',
    'car auto carro coche',
    'truck camion troca',
    'storm hurricane tormenta huracan',
    'party event fiesta evento'
  ];
  c_small constant text[] := ARRAY['a', 'an', 'the', 'my', 'our', 'your', 'and', 'or', 'of', 'for', 'to', 'in', 'on', 'at', 'with', 'me', 'i', 'some', 'un', 'una', 'el', 'la', 'los', 'las', 'mi', 'mis', 'su', 'y', 'o', 'de', 'del', 'para', 'por', 'en', 'con'];
  v_words text[];
  v_telling text[];
  v_word text;
  v_stem text;
  v_stems text[];
  v_form text;
  v_forms text[];
  v_line text;
  v_key text;
  v_in boolean;
  v_out text[] := ARRAY[]::text[];
BEGIN
  -- Null: nothing was typed. An empty array: only marks were ("!!"), and nothing matches those.
  IF btrim(COALESCE(p_query, '')) = '' THEN RETURN NULL; END IF;
  -- The first 200 characters and 40 letters of a word: this runs inside the write that marks a job paid, and a
  -- 10,000-letter word made an expression that takes seconds. Every accent is dropped (NFD, then the marks), as fold()
  -- does in the TypeScript: a fixed list of letters split "dọn dẹp" into single letters.
  SELECT array_agg(d.w ORDER BY d.n) INTO v_words
    FROM (SELECT left(t.w, 40) AS w, min(t.n) AS n
            FROM regexp_split_to_table(
                   lower(regexp_replace(normalize(left(p_query, 200), NFD), '[\u0300-\u036f]', '', 'g')),
                   '[^a-z0-9]+') WITH ORDINALITY AS t(w, n)
           WHERE t.w <> '' GROUP BY left(t.w, 40)) d;
  IF v_words IS NULL THEN RETURN v_out; END IF;
  SELECT array_agg(u.w ORDER BY u.n) INTO v_telling FROM unnest(v_words) WITH ORDINALITY AS u(w, n) WHERE NOT (u.w = ANY (c_small));
  FOREACH v_word IN ARRAY (COALESCE(v_telling, v_words))[1:6] LOOP
    v_stem := public.job_search_stem(v_word);
    v_stems := ARRAY[v_stem];
    FOREACH v_line IN ARRAY c_same LOOP
      v_in := false;
      FOREACH v_key IN ARRAY string_to_array(v_line, ' ') LOOP
        v_in := v_in OR public.job_search_stem(v_key) = v_stem OR (length(v_key) > 3 AND starts_with(v_word, v_key));
      END LOOP;
      IF v_in THEN
        FOREACH v_key IN ARRAY string_to_array(v_line, ' ') LOOP
          v_stems := v_stems || public.job_search_stem(v_key);
        END LOOP;
      END IF;
    END LOOP;
    v_forms := CASE WHEN length(v_word) < 4 THEN ARRAY[public.job_search_loose(v_word)] ELSE ARRAY[]::text[] END;
    FOREACH v_stem IN ARRAY v_stems LOOP
      v_form := CASE
        WHEN length(v_stem) < 2 THEN NULL
        WHEN length(v_stem) > 3 AND right(v_stem, 1) = 'y' THEN public.job_search_loose(left(v_stem, -1)) || '(y|ie)'
        WHEN length(v_stem) > 3 THEN public.job_search_loose(v_stem)
        ELSE public.job_search_loose(v_stem) || right(v_stem, 1) || '?(e|es|s|ed|er|ers|ing|ings)?([^a-z0-9à-ü]|$)'
      END;
      IF v_form IS NOT NULL AND NOT (v_form = ANY (v_forms)) THEN v_forms := v_forms || v_form; END IF;
    END LOOP;
    v_out := v_out || (CASE WHEN length(v_word) < 4 THEN '' ELSE public.job_search_loose(v_word) || '|' END
                       || '(^|[^a-z0-9à-ü])(' || array_to_string(v_forms, '|') || ')');
  END LOOP;
  RETURN v_out;
END;
$function$;

-- The query is folded and the job's words are not, so a letter Spanish puts an accent on matches both ways.
CREATE OR REPLACE FUNCTION public.job_search_loose(p_word text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT replace(replace(replace(replace(replace(replace(p_word,
           'a', '[aá]'), 'e', '[eé]'), 'i', '[ií]'), 'o', '[oó]'), 'u', '[uúü]'), 'n', '[nñ]')
$function$;

-- Every word in the title, the description, the category's shown names, or the town and parish on the card.
CREATE OR REPLACE FUNCTION public.job_search_hits(p_patterns text[], p_title text, p_description text, p_category text, p_location text, p_parish text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE PARALLEL SAFE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT p_patterns IS NULL
      OR (cardinality(p_patterns) > 0
          AND NOT EXISTS (
            SELECT 1 FROM unnest(p_patterns) AS p
             WHERE NOT (COALESCE(p_title ~* p, false) OR COALESCE(p_description ~* p, false)
                        OR COALESCE(p_location ~* p, false) OR COALESCE(p_parish ~* p, false)
                        OR (public.job_category_label(p_category) || CASE p_category
                              WHEN 'moving' THEN ' Moving help' WHEN 'events' THEN ' Event help' WHEN 'declutter_help' THEN ' Declutter help' ELSE '' END) ~* p)))
$function$;

REVOKE ALL ON FUNCTION public.job_search_stem(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.job_search_loose(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.job_search_patterns(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.job_search_hits(text[], text, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.job_search_stem(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.job_search_loose(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.job_search_patterns(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.job_search_hits(text[], text, text, text, text, text) TO service_role;

CREATE OR REPLACE FUNCTION public.notify_saved_searches_on_new_job()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  match_record RECORD;
  v_visible_at TIMESTAMPTZ;
BEGIN
  IF NEW.status <> 'open'
     -- A series visit is re-offered only inside its series (20260927015010):
     -- a vacated visit going accepted -> open while funded fires this
     -- trigger's UPDATE path and must not alert saved searches.
     OR NEW.parent_job_id IS NOT NULL
     OR COALESCE(NEW.payment_status, '') <> ALL (ARRAY['escrow'::text, 'payout_pending'::text, 'released'::text, 'held'::text])
  THEN
    RETURN NEW;
  END IF;

  IF NEW.offered_to_helper_id IS NOT NULL
     AND COALESCE(NEW.direct_offer_status, 'pending') NOT IN ('declined', 'expired')
  THEN
    RETURN NEW;
  END IF;

  IF COALESCE(NEW.is_seed, false) AND public.seed_jobs_hidden_publicly() THEN
    RETURN NEW;
  END IF;

  -- This runs inside the write that marks the job paid: an alert that fails is logged, never the payment refused. A
  -- timeout is not caught by WHEN OTHERS; the length limits (job_search_patterns, the CHECK below) are what stop one.
  BEGIN
  FOR match_record IN
    SELECT
      s.user_id,
      (ARRAY_AGG(s.name ORDER BY s.created_at DESC))[1] AS search_name,
      ARRAY_AGG(s.id)                                   AS matched_search_ids
    FROM public.saved_searches s
    JOIN public.profiles p ON p.user_id = s.user_id
    LEFT JOIN public.notification_preferences np ON np.user_id = s.user_id
    WHERE s.notify_enabled = true
      -- Q2275: one table holds every section's saved searches; only the
      -- Jobs ones match a job.
      AND s.section = 'jobs'
      AND p.email_verified
      AND COALESCE(p.ban_status, 'active') = 'active'
      AND s.user_id <> NEW.customer_id
      -- These rows are type 'job_match'; the category switch is the master
      -- over every saved search. Unset means on.
      AND COALESCE(np.job_matches, true) IS TRUE
      -- Q2275: "Pause all alerts" keeps the searches and stops every alert.
      AND NOT COALESCE(np.saved_searches_paused, false)
      -- A search's category is a Browse group id ("home", the 8 groups Post a
      -- job and the filter sheet share) or, from before the groups, one
      -- category. Either matches through the one rule below.
      AND public.saved_search_category_matches(s.category, NEW.category)
      AND (s.parish IS NULL OR s.parish = NEW.parish)
      -- JOB-016: the take-home the card shows, the figure Browse's price filter checks, never the posted budget.
      AND (s.max_budget IS NULL OR public.job_take_home_whole_dollars(NEW.budget, NEW.urgent_fee, NEW.is_group_job, NEW.helpers_needed, NEW.helper_fee_flat_cents, NEW.helper_fee_percent) <= s.max_budget)
      AND (s.min_budget IS NULL OR public.job_take_home_whole_dollars(NEW.budget, NEW.urgent_fee, NEW.is_group_job, NEW.helpers_needed, NEW.helper_fee_flat_cents, NEW.helper_fee_percent) >= s.min_budget)
      -- JFI-07: every word, in any order and form, as Browse's search reads them. The town is the card's 'City, State',
      -- never the street (JOB-002).
      AND public.job_search_hits(public.job_search_patterns(s.query), NEW.title, NEW.description, NEW.category::text, public.mask_job_location(NEW.location), NEW.parish)
      AND (
        s.location_keyword IS NULL
        OR s.location_keyword ~ '^nearby:'
        OR strpos(lower(COALESCE(NEW.location, '')), lower(s.location_keyword)) > 0
      )
      AND (
        s.radius_miles IS NULL
        -- JOB-009: from where the search was made, else the profile; a job with no pin is placed by its ZIP or parish.
        OR public.saved_search_job_within(s.radius_miles, COALESCE(s.origin_lat, p.latitude), COALESCE(s.origin_lng, p.longitude), p.parish,
                                          NEW.latitude, NEW.longitude, NEW.zip_code, NEW.parish)
      )
      -- JOB-035: no hourly throttle here. A match inside the hour is queued like any other; the sweep holds it and
      -- deliver_saved_search_alert, which owns the throttle, sends the held ones as one notice when the hour ends.
    GROUP BY s.user_id
  LOOP
    -- V-008: queued, never sent here, even when already visible. This
    -- runs inside the funding write; the sweep sends once the job is in
    -- THIS user's feed.
    v_visible_at := public.early_access_visible_at(match_record.user_id, NEW.created_at);
    INSERT INTO public.saved_search_alert_queue (user_id, job_id, notify_at, search_name, matched_search_ids)
    VALUES (match_record.user_id, NEW.id, v_visible_at, match_record.search_name, match_record.matched_search_ids)
    ON CONFLICT (user_id, job_id) DO NOTHING;
  END LOOP;
  EXCEPTION WHEN OTHERS THEN
    BEGIN
      INSERT INTO public.error_logs (severity, message, tags, context)
      VALUES ('error', 'Saved-search alerts not queued for a new job',
              jsonb_build_object('source', 'notify_saved_searches_on_new_job'),
              jsonb_build_object('job_id', NEW.id, 'sqlstate', SQLSTATE, 'error', SQLERRM));
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'notify_saved_searches_on_new_job: alerts for job % not queued, and the error_logs row failed: %', NEW.id, SQLERRM;
    END;
  END;

  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.notify_saved_searches_on_new_job() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_saved_searches_on_new_job() TO service_role;

CREATE OR REPLACE FUNCTION public.saved_search_new_counts()
 RETURNS TABLE(search_id uuid, new_count integer)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT
    s.id,
    CASE s.section
      WHEN 'jobs' THEN (
        SELECT count(*)::integer
          FROM public.open_jobs_browse j
         WHERE j.created_at > COALESCE(s.last_seen_at, s.created_at)
           AND j.customer_id IS DISTINCT FROM s.user_id
           AND NOT EXISTS (SELECT 1 FROM public.user_blocks b
                            WHERE (b.blocker_id = s.user_id AND b.blocked_id = j.customer_id)
                               OR (b.blocker_id = j.customer_id AND b.blocked_id = s.user_id))
           AND public.saved_search_category_matches(s.category, j.category)
           AND (s.parish IS NULL OR s.parish = j.parish)
           -- JOB-016: the take-home the card shows, the figure Browse's price filter checks, never the posted budget.
           AND (s.max_budget IS NULL OR public.job_take_home_whole_dollars(j.budget, j.urgent_fee, j.is_group_job, j.helpers_needed, j.helper_fee_flat_cents, j.helper_fee_percent) <= s.max_budget)
           AND (s.min_budget IS NULL OR public.job_take_home_whole_dollars(j.budget, j.urgent_fee, j.is_group_job, j.helpers_needed, j.helper_fee_flat_cents, j.helper_fee_percent) >= s.min_budget)
           -- JFI-07: the alert's own word rule; the words are worked out once a search (jq), not once a job.
           AND public.job_search_hits(jq.patterns, j.title, j.description, j.category::text, public.mask_job_location(j.location), j.parish)
           AND (s.location_keyword IS NULL OR s.location_keyword ~ '^nearby:'
                OR strpos(lower(COALESCE(j.location, '')), lower(s.location_keyword)) > 0)
           AND (s.radius_miles IS NULL
                -- JOB-009: the alert's distance rule. The Browse view carries no ZIP, so it is read from the job.
                OR public.saved_search_job_within(s.radius_miles, COALESCE(s.origin_lat, p.latitude), COALESCE(s.origin_lng, p.longitude), p.parish,
                                                  j.latitude, j.longitude,
                                                  CASE WHEN j.latitude IS NULL OR j.longitude IS NULL
                                                       THEN (SELECT z.zip_code FROM public.jobs z WHERE z.id = j.id) END, j.parish))
      )
      WHEN 'declutter' THEN (
        SELECT count(*)::integer
          FROM public.declutter_items i
         WHERE i.status = 'live'
           -- BUY-52: new since the last look, or dropped into this search's budget since then.
           AND (i.live_at > COALESCE(s.last_seen_at, s.created_at)
                OR i.id IN (SELECT public.declutter_dropped_into_budget(COALESCE(s.last_seen_at, s.created_at), s.max_budget)))
           AND i.seller_id <> s.user_id
           -- The declutter_items SELECT policy (20261020033623), for the caller:
           AND (SELECT public.feature_enabled_for('declutter'))
           AND NOT public.declutter_seller_hidden(i.seller_id)
           AND (NOT i.is_seed OR NOT (SELECT public.seed_hidden_in_discovery()))
           AND NOT EXISTS (SELECT 1 FROM public.user_blocks b
                            WHERE (b.blocker_id = s.user_id AND b.blocked_id = i.seller_id)
                               OR (b.blocker_id = i.seller_id AND b.blocked_id = s.user_id))
           AND (s.category IS NULL OR s.category = i.category)
           -- DEC-006: the price the buyer sees (fee included), as Browse's price filter reads it.
           AND (s.max_budget IS NULL OR public.declutter_buyer_total_cents(i.current_price_cents) <= s.max_budget * 100)
           AND (s.min_budget IS NULL OR public.declutter_buyer_total_cents(i.current_price_cents) >= s.min_budget * 100)
           -- Declutter Browse's rule (DA-1): every word, in the title, description or category, plurals folded.
           AND public.declutter_search_matches(s.query, i.title, i.description, i.category)
           -- BUY-13: Free, porch pickup, price drops and condition, as Declutter Browse applies them.
           AND (NOT s.free_only OR i.current_price_cents = 0)
           AND (NOT s.drops_only OR (i.sale_mode = 'offers' AND NOT i.drops_stopped AND COALESCE(i.drop_pct, 5) > 0))
           AND (cardinality(s.conditions) = 0 OR i.condition_stars = ANY (s.conditions))
           -- DEC-009: Open to trades, and "How you get it" as one group with porch pickup (Browse's offersWay): an item
           -- offering ANY picked way passes. Porch reads porch_ok; Helpr delivery is open on every paid item; meet up and
           -- seller delivers need the seller's tick, and an older item with no ticks allows every way.
           AND (NOT s.trades_only OR i.accepts_trades)
           AND ((NOT s.porch_only AND cardinality(s.ways) = 0)
                OR (s.porch_only AND i.porch_ok)
                OR ('delivery' = ANY (s.ways) AND i.current_price_cents > 0)
                OR EXISTS (SELECT 1 FROM unnest(s.ways) w
                            WHERE w IN ('meetup', 'seller_delivery') AND (i.handovers IS NULL OR w = ANY (i.handovers))))
           AND (s.radius_miles IS NULL
                OR (COALESCE(s.origin_lat, p.latitude) IS NOT NULL AND COALESCE(s.origin_lng, p.longitude) IS NOT NULL
                    AND public.miles_between(COALESCE(s.origin_lat, p.latitude), COALESCE(s.origin_lng, p.longitude), i.area_lat::numeric, i.area_lng::numeric) <= s.radius_miles))
      )
      ELSE 0
    END
  FROM public.saved_searches s
  LEFT JOIN public.profiles p ON p.user_id = s.user_id
  -- OFFSET 0 keeps this a step of its own; without it the planner folds the call into the count and runs it once a job.
  CROSS JOIN LATERAL (SELECT CASE WHEN s.section = 'jobs' THEN public.job_search_patterns(s.query) END AS patterns OFFSET 0) jq
  WHERE s.user_id = (SELECT auth.uid());
$function$;

REVOKE ALL ON FUNCTION public.saved_search_new_counts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.saved_search_new_counts() TO authenticated, service_role;

-- A search is kept at 200 characters, the length the app cuts it to (SAVED_QUERY_MAX in src/lib/savedSearches.ts).
-- Production on 2026-12-28: 3 rows, none with a query. A long one saved before this deploys is cut first, so it cannot
-- stop the deploy; job_search_patterns reads only its first 200 characters anyway.
UPDATE public.saved_searches SET query = left(query, 200) WHERE char_length(query) > 200;
ALTER TABLE public.saved_searches DROP CONSTRAINT IF EXISTS saved_searches_query_length;
ALTER TABLE public.saved_searches ADD CONSTRAINT saved_searches_query_length CHECK (query IS NULL OR char_length(query) <= 200);
