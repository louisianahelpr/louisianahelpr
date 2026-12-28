# Changing a verified name (marriage, divorce, a court order)

A member with the "ID verified" badge can't change their name in the app: the badge says a real ID carries that name
(`trg_profiles_verified_name_is_locked`, 2026-12-28). Edit profile sends them to support with the subject "Change my
verified name" ("Cambiar mi nombre verificado" in Spanish).

The name changes only with a new ID check, so the badge always stands on an ID with the name it shows.

1. Check the message came from the member's own signed-in account (the support queue shows who sent it). Never ask for a
   photo of an ID or a certificate by email or message: Stripe takes the photos.
2. Ask if their ID already has the new name. If not, they wait until it does; nothing changes before that.
3. Look first whether the ID check is on for this member. While it is off (it was off for everyone on 2026-12-28), a new
   check cannot be opened: the badge would come off and could not come back. The statement below then changes nothing.
   Whether to correct the name by hand and keep the badge in that time is the owner's decision: ask, do not do it alone.
   In the Supabase SQL editor, as ONE statement (it opens a new check and writes down who asked and why):

   ```sql
   WITH done AS (
     SELECT public.admin_idv_request_reupload('<user id>', 'Name change: please check your new ID.') AS n
      WHERE public.feature_enabled_for_user('identity_check', '<user id>'))
   INSERT INTO public.admin_audit_log (admin_id, action, target_id, target_type, details)
   SELECT '<your user id>', 'request_id_reupload', '<user id>', 'user', '{"note": "name change they asked for"}'
     FROM done WHERE n = 1
   RETURNING target_id;
   ```

   One row back: it worked. The badge comes off and the name unlocks. No row back: nothing changed (the check is off, or
   the user id is wrong). The member gets no notice from this, so your reply is all they hear: tell them the badge is off
   until the new check passes, and that jobs asking for an ID, and payouts, wait for it too.
4. Reply with the steps: change the name in Edit profile, then open the ID check at `/home?verify_id=1` with the new ID.
5. When it passes, open the check in Stripe (Identity) and compare the name on it with the profile. The app does not
   compare them. If they differ, ask which one is right; fix a typo on our side with
   `UPDATE public.profiles SET full_name = '<name on the ID>' WHERE user_id = '<user id>' RETURNING user_id;` (one row back) and add an audit line as above.
