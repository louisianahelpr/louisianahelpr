-- VD-10 (owner OK 2026-12-11 11 PM, "$1 a day or $5 for 7 days"): BUMP, a paid boost for a Declutter listing.
-- The seller picks 1 day for $1 or 7 days for $5 in Manage listing; while bumped_until is in the future the listing
-- sorts to the top of Browse and search, and the seller reads "Bumped until <date>".
--
-- Layers:
--   * declutter_items.bumped_until: readable like the other browse columns (anon gets the column grant; authenticated
--     already reads the table). Nobody writes it directly: authenticated has no UPDATE on declutter_items, and the
--     only writer is declutter_bump_paid below (service role, from the Stripe webhook).
--   * declutter_bumps: one row per payment attempt. RLS: the seller reads their own rows; no member writes.
--   * declutter_bump_start (member): the seller of a live listing opens an attempt. The price is decided HERE from
--     the days (1 -> 100 cents, 7 -> 500 cents), never taken from the request.
--   * declutter_bump_attach / declutter_bump_paid (service role only): declutter-bump records the Stripe page, the
--     webhook marks it paid ONCE and extends the bump from the later of now and the current bumped_until.
-- Ships ON for everyone (owner, no tester switch). Charges real money (owner 2026-12-11 11:35 PM, "Yes, charge real
-- money"); the edge function picks the caller's Stripe mode, and the price is always the one decided here.
-- Replay-safe: IF NOT EXISTS / CREATE OR REPLACE / DROP POLICY IF EXISTS throughout.

ALTER TABLE public.declutter_items ADD COLUMN IF NOT EXISTS bumped_until timestamptz;
GRANT SELECT (bumped_until) ON public.declutter_items TO anon;

CREATE TABLE IF NOT EXISTS public.declutter_bumps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id uuid REFERENCES public.declutter_items(id) ON DELETE SET NULL,
  seller_id uuid NOT NULL,
  attempt_id uuid NOT NULL UNIQUE,
  days integer NOT NULL CHECK (days IN (1, 7)),
  amount_cents integer NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid')),
  stripe_session_id text UNIQUE,
  paid_at timestamptz,
  bumped_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT declutter_bumps_price CHECK ((days = 1 AND amount_cents = 100) OR (days = 7 AND amount_cents = 500))
);
CREATE INDEX IF NOT EXISTS declutter_bumps_item_idx ON public.declutter_bumps (item_id);
CREATE INDEX IF NOT EXISTS declutter_bumps_seller_idx ON public.declutter_bumps (seller_id);

ALTER TABLE public.declutter_bumps ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.declutter_bumps FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.declutter_bumps TO authenticated;
DROP POLICY IF EXISTS declutter_bumps_seller_reads ON public.declutter_bumps;
CREATE POLICY declutter_bumps_seller_reads ON public.declutter_bumps
  FOR SELECT TO authenticated USING (seller_id = (SELECT auth.uid()));

-- The price of a bump, one place in SQL (the client shows the same two choices: src/lib/declutter/bump.ts).
CREATE OR REPLACE FUNCTION public.declutter_bump_price_cents(p_days integer)
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = public AS $fn$
  SELECT CASE p_days WHEN 1 THEN 100 WHEN 7 THEN 500 END
