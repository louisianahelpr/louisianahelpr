-- HOM-16 and the notice half of HOM-23 (homes audit 12-27).
--
-- WHAT WAS WRONG: about 25 Homes notices ("Lease ready to sign", "Rent payment to confirm") linked to plain /rentals.
-- Browse became its first tab after they were written, so people landed on "No homes for rent here yet".
--
-- FIX: a tenant's notice opens Renting and a landlord's opens Owning, at the home it is about (?home=<tenancy>). A notice
-- about a property opens Owning. The disputed payment notice names the chat that now exists. The words for a member say
-- "repair", as the screens do.
--
-- Only the link and those words change: who is told, when and by which channel stay as they were.
-- MONEY: none. AUTHZ: none. REPLAY-SAFE: applied 3x; a replay finds its own text.
-- Proof: src/test/pglite/homesAudit1227.pglite.mjs (HOM-16). Guard: src/test/homesAudit1227/notices.test.ts.

DO $migrate$
DECLARE
  r        record;
  v_oid    oid;
  v_def    text;
  v_new    text;
  v_any    boolean;
  v_own    text := '''/rentals?tab=own&home='' || ';
  v_rent   text := '''/rentals?tab=rent&home='' || ';
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      -- function, the notice's title in its text (one notice at a time), the side it goes to, the tenancy it is about
      ('rentals_add_rent_payment', '''Rent payment to confirm''', 'own', 'p_tenancy_id::text'),
      ('rentals_add_rent_payment', '''Rent received''', 'rent', 'p_tenancy_id::text'),
      ('rentals_correct_rent_payment', '''Rent payment changed''', 'rent', 'v_p.tenancy_id::text'),
      ('rentals_decide_rent_payment', '''Rent received''', 'rent', 'v_p.tenancy_id::text'),
      ('rentals_deposit_address_shared_notice', '''Forwarding address shared''', 'rent', 'NEW.id::text'),
      ('rentals_deposit_sweep', '''Deposit return is overdue''', 'own', 'v.tenancy_id::text'),
      ('rentals_deposit_sweep', '''Forwarding address shared''', 'rent', 'v.tenancy_id::text'),
      ('rentals_dispute_rent_payment', '''Rent payment disputed''', 'own', 'v_p.tenancy_id::text'),
      ('rentals_end_tenancy', 'v_t.tenant_id, ''Tenancy ended''', 'rent', 'v_t.id::text'),
      ('rentals_end_tenancy', 'v_t.landlord_id, ''Tenancy ended''', 'own', 'v_t.id::text'),
      ('rentals_lease_request_changes', '''Lease changes asked''', 'own', 'v_l.tenancy_id::text'),
      ('rentals_lease_send', '''Lease ready to sign''', 'rent', 'v_t.id::text'),
      ('rentals_lease_sign', 'v_t.landlord_id, ''Lease signed''', 'own', 'v_t.id::text'),
      ('rentals_lease_sign', 'v_t.tenant_id, ''Lease signed''', 'rent', 'v_t.id::text'),
      ('rentals_lease_withdraw', '''Lease taken back''', 'rent', 'v_l.tenancy_id::text'),
      ('rentals_rent_sweep', '''Late fee added''', 'rent', 'v_plan.tenancy_id::text'),
      ('rentals_rent_sweep', '''Rent reminder''', 'rent', 'v_plan.tenancy_id::text'),
      ('rentals_set_deposit', '''Deposit recorded''', 'rent', 'p_tenancy_id::text'),
      ('rentals_set_rent_plan', '''Rent schedule set''', 'rent', 'p_tenancy_id::text'),
      ('rentals_settle_deposit', '''Deposit statement''', 'rent', 'p_tenancy_id::text'),
      -- About a property or an ID: the landlord's side, no one home.
      ('rentals_admin_lift_takedown', '''Listing back''', 'own', NULL),
      ('rentals_admin_remove_listing', '''Listing removed''', 'own', NULL),
      ('rentals_admin_review_landlord_id', '''ID approved''', 'own', NULL),
      ('rentals_admin_review_property', '''Property approved''', 'own', NULL)
    ) AS t(fn, title, side, tenancy)
  LOOP
    v_any := false;
    FOR v_oid IN
      SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.proname = r.fn AND p.prokind = 'f'
    LOOP
      v_any := true;
      v_def := pg_get_functiondef(v_oid);
      IF position(r.title in v_def) = 0 THEN
        RAISE EXCEPTION 'homes notices: % has no notice %', r.fn, r.title;
      END IF;
      -- The first '/rentals' after this notice's title is that notice's own link.
      v_new := left(v_def, position(r.title in v_def) - 1)
        || regexp_replace(substr(v_def, position(r.title in v_def)), '''/rentals''',
             CASE WHEN r.tenancy IS NULL THEN '''/rentals?tab=own'''
                  WHEN r.side = 'own' THEN v_own || r.tenancy ELSE v_rent || r.tenancy END);
      -- Already in (a replay): this notice's link has its side.
      CONTINUE WHEN substr(v_def, position(r.title in v_def)) ~ '^((?!rentals_notify).)*''/rentals\?tab=';
      IF v_new = v_def THEN
        RAISE EXCEPTION 'homes notices: no link to change in % %', r.fn, r.title;
      END IF;
      EXECUTE v_new;
    END LOOP;
    IF NOT v_any THEN
      RAISE WARNING 'homes notices: public.% does not exist, skipped', r.fn;
    END IF;
  END LOOP;
END
$migrate$;

-- The words.
DO $words$
DECLARE
  v_def text;
  v_old text := ' Talk it through in Messages; you can record or correct it under Homes -> Owning.';
  v_new text := ' Message your tenant from the home''''s card, or record or correct the payment there.';
BEGIN
  IF to_regprocedure('public.rentals_dispute_rent_payment(uuid, text)') IS NULL THEN
    RETURN;
  END IF;
  v_def := pg_get_functiondef('public.rentals_dispute_rent_payment(uuid, text)'::regprocedure);
  IF position(v_new in v_def) > 0 THEN
    RETURN;
  END IF;
  IF position(v_old in v_def) = 0 THEN
    RAISE EXCEPTION 'homes notices: the words to change are not in rentals_dispute_rent_payment';
  END IF;
  EXECUTE replace(v_def, v_old, v_new);
END
$words$;
