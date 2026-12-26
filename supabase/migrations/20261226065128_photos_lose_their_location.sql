-- SEC-03 (audit 2026-12-25): 17 public profile and work photos of 12 members still held the GPS position where they
-- were taken. Two paths let them through: complete-signup stored the sign-up photo's bytes as they came (8 photos, 9 to
-- 25 October), and the work photos went up raw until FTU-1408 on 2026-12-03 (9 photos, 13 to 23 October). The app cleans
-- photos in the browser now, but storage keeps whatever bytes it is sent, so an old app version could still do it.
--
-- Storage has no step where the server can change a file before keeping it, so this has three parts:
--   1. photo-upload (edge function) is the way in: it cleans the photo, THEN stores it. It asks photo_upload_allowed AS
--      THE MEMBER, so storage's own row level security still decides who may write where.
--   2. Whatever reaches storage any other way is queued by a trigger on storage.objects and cleaned within seconds by
--      photo-clean. Until then a file in a PRIVATE bucket is readable only by the person who added it.
--   3. A PUBLIC bucket's address cannot be held back, so there a member's straight-to-storage photo is refused instead,
--      once photo_upload_door.closed_at is set. It starts OPEN so that nothing breaks between this migration and the
--      app that uses photo-upload; the lead closes it after that app is live (one UPDATE, in the commit message).
--      A video still goes straight to storage (up to 50 MB, too big for the function) and is cleaned by part 2.
--
-- shop-digital is left out of the queue: a file a shop sells is cleaned by its own confirm step, which records its size.
--
-- The CI replay image carries storage's 2021 tables, with no version or owner_id column on storage.objects, so the
-- triggers read those through to_jsonb and every function that names them is plpgsql (checked when run, not here).
--
-- REPLAY-SAFETY: IF NOT EXISTS / OR REPLACE / DROP ... IF EXISTS; the door row is ON CONFLICT DO NOTHING, so a replay
-- never opens a door that was closed.

-- ── The queue ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.photo_clean_queue (
  bucket_id text NOT NULL,
  name text NOT NULL,
  -- storage's own id for these bytes; it changes on every write to the same path.
  version text,
  -- the version this write took the place of; NULL when the path was empty.
  replaced_version text,
  -- the last write came from the server (photo-clean, photo-upload, sign-up), not from the member.
  by_server boolean NOT NULL DEFAULT false,
  queued_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket_id, name)
);
COMMENT ON TABLE public.photo_clean_queue IS
  'Photos and videos in storage whose location data has not been checked yet (SEC-03). Emptied by the photo-clean edge function.';
ALTER TABLE public.photo_clean_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.photo_clean_queue FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.photo_clean_queue TO service_role;

-- ── The door to the public buckets ──────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.photo_upload_door (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  closed_at timestamptz
);
COMMENT ON TABLE public.photo_upload_door IS
  'closed_at set: a member''s photo reaches a public bucket only through the photo-upload edge function (SEC-03).';
ALTER TABLE public.photo_upload_door ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.photo_upload_door FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.photo_upload_door TO service_role;
INSERT INTO public.photo_upload_door (id, closed_at) VALUES (true, NULL) ON CONFLICT (id) DO NOTHING;

-- ── A photo the server writes back is still the member's ───────────────────
-- Storage leaves a file with no owner when the service role writes over it, and the owner is read by the proof-photos
-- policies and by every "add this photo" function (declutter_add_item_photo, shops_add_item_photo, rentals_add_listing_
-- photo ...). Kept in the same statement, so there is no moment when a photo being cleaned belongs to nobody.
CREATE OR REPLACE FUNCTION public.photo_keep_owner()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_kept boolean := NEW.owner IS NULL AND OLD.owner IS NOT NULL
    AND to_jsonb(NEW) ->> 'version' IS DISTINCT FROM to_jsonb(OLD) ->> 'version';
