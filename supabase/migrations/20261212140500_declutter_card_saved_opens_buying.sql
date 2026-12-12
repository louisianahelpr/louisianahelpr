-- DEC-483 (deep audit 12-03, packet dfix-a-1212): the "Card saved" notice linked bare '/declutter', which opens
-- Browse. The card is saved while the member is buying, and what it is for waits on the Buying tab, so the notice
-- opens '/declutter?tab=buying'.
-- MONEY: none moved. Only the notice's link changes.
-- declutter_save_card restated VERBATIM from 20261204083605_declutter_card_saved_notice_no_automatic_charges.sql (the
-- newest definition); the only change is the link (marked DEC-483).
CREATE OR REPLACE FUNCTION public.declutter_save_card(p_user uuid, p_customer text, p_payment_method text, p_brand text, p_last4 text, p_mode text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  IF p_user IS NULL OR NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_user) THEN
    RAISE EXCEPTION 'user_not_found' USING ERRCODE = 'PT404';
  END IF;
  INSERT INTO public.declutter_buyer_cards (user_id, stripe_customer_id, payment_method_id, brand, last4, card_mode, saved_at)
  VALUES (p_user, p_customer, p_payment_method, left(p_brand, 20),
          CASE WHEN p_last4 ~ '^[0-9]{4}$' THEN p_last4 END, p_mode, now())
  ON CONFLICT (user_id) DO UPDATE
    SET stripe_customer_id = EXCLUDED.stripe_customer_id, payment_method_id = EXCLUDED.payment_method_id,
        brand = EXCLUDED.brand, last4 = EXCLUDED.last4, card_mode = EXCLUDED.card_mode, saved_at = now();
  -- One wallet: the member's first stored customer in this mode wins.
  -- A cus_ already stored for ANOTHER member (never expected: the id comes
  -- from Stripe's signed event) is logged, not raised, so the webhook does not
  -- retry forever; the card is still saved (reviews: lh-authz-rls #1, lh-money-escrow #2).
  IF p_mode IN ('live', 'test') AND p_customer ~ '^cus_[A-Za-z0-9]+$' THEN
    BEGIN
      INSERT INTO public.stripe_customers (user_id, wallet_mode, stripe_customer_id)
      VALUES (p_user, p_mode, p_customer)
      ON CONFLICT (user_id, wallet_mode) DO NOTHING;
    EXCEPTION WHEN unique_violation THEN
      RAISE WARNING 'one wallet: % is stored for another member; card saved, wallet unchanged', p_customer;
    END;
  END IF;
  -- M4 (audit 11-08): the same words as the consent line on the payment page (declutter-checkout CARD_SAVE_CONSENT).
  -- DEC-483: the link opens Buying, not Browse.
  -- DEC-150: no "automatic charges" a Declutter buyer never set up; it names the two Jobs features that charge on their own.
  PERFORM public.declutter_notify(p_user, 'payment', 'Card saved',
    'We saved this card so your next Declutter buy is quicker. It''s only charged when you tap Pay, or for automatic tips or repeating jobs if you turn those on.', '/declutter?tab=buying');
END;
$function$;
REVOKE ALL ON FUNCTION public.declutter_save_card(p_user uuid, p_customer text, p_payment_method text, p_brand text, p_last4 text, p_mode text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.declutter_save_card(p_user uuid, p_customer text, p_payment_method text, p_brand text, p_last4 text, p_mode text) TO service_role;
