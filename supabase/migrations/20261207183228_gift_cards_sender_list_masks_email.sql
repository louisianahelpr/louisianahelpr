-- FTU-0663 / FTU-1341 (first-time user audit 12-03, fix queue Q3-25, reviewer round 2): a gift sent to a member
-- picked BY NAME still handed the sender that member's private account email. 20261207171512 changed only the label
-- on screen: fetchSentGiftCards ran select('*') on gift_cards where donor_id = me, and the donor branch of
-- "Gift cards are party-only" let the sender read recipient_email, so the address was in the network response for
-- the price of a $10 gift.
--
-- Now:
--   1. gift_cards.recipient_email_typed (boolean, NOT NULL DEFAULT false). create-gift-card-checkout sets it true
--      only when the sender typed the address. Every existing row, every row the webhook mints on its own, and every
--      row an older build of the edge function writes reads false.
--   2. get_my_sent_gift_cards(): the sender's list, newest first, as jsonb. recipient_email is NULL unless the
--      sender typed it: masked when the row names a member (recipient_label or recipient_id), and masked on any
--      row not marked typed whose address belongs to a member account (auth.users). That last rule covers the gifts
--      picked by name before this change (recipient_label NULL, recipient_id NULL: they cannot be told apart from a
--      typed one), and it applies only to rows not marked typed, so a NEW typed gift never shows whether an address
--      has an account. claim_token (the recipient's claim secret) and the flag itself are left out.
--   3. "Gift cards are party-only" loses its donor branch. The recipient (by id or by their own email) still reads
--      the row. No client read needs the donor branch: the sender's list is the RPC above; every other src read
--      filters on recipient_id, recipient_email, a job the poster paid with their own gift, or a gift id taken from
--      their received list. Edge functions use the service role.
--
-- REPLAY-SAFETY: ADD COLUMN IF NOT EXISTS, CREATE OR REPLACE FUNCTION, DROP POLICY IF EXISTS before CREATE POLICY,
-- REVOKE/GRANT are idempotent. A second run ends in the same state. Proof:
-- src/test/pglite/giftCardSenderListMasksEmail.pglite.mjs.

DO $$
BEGIN
  IF to_regclass('public.gift_cards') IS NULL THEN
    RETURN;
  END IF;
  ALTER TABLE public.gift_cards ADD COLUMN IF NOT EXISTS recipient_email_typed boolean NOT NULL DEFAULT false;
  COMMENT ON COLUMN public.gift_cards.recipient_email_typed IS
    'FTU-0663: true only when the sender typed recipient_email (create-gift-card-checkout). get_my_sent_gift_cards shows the sender the address only then.';
END
$$;

CREATE OR REPLACE FUNCTION public.get_my_sent_gift_cards()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RETURN '[]'::jsonb;
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(
             (to_jsonb(g) - 'claim_token' - 'recipient_email_typed')
             || jsonb_build_object(
                  'recipient_email',
                  CASE
                    WHEN g.recipient_label IS NOT NULL OR g.recipient_id IS NOT NULL THEN NULL
                    WHEN g.recipient_email_typed THEN g.recipient_email
                    WHEN g.recipient_email IS NOT NULL AND EXISTS (
                      SELECT 1 FROM auth.users u WHERE lower(u.email) = lower(g.recipient_email)
                    ) THEN NULL
                    ELSE g.recipient_email
                  END)
             ORDER BY g.created_at DESC)
      FROM public.gift_cards g
     WHERE g.donor_id = v_uid
  ), '[]'::jsonb);
END;
$function$;

REVOKE ALL ON FUNCTION public.get_my_sent_gift_cards() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_sent_gift_cards() TO authenticated, service_role;

DROP POLICY IF EXISTS "Gift cards are party-only" ON public.gift_cards;
CREATE POLICY "Gift cards are party-only" ON public.gift_cards
  AS PERMISSIVE FOR SELECT TO public
  USING (((( SELECT auth.uid() AS uid) = recipient_id) OR ((recipient_email IS NOT NULL) AND (lower(recipient_email) = lower(( SELECT auth.email() AS email))))));