BEGIN
  IF v_kept THEN
    NEW := jsonb_populate_record(NEW, jsonb_build_object('owner', OLD.owner, 'owner_id', OLD.owner::text));
  END IF;
  -- photo_clean_enqueue runs right after this for the same row and reads it: a server write, though it has an owner.
  PERFORM set_config('app.photo_server_write', CASE WHEN v_kept THEN 'yes' ELSE '' END, true);
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.photo_keep_owner() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS photo_keep_owner ON storage.objects;
CREATE TRIGGER photo_keep_owner
  BEFORE UPDATE ON storage.objects
  FOR EACH ROW EXECUTE FUNCTION public.photo_keep_owner();

-- ── Every image and video written to storage is queued, and photo-clean is called at once ───────────────────────────
CREATE OR REPLACE FUNCTION public.photo_clean_enqueue()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_type text := COALESCE(NEW.metadata ->> 'mimetype', '');
  v_version text := to_jsonb(NEW) ->> 'version';
  v_replaced text;
  v_server boolean := NEW.owner IS NULL;
  v_url text;
  v_key text;
BEGIN
  IF NEW.bucket_id = 'shop-digital'
     OR v_type NOT SIMILAR TO '(image|video)/%'
     OR v_type LIKE 'image/svg%' THEN
    RETURN NULL;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    v_replaced := to_jsonb(OLD) ->> 'version';
    -- Only new bytes, or a move to another bucket; a changed owner or access time is neither.
    IF v_version IS NOT DISTINCT FROM v_replaced AND NEW.bucket_id IS NOT DISTINCT FROM OLD.bucket_id THEN
      RETURN NULL;
    END IF;
    v_server := v_server OR current_setting('app.photo_server_write', true) = 'yes';
  END IF;
  -- Not wrapped: a photo that cannot be queued would stay public with its location, so its upload fails instead.
  INSERT INTO public.photo_clean_queue AS q (bucket_id, name, version, replaced_version, by_server)
  VALUES (NEW.bucket_id, NEW.name, v_version, v_replaced, v_server)
  ON CONFLICT (bucket_id, name) DO UPDATE
    SET version = EXCLUDED.version, replaced_version = EXCLUDED.replaced_version, by_server = EXCLUDED.by_server,
        -- photo-clean's own write keeps that run's claim; a member's new file is due at once.
        claimed_at = CASE WHEN EXCLUDED.by_server THEN q.claimed_at END,
        attempts = 0, queued_at = now();
  BEGIN
    SELECT decrypted_secret INTO v_url FROM vault.decrypted_secrets WHERE name = 'supabase_url' LIMIT 1;
    SELECT decrypted_secret INTO v_key FROM vault.decrypted_secrets WHERE name = 'service_role_key' LIMIT 1;
    IF v_url IS NOT NULL AND v_key IS NOT NULL THEN
      PERFORM net.http_post(
        url := v_url || '/functions/v1/photo-clean',
        headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
        body := '{}'::jsonb,
        timeout_milliseconds := 90000);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    -- The photo is queued, so the 10-minute cron still cleans it; a lost call is logged where ops reads.
    PERFORM public.log_cron_defect('photo_clean_enqueue', 'call', SQLERRM, jsonb_build_object('bucket', NEW.bucket_id));
  END;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.photo_clean_enqueue() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS photo_clean_enqueue ON storage.objects;
CREATE TRIGGER photo_clean_enqueue
  AFTER INSERT OR UPDATE ON storage.objects
  FOR EACH ROW EXECUTE FUNCTION public.photo_clean_enqueue();

-- ── What photo-clean asks ───────────────────────────────────────────────────
-- Claims the next one. A claim older than 5 minutes (a run that died, or storage did not answer) is handed out again. After
-- 5 tries ops is told, once, and the file is tried every hour for as long as it is there: a private one stays hidden
-- until it is clean, so giving up would hide it for good. The file tried the fewest times goes first, so one that stops the
-- cleaner each time does not hold up a good one.
CREATE OR REPLACE FUNCTION public.photo_clean_due(p_limit integer DEFAULT 1)
RETURNS TABLE (bucket_id text, name text, version text, mimetype text, cache_control text, attempts integer)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
#variable_conflict use_column
DECLARE
  r record;