$fn$;
REVOKE ALL ON FUNCTION public.declutter_bump_price_cents(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_bump_price_cents(integer) TO authenticated, service_role;

-- The seller opens a bump attempt on their own live listing. One row per attempt id (a retry of the same tap is the
-- same row, a new tap a new one); an attempt id owned by someone else is refused, never read back.
CREATE OR REPLACE FUNCTION public.declutter_bump_start(p_item_id uuid, p_days integer, p_attempt_id uuid)
RETURNS TABLE (bump_id uuid, amount_cents integer, days integer, title text, status text, stripe_session_id text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  v_uid uuid := auth.uid();
  v_item public.declutter_items;
  v_row public.declutter_bumps;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '42501'; END IF;
  -- A restricted account pays for nothing (lh-authz-rls review 12-11 #2).
  IF public.is_caller_banned() THEN RAISE EXCEPTION 'account_restricted' USING ERRCODE = '42501'; END IF;
  IF p_days IS NULL OR p_days NOT IN (1, 7) THEN RAISE EXCEPTION 'invalid_bump_days' USING ERRCODE = '22023'; END IF;
  IF p_attempt_id IS NULL THEN RAISE EXCEPTION 'invalid_bump_attempt' USING ERRCODE = '22023'; END IF;
  SELECT * INTO v_item FROM public.declutter_items i WHERE i.id = p_item_id;
  IF NOT FOUND OR v_item.seller_id IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404';
  END IF;
  -- A listing hidden from buyers (seller_hidden) would be paid for and seen by nobody (lh-authz-rls review #3).
  IF v_item.status <> 'live' OR v_item.seller_hidden IS TRUE THEN RAISE EXCEPTION 'bump_not_live' USING ERRCODE = '22023'; END IF;
  SELECT * INTO v_row FROM public.declutter_bumps b WHERE b.attempt_id = p_attempt_id;
  IF FOUND THEN
    -- Someone else's attempt id answers like a missing listing, so it never confirms the id exists (review #2).
    IF v_row.seller_id <> v_uid THEN RAISE EXCEPTION 'item_not_found' USING ERRCODE = 'PT404'; END IF;
    IF v_row.item_id IS DISTINCT FROM p_item_id OR v_row.days <> p_days THEN
      RAISE EXCEPTION 'invalid_bump_attempt' USING ERRCODE = '22023';
    END IF;
  ELSE
    INSERT INTO public.declutter_bumps (item_id, seller_id, attempt_id, days, amount_cents)
    VALUES (p_item_id, v_uid, p_attempt_id, p_days, public.declutter_bump_price_cents(p_days))
    RETURNING * INTO v_row;
  END IF;
  RETURN QUERY SELECT v_row.id, v_row.amount_cents, v_row.days, v_item.title, v_row.status, v_row.stripe_session_id;
END
$fn$;
REVOKE ALL ON FUNCTION public.declutter_bump_start(uuid, integer, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_bump_start(uuid, integer, uuid) TO authenticated;

-- declutter-bump records the page it opened. TRUE when this row now holds that page; FALSE when it holds another.
CREATE OR REPLACE FUNCTION public.declutter_bump_attach(p_bump_id uuid, p_session_id text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE v_n integer;
BEGIN
  IF p_bump_id IS NULL OR p_session_id IS NULL THEN RETURN false; END IF;
  UPDATE public.declutter_bumps SET stripe_session_id = p_session_id
   WHERE id = p_bump_id AND status = 'pending' AND (stripe_session_id IS NULL OR stripe_session_id = p_session_id);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n = 1;
END
$fn$;
REVOKE ALL ON FUNCTION public.declutter_bump_attach(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_bump_attach(uuid, text) TO service_role;

-- The webhook: the page was paid. Marks the row paid ONCE and extends the listing's bump from the later of now and
-- its current bumped_until. Answers: paid | already | unknown | session_mismatch | amount_mismatch | item_gone.
CREATE OR REPLACE FUNCTION public.declutter_bump_paid(p_bump_id uuid, p_session_id text, p_amount_cents integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $fn$
DECLARE
  v_row public.declutter_bumps;
  v_until timestamptz;
BEGIN
  SELECT * INTO v_row FROM public.declutter_bumps WHERE id = p_bump_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('result', 'unknown'); END IF;
  IF v_row.stripe_session_id IS DISTINCT FROM p_session_id THEN RETURN jsonb_build_object('result', 'session_mismatch'); END IF;
  IF v_row.status = 'paid' THEN
    RETURN jsonb_build_object('result', 'already', 'bumped_until', v_row.bumped_until);
  END IF;
  IF p_amount_cents IS DISTINCT FROM v_row.amount_cents THEN RETURN jsonb_build_object('result', 'amount_mismatch'); END IF;
  IF v_row.item_id IS NULL THEN RETURN jsonb_build_object('result', 'item_gone'); END IF;
  -- Sold or taken down while the page was open (lh-money-escrow review #2): not applied; the webhook pages a refund.
  IF NOT EXISTS (SELECT 1 FROM public.declutter_items WHERE id = v_row.item_id AND status = 'live') THEN
    RETURN jsonb_build_object('result', 'item_gone');
  END IF;
  UPDATE public.declutter_items i
     SET bumped_until = greatest(now(), coalesce(i.bumped_until, now())) + make_interval(days => v_row.days)
   WHERE i.id = v_row.item_id
  RETURNING i.bumped_until INTO v_until;
  IF v_until IS NULL THEN RETURN jsonb_build_object('result', 'item_gone'); END IF;
  UPDATE public.declutter_bumps SET status = 'paid', paid_at = now(), bumped_until = v_until WHERE id = p_bump_id;
  RETURN jsonb_build_object('result', 'paid', 'bumped_until', v_until, 'item_id', v_row.item_id, 'seller_id', v_row.seller_id);
END
$fn$;
REVOKE ALL ON FUNCTION public.declutter_bump_paid(uuid, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_bump_paid(uuid, text, integer) TO service_role;

-- Q807: an account whose email is unconfirmed cannot write the new table either.
DO $do$
BEGIN
  IF to_regprocedure('public.attach_unconfirmed_email_gate()') IS NOT NULL THEN
    PERFORM public.attach_unconfirmed_email_gate();
  END IF;
END
$do$;
