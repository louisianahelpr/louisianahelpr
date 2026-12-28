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
-- The rows are the shape scripts/lib/functionRewrites.mjs reads, so every guard and the nightly drift check see the result.
-- Proof: src/test/pglite/homesAudit1227.pglite.mjs (HOM-16). Guard: src/test/homesAudit1227/notices.test.ts.

DO $migrate$
DECLARE
  r        record;
  v_oid    oid;
  v_def    text;
  v_new    text;
  v_any    boolean;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      -- One notice a row: from its title to its own '/rentals', never past the next rentals_notify. Then its side and home.
      (10, 'rentals_add_rent_payment', $p$('Rent payment to confirm'(?:(?!rentals_notify).)*?)'/rentals'$p$, $q$\1'/rentals?tab=own&home=' || p_tenancy_id::text$q$, ''),
      (20, 'rentals_add_rent_payment', $p$('Rent received'(?:(?!rentals_notify).)*?)'/rentals'$p$, $q$\1'/rentals?tab=rent&home=' || p_tenancy_id::text$q$, ''),
      (30, 'rentals_correct_rent_payment', $p$('Rent payment changed'(?:(?!rentals_notify).)*?)'/rentals'$p$, $q$\1'/rentals?tab=rent&home=' || v_p.tenancy_id::text$q$, ''),
      (40, 'rentals_decide_rent_payment', $p$('Rent received'(?:(?!rentals_notify).)*?)'/rentals'$p$, $q$\1'/rentals?tab=rent&home=' || v_p.tenancy_id::text$q$, ''),
      (50, 'rentals_deposit_address_shared_notice', $p$('Forwarding address shared'(?:(?!rentals_notify).)*?)'/rentals'$p$, $q$\1'/rentals?tab=rent&home=' || NEW.id::text$q$, ''),
      (60, 'rentals_deposit_sweep', $p$('Deposit return is overdue'(?:(?!rentals_notify).)*?)'/rentals'$p$, $q$\1'/rentals?tab=own&home=' || v.tenancy_id::text$q$, ''),
      (70, 'rentals_deposit_sweep', $p$('Forwarding address shared'(?:(?!rentals_notify).)*?)'/rentals'$p$, $q$\1'/rentals?tab=rent&home=' || v.tenancy_id::text$q$, ''),
      (80, 'rentals_dispute_rent_payment', $p$('Rent payment disputed'(?:(?!rentals_notify).)*?)'/rentals'$p$, $q$\1'/rentals?tab=own&home=' || v_p.tenancy_id::text$q$, ''),
      (90, 'rentals_end_tenancy', $p$(v_t\.tenant_id, 'Tenancy ended'(?:(?!rentals_notify).)*?)'/rentals'$p$, $q$\1'/rentals?tab=rent&home=' || v_t.id::text$q$, ''),
      (100, 'rentals_end_tenancy', $p$(v_t\.landlord_id, 'Tenancy ended'(?:(?!rentals_notify).)*?)'/rentals'$p$, $q$\1'/rentals?tab=own&home=' || v_t.id::text$q$, ''),
      (110, 'rentals_lease_request_changes', $p$('Lease changes asked'(?:(?!rentals_notify).)*?)'/rentals'$p$, $q$\1'/rentals?tab=own&home=' || v_l.tenancy_id::text$q$, ''),
      (120, 'rentals_lease_send', $p$('Lease ready to sign'(?:(?!rentals_notify).)*?)'/rentals'$p$, $q$\1'/rentals?tab=rent&home=' || v_t.id::text$q$, ''),
      (130, 'rentals_lease_sign', $p$(v_t\.landlord_id, 'Lease signed'(?:(?!rentals_notify).)*?)'/rentals'$p$, $q$\1'/rentals?tab=own&home=' || v_t.id::text$q$, ''),
      (140, 'rentals_lease_sign', $p$(v_t\.tenant_id, 'Lease signed'(?:(?!rentals_notify).)*?)'/rentals'$p$, $q$\1'/rentals?tab=rent&home=' || v_t.id::text$q$, ''),
      (150, 'rentals_lease_withdraw', $p$('Lease taken back'(?:(?!rentals_notify).)*?)'/rentals'$p$, $q$\1'/rentals?tab=rent&home=' || v_l.tenancy_id::text$q$, ''),
      (160, 'rentals_rent_sweep', $p$('Late fee added'(?:(?!rentals_notify).)*?)'/rentals'$p$, $q$\1'/rentals?tab=rent&home=' || v_plan.tenancy_id::text$q$, ''),
      (170, 'rentals_rent_sweep', $p$('Rent reminder'(?:(?!rentals_notify).)*?)'/rentals'$p$, $q$\1'/rentals?tab=rent&home=' || v_plan.tenancy_id::text$q$, ''),
      (180, 'rentals_set_deposit', $p$('Deposit recorded'(?:(?!rentals_notify).)*?)'/rentals'$p$, $q$\1'/rentals?tab=rent&home=' || p_tenancy_id::text$q$, ''),
      (190, 'rentals_set_rent_plan', $p$('Rent schedule set'(?:(?!rentals_notify).)*?)'/rentals'$p$, $q$\1'/rentals?tab=rent&home=' || p_tenancy_id::text$q$, ''),
      (200, 'rentals_settle_deposit', $p$('Deposit statement'(?:(?!rentals_notify).)*?)'/rentals'$p$, $q$\1'/rentals?tab=rent&home=' || p_tenancy_id::text$q$, ''),
      -- About a property or an ID: the landlord's side, no one home.
      (210, 'rentals_admin_lift_takedown', $p$('Listing back'(?:(?!rentals_notify).)*?)'/rentals'$p$, $q$\1'/rentals?tab=own'$q$, ''),
      (220, 'rentals_admin_remove_listing', $p$('Listing removed'(?:(?!rentals_notify).)*?)'/rentals'$p$, $q$\1'/rentals?tab=own'$q$, ''),
      (230, 'rentals_admin_review_landlord_id', $p$('ID approved'(?:(?!rentals_notify).)*?)'/rentals'$p$, $q$\1'/rentals?tab=own'$q$, ''),
      (240, 'rentals_admin_review_property', $p$('Property approved'(?:(?!rentals_notify).)*?)'/rentals'$p$, $q$\1'/rentals?tab=own'$q$, ''),
      -- The words.
      (250, 'rentals_dispute_rent_payment', $p$ Talk it through in Messages; you can record or correct it under Homes -> Owning\.$p$, $q$ Message your tenant from the home''s card, or record or correct the payment there.$q$, '')
    ) AS t(ord, fn, pat, rep, flags)
    ORDER BY ord
  LOOP
    v_any := false;
    FOR v_oid IN
      SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.proname = r.fn AND p.prokind = 'f'
    LOOP
      v_any := true;
      v_def := pg_get_functiondef(v_oid);
      v_new := regexp_replace(v_def, r.pat, r.rep, r.flags);
      IF v_new IS DISTINCT FROM v_def THEN
        EXECUTE v_new;
      ELSIF NOT (position(r.rep in v_def) > 0 OR v_def ~ replace(r.pat, '''/rentals''', '''/rentals\?tab=')) THEN
        -- Not already in (a replay) either: the function moved, and a silent skip would ship half.
        RAISE EXCEPTION 'homes notices %: no link or words to change in %', r.ord, r.fn;
      END IF;
    END LOOP;
    IF NOT v_any THEN
      RAISE WARNING 'homes notices: public.% does not exist, skipped', r.fn;
    END IF;
  END LOOP;
END
$migrate$;
