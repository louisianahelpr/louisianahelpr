-- Q2837 (deep audit 11-22 #51 follow-up; lead decision 2026-11-22: a payout settled by hand is money the seller
-- earned, so Money > Earned counts it). The exact amount Louisiana Helpr paid by hand is stored in
-- declutter_payouts.settled_by_hand_cents (admin_payout_settle_by_hand, newest 20261106203016, stamps it with
-- executed_at; a hand-settle that names a Stripe transfer marks the row succeeded and stores the amount too), but members read declutter_payouts through a COLUMN grant (20261015042253, + attempts 20261031184338)
-- that leaves it out: measured read-only on prod 2026-11-22, has_column_privilege('authenticated',
-- 'public.declutter_payouts', 'settled_by_hand_cents', 'SELECT') = false. Counting amount_cents instead would be a
-- guess (the two can differ).
--
-- This adds settled_by_hand_cents to that grant. The row policy "declutter payouts: seller reads own" is unchanged,
-- so a member reads the amount of their OWN payouts only. Only the amount: settled_by_hand_ref (a Stripe id or staff
-- reference) and settled_by_hand_note (staff's words) stay unreadable.
-- Replay-safe: GRANT repeats.

GRANT SELECT (settled_by_hand_cents) ON TABLE public.declutter_payouts TO authenticated;
