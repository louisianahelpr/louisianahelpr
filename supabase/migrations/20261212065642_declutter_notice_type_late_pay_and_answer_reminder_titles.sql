-- declutter_notice_type: two notice titles added since its last restatement were filed only by the old-type fallback
-- (src/test/declutterNoticeKinds.test.ts requires every Declutter title to be mapped explicitly):
--   'About 12 hours left'          declutter_answer_reminders (20261211200100, Q5-08), type 'new_offers' -> declutter_offers
--   'Your payment is coming back'  declutter_mark_order_paid (20261211210100, DEC-148), type 'payment' -> declutter_sales
-- Both kinds equal what the fallback already returned, so no notice changes switch. Restated VERBATIM from
-- 20261212050000_ftud_h7_free_pick_lead_listing_lifecycle.sql; the only change is the two titles.
-- MONEY: none. AUTHZ: none (grants restated as they were: service_role only).
-- REPLAY-SAFE: CREATE OR REPLACE of the same signature; REVOKE/GRANT are idempotent.

CREATE OR REPLACE FUNCTION public.declutter_notice_type(p_type text, p_title text, p_link text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT CASE
    -- The caller already chose a Declutter kind.
    WHEN p_type IN ('declutter_listings', 'declutter_offers', 'declutter_sales', 'declutter_pickups',
                    'declutter_refunds', 'declutter_price_drops', 'declutter_wanted', 'declutter_questions') THEN p_type
    -- Shops audit 11-08 #6 (20261108201153): Shops has its own kinds. A caller's own Shops kind is kept; every other
    -- notice that opens a Shops screen is filed by its link: a shop chat (?talk=) is a message, the shop's own settings
    -- page and strikes are updates, and everything else (orders, money, handovers, custom requests, refunds) is an order.
    WHEN p_type IN ('shops_orders', 'shops_messages', 'shops_updates') THEN p_type
    WHEN p_link LIKE '/shops%' THEN
      CASE WHEN p_link LIKE '%?talk=%' OR p_link LIKE '%&talk=%' THEN 'shops_messages'
           WHEN p_link LIKE '/shops/mine%' OR p_title IN ('Shops strike') THEN 'shops_updates'
           ELSE 'shops_orders' END
    -- Not a Declutter screen: setup jobs, admin alerts, earnings.
    WHEN p_link IS NULL OR p_link NOT LIKE '/declutter%' THEN p_type
    -- A Helpr's delivery work is work, not their own buying or selling.
    WHEN p_link LIKE '/declutter?view=deliver%' OR p_link LIKE '/declutter?tab=deliver%' THEN p_type
    -- Saved-search matches have their own per-search switches.
    WHEN p_type = 'job_match' THEN p_type
    WHEN p_title IN ('Listing sent for review', 'Your listing is live', 'Your listing needs a change', 'Your listing wasn''t approved',
                     'Your item is now free', 'Haul-away is open', 'Haul-away not booked',
                     'Haul-away refunded', 'Back on sale', 'Donation receipt',
                     -- Listing rounds (sell flow, 20261028164424, lands after this file)
                     'Your listing goes back up soon', 'Your listing renews soon', 'Your listings renew soon',
                     'Your listing comes down soon',
                     'Back up for another 30 days', 'Your listing came down',
                     -- 20261204073355: a giver with no pickup times open learns someone wanted their free item
                     'Someone wants your free item')
      THEN 'declutter_listings'
    WHEN p_title IN ('New offer', 'New counteroffer', 'Offer declined', 'Offer withdrawn', 'Offer expired',
                     'Item no longer available', 'Item paused', 'Item taken down', 'Item off sale',
                     'Now free', 'Item came down',
                     -- Smart offers (20261029162620): an offer the seller's rules answered.
                     'Offer accepted automatically', 'Offer answered automatically',
                     -- Bundle requests (20261104103528): an ask and its answers are offers.
                     'Bundle request', 'Bundle request declined', 'Bundle request closed', 'Bundle request expired',
                     -- CHANGED (Q3-31 titles, 20261209082211): a manager's answer to an offer, told to the seller. Listed
                     -- explicitly; the kind is the one the 'new_offers' fallback already gave.
                     'Offer accepted for you', 'Offer declined for you',
                     -- CHANGED (20261211200100, Q5-08): the 12-hours-left reminder to answer an offer. Listed explicitly;
                     -- the kind is the one the 'new_offers' fallback already gave.
                     'About 12 hours left')
      THEN 'declutter_offers'
    WHEN p_title IN ('It''s yours', 'Reserved for you: check out within 48 hours',
                     'It''s yours: pick a pickup within 48 hours', 'Free item claimed',
                     -- F508 (20261110205345): the same notices with titles that fit a lock screen
                     'It''s yours: pick a pickup time', 'Reserved for you: check out in 24 hours',
                     'Reserved: check out within 30 minutes', 'Bundle accepted: waiting on payment',
                     'Someone claimed your free item', 'Sold: waiting for the buyer to pay',
                     'Check out within 24 hours', '2 hours left to check out', 'Checkout closed',
                     'Buyer did not check out', 'The seller cancelled', 'This sale was cancelled',
                     'Sale cancelled', 'Free pickup cancelled', 'Payment received', 'Buyer paid',
                     -- 20261203191532: no pickup time was open before the deadline, so the order is cancelled (no strike)
                     'No pickup time was open',
                     'Card saved', 'Handover done', 'Enjoy your item', 'Amount owed', 'Amount owed added',
                     'An amount owed comes out of your next payout', 'Setup fee coming back',
                     'Delivery pay raised', 'Your raise is coming back',
                     -- Shipping S6 (20261102030530, 20261102055653)
                     'Order cancelled: no charge', 'Shipping label added to what you owe', 'Don''t ship it',
                     -- Bundle requests (20261104103528): an accepted bundle waits to be paid, like 'Check out within 24 hours'.
                     'Bundle accepted: pay within 24 hours', 'Save a card to get your bundle',
                     -- DEC-294 (20261203231748): admin_payout_settle_by_hand tells a seller their payout went out
                     'Your payout was sent',
                     -- CHANGED (DEC-148, 20261211210100): a late payment recorded with no strike to remove. Listed
                     -- explicitly; the kind is the one the 'payment' fallback already gave.
                     'Your payment is coming back')
      THEN 'declutter_sales'
    WHEN p_title IN ('Pickup booked', 'Pickup time changed', 'Pickup time cancelled', 'You missed your pickup',
                     -- 20261207174354 (FTU-0813): a meetup's booked / moved notice
                     'Meeting booked', 'Meeting time changed',
                     -- 20261203175522: the same notice for a free pickup
                     'You missed your free pickup',
                     'Your buyer is at the meeting spot', 'The seller is at the meeting spot',
                     'Your item is on the porch', 'Your item was picked up', 'Picked up', 'Delivered',
                     'Delivery booked', 'Delivery changed', 'Delivery coming up', 'Delivery time kept',
                     'Delivery time changed', 'New delivery time asked', 'Pick a new delivery time',
                     'Buyer is picking a delivery time', 'Your items were delivered', 'Your item is on its way',
                     'A Helpr took your delivery', 'A Helpr will pick it up', 'Helpr pickup booked',
                     'Finding another Helpr', 'The Helpr couldn''t pick up', 'Your delivery is on hold',
                     'Your delivery fell through', 'No Helpr took your delivery', 'The buyer will pick it up')
      THEN 'declutter_pickups'
    WHEN p_title IN ('Refund request', 'Refund request withdrawn', 'Refund on its way', 'Buyer refunded',
                     'Your refund did not go through', 'Your refund is being sent by hand',
                     'The seller agreed to a full refund', 'Full refund agreed',
                     'The seller offered a part refund', 'The seller said no',
                     'Louisiana Helpr will decide', 'Louisiana Helpr decided',
                     -- F503 (20261110202142): the decision notices' titles by outcome
                     'Sale is final', 'The free handover stands', 'Free pickup cancelled by our team',
                     'Part refund on your Declutter order', 'Refund on your Declutter order',
                     'We reviewed your delivery problem', 'Sale cancelled after delivery problem',
                     'A problem was reported on your sale', 'You got a Declutter strike',
                     -- CHANGED (DEC-256, 20261209171446): the buyer's own title for the same problem notice. Listed
                     -- explicitly; the kind is the one the 'warning' fallback already gave.
                     'A problem was reported on your purchase',
                     'Your strike was removed',
                     -- Shipping S6 (20261102051521)
                     'Shipping refund on its way')
      THEN 'declutter_refunds'
    -- CHANGED (FTU-1310): the reply's new title keeps the Wanted kind; the old title stays for rows already sent.
    WHEN p_title IN ('A seller has a match', 'Offer on your Wanted post')
      THEN 'declutter_wanted'
    WHEN p_title IN ('New question', 'The seller answered')
      THEN 'declutter_questions'
    -- A title nobody listed yet still lands in the Declutter group, by its old type.
    WHEN p_type IN ('new_offers', 'expired') THEN 'declutter_offers'
    WHEN p_type IN ('job_updates', 'job_update', 'work_status', 'transit_updates') THEN 'declutter_pickups'
    WHEN p_type IN ('warning', 'system_alert') THEN 'declutter_refunds'
    WHEN p_type IN ('payment', 'financial_alerts') THEN 'declutter_sales'
    WHEN p_type IN ('info', 'success') THEN 'declutter_listings'
    ELSE p_type
  END;
$fn$;

REVOKE ALL ON FUNCTION public.declutter_notice_type(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_notice_type(text, text, text) TO service_role;