BEGIN
  -- Deleted before it was looked at: nothing left to clean.
  DELETE FROM public.photo_clean_queue q
   WHERE NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = q.bucket_id AND o.name = q.name);
  FOR r IN
    -- 6 says ops was told; the next try makes it 7.
    UPDATE public.photo_clean_queue q SET attempts = 6
     WHERE q.attempts = 5 AND q.claimed_at <= now() - interval '5 minutes'
    RETURNING q.bucket_id, q.name
  LOOP
    PERFORM public.log_cron_defect('photo-clean', r.bucket_id || '/' || r.name,
      'location data not checked after 5 tries', jsonb_build_object('bucket', r.bucket_id));
  END LOOP;
  RETURN QUERY
  WITH pick AS (
    SELECT q.bucket_id AS b, q.name AS n
      FROM public.photo_clean_queue q
     WHERE q.claimed_at IS NULL
        OR q.claimed_at <= now() - CASE WHEN q.attempts < 5 THEN interval '5 minutes' ELSE interval '1 hour' END
     ORDER BY q.attempts, q.queued_at
     LIMIT LEAST(GREATEST(COALESCE(p_limit, 1), 1), 50)
       FOR UPDATE OF q SKIP LOCKED
  ), claimed AS (
    UPDATE public.photo_clean_queue q SET claimed_at = now(), attempts = q.attempts + 1
      FROM pick WHERE q.bucket_id = pick.b AND q.name = pick.n
    RETURNING q.bucket_id AS b, q.name AS n, q.version AS v, q.attempts AS a
  )
  SELECT c.b, c.n, c.v, o.metadata ->> 'mimetype', o.metadata ->> 'cacheControl', c.a
    FROM claimed c JOIN storage.objects o ON o.bucket_id = c.b AND o.name = c.n;
