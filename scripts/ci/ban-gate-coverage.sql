-- Class check (Q281, 2026-09-23): a banned account is refused EVERYWHERE it
-- can write, except where an explicit, reasoned exemption below says a banned
-- user must still be able to act. Returns one row per offender; ZERO ROWS =
-- CLEAN.
--
-- Found by the Q205(d) live probe on prod: a banned JWT was refused by
-- enforce_ban_gate on exactly 8 table actions and went through on ~20 tables,
-- 5 storage buckets and 10 RPCs, and auth.users.banned_until was never set, so
-- the account kept refreshing its session (which the owner then chose to keep:
-- see auth-ban below). Each rule below is DERIVED FROM THE
-- CATALOG (grants x policies, pg_proc, pg_trigger, pg_policies), so a table,
-- RPC or bucket added tomorrow is inspected with no list to update.
--
--   table:ungated        a public table + command the `authenticated` role can
--                        write (privilege, table or column level, AND an
--                        RLS policy TO authenticated/public for that command, or
--                        RLS off) with no BEFORE trigger for that command whose
--                        function calls is_caller_banned(), and no exemption.
--   rpc:ungated          a VOLATILE, non-trigger function in public that
--                        `authenticated` may EXECUTE, whose body never calls
--                        is_caller_banned(), and no exemption. Every VOLATILE
--                        function counts, not just ones a regex thinks write:
--                        a reader marked VOLATILE takes an exemption that says so.
--   storage:ungated      storage.objects has no RESTRICTIVE policy for INSERT
--                        (resp. UPDATE) applying to authenticated whose check
--                        calls is_caller_banned(). Restrictive, so it ANDs onto
--                        every bucket's own policy, current and future.
--   auth-ban:writer      a function in public that writes auth.users.banned_until.
--   auth-ban:set         an auth.users row whose banned_until is in the future.
--                        Owner decision (Q300, 2026-09-23): a banned account
--                        still SIGNS IN, lands on /account-banned and can delete
--                        itself there (App Store 5.1.1(v)); an auth-level ban
--                        would lock it out of that screen, so nothing may set one.
--   gate:no-same-txn-carveout
--                        enforce_ban_gate or enforce_banned_profile_text_lock no
--                        longer lets a ban started in this transaction finish
--                        it, or no profiles trigger ON UPDATE OF ban_status sets
--                        the marker transaction-local (set_config(..., true)).
--                        Without it the 3rd reliability strike inside
--                        helper_cancel_booking rolls itself back (the
--                        lh-authz-rls finding on Q281).
--   stale-exempt:table / stale-exempt:rpc
--                        an exemption that no longer describes an ungated
--                        writable object (now gated, no longer writable, gone).
--                        This is what keeps the lists EXACT in both directions.
--
-- The exemption lists are the product decisions. Principle: a banned account
-- may only (a) reduce what it sees, receives or stores (block, mute, archive,
-- unsubscribe, delete its own curation rows, sign out), (b) leave safety and
-- legal records (report, accept terms), (c) emit telemetry. Everything that
-- creates or changes something another person or the marketplace can see, or
-- sets up future activity, is refused.
--
-- Shared by:
--   scripts/check-ban-gate-coverage.mjs          live prod (db-deploy after push, db-drift-detect nightly)
--   scripts/probes/ban-gate-coverage.probe.mjs   PGlite red/green proof
-- Keep it a single SELECT.
WITH table_exempt(tbl, op, why) AS (
  VALUES
  -- (c) telemetry: nobody else sees it; a banned session's errors still need debugging.
  ('analytics_events', 'INSERT', 'telemetry only; no other user sees it'),
  ('error_logs', 'INSERT', 'telemetry only; a banned session errors still need debugging'),
  ('login_history', 'INSERT', 'security audit trail about the banned account itself; more of it helps enforcement'),
  -- (b) safety and legal records.
  ('reports', 'INSERT', 'a banned user can still be a victim; admins see the reporter is banned when triaging'),
  ('legal_acceptances', 'INSERT', 'accepting updated terms is a legal record, needed to appeal or delete'),
  -- (a) reduce what the account sees, receives or stores.
  ('user_blocks', 'INSERT', 'blocking is protective and only reduces contact'),
  ('user_blocks', 'DELETE', 'unblocking re-opens nothing while every contact path is ban-gated'),
  ('thread_mutes', 'INSERT', 'muting only reduces what the account is sent'),
  ('thread_mutes', 'DELETE', 'unmuting an unusable thread changes nothing another person sees'),
  ('thread_archives', 'INSERT', 'archiving only hides a thread from the account itself'),
  ('thread_archives', 'UPDATE', 'archiving only hides a thread from the account itself'),
  ('thread_archives', 'DELETE', 'own inbox organisation; invisible to others'),
  ('thread_pins', 'DELETE', 'removing an own pin; invisible to others'),
  ('notification_preferences', 'INSERT', 'opting out of notifications must work for everyone, banned or not'),
  ('notification_preferences', 'UPDATE', 'opting out of notifications must work for everyone, banned or not'),
  ('notifications', 'UPDATE', 'marking an own notification read; invisible to others'),
  ('notifications', 'DELETE', 'clearing own read notifications; invisible to others'),
  ('push_tokens', 'DELETE', 'sign-out removes the device token; a banned account must be able to stop pushes'),
  ('push_tokens', 'INSERT', 'a banned account still signs in (Q300) and must get account notices such as Restriction lifted; app boot registers the device'),
  ('push_tokens', 'UPDATE', 'the same device registration, re-saved on every app boot'),
  ('favorite_helpers', 'DELETE', 'removing an own saved Helpr shrinks the account footprint'),
  ('saved_jobs', 'DELETE', 'removing an own saved job shrinks the account footprint'),
  ('saved_addresses', 'DELETE', 'removing an own saved address shrinks the account footprint'),
  ('job_card_hidden', 'DELETE', 'un-hiding an own finished job card is a list-view setting; invisible to others'),
  ('saved_searches', 'DELETE', 'removing an own saved search stops alert emails to a banned account'),
  ('pet_profiles', 'DELETE', 'removing own pet data shrinks the account footprint'),
  ('helper_availability', 'DELETE', 'clearing own weekly hours removes the account from availability, never adds it'),
  ('str_calendar_connections', 'DELETE', 'disconnecting an own calendar feed shrinks the account footprint'),
  ('member_section_prefs', 'INSERT', 'the member own display preferences (section order and hidden sections); RLS limits rows to user_id = auth.uid(); no other member can see or be affected by them, so a banned member writing their own layout harms no one (lead lexilombas-25 11-02)'),
  ('member_section_prefs', 'UPDATE', 'the member own display preferences (section order and hidden sections); RLS limits rows to user_id = auth.uid(); no other member can see or be affected by them, so a banned member writing their own layout harms no one (lead lexilombas-25 11-02)'),
  -- Refused by another rule already.
  ('stripe_webhook_events', 'INSERT', 'only policy is false: no client write exists'),
  ('stripe_webhook_events', 'UPDATE', 'only policy is false: no client write exists'),
  ('stripe_webhook_events', 'DELETE', 'only policy is false: no client write exists'),
  -- Admin-only by RLS (policy requires has_role admin). The admin role, not the
  -- member ban ladder, is the control for an admin; and these tables are also
  -- written by consequence code running in the violator's own session, which a
  -- ban gate would break (a banned user could dodge escalation).
  ('admin_audit_log', 'INSERT', 'admin-only by RLS'),
  ('admin_user_notes', 'INSERT', 'admin-only by RLS'),
  ('admin_user_notes', 'UPDATE', 'admin-only by RLS'),
  ('admin_user_notes', 'DELETE', 'admin-only by RLS'),
  ('fraud_flags', 'INSERT', 'admin-only by RLS; also written by consequence code'),
  ('fraud_flags', 'UPDATE', 'admin-only by RLS'),
  ('fraud_flags', 'DELETE', 'admin-only by RLS'),
  ('helper_shadowbans', 'INSERT', 'admin-only by RLS'),
  ('helper_shadowbans', 'UPDATE', 'admin-only by RLS'),
  ('helper_shadowbans', 'DELETE', 'admin-only by RLS'),
  ('louisiana_zip_parishes', 'INSERT', 'admin-only by RLS; reference data'),
  ('louisiana_zip_parishes', 'UPDATE', 'admin-only by RLS; reference data'),
  ('louisiana_zip_parishes', 'DELETE', 'admin-only by RLS; reference data'),
  ('marketing_content', 'INSERT', 'admin-only by RLS'),
  ('marketing_content', 'UPDATE', 'admin-only by RLS'),
  ('marketing_content', 'DELETE', 'admin-only by RLS'),
  ('marketing_settings', 'UPDATE', 'admin-only by RLS'),
  ('notifications', 'INSERT', 'admin-only by RLS; also written by consequence code in the violator session'),
  ('payment_refunds', 'INSERT', 'admin-only by RLS'),
  ('payout_transfers', 'INSERT', 'admin-only by RLS'),
  ('payout_transfers', 'UPDATE', 'admin-only by RLS'),
  ('platform_settings', 'INSERT', 'admin-only by RLS'),
  ('platform_settings', 'UPDATE', 'admin-only by RLS'),
  ('reports', 'UPDATE', 'admin-only by RLS'),
  ('user_bans', 'INSERT', 'admin-only by RLS'),
  ('user_bans', 'UPDATE', 'admin-only by RLS'),
  ('user_bans', 'DELETE', 'admin-only by RLS'),
  ('user_roles', 'DELETE', 'admin-only by RLS'),
  ('user_violations', 'INSERT', 'admin-only by RLS; also written by consequence code in the violator session'),
  ('user_violations', 'UPDATE', 'admin-only by RLS'),
  ('user_violations', 'DELETE', 'admin-only by RLS'),
  ('verification_exceptions', 'INSERT', 'admin-only by RLS'),
  ('verification_exceptions', 'UPDATE', 'admin-only by RLS'),
  ('verification_exceptions', 'DELETE', 'admin-only by RLS')
),
rpc_exempt(fn, why) AS (
  VALUES
  -- Refused by a ban-gated TABLE it writes (the trigger fires inside SECURITY
  -- DEFINER too: auth.uid() is still the caller).
  ('accept_application', 'writes applications + jobs UPDATE, both ban-gated'),
  -- 25 Days sponsor admin (20261109162829): admin-only; each body refuses a non-admin first (has_role admin, checked live 11-10). The admin role, not the member ban ladder, is the control for an admin (same rule as admin_audit_log above).
  ('sponsor_admin_add_invite', 'admin-only (has_role admin first in the body); 25 Days sponsor admin'),
  ('sponsor_admin_add_signup', 'admin-only (has_role admin first in the body); 25 Days sponsor admin'),
  ('sponsor_admin_delete_invite', 'admin-only (has_role admin first in the body); 25 Days sponsor admin'),
  ('sponsor_admin_delete_testimonial', 'admin-only (has_role admin first in the body); 25 Days sponsor admin'),
  ('sponsor_admin_move_day', 'admin-only (has_role admin first in the body); 25 Days sponsor admin'),
  ('sponsor_admin_save_settings', 'admin-only (has_role admin first in the body); 25 Days sponsor admin'),
  ('sponsor_admin_save_testimonial', 'admin-only (has_role admin first in the body); 25 Days sponsor admin'),
  ('sponsor_admin_set_status', 'admin-only (has_role admin first in the body); 25 Days sponsor admin'),
  ('sponsor_admin_set_wall', 'admin-only (has_role admin first in the body); 25 Days sponsor admin'),
  ('sbs_admin_review', 'admin-only (has_role admin first in the body); Small Business Saturday Featured local review (20261120152039)'),
  ('rpc_ensure_my_handle', 'profile link (20261101034834): writes profiles UPDATE (handle), refused for a banned caller by enforce_banned_profile_text_lock (handle is not on its allowed list; auth.uid() is still the caller inside DEFINER; proven in src/test/pglite/profileHandleBanned.pglite.mjs)'),
  ('rpc_set_my_handle', 'profile link (20261101034834): writes profiles UPDATE (handle, handle_changed_at), refused for a banned caller by enforce_banned_profile_text_lock (proven in src/test/pglite/profileHandleBanned.pglite.mjs)'),
  ('accept_group_application', 'writes group_job_helpers, applications, jobs: all ban-gated'),
  ('apply_to_job', 'writes applications INSERT, ban-gated'),
  ('apply_to_job_with_time', 'calls apply_to_job first (applications INSERT, ban-gated), then UPDATEs that applications row (ban-gated)'),
  ('accept_application_at_suggested_time', 'calls accept_application (applications + jobs UPDATE, both ban-gated) and moves the job date (jobs UPDATE, ban-gated)'),
  ('accept_application_on_day', 'calls accept_application (applications + jobs UPDATE, both ban-gated) and moves the job date (jobs UPDATE, ban-gated)'),
  ('accept_direct_offer_on_day', 'calls respond_to_direct_offer, which refuses a banned caller itself (is_caller_banned) and its error undoes the one job_accept_pending row written here'),
  ('decline_job_offer', 'writes applications + jobs UPDATE, both ban-gated'),
  ('give_up_series_dates', 'handing recurring visit dates back only reduces activity (owner decision 6, 2026-09-25); a banned Helpr may still give dates up'),
  ('end_recurring_series', 'ending a series only reduces activity: a banned party may still end one (review 2026-09-25); enforce_ban_gate passes under app.series_end_rpc, set only around its party-checked UPDATE'),
  ('helper_abort_job', 'writes applications + jobs UPDATE, both ban-gated'),
  ('helper_cancel_booking', 'writes applications + jobs UPDATE, both ban-gated'),
  ('helper_mark_on_the_way', 'writes job_tracking + jobs, both ban-gated'),
  ('helper_running_late', 'JOB-610 (Q4-61, 20261209214119): writes messages INSERT, ban-gated; the notifications row beside it is the notice to the poster'),
  ('rpc_request_fix', 'JOB-289 (20261221202009): its job_revisions row and the notice to the hired person are in the same transaction as its jobs UPDATE (jobs UPDATE, ban-gated), so a call by a banned account rolls back whole'),
  ('confirm_job_still_on', 'Q4-08 JOB-238 (20261206043000): its one write is the jobs UPDATE that stamps the day-before confirm of the caller (jobs UPDATE, ban-gated), with the notice to the other side in the same transaction, so a call by a banned account rolls back whole'),
  ('ack_backout_notice', 'only stamps a back-out notice addressed to the caller as seen (Q1575); changes nothing about any job or person'),
  ('mark_applications_viewed', 'writes applications UPDATE, ban-gated'),
  ('send_team_reply', 'writes messages INSERT, ban-gated (a banned user cannot reply in the Louisiana Helpr Team thread; PGlite 2026-10-09: account_restricted)'),
  ('mark_helper_arrival', 'writes jobs UPDATE, ban-gated'),
  ('poster_cancel_job', 'writes jobs UPDATE, ban-gated'),
  ('report_helper_no_show', 'writes jobs UPDATE, ban-gated'),
  ('respond_to_review', 'writes reviews UPDATE, ban-gated'),
  ('rpc_open_dispute', 'open_dispute_as writes disputes + jobs, both ban-gated'),
  ('rpc_report_crew_member_problem', 'JWO-23 (20261228154153): it calls rpc_open_dispute, whose disputes + jobs writes are both ban-gated, and writes crew_dispute_sides INSERT/UPDATE, ban-gated'),
  ('rpc_add_dispute_evidence', 'writes disputes + jobs UPDATE, both ban-gated'),
  ('rpc_escalate_dispute', 'writes jobs UPDATE, ban-gated'),
  ('rpc_withdraw_dispute', 'writes disputes + jobs UPDATE, both ban-gated'),
  ('rpc_answer_dispute', 'JOB-456 (fix queue 12-03 Q1-11, 20261207105243): it writes the disputes UPDATE of poster_answer, or the row of the crew member who answers in crew_dispute_sides (20261228154153), both ban-gated; it only row-locks the jobs row'),
  ('rpc_helper_mark_done', 'writes jobs UPDATE, ban-gated'),
  ('rpc_group_member_confirm', 'writes group_job_helpers UPDATE, ban-gated'),
  ('rpc_group_member_mark_arrival', 'writes group_job_helpers + jobs, both ban-gated'),
  ('rpc_group_member_mark_done', 'writes group_job_helpers (UPDATE, and DELETE of unconfirmed spots at completion) + applications + jobs, all ban-gated'),
  ('rpc_group_member_on_the_way', 'writes group_job_helpers + job_tracking + jobs, all ban-gated'),
  ('rpc_group_member_set_proof', 'writes group_job_helpers UPDATE, ban-gated'),
  ('rpc_poster_confirm_member_arrival', 'writes group_job_helpers UPDATE, ban-gated'),
  ('rpc_poster_approve_member', 'JOBS-3 (20261101044659): its one write is the group_job_helpers UPDATE that stamps poster_confirmed_completion_at (UPDATE, ban-gated), with the member notice in the same transaction, so a call by a banned poster rolls back whole'),
  ('rpc_poster_report_member_no_show', 'JOBS-3 (20261101031804): deletes the no-show member group_job_helpers row (DELETE, ban-gated) in the same transaction as its applications + jobs + user_violations writes, so a call by a banned poster rolls back whole'),
  ('rpc_poster_remove_crew_member', 'JOB-495 (fix queue 12-03 Q1-29, 20261206175919): deletes the member group_job_helpers row (DELETE, ban-gated) in the same transaction as the member notice (and, since JOB-503 20261222200207, the crew_block_fees row and the late cancel strike), so a call by a banned poster rolls back whole'),
  ('record_job_view', 'writes job_views INSERT, ban-gated'),
  ('record_app_open', 'app sign-ins (20261120150247, owner 2026-11-20): writes only the own app_installs row of the caller (first and latest native-app sign-in time, platform, app version); nothing another member sees, so a banned member changes nothing'),
  ('record_my_signup_source', 'OPS-5 (20261031220447): writes only the own member_signup_sources row of the caller (a sign-up source tag, accounts under 2 days old); nothing another member sees, so a banned member changes nothing'),
  ('record_profile_view', 'writes profile_views INSERT, ban-gated (its handler turns the refusal into false, no row)'),
  ('set_available_now', 'writes profiles.available_until, refused by the banned-profile lock'),
  ('clear_available_now', 'clearing available_until only removes the account from Available now; the profile lock allows exactly that'),
  ('save_weekly_availability', 'SECURITY INVOKER: its INSERT is ban-gated; a delete-only call just clears own hours'),
  ('set_day_off', 'SECURITY INVOKER (JOB-251, 20261222070105): its INSERT is ban-gated; clearing a day off only removes own row'),
  -- Admin-only: the body refuses anyone without has_role admin.
  ('admin_delete_review', 'admin-only (body checks has_role admin)'),
  ('admin_set_job_flag_review', 'admin-only (body checks has_role admin; JOB-572 flagged-job review mark, 20261217110030)'),
  ('admin_alert_handled', 'admin-only (body checks has_role admin; ADM-07 Mark Handled, 20261228093311)'),
  ('admin_lift_helper_restriction','admin-only (body checks has_role admin; JOB-579 End restriction, 20261217110800)'),
  ('admin_set_store_review_grant', 'admin-only (body checks has_role admin; SHO-508, 20261215232433)'),
  ('admin_cancel_job', 'admin-only (body checks has_role admin; JOB-562 Remove Job / Manual Override cancel, 20261206133653, restated 20261206143054)'),
  ('admin_declutter_save_meetup_spot', 'admin-only (body checks has_role admin; Q2425 meetup spots, 20261027204500)'),
  ('declutter_appeal_strike', 'stays open to a banned account like a report: appealing a strike is how a wrong one is undone; it writes only the strike row of the caller and tells admins (DEC-492, 20261215195441)'),
  ('declutter_admin_waive_fee_debt', 'admin-only (body checks has_role admin; Q1928 gap 1 amounts owed, 20261102065446)'),
  ('declutter_admin_record_ship_claim', 'admin-only (body checks has_role admin; shipping carrier claims, 20261103213005)'),
  ('declutter_admin_request_return_label', 'admin-only (body checks has_role admin; shipping return labels, 20261103212046)'),
  ('declutter_admin_mark_ship_claim_sent', 'admin-only (body checks has_role admin; claim payout sent by hand, 20261103214253)'),
  ('admin_declutter_save_donation_partner', 'admin-only (body checks has_role admin; Q2428 partner charities, 20261027222743)'),
  ('admin_review_category_suggestion', 'admin-only (body checks has_role admin; trades suggest-a-category)'),
  ('admin_mark_category_suggestion_added', 'admin-only (body checks has_role admin; SHO-457 marks an approved suggestion added, audited)'),
  ('admin_set_payout_hold', 'admin-only (body checks has_role admin; Q764)'),
  ('admin_release_payout_hold', 'admin-only (body checks has_role admin; Q764)'),
  ('admin_deny_payout_hold', 'admin-only (body checks has_role admin; Q764)'),
  ('admin_confirm_ban_settlement', 'admin-only (body checks has_role admin; Q1324)'),
  ('admin_resolve_ban_evasion_match', 'admin-only (body checks has_role admin; Q1324)'),
  ('admin_reverse_violation', 'admin-only (body checks has_role admin)'),
  ('admin_send_team_message', 'admin-only (body checks has_role admin); also writes messages INSERT, ban-gated'),
  ('admin_set_feature_switch', 'admin-only (body checks has_role admin); writes feature_switches and admin_audit_log (20261012031120)'),
  ('resolve_stalled_job_flag', 'admin-only (body checks has_role admin)'),
  ('resolve_approval_escalation', 'admin-only (body checks has_role admin; owner 2026-10-23 approval queue)'),
  ('review_credential', 'admin-only (body checks has_role admin)'),
  ('rpc_clear_test_mode_dispute_stamp', 'admin-only (body checks has_role admin; Q1280)'),
  ('rpc_clear_test_mode_dispute_refund_stamp', 'admin-only (body checks has_role admin; Q1383)'),
  ('choose_new_social_account', 'pre-account: called signed-out (anon) before any account exists, keyed by a random choice id; a banned user has no session here (Q446)'),
  ('declutter_admin_apply_seller_fault', 'admin-only (body checks has_role admin or is_server_context; Declutter Add a Helpr A10 hand tool)'),
  ('declutter_manager_end', 'ending a managers access must always work, even for a restricted seller (safety; lead 11-01 6:16 PM, 20261101181005)'),
  ('declutter_remove_cart_item', 'a banned buyer may still let a reserved item go: releasing a hold only helps the seller (A2-8, 2026-10-28; no money moves)'),
  ('declutter_claim_free', 'one-line wrapper: returns declutter_request_free, which refuses a banned caller itself (is_caller_banned, account_restricted; Q2487, 20261030064021)'),
  ('declutter_request_free_at', 'wrapper: calls declutter_request_free first, which refuses a banned caller itself (is_caller_banned, account_restricted); then only sets pickup_at on the callers own new ask (owner 11-01, 20261101174857)'),
  ('declutter_free_no_times_seen', 'Q4-64 FTU-0714 (20261204073355): returns before any write when declutter_member_out(auth.uid()) (banned, temp-banned or 3 strikes, the same ban_status test) and writes only its own one-per-item-per-day note plus one notice to the giver; no money moves'),
  ('declutter_mark_talk_read', 'Declutter chats (20261101200929): only stamps the callers own read time on a chat they are a party to; posts no content and moves no money, so a banned member can still read'),
  ('shops_save_my_shop_all', 'Save my shop in one call (SHO-048, 20261206204014): its first statement is shops_save_my_shop, which raises for a banned caller (is_caller_banned) before any write, then shops_set_hours and shops_set_custom_orders, which each check is_caller_banned too; one transaction, so a refusal writes nothing'),
  ('shops_set_delivery', 'Shops delivery (20261106180902): gated through shops_assert_owner_eligible(), which raises account_restricted for a banned caller before the one UPDATE of the callers own shop'),
  ('shops_cancel_preorder', 'Shops preorders (20261108184654): the buyer cancels their own paid preorder before the shop marks it ready; it only refunds the callers own money (no content, nothing new committed), so a banned buyer can still get out, as shop-checkout cancel'),
  ('declutter_funnel_event', 'Declutter buy funnel (20261108203450): records one anonymous-or-own analytics step (item view, buy tap, checkout opened, back from Stripe); no content, no money, nothing another member sees, so a banned account is not refused'),
  ('poster_remove_crew_member_quote', 'JOB-503 (20261222200207): a dry run of rpc_poster_remove_crew_member for the job own poster, always rolled back, so nothing it does is kept; that function is refused whole for a banned poster'),
  ('photo_upload_allowed', 'SEC-03 (20261226065128): asks storage whether the caller may write one file, as the caller and under every storage policy (the ban one included, so a banned member is told no); the insert it tries is always rolled back, so nothing it does is kept'),
  ('block_quote', 'JOB-414 (20261221203030): a dry run of block_user_and_settle for the caller, always rolled back, so nothing it does is kept; that function keeps a banned callers block and settles nothing (Q301)'),
  ('declutter_block_talk_writer', 'Declutter chat Block (MNO-16, 20261228102835): as shops_block_talk_other, blocking is protective and only reduces contact; it goes through block_user_and_settle, which for a banned caller keeps the block and settles nothing (Q301), and it refuses two people who share a job, so no job or money moves'),
  ('shops_block_talk_other', 'Shops chat Block (SHO-386, 20261206172128): blocking is protective and only reduces contact (as user_blocks INSERT); it goes through block_user_and_settle, which for a banned caller keeps the block and settles nothing (Q301), so a harassed banned member can still block and no job or money moves'),
  ('shops_mark_talk_read', 'Shops chats (20261105185006): only stamps the callers own read time on a shop chat they are a party to; posts no content and moves no money, so a banned member can still read'),
  ('rentals_mark_talk_read', 'Homes messages (20261106182837): only stamps the callers own read mark on a Homes thread they are a side of; posts no content and moves no money, so a banned member can still read'),
  ('helpr_stop_sharing', 'live delivery map (20261101184555): only deletes the callers own live-position rows; a banned Helpr can always stop sharing their location (privacy), and it posts no content and moves no money'),
  ('declutter_withdraw_bundle', 'a banned buyer may still take back an open bundle ask: withdrawing only releases the sellers items (Q2268, 20261104103528; no money moves)'),
  ('declutter_withdraw_free_request', 'a banned requester may still take back an open free ask: withdrawing only frees the item for the giver (Q2487, 20261030064021; no money moves)'),
  ('cancel_job_visit', 'Job visits (20261209235000, owner 12-09): a banned poster or Helpr may still call off a visit to see a job: cancelling only ends their own visit and tells the other side (no money moves, nothing new is committed)'),
  ('declutter_remove_wanted_photo', 'a banned member may still remove a photo from a Wanted post of their own: removing only takes their content down (20261030064727; no money moves)'),
  ('rpc_admin_end_recurring_series', 'admin-only (body checks has_role admin; Q417)'),
  ('admin_release_job_payout_hold', 'admin-only (body checks has_role admin, or a server context for the SQL editor; Q1491)'),
  ('rpc_decide_dispute', 'admin-only (body checks has_role admin)'),
  ('rpc_decide_crew_dispute', 'admin-only (body checks has_role admin; Q728)'),
  ('rpc_settle_dispute_without_payment', 'admin-only (body checks has_role admin)'),
  ('rpc_close_test_mode_dispute', 'admin-only (body checks has_role admin; Q1769)'),
  ('rpc_supersede_dispute_decision', 'admin-only (body checks has_role admin)'),
  ('admin_rule_helpr_fault', 'admin-only (body checks has_role admin; J4 Helpr at fault)'),
  ('admin_payout_release', 'admin-only (body checks has_role admin; held-for-review payouts back to automatic)'),
  ('shops_admin_pay_shop', 'admin-only (body checks has_role admin first; Shops M4 decides a problem by paying the shop, audited)'),
  ('shops_admin_refund_order', 'admin-only (body checks has_role admin first; Shops M4 refunds an order by one of four reasons, audited)'),
  ('shops_admin_refund_part', 'admin-only (body checks has_role admin first; SHO-301 refunds part of an order, audited)'),
  ('shops_admin_remove_strike', 'admin-only (body checks has_role admin first; Shops M4 removes one Shops strike, audited)'),
  ('shops_admin_give_strike', 'admin-only (body checks has_role admin first; Shops M4 gives one admin strike per order and side, audited)'),
  ('admin_payout_settle_by_hand', 'admin-only (body checks has_role admin; held-for-review payout recorded as settled by hand)'),
  -- No user-visible write.
  ('get_helper_earnings_export', 'read-only; VOLATILE only by default'),
  ('search_profiles_by_name', 'a read; its only write is its own rate-limit log'),
  ('rpc_record_application_attempt', 'writes only application_rate_log; the apply it precedes is ban-gated'),
  -- Allowed by product decision.
  ('declutter_record_item_view', 'Declutter item views (20261105163501, owner request 11-05): a banned account still signs in and browses (Q300); a view only adds one to the seller-only unique-view count, posts no content and moves no money'),
  ('toggle_thread_mute', 'muting is protective and only reduces what the account is sent'),
  ('set_thread_snooze', 'snoozing is muting with an end date'),
  ('clear_my_job_post_draft', 'OPS-3 (20261030223154): deletes only the caller own unfinished job post, which nobody else sees; removing your own data must work for every account'),
  ('clear_thread_mute', 'unmuting an unusable thread changes nothing another person sees'),
  ('register_push_subscription', 'web push (20261030022344): the browser twin of the push_tokens INSERT/UPDATE exemption; a banned account still signs in (Q300) and must get account notices such as Restriction lifted. It saves only the caller own browser subscription, which nobody else sees'),
  ('unregister_push_subscription', 'web push (20261030022344): the browser twin of the push_tokens DELETE exemption; sign-out removes only the caller own browser subscription, and a banned account must be able to stop pushes'),
  ('revoke_push_devices', 'JOB-608 (Q4-61, 20261209214120): deletes only the caller own push_tokens and push_subscriptions rows on Log out everywhere; a banned account must be able to stop pushes'),
  ('dismiss_sms_phone_prompt', 'SMS phone ask (20261027183058): stamps only the caller own notification_preferences row so the prompt stops; like opting out of notifications it must work for everyone, and it changes nothing another person sees'),
  ('helpr_set_vehicle', 'Declutter vehicle match Q2452 (20261028012406): the 3-argument overload, kept for installed app builds, writes nothing itself; it only delegates to the 4-argument helpr_set_vehicle(p_has_car, ...), which calls is_caller_banned() and refuses a banned caller before any write (proven in src/test/pglite/helprVehicleMatch.pglite.mjs). The check reads overloads by name, so the delegating overload needs this entry'),
  ('helpr_go_online', 'Declutter go-online 20261027203030: going ONLINE runs helpr_task_assert_helpr (which calls is_caller_banned()); going OFFLINE only clears the caller own helpr_delivery_online row so offers stop, like clear_available_now, and changes nothing another person sees'),
  ('rentals_end_tenancy', 'ending a tenancy (or revoking an unused invite) only removes access, like end_recurring_series: a banned tenant or landlord may still leave; it creates nothing and every other Rentals write is ban-gated'),
  ('rpc_instant_book_decline', 'CMP-4: the booked Helpr says they cannot make it; it only ends their own booking (the job reopens), moves no money and posts no content, so a banned Helpr can still step back as decline_job_offer does'),
  ('rpc_poster_withdraw_offer', 'Q2604 (20261102103429): the poster takes back their own unanswered offer; it only ends that offer (the job reopens or the direct offer clears), moves no money and posts no content, and its jobs and applications UPDATEs pass the ban-gate triggers (trg_ban_gate_jobs_update, applications:UPDATE)'),
  ('rpc_withdraw_refund_request', 'board 141: the poster withdraws their own refund request (open or declined, before a dispute exists); it only closes the request, moves no money and posts no content, and asking is ban-gated (rpc_open_refund_request refuses a banned caller)'),
  ('rentals_withdraw_request', 'the tenant pulls back their own undecided maintenance request (status submitted -> withdrawn); it only reduces activity and posts nothing, and filing one is ban-gated'),
  ('link_str_turnover_job', 'Q768: points the caller own STR turnover at the caller own open job; posting that job is ban-gated, and the link changes nothing another person sees'),
  ('apply_message_violation_consequence', 'only ever escalates the caller own ladder; refusing it would let a ban dodge escalation'),
  ('apply_cancellation_violation_consequence', 'only escalates the caller own ladder for their own cancelled job'),
  ('apply_low_rating_flag', 'derived from reviews that already exist; needs a prior review by the caller, which a ban cannot add'),
  ('process_referral', 'enrols the caller only; enforce_referral_credit_eligibility already refuses banned accounts'),
  ('sponsor_log_visit', '25 Days page view counter (20261109162829): anon-callable, inserts one row of ref + referrer origin + device and posts no content anyone else reads; refusing a banned member would only hide a page view'),
  ('gift_wish_list_save', 'Gift guides wish list (20261120062130, owner 11-20): saves a list of gift refs (guide slug + item id) and its name for a share link, or the caller own synced list; anon-callable by design (the guides are signed out), rate limited, posts no content to anyone else and moves no money; refusing a banned member would only stop them sharing a gift list'),
  ('gift_price_alert_subscribe', 'Saved-gift price alerts (*_gift_price_alerts.sql, owner 11-21): saves an email address and its saved gift links for price-drop emails with no account needed; anon-callable by design (the gift guides are signed out), consent box required, rate limited per address and per email, posts no content to anyone and moves no money; refusing a banned member would only stop them getting price emails'),
  ('secret_santa_create', 'Gift guides Secret Santa (20261120062334, owner 11-20): stores a drawn group (first names, slots, a budget, a day) with no account; anon-callable by design (the drawer is signed out), rate limited per address, posts no content to anyone and moves no money; refusing a banned member would only stop them drawing names'),
  ('secret_santa_set_wish_list', 'Gift guides Secret Santa (20261120062334): attaches a wish list code to the one row its token hash opens; anon-callable by design (reveal links have no account), posts no content and moves no money'),
  ('secret_santa_cancel', 'Gift guides Secret Santa (20261121011706, holiday audit C2): deletes a drawn group only when the caller presents the token of every person in it (the organizer before a redraw); anon-callable by design (the drawer has no account), posts no content to anyone and moves no money; refusing a banned member would only stop them cancelling their own draw'),
  ('gift_wish_list_new_link', 'Gift guides wish list (20261120062130, security review #5): gives the caller own list a new share code so an old link stops working; it only reduces what others can see, moves no money and posts nothing'),
  ('gift_wish_lists_share', 'Gift guides lists share (20261121204723, owner 11-21 "share all lists"): saves a snapshot of several named gift lists (guide slug + item id refs, user_id NULL) for one share code; anon-callable by design, rate limited on the same budget as gift_wish_list_save, posts no content to anyone else and moves no money; refusing a banned member would only stop them sharing gift ideas'),
  ('wish_link_request_add', 'Gift lists links to create (20261121221514, owner 11-21): queues a pasted shop link or typed gift idea (no account id stored) so an admin can make our affiliate link; anon-callable by design (the guides are signed out), rate limited, posts no content to anyone else and moves no money; refusing a banned member would only stop them asking for a gift link'),
  ('admin_wish_link_request_fill', 'admin-only (has_role admin first in the body); gift lists links to create, sets our affiliate link (20261121221514)'),
  ('admin_wish_link_request_dismiss', 'admin-only (has_role admin first in the body); gift lists links to create, dismisses a request (20261121221514)'),
  ('gift_wish_list_delete', 'Gift guides (20261122024017, holiday audit 1121): deletes the caller own wish list row only; a banned member must still be able to delete their own data'),
  ('gift_wish_list_claim', 'Gift guides (20261122024017): stores a token hash for a fresh guest share snapshot so the browser that made it can stop the link; anon-callable by design, posts nothing to anyone and moves no money'),
  ('gift_wish_list_unshare', 'Gift guides (20261122024017): stops a guest share link with its token (deletes that snapshot); removing ones own shared data is always allowed, banned or not')
),
ops(op, bit) AS (VALUES ('INSERT', 4), ('DELETE', 8), ('UPDATE', 16)),
tbls AS (
  SELECT c.oid, c.relname AS tbl, c.relrowsecurity AS rls
    FROM pg_class c
   WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
),
writable AS (
  SELECT t.oid, t.tbl, o.op, o.bit
    FROM tbls t CROSS JOIN ops o
   WHERE (CASE WHEN o.op = 'DELETE' THEN has_table_privilege('authenticated', t.oid, 'DELETE')
               ELSE has_any_column_privilege('authenticated', t.oid, o.op) END)
     AND (NOT t.rls OR EXISTS (
           SELECT 1 FROM pg_policies pol
            WHERE pol.schemaname = 'public' AND pol.tablename = t.tbl
              AND pol.cmd IN (o.op, 'ALL')
              AND (pol.roles && ARRAY['authenticated', 'public']::name[])))
),
gated AS (
  SELECT DISTINCT tg.tgrelid AS oid, o.op
    FROM pg_trigger tg
    JOIN pg_proc p ON p.oid = tg.tgfoid
    CROSS JOIN ops o
   WHERE NOT tg.tgisinternal
     AND tg.tgenabled <> 'D'
     AND (tg.tgtype & 2) = 2            -- BEFORE
     AND (tg.tgtype & 1) = 1            -- FOR EACH ROW
     AND (tg.tgtype & o.bit) = o.bit
     AND p.prosrc ILIKE '%is_caller_banned()%'
),
table_offenders AS (
  SELECT 'table:ungated'::text AS rule, w.tbl AS object, w.op AS detail
    FROM writable w
   WHERE NOT EXISTS (SELECT 1 FROM gated g WHERE g.oid = w.oid AND g.op = w.op)
     AND NOT EXISTS (SELECT 1 FROM table_exempt e WHERE e.tbl = w.tbl AND e.op = w.op)
),
stale_table AS (
  SELECT 'stale-exempt:table'::text AS rule, e.tbl AS object, e.op AS detail
    FROM table_exempt e
   WHERE NOT EXISTS (
     SELECT 1 FROM writable w
      WHERE w.tbl = e.tbl AND w.op = e.op
        AND NOT EXISTS (SELECT 1 FROM gated g WHERE g.oid = w.oid AND g.op = w.op))
),
rpcs AS (
  SELECT p.oid, p.proname, p.prosrc
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.prokind = 'f'
     AND p.provolatile = 'v'
     AND p.prorettype NOT IN ('pg_catalog.trigger'::regtype, 'pg_catalog.event_trigger'::regtype)
     AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
     AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid = 'pg_proc'::regclass AND d.objid = p.oid AND d.deptype = 'e')
),
rpc_offenders AS (
  SELECT DISTINCT 'rpc:ungated'::text AS rule, r.proname::text AS object, 'EXECUTE'::text AS detail
    FROM rpcs r
   WHERE r.prosrc NOT ILIKE '%is_caller_banned()%'
     AND NOT EXISTS (SELECT 1 FROM rpc_exempt e WHERE e.fn = r.proname)
),
stale_rpc AS (
  SELECT 'stale-exempt:rpc'::text AS rule, e.fn AS object, 'EXECUTE'::text AS detail
    FROM rpc_exempt e
   WHERE NOT EXISTS (SELECT 1 FROM rpcs r WHERE r.proname = e.fn AND r.prosrc NOT ILIKE '%is_caller_banned()%')
),
storage_offenders AS (
  SELECT 'storage:ungated'::text AS rule, 'storage.objects'::text AS object, c.cmd AS detail
    FROM (VALUES ('INSERT'), ('UPDATE')) c(cmd)
   WHERE to_regclass('storage.objects') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_policies pol
        WHERE pol.schemaname = 'storage' AND pol.tablename = 'objects'
          AND pol.permissive = 'RESTRICTIVE'
          AND pol.cmd IN (c.cmd, 'ALL')
          AND (pol.roles && ARRAY['authenticated', 'public']::name[])
          AND coalesce(pol.with_check, '') ILIKE '%is_caller_banned()%'
          AND (c.cmd = 'INSERT' OR coalesce(pol.qual, '') ILIKE '%is_caller_banned()%'))
),
auth_ban_writers AS (
  SELECT 'auth-ban:writer'::text AS rule, p.proname::text AS object, 'banned_until'::text AS detail
    FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.prosrc ~* 'update\s+auth\.users'
     AND p.prosrc ILIKE '%banned_until%'
),
auth_ban_set AS (
  SELECT 'auth-ban:set'::text AS rule, u.id::text AS object, 'banned_until ' || u.banned_until::text AS detail
    FROM auth.users u
   WHERE u.banned_until IS NOT NULL AND u.banned_until > now()
),
carveout AS (
  -- Three parts, each reported on its own: both refusing functions honour the
  -- marker, and a profiles trigger that fires on UPDATE OF ban_status sets it
  -- TRANSACTION-LOCAL (is_local = true). A session-level marker would outlive
  -- the request on a pooled connection and wave a later banned request through.
  SELECT 'gate:no-same-txn-carveout'::text AS rule, f.fn AS object, 'does not honour app.ban_started_in_txn'::text AS detail
    FROM (VALUES ('public.enforce_ban_gate'), ('public.enforce_banned_profile_text_lock')) f(fn)
   WHERE NOT EXISTS (
           SELECT 1 FROM pg_proc p
            WHERE p.oid = to_regprocedure(f.fn || '()')
              AND p.prosrc ILIKE '%current_setting(''app.ban_started_in_txn'', true) IS DISTINCT FROM auth.uid()::text%')
  UNION ALL
  SELECT 'gate:no-same-txn-carveout'::text, 'public.profiles'::text,
         'no trigger ON UPDATE OF ban_status sets app.ban_started_in_txn transaction-local'::text
   WHERE NOT EXISTS (
           SELECT 1 FROM pg_trigger tg JOIN pg_proc p ON p.oid = tg.tgfoid
            WHERE tg.tgrelid = to_regclass('public.profiles')
              AND NOT tg.tgisinternal AND tg.tgenabled <> 'D'
              AND (tg.tgtype & 16) = 16
              AND (cardinality(tg.tgattr::int2[]) = 0
                   OR (SELECT a.attnum FROM pg_attribute a
                        WHERE a.attrelid = tg.tgrelid AND a.attname = 'ban_status') = ANY (tg.tgattr::int2[]))
              AND p.prosrc ~* 'set_config\(\s*''app\.ban_started_in_txn''\s*,[^;]*,\s*true\s*\)')
)
SELECT rule, object, detail FROM table_offenders
UNION ALL SELECT rule, object, detail FROM stale_table
UNION ALL SELECT rule, object, detail FROM rpc_offenders
UNION ALL SELECT rule, object, detail FROM stale_rpc
UNION ALL SELECT rule, object, detail FROM storage_offenders
UNION ALL SELECT rule, object, detail FROM auth_ban_writers
UNION ALL SELECT rule, object, detail FROM auth_ban_set
UNION ALL SELECT rule, object, detail FROM carveout
ORDER BY 1, 2, 3
