-- Fix queue 1203 Q4-64, DEC-394 step 2 (FTU-0714): when someone opens "Ask for it" on a free item and the giver has no
-- pickup time open in the next week, the asker sees "Save it" and "Ask a question" (FreeAskSheet), but the giver never
-- learned that people wanted the item. FreeAskSheet now calls declutter_free_no_times_seen(item) when its read finds no
-- open slot, and the giver gets one notice, at most once a day per item: "Someone wants your free item", linking to
-- Declutter settings where pickup times are set. The asker is never named. It is filed under declutter_offers, the kind
-- of 'New request for your free item' (an ask for a free item is an offer; src/test/declutterNoticeKinds.test.ts).
--
-- The server re-checks everything itself (the client's "no times" is only the trigger): the caller is signed in, is not
-- the giver, is not out of Declutter (ban or 3 strikes) and is not blocked either way; the item is live, free, not
-- hidden and not test data; and no 30-minute start in the next 7 days is open by declutter_seller_slot_open (the same
-- rule declutter_request_free_at books by). One row per item per Central day in declutter_free_no_times_notes is the
-- rate limit (primary key, ON CONFLICT DO NOTHING, so two at once still send one).
--
-- No money moves, no fee, ID or policy change. New objects only; replay-safe (IF NOT EXISTS, CREATE OR REPLACE).
-- Proof: src/test/pglite/declutterFreeNoTimesTellsGiver.pglite.mjs (3x replay, mutants must fail).

CREATE TABLE IF NOT EXISTS public.declutter_free_no_times_notes (
  item_id uuid NOT NULL REFERENCES public.declutter_items(id) ON DELETE CASCADE,
  noted_on date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (item_id, noted_on)
);
ALTER TABLE public.declutter_free_no_times_notes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.declutter_free_no_times_notes FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.declutter_free_no_times_notes TO service_role;
-- Q807: the new table refuses a write from a session whose email is not confirmed (writes come only through
-- declutter_free_no_times_seen).
SELECT public.attach_unconfirmed_email_gate();

CREATE OR REPLACE FUNCTION public.declutter_free_no_times_seen(p_item_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_today date := (now() AT TIME ZONE 'America/Chicago')::date;
  v_from timestamptz := to_timestamp(ceil(extract(epoch FROM now()) / 1800) * 1800);
  it record;
BEGIN
  IF p_item_id IS NULL OR v_uid IS NULL THEN
    RETURN;
  END IF;
  PERFORM public.require_feature('declutter');
  SELECT i.id, i.title, i.seller_id INTO it
    FROM public.declutter_items i
   WHERE i.id = p_item_id
     AND i.status = 'live'
     AND NOT i.seller_hidden
     AND i.current_price_cents = 0
     AND i.is_seed IS NOT TRUE;
  IF it.id IS NULL OR it.seller_id = v_uid THEN
    RETURN;
  END IF;
  IF public.declutter_member_out(v_uid) OR public.are_users_blocked(v_uid, it.seller_id) THEN
    RETURN;
  END IF;
  -- Cheap first: already told today.
  IF EXISTS (SELECT 1 FROM public.declutter_free_no_times_notes n WHERE n.item_id = it.id AND n.noted_on = v_today) THEN
    RETURN;
  END IF;
  -- The giver does have a time open this week: nothing to tell them.
  IF EXISTS (SELECT 1 FROM generate_series(v_from, now() + interval '7 days', interval '30 minutes') s(t)
              WHERE public.declutter_seller_slot_open(it.seller_id, s.t)) THEN
    RETURN;
  END IF;
  INSERT INTO public.declutter_free_no_times_notes (item_id, noted_on) VALUES (it.id, v_today)
  ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  PERFORM public.declutter_notify(it.seller_id, 'declutter_offers', 'Someone wants your free item',
    format('Someone tried to ask for "%s", but you have no pickup times in the next week. Add some so people can ask for it.', it.title),
    '/declutter/settings');
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_free_no_times_seen(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.declutter_free_no_times_seen(uuid) TO authenticated, service_role;
