-- DEC-048 / FTU-1059 (fix queue 1203, Q4-44): the "New question" and "The seller answered" notices opened the item
-- at the top, not at the question.
--
-- declutter_question_notice (newest: 20261030170443_declutter_question_kind.sql) linked both notices to
-- '/declutter/item/' || id with no anchor. DeclutterQuestions scrolls to its list only when the hash is
-- #declutter-questions, so at 375 a seller tapping "New question" landed on the photo, two screens above the
-- question and its Answer button.
--
-- Now both links end in '#declutter-questions'. Restated from 20261030170443; nothing else changed. The question
-- email (email_declutter_notice, 20261206145639) reads the item id from the start of the link
-- ('^/declutter/item/<uuid>'), so the hash does not change which item it names, and its 15-minute limit compares
-- the whole link, which is the same for every notice on one item.
--
-- MONEY: none. AUTHZ: trigger function, EXECUTE stays revoked from PUBLIC, anon, authenticated.
-- REPLAY-SAFE: CREATE OR REPLACE. Proof: src/test/pglite/declutterQuestionNoticeAnchor.pglite.mjs (applied 3x).
-- Guard: src/test/fixQueue1203/q4-44.test.tsx.

CREATE OR REPLACE FUNCTION public.declutter_question_notice()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_item record;
  v_text text;
BEGIN
  IF NEW.removed_at IS NOT NULL THEN
    RETURN NULL;
  END IF;
  BEGIN
    SELECT i.id, i.seller_id, COALESCE(NULLIF(btrim(i.title), ''), 'your item') AS title
      INTO v_item FROM public.declutter_items i WHERE i.id = NEW.item_id;
    IF NOT FOUND THEN
      RETURN NULL;
    END IF;
    -- A block between the two since the question was asked: nobody is told
    -- (lh-authz-rls review 2026-10-28, finding 1).
    IF public.are_users_blocked(NEW.asker_id, v_item.seller_id) THEN
      RETURN NULL;
    END IF;
    IF TG_OP = 'INSERT' THEN
      v_text := btrim(NEW.question);
      PERFORM public.declutter_notify(v_item.seller_id, 'declutter_questions', 'New question',
        'Someone asked about "' || v_item.title || '": "'
          || CASE WHEN char_length(v_text) > 120 THEN left(v_text, 117) || '...' ELSE v_text END || '"',
        '/declutter/item/' || v_item.id::text || '#declutter-questions', NEW.asker_id);
    ELSIF OLD.answered_at IS NULL AND NEW.answered_at IS NOT NULL THEN
      v_text := btrim(COALESCE(NEW.answer, ''));
      PERFORM public.declutter_notify(NEW.asker_id, 'declutter_questions', 'The seller answered',
        'About "' || v_item.title || '": "'
          || CASE WHEN char_length(v_text) > 120 THEN left(v_text, 117) || '...' ELSE v_text END || '"',
        '/declutter/item/' || v_item.id::text || '#declutter-questions', v_item.seller_id);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'declutter_question_notice: question %: %', NEW.id, SQLERRM;
    PERFORM public.log_cron_defect('declutter_question_notice', NEW.id::text, SQLERRM);
  END;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_question_notice() FROM PUBLIC, anon, authenticated;
