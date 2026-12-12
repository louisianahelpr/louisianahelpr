-- DEC-533 (Declutter deep audit 12-03, fix queue Q4-49): a seller's manager was never told about the offers, questions
-- and sales they are there to handle. Offer, question and order notices go only to the seller (declutter_notify(seller,
-- ...)); nothing outside the manager files reads declutter_manager_grants to tell the manager. Offers have a 48-hour
-- respond_by, so a manager who handles offers learned of one only by opening Selling and switching to the seller's
-- listings, and offers ran out unanswered.
--
-- Fix, with no restatement of the writers (declutter_make_offer, declutter_respond_offer, declutter_question_notice and
-- the checkout webhook keep their own seller notices untouched):
--   declutter_notify_manager(seller, part, title, message, link, other): one notice to the seller's ACTIVE manager when
--     that part ('offers', 'messages' or 'pickups') is on. No grant, the part off, or the manager being the buyer or
--     asker themself: nothing. Never raises (declutter_notify logs and swallows its own failures).
--   trg_declutter_offer_tells_manager: a DEFERRED constraint trigger on declutter_offers, so it reads the offer as it
--     stands at commit: a new offer, a buyer's counter or a buyer's raised offer that is still open and waiting on the
--     SELLER tells the manager (part 'offers'). An offer the seller's rules answered or accepted automatically in the
--     same transaction is no longer waiting on the seller, so nobody is told. One notice per offer, amount and round
--     in one transaction. Test offers (is_seed) tell nobody.
--   trg_declutter_question_tells_manager: a new question on the seller's live item tells the manager (part
--     'messages'), with the same block check as the seller's own "New question" notice. Test items tell nobody.
--   trg_declutter_orders_paid_tells_manager: an order that turns 'paid' tells the manager (part 'pickups'). Test orders
--     tell nobody.
-- The notices name the seller and the item, never the buyer (Wanted replies stay anonymous; the buyer's name is the
-- seller's card's to show). They open /declutter?tab=selling, where the Managing card switches to the seller.
--
-- MONEY: none. AUTHZ: every new function is SECURITY DEFINER with EXECUTE revoked from PUBLIC, anon and authenticated
-- (trigger functions and a service-role helper). REPLAY-SAFE: CREATE OR REPLACE; DROP TRIGGER IF EXISTS before each
-- CREATE. Proof: src/test/pglite/declutterManagerToldQ449.pglite.mjs (applied 3x; NEW_MIGRATION=skip is red).
-- Guard: src/test/fixQueue1203/q4-49.test.tsx.

