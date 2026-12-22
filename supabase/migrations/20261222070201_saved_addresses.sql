-- V-324 (audit 12-21): Settings > Saved address only repeated the address of the member's last job, with nothing to add,
-- change or remove. This holds up to four addresses the member keeps themselves; Post a job offers the first one saved
-- before the places of earlier jobs. Louisiana only, like the job form (the state is not stored).
-- Private: the member reads, adds, edits and removes their own rows; nobody else can see them. Deleting the account
-- deletes them (auth.users ON DELETE CASCADE), and Download my data carries them. Replay-safe.
CREATE TABLE IF NOT EXISTS public.saved_addresses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  street text NOT NULL CHECK (char_length(btrim(street)) BETWEEN 1 AND 200),
  city text NOT NULL CHECK (char_length(btrim(city)) BETWEEN 1 AND 100),
  zip text NOT NULL CHECK (zip ~ '^[0-9]{5}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS saved_addresses_user_idx ON public.saved_addresses (user_id, created_at);

ALTER TABLE public.saved_addresses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.saved_addresses FROM PUBLIC, anon, authenticated;
GRANT SELECT, DELETE ON public.saved_addresses TO authenticated;
GRANT INSERT (user_id, street, city, zip) ON public.saved_addresses TO authenticated;
GRANT UPDATE (street, city, zip) ON public.saved_addresses TO authenticated;
GRANT ALL ON public.saved_addresses TO service_role;

DROP POLICY IF EXISTS saved_addresses_read_own ON public.saved_addresses;
CREATE POLICY saved_addresses_read_own ON public.saved_addresses
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS saved_addresses_add_own ON public.saved_addresses;
CREATE POLICY saved_addresses_add_own ON public.saved_addresses
  FOR INSERT TO authenticated WITH CHECK (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS saved_addresses_edit_own ON public.saved_addresses;
CREATE POLICY saved_addresses_edit_own ON public.saved_addresses
  FOR UPDATE TO authenticated USING (user_id = (SELECT auth.uid())) WITH CHECK (user_id = (SELECT auth.uid()));
DROP POLICY IF EXISTS saved_addresses_remove_own ON public.saved_addresses;
CREATE POLICY saved_addresses_remove_own ON public.saved_addresses
  FOR DELETE TO authenticated USING (user_id = (SELECT auth.uid()));

-- At most four, the number of places Post a job offers (SAVED_PLACES_MAX). Two adds at once wait for each other.
CREATE OR REPLACE FUNCTION public.saved_addresses_cap()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $fn$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('saved_addresses:' || NEW.user_id::text, 0));
  IF (SELECT count(*) FROM public.saved_addresses a WHERE a.user_id = NEW.user_id) >= 4 THEN
    RAISE EXCEPTION 'You can save up to 4 addresses. Remove one to add another.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END
$fn$;
REVOKE ALL ON FUNCTION public.saved_addresses_cap() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS saved_addresses_cap ON public.saved_addresses;
CREATE TRIGGER saved_addresses_cap BEFORE INSERT ON public.saved_addresses
  FOR EACH ROW EXECUTE FUNCTION public.saved_addresses_cap();

-- A banned account can't add or change one; it can still remove its own (scripts/ci/ban-gate-coverage.sql).
DROP TRIGGER IF EXISTS trg_ban_gate_saved_addresses_insert ON public.saved_addresses;
CREATE TRIGGER trg_ban_gate_saved_addresses_insert BEFORE INSERT ON public.saved_addresses
  FOR EACH ROW EXECUTE FUNCTION public.enforce_ban_gate();
DROP TRIGGER IF EXISTS trg_ban_gate_saved_addresses_update ON public.saved_addresses;
CREATE TRIGGER trg_ban_gate_saved_addresses_update BEFORE UPDATE ON public.saved_addresses
  FOR EACH ROW EXECUTE FUNCTION public.enforce_ban_gate();

-- Every member table carries the same write gate.
DO $do$
BEGIN
  IF to_regprocedure('public.attach_unconfirmed_email_gate()') IS NOT NULL THEN
    PERFORM public.attach_unconfirmed_email_gate();
  END IF;
END
$do$;

-- Download my data: the member's own saved addresses. The live body is rewritten in place (the form the guards replay,
-- scripts/lib/functionRewrites.mjs), so a later version of the function is never rolled back by this file.
DO $do$
DECLARE
  r record;
  v_def text;
  v_new text;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      (1, 'export_my_data', $p$v_out := v_out \|\| v_t; v_t := jsonb_build_object\('shop_item_variants',$p$,
       $q$v_out := v_out || v_t; v_t := jsonb_build_object('saved_addresses', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.id), '[]'::jsonb) FROM public.saved_addresses t
      WHERE t.user_id = v_uid));
  \&$q$, '')
    ) AS x(ord, fn, pattern, replacement, flags) ORDER BY ord
  LOOP
    SELECT pg_get_functiondef(p.oid) INTO v_def FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname = r.fn LIMIT 1;
    CONTINUE WHEN v_def IS NULL OR position('saved_addresses' IN v_def) > 0;
    v_new := regexp_replace(v_def, r.pattern, r.replacement, r.flags);
    IF v_new = v_def THEN
      RAISE EXCEPTION 'saved_addresses: % has no shop_item_variants section to follow', r.fn;
    END IF;
    EXECUTE v_new;
  END LOOP;
END
$do$;
