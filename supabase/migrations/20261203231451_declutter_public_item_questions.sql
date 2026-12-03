-- DEC-044 (Declutter deep audit 12-03, item page): a guest from a shared link saw no public Questions at all, not even
-- answered ones. The item page drew the section only for a signed-in member, and the read declutter_item_questions is
-- revoked from anon (20261021122157). Almost every item view is a guest (audit: 101 guest devices opened 489 item
-- pages in 30 days), and dq.rules tells members "Everyone can see questions and answers".
--
-- declutter_public_item_questions(item): the item's questions and answers for a guest, oldest first.
--   * Only for an item a guest may read: declutter_open_to_guests() (the 'declutter' switch is set to everyone, the
--     guest-read rule of 20261031060656), declutter_item_link_visible(item) (live or reserved, seller not hidden, no
--     test item while seeds are hidden, Declutter not switched off) and NOT is_seed (the same as the guests' item read
--     policy "declutter items: guests read live"). Sold, withdrawn, hidden or test items answer nothing.
--   * Removed questions never (removed_at IS NULL).
--   * Never who asked (no asker_id: Q2278, "Asked by a neighbor") and never the seller's name or id (BUY-16: no seller
--     full name for guests). Only id, question, answer, answered_at, created_at.
--   * SECURITY DEFINER because anon has no grant on declutter_questions; it reads no caller (listed under "unscoped" in
--     scripts/ci/definer-exec-allowlist.json). Members keep declutter_item_questions.
-- Grants: anon and service_role only. Proof: src/test/pglite/declutterPublicItemQuestions.pglite.mjs (3x replay).
-- REPLAY-SAFE: CREATE OR REPLACE; REVOKE/GRANT repeat.

CREATE OR REPLACE FUNCTION public.declutter_public_item_questions(p_item_id uuid)
RETURNS TABLE(id uuid, question text, answer text, answered_at timestamptz, created_at timestamptz)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT q.id, q.question, q.answer, q.answered_at, q.created_at
    FROM public.declutter_questions q
    JOIN public.declutter_items i ON i.id = q.item_id
   WHERE q.item_id = p_item_id
     AND q.removed_at IS NULL
     AND NOT i.is_seed
     AND public.declutter_open_to_guests()
     AND public.declutter_item_link_visible(p_item_id)
   ORDER BY q.created_at, q.id;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_public_item_questions(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_public_item_questions(uuid) TO anon, service_role;