CREATE OR REPLACE FUNCTION public.declutter_notify_manager(p_seller uuid, p_part text, p_title text, p_message text,
  p_link text, p_other uuid DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_manager uuid;
BEGIN
  IF p_seller IS NULL OR p_part IS NULL THEN
    RETURN;
  END IF;
  SELECT g.manager_id INTO v_manager
    FROM public.declutter_manager_grants g
   WHERE g.seller_id = p_seller AND g.status = 'active'
     AND CASE p_part
           WHEN 'offers' THEN g.can_offers
           WHEN 'messages' THEN g.can_messages
           WHEN 'pickups' THEN g.can_pickups
           ELSE false
         END
   LIMIT 1;
  IF v_manager IS NULL OR v_manager = p_other THEN
    RETURN;
  END IF;
  PERFORM public.declutter_notify(v_manager,
    CASE p_part WHEN 'offers' THEN 'declutter_offers' WHEN 'messages' THEN 'declutter_questions' ELSE 'declutter_sales' END,
    p_title, p_message, COALESCE(p_link, '/declutter?tab=selling'), p_other);
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_notify_manager(uuid, text, text, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_notify_manager(uuid, text, text, text, text, uuid) TO service_role;

-- Offers: read at commit, so an offer answered automatically in the same transaction tells nobody.
CREATE OR REPLACE FUNCTION public.declutter_offer_tells_manager()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  o record;
  v_key text;
  v_told text;
  v_seller text;
BEGIN
  BEGIN
    SELECT f.id, f.item_id, f.buyer_id, f.seller_id, f.amount_cents, f.counter_count, f.status, f.awaiting, f.is_seed,
           COALESCE(NULLIF(btrim(i.title), ''), 'an item') AS title
      INTO o
      FROM public.declutter_offers f
      JOIN public.declutter_items i ON i.id = f.item_id
     WHERE f.id = NEW.id;
    IF NOT FOUND OR o.status <> 'open' OR o.awaiting <> 'seller' OR o.is_seed THEN
      RETURN NULL;
    END IF;
    -- A deferred trigger fires once per row event (the insert, then each update): one notice per offer, amount
    -- and round in a transaction.
    v_key := o.id::text || ':' || o.amount_cents::text || ':' || o.counter_count::text;
    v_told := COALESCE(current_setting('declutter.manager_offer_told', true), '');
    IF position(v_key IN v_told) > 0 THEN
      RETURN NULL;
    END IF;
    PERFORM set_config('declutter.manager_offer_told', v_told || ',' || v_key, true);
    v_seller := public.declutter_manager_first_name(o.seller_id);
    PERFORM public.declutter_notify_manager(o.seller_id, 'offers',
      'New offer for ' || v_seller,
      public.declutter_price_text(o.amount_cents) || ' offer on ' || v_seller || '''s "' || o.title
        || '". You''re handling ' || v_seller || '''s offers, so this one is yours to answer within 48 hours.',
      '/declutter?tab=selling', o.buyer_id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'declutter_offer_tells_manager: offer %: %', NEW.id, SQLERRM;
    PERFORM public.log_cron_defect('declutter_offer_tells_manager', NEW.id::text, SQLERRM);
  END;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_offer_tells_manager() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_declutter_offer_tells_manager ON public.declutter_offers;
CREATE CONSTRAINT TRIGGER trg_declutter_offer_tells_manager
  AFTER INSERT OR UPDATE ON public.declutter_offers
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  WHEN (NEW.status = 'open' AND NEW.awaiting = 'seller')
  EXECUTE FUNCTION public.declutter_offer_tells_manager();

-- Questions: a new question on the seller's item.
CREATE OR REPLACE FUNCTION public.declutter_question_tells_manager()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_item record;
  v_text text;
  v_seller text;
BEGIN
  IF NEW.removed_at IS NOT NULL THEN
    RETURN NULL;
  END IF;
  BEGIN
    SELECT i.id, i.seller_id, i.is_seed, COALESCE(NULLIF(btrim(i.title), ''), 'an item') AS title
      INTO v_item FROM public.declutter_items i WHERE i.id = NEW.item_id;
    IF NOT FOUND OR v_item.is_seed OR public.are_users_blocked(NEW.asker_id, v_item.seller_id) THEN
      RETURN NULL;
    END IF;
    v_text := btrim(NEW.question);
    v_seller := public.declutter_manager_first_name(v_item.seller_id);
    PERFORM public.declutter_notify_manager(v_item.seller_id, 'messages',
      'New question for ' || v_seller,
      'Someone asked about ' || v_seller || '''s "' || v_item.title || '": "'
        || CASE WHEN char_length(v_text) > 120 THEN left(v_text, 117) || '...' ELSE v_text END || '"',
      '/declutter?tab=selling', NEW.asker_id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'declutter_question_tells_manager: question %: %', NEW.id, SQLERRM;
    PERFORM public.log_cron_defect('declutter_question_tells_manager', NEW.id::text, SQLERRM);
  END;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_question_tells_manager() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_declutter_question_tells_manager ON public.declutter_questions;
CREATE TRIGGER trg_declutter_question_tells_manager
  AFTER INSERT ON public.declutter_questions
  FOR EACH ROW EXECUTE FUNCTION public.declutter_question_tells_manager();

-- Sales: an order that turns paid has a handover for the manager to set up.
CREATE OR REPLACE FUNCTION public.declutter_order_paid_tells_manager()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
DECLARE
  v_seller text;
BEGIN
  BEGIN
    v_seller := public.declutter_manager_first_name(NEW.seller_id);
    PERFORM public.declutter_notify_manager(NEW.seller_id, 'pickups',
      'New sale for ' || v_seller,
      v_seller || ' has a new paid order. You''re handling ' || v_seller
        || '''s pickups, so check the pickup time and get it handed over.',
      '/declutter?tab=selling', NEW.buyer_id);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'declutter_order_paid_tells_manager: order %: %', NEW.id, SQLERRM;
    PERFORM public.log_cron_defect('declutter_order_paid_tells_manager', NEW.id::text, SQLERRM);
  END;
  RETURN NULL;
END;
$fn$;
REVOKE ALL ON FUNCTION public.declutter_order_paid_tells_manager() FROM PUBLIC, anon, authenticated;

-- Named to sort after trg_declutter_orders_a_notice_about, which records the order the notice is about (Postgres fires
-- same-event row triggers in name order).
DROP TRIGGER IF EXISTS trg_declutter_orders_paid_tells_manager ON public.declutter_orders;
CREATE TRIGGER trg_declutter_orders_paid_tells_manager
  AFTER UPDATE OF status ON public.declutter_orders
  FOR EACH ROW
  WHEN (NEW.status = 'paid' AND OLD.status IS DISTINCT FROM 'paid' AND NOT NEW.is_seed)
  EXECUTE FUNCTION public.declutter_order_paid_tells_manager();
