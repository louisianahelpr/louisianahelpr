-- DEC-610 (Declutter deep audit 12-03): test leftovers on the live database that the app cannot remove.
--
-- ONE-OFF, REVIEWED, SEED-ONLY. Not a migration. It ends in ROLLBACK, so running it as it is changes nothing: it is
-- the dry run, and every statement RETURNS the rows it would touch. Only after the dry run shows exactly the rows below
-- may a lead change the last line to COMMIT and run it once more (psql "$PROD_DB_URL" -f <this file>).
--
-- Every WHERE names the exact row AND re-checks that it is test data (is_seed, both people in test_accounts), so a
-- real member's row can never match even if an id were mistyped.
--
-- Measured read-only on prod 2026-12-15 (Supabase execute_sql):
--   * declutter_porch_places 484c0066 "Home": seller 83e390e0 (profiles.is_seed, test_accounts), 3 order rows point at it
--     (declutter_order_porch_places.place_id ON DELETE SET NULL, the same as the app's own Remove, which is a plain
--     DELETE in declutter_delete_porch_place), 1 choice row (ON DELETE CASCADE).
--   * declutter_offers d67f7682: is_seed, status accepted, closed 12-03, buyer 5af6ce6d and seller 83e390e0 both test
--     accounts, on draft seed item 202a0f2a; 1 declutter_cart_items row (ON DELETE SET NULL), 3 offer events (CASCADE).
--   * declutter_questions 3f8e796e: asker 5af6ce6d (test account), answered, not removed, on the same seed item. The
--     table has no is_seed, so the item's is_seed and the asker's test_accounts row are the test check.
--   NOT touched: declutter_payouts 8778d236 (is_seed, pending since 11-12). declutter_payouts_due has no seed filter (it
--   is offered every run); declutter-money defers it (payout_defer: attempts 0, next_attempt_at moved forward; the
--   order has no payment intent) and a seed payee's wait goes to the digest, never the owner's channel (DEC-284). A
--   money row is left for the owner's books; nothing is ever sent for it.

BEGIN;

-- 1. Test account A's pickup place "Home" (what Remove in /declutter/settings does), only if every order that names
--    it is a seed order.
DELETE FROM public.declutter_porch_places pp
 WHERE pp.id = '484c0066-496f-47c5-a507-649208075613'
   -- Test account A (poster in scripts/test-signin-link.mjs ACCOUNTS), resolved by its email (Q1650).
   AND pp.seller_id = (SELECT u.id FROM auth.users u WHERE u.email = 'helpr-audit-web-0824@mailinator.com')
   AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.user_id = pp.seller_id AND p.is_seed)
   AND EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id = pp.seller_id)
   AND NOT EXISTS (SELECT 1 FROM public.declutter_order_porch_places x JOIN public.declutter_orders o ON o.id = x.order_id
                    WHERE x.place_id = pp.id AND NOT o.is_seed)
RETURNING 'porch place removed' AS what, pp.id, pp.label;

-- 2. The seed offer: its seed cart line first, then the offer (its events go with it).
DELETE FROM public.declutter_cart_items c
 WHERE c.offer_id = 'd67f7682-6b69-4bbb-bd29-252fdf5f4524'
   AND EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id = c.buyer_id)
RETURNING 'cart line removed' AS what, c.id;

DELETE FROM public.declutter_offers o
 WHERE o.id = 'd67f7682-6b69-4bbb-bd29-252fdf5f4524'
   AND o.is_seed
   AND EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id = o.buyer_id)
   AND EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id = o.seller_id)
   AND EXISTS (SELECT 1 FROM public.declutter_items i WHERE i.id = o.item_id AND i.is_seed)
RETURNING 'offer removed' AS what, o.id, o.status;

-- 3. The seed question: removed the way the app removes one (removed_at), never deleted.
UPDATE public.declutter_questions q
   SET removed_at = now()
 WHERE q.id = '3f8e796e-c6a0-4610-ad0a-d15a03ca7154'
   AND q.removed_at IS NULL
   AND EXISTS (SELECT 1 FROM public.test_accounts t WHERE t.user_id = q.asker_id)
   AND EXISTS (SELECT 1 FROM public.declutter_items i WHERE i.id = q.item_id AND i.is_seed)
RETURNING 'question removed' AS what, q.id;

-- Dry run by default. Change to COMMIT only after the rows above are exactly: 1 place, 1 cart line, 1 offer, 1 question.
ROLLBACK;
