-- db-drift-detect (issue #5338): public.shop_orders carries the same unique index twice.
-- shop_orders_one_awaiting (20261018164442) and shop_orders_one_awaiting_hold_per_pair
-- (20261217021244) are both UNIQUE (buyer_id, seller_id) WHERE status = 'awaiting_hold'.
-- The second keeps the rule (one unpaid order per buyer and shop, SHO-340); the first only
-- costs a second write on every order. No code reads either name.
-- DESTRUCTIVE-DDL-ACK: DROP INDEX public.shop_orders_one_awaiting
DROP INDEX IF EXISTS public.shop_orders_one_awaiting;
