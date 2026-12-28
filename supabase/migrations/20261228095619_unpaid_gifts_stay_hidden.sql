-- PRO-08 (audit 2026-12-27): opening the gift card checkout saves the gift before it is paid, and the read rule let the
-- person it is for see it from that moment: the card, the amount, the note and "Processing", for a gift nobody may ever
-- pay for. The recipient now sees a gift only once it is paid (and keeps seeing one that was later refunded, as before).
-- The sender reads their own list through get_my_sent_gift_cards, which is unchanged.
--
-- REPLAY-SAFE: policy dropped and made again. MONEY: none (a pending gift could never be spent).
-- Proof: src/test/pglite/giftsAndCharges1227.pglite.mjs (3x; NEW_MIGRATION=skip red).

DROP POLICY IF EXISTS "Gift cards are party-only" ON public.gift_cards;
CREATE POLICY "Gift cards are party-only" ON public.gift_cards
  AS PERMISSIVE FOR SELECT TO public
  USING (
    payment_status IS DISTINCT FROM 'pending'
    AND payment_status IS DISTINCT FROM 'abandoned'
    AND (
      (SELECT auth.uid()) = recipient_id
      OR (recipient_email IS NOT NULL AND lower(recipient_email) = lower((SELECT auth.email())))
    )
  );
