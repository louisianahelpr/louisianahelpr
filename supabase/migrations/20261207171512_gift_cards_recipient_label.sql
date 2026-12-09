-- FTU-0663 / FTU-1341 (first-time user audit 12-03, fix queue Q3-25): a gift card sent to a member picked BY NAME
-- showed the sender that member's private account email. The name search (search_profiles_by_name) never returns an
-- email on purpose, but create-gift-card-checkout resolves the picked member's email from auth (it has to: the claim
-- email goes there) and stores it in gift_cards.recipient_email, and the sender's "Gift cards you've sent" list
-- printed "to <that email>".
--
-- Now: create-gift-card-checkout also writes recipient_label, the member's name as another member may see it
-- ("First L.", memberDisplayName), when the sender picked them by name, and the sender's list says "to First L."
-- (CreditCard.tsx). It stays NULL when the sender typed the email themselves, so that list still shows the address
-- they typed. Display only: nothing reads it to match, claim or spend a gift.
--
-- REPLAY-SAFETY: ADD COLUMN IF NOT EXISTS, and the CHECK is dropped if present and re-added with the same name. A
-- second run ends in the same state.

DO $$
BEGIN
  IF to_regclass('public.gift_cards') IS NULL THEN
    RETURN;
  END IF;
  ALTER TABLE public.gift_cards ADD COLUMN IF NOT EXISTS recipient_label text;
  ALTER TABLE public.gift_cards DROP CONSTRAINT IF EXISTS gift_cards_recipient_label_len;
  ALTER TABLE public.gift_cards
    ADD CONSTRAINT gift_cards_recipient_label_len CHECK (recipient_label IS NULL OR char_length(recipient_label) <= 80);
  COMMENT ON COLUMN public.gift_cards.recipient_label IS
    'FTU-0663: "First L." of a recipient the sender picked by name (create-gift-card-checkout); NULL when the sender typed the email. Display only.';
END
$$;