END;
$fn$;
REVOKE ALL ON FUNCTION public.photo_clean_due(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.photo_clean_due(integer) TO service_role;

-- Right before photo-clean writes: are these still the bytes it read?
CREATE OR REPLACE FUNCTION public.photo_clean_still_due(p_bucket text, p_name text, p_version text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  RETURN EXISTS (SELECT 1 FROM storage.objects o
                  WHERE o.bucket_id = p_bucket AND o.name = p_name AND o.version IS NOT DISTINCT FROM p_version);
END;
$fn$;
REVOKE ALL ON FUNCTION public.photo_clean_still_due(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.photo_clean_still_due(text, text, text) TO service_role;

-- p_version: the bytes it read. p_rewritten: it wrote the cleaned file back over them.
CREATE OR REPLACE FUNCTION public.photo_clean_done(p_bucket text, p_name text, p_version text, p_rewritten boolean)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  q public.photo_clean_queue%ROWTYPE;
BEGIN
  SELECT * INTO q FROM public.photo_clean_queue x WHERE x.bucket_id = p_bucket AND x.name = p_name FOR UPDATE;
  IF NOT FOUND THEN RETURN 'ok'; END IF;
  IF p_rewritten AND q.version IS DISTINCT FROM p_version AND q.replaced_version IS NULL THEN
    -- The write landed on an empty path: the member had deleted the photo in between.
    DELETE FROM public.photo_clean_queue x WHERE x.bucket_id = p_bucket AND x.name = p_name;
    RETURN 'deleted_meanwhile';
  END IF;
  IF (CASE WHEN p_rewritten THEN q.replaced_version ELSE q.version END) IS DISTINCT FROM p_version THEN
    -- Someone wrote to this path meanwhile, so what is there now has not been looked at.
    UPDATE public.photo_clean_queue x SET claimed_at = NULL WHERE x.bucket_id = p_bucket AND x.name = p_name;
    RETURN 'replaced';
  END IF;
  DELETE FROM public.photo_clean_queue x WHERE x.bucket_id = p_bucket AND x.name = p_name;
  RETURN 'ok';
END;
$fn$;
REVOKE ALL ON FUNCTION public.photo_clean_done(text, text, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.photo_clean_done(text, text, text, boolean) TO service_role;

-- ── What photo-upload asks ──────────────────────────────────────────────────
-- Would storage let the CALLER write this file? SECURITY INVOKER: the insert below runs as them, under every policy on
-- storage.objects (own folder, party to the job, ban, unconfirmed email), and is ALWAYS rolled back.
CREATE OR REPLACE FUNCTION public.photo_upload_allowed(
  p_bucket text, p_name text, p_upsert boolean, p_mimetype text, p_size bigint)
RETURNS text
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_meta jsonb := jsonb_build_object('mimetype', p_mimetype, 'size', p_size, 'contentLength', p_size);
  v_n integer;
BEGIN
  IF v_uid IS NULL THEN RETURN 'denied'; END IF;
  BEGIN
    -- photo-upload is the door, so the closed-door policy lets this question through. Undone with the block.
    PERFORM set_config('app.photo_door', 'photo-upload', true);
    BEGIN
      INSERT INTO storage.objects (bucket_id, name, owner, owner_id, metadata)
      VALUES (p_bucket, p_name, v_uid, v_uid::text, v_meta);
    EXCEPTION WHEN unique_violation THEN
      -- The insert policies passed (they are checked first) and the path is taken.
      IF NOT p_upsert THEN RETURN 'exists'; END IF;
      UPDATE storage.objects o SET metadata = v_meta WHERE o.bucket_id = p_bucket AND o.name = p_name;
      GET DIAGNOSTICS v_n = ROW_COUNT;
      IF v_n <> 1 THEN RETURN 'denied'; END IF;
    END;
    RAISE EXCEPTION USING ERRCODE = 'PTUOK', MESSAGE = 'rolled back on purpose';
  EXCEPTION
    WHEN SQLSTATE 'PTUOK' THEN RETURN 'ok';
    WHEN insufficient_privilege OR foreign_key_violation THEN RETURN 'denied';
  END;
END;
$fn$;
REVOKE ALL ON FUNCTION public.photo_upload_allowed(text, text, boolean, text, bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.photo_upload_allowed(text, text, boolean, text, bigint) TO authenticated;

-- After photo-upload stored the cleaned bytes: the member owns the file, and it needs no second look. If the member's own
-- straight-to-storage upload landed on the same path since, that one stays queued.
CREATE OR REPLACE FUNCTION public.photo_upload_stored(p_bucket text, p_name text, p_owner uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
BEGIN
  UPDATE storage.objects o SET owner = p_owner, owner_id = p_owner::text
   WHERE o.bucket_id = p_bucket AND o.name = p_name AND o.owner IS NULL;
  DELETE FROM public.photo_clean_queue q WHERE q.bucket_id = p_bucket AND q.name = p_name AND q.by_server;
END;
$fn$;
REVOKE ALL ON FUNCTION public.photo_upload_stored(text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.photo_upload_stored(text, text, uuid) TO service_role;

-- ── The two storage rules ───────────────────────────────────────────────────
-- Private buckets only. Hiding a file in a public bucket hides nothing (its address answers everyone), and it would keep a
-- new member from replacing their sign-up photo: the server wrote that one, so while it is queued it has no owner.
CREATE OR REPLACE FUNCTION public.photo_waits_for_cleaning(p_bucket text, p_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT p_bucket IS NULL OR p_name IS NULL
      OR EXISTS (SELECT 1 FROM public.photo_clean_queue q
                  WHERE q.bucket_id = p_bucket AND q.name = p_name
                    AND NOT EXISTS (SELECT 1 FROM storage.buckets b WHERE b.id = q.bucket_id AND b.public));
$fn$;
REVOKE ALL ON FUNCTION public.photo_waits_for_cleaning(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.photo_waits_for_cleaning(text, text) TO authenticated, service_role;

-- TRUE: this is a member's photo going straight into a public bucket while the door is closed. A write that does not say
-- it is a video is treated as a photo.
CREATE OR REPLACE FUNCTION public.photo_direct_upload_refused(p_bucket text, p_metadata jsonb)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT p_bucket IS NULL
      OR (EXISTS (SELECT 1 FROM public.photo_upload_door d WHERE d.closed_at <= now())
          AND EXISTS (SELECT 1 FROM storage.buckets b WHERE b.id = p_bucket AND b.public)
          AND COALESCE(p_metadata ->> 'mimetype', '') NOT LIKE 'video/%'
          AND COALESCE(current_setting('app.photo_door', true), '') <> 'photo-upload');
$fn$;
REVOKE ALL ON FUNCTION public.photo_direct_upload_refused(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.photo_direct_upload_refused(text, jsonb) TO authenticated, service_role;

DROP POLICY IF EXISTS "photo not cleaned yet: only its uploader reads it" ON storage.objects;
CREATE POLICY "photo not cleaned yet: only its uploader reads it" ON storage.objects
  AS RESTRICTIVE FOR SELECT TO authenticated
  USING (owner = (SELECT auth.uid()) OR NOT public.photo_waits_for_cleaning(bucket_id, name));

DROP POLICY IF EXISTS "public photos go through photo-upload: insert" ON storage.objects;
CREATE POLICY "public photos go through photo-upload: insert" ON storage.objects
  AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (NOT public.photo_direct_upload_refused(bucket_id, metadata));

DROP POLICY IF EXISTS "public photos go through photo-upload: update" ON storage.objects;
CREATE POLICY "public photos go through photo-upload: update" ON storage.objects
  AS RESTRICTIVE FOR UPDATE TO authenticated
  USING (true)
  WITH CHECK (NOT public.photo_direct_upload_refused(bucket_id, metadata));

-- ── The backstop ────────────────────────────────────────────────────────────
-- These six minutes are ones with room under the connection budget (cronStartsSpreadAcrossMinutes.test.ts).
DO $do$
BEGIN
  IF to_regclass('public.cron_work_expectations') IS NOT NULL THEN
    INSERT INTO public.cron_work_expectations (jobname, expected_max_gap, note, work_visibility, work_exempt_reason)
    VALUES ('photo-clean', interval '1 hour',
            'SEC-03: every 10 minutes, takes the location out of photos and videos that reached storage without photo-upload.',
            'exempt',
            'Each upload calls it at once and photo-upload cleans most photos first, so a run with nothing due is the healthy state.')
    ON CONFLICT (jobname) DO UPDATE SET expected_max_gap = EXCLUDED.expected_max_gap, note = EXCLUDED.note,
      work_visibility = EXCLUDED.work_visibility, work_exempt_reason = EXCLUDED.work_exempt_reason;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    PERFORM cron.schedule('photo-clean', '2,11,20,32,40,50 * * * *', $c$SELECT public.cron_http_tag(q.request_id, 'photo-clean')
  FROM (
      SELECT net.http_post(timeout_milliseconds := 90000,
        url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'supabase_url' LIMIT 1)
               || '/functions/v1/photo-clean',
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'service_role_key' LIMIT 1)
        ),
        body := '{}'::jsonb
      )
) AS q(request_id);$c$);
  END IF;
END
$do$;

-- Q807: every public table carries the unconfirmed-email statement gate.
DO $do$
BEGIN
  IF to_regprocedure('public.attach_unconfirmed_email_gate()') IS NOT NULL THEN
    PERFORM public.attach_unconfirmed_email_gate();
  END IF;
END
$do$;
