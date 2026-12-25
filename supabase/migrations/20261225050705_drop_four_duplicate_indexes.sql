-- db-drift-detect (issue #5338): four plain indexes repeat a unique index on the same table,
-- same columns, order, operator class and predicate (measured on prod 2026-12-24). The unique
-- one answers every lookup the plain one could, so the plain one only costs a second write on
-- each insert and update. No code reads any of these names.
--
-- Dropped -> kept:
--   idx_profiles_user_id -> profiles_user_id_key
--   idx_suppressed_emails_email -> suppressed_emails_email_key
--   gift_cards_payment_intent_idx -> gift_cards_payment_intent_unique_idx
--   idx_recurring_releases_parent -> recurring_visit_releases_parent_job_id_visit_date_key
-- DESTRUCTIVE-DDL-ACK: DROP INDEX public.idx_profiles_user_id
-- DESTRUCTIVE-DDL-ACK: DROP INDEX public.idx_suppressed_emails_email
-- DESTRUCTIVE-DDL-ACK: DROP INDEX public.gift_cards_payment_intent_idx
-- DESTRUCTIVE-DDL-ACK: DROP INDEX public.idx_recurring_releases_parent
-- DROP INDEX locks its table against reads too. Waiting behind a long query would queue every
-- later read of profiles behind it, so give up after 3s; the deploy fails and can be re-run.
SET lock_timeout = '3s';
DROP INDEX IF EXISTS public.idx_profiles_user_id;
DROP INDEX IF EXISTS public.idx_suppressed_emails_email;
DROP INDEX IF EXISTS public.gift_cards_payment_intent_idx;
DROP INDEX IF EXISTS public.idx_recurring_releases_parent;
RESET lock_timeout;
