// Admin RPC read/write classification, shared by the prod-audit spec
// (e2e/prod-audit/admin-views.spec.ts, which uses READ_RPC as its firewall)
// and the PR-time guard src/test/adminRpcsClassified.test.ts. Moved here
// 2026-10-04: the check is static, yet it ran only in the nightly suite, so
// admin_gift_card_paid_job_ids (Q454, merged 2026-10-04) first showed up as a
// red prod-audit run instead of a red PR.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Read RPCs by prefix, plus read RPCs whose names carry no read verb. Adding a
 * name here is a claim that the function does not write: check
 * `pg_get_functiondef` on prod first.
 *
 * `admin_stalled_job_queue` added 2026-09-20. Verified live on prod before
 * adding: `LANGUAGE sql STABLE SECURITY DEFINER`, one SELECT over
 * `job_completion_nudges JOIN jobs`, and `pg_proc.provolatile = 's'`.
 *
 * `admin_last_activity` and `admin_last_logins` added 2026-09-30. Verified live
 * on prod: both `LANGUAGE sql STABLE`, one SELECT (jobs/applications and
 * login_history), `pg_proc.provolatile = 's'`.
 *
 * `admin_ban_settlement_reviews` added 2026-10-05 (Q1324): plpgsql STABLE
 * SECURITY DEFINER, SELECTs only (migration 20261006014801). Not on prod until
 * that migration lands: re-check provolatile = 's' there after it deploys.
 *
 * `admin_gift_card_paid_job_ids` added 2026-10-04 (Q454's gift-refund warning).
 * Verified live on prod: `pg_proc.provolatile = 's'`, SECURITY DEFINER, no
 * INSERT/UPDATE/DELETE in its body.
 * `admin_booking_sources` added 2026-10-30 (B66 Book me, 20261030013347): STABLE,
 * SECURITY DEFINER, a single SELECT (read from the migration; it reaches prod on merge).
 * `admin_signup_source_report` added 2026-10-31 (OPS-5, 20261031220447): plpgsql STABLE SECURITY DEFINER, one
 * RETURN QUERY SELECT, no INSERT/UPDATE/DELETE (read from the migration; re-check provolatile = 's' after deploy).
 * `declutter_admin_fee_debts` added 2026-11-02 (Q1928 gap 1, 20261102065446): plpgsql STABLE SECURITY DEFINER, one
 * RETURN QUERY SELECT, no INSERT/UPDATE/DELETE (read from the migration; re-check provolatile = 's' after deploy).
 * `admin_payout_batch_money_modes` added 2026-11-03 (Q2088, 20261103102100): LANGUAGE sql STABLE SECURITY DEFINER,
 * one SELECT, no INSERT/UPDATE/DELETE (read from the migration; re-check provolatile = 's' after deploy).
 * `admin_sales_tax_adjustments` added 2026-11-04 (Q1918, 20261105021744): plpgsql STABLE SECURITY DEFINER, an admin
 * check, then one RETURN QUERY SELECT, no INSERT/UPDATE/DELETE (read from the migration; re-check provolatile = 's' after deploy).
 * `admin_app_signins_week` added 2026-11-20 (owner app sign-ins, 20261120150247): plpgsql STABLE SECURITY DEFINER, an
 * admin check, then one SELECT into jsonb, no INSERT/UPDATE/DELETE (read from the migration; re-check provolatile = 's' after deploy).
 * `admin_wish_link_requests` added 2026-11-21 (Santa wish links, 20261121221514): STABLE SECURITY DEFINER, an admin
 * check, then one SELECT, no INSERT/UPDATE/DELETE (read from the migration; re-check provolatile = 's' after deploy).
 * `shops_admin_refund_preview` added 2026-12-07 (SHO-298, 20261206202338): plpgsql STABLE SECURITY DEFINER, an admin
 * check, then one SELECT over shop_refund_amounts (LANGUAGE sql STABLE) for three reasons, no INSERT/UPDATE/DELETE
 * (read from the migration; re-check provolatile = 's' after deploy).
 * `shops_admin_refund_part_preview` added 2026-12-22 (SHO-301, 20261222200304): plpgsql STABLE SECURITY DEFINER, an
 * admin check, then SELECTs over one order and its part refunds, no INSERT/UPDATE/DELETE (read from the migration;
 * re-check provolatile = 's' after deploy).
 * `shops_admin_directory` added 2026-12-07 (SHO-444, 20261207121604): plpgsql STABLE SECURITY DEFINER, an admin
 * check, then one SELECT over shops, shop_orders, shop_order_lines and profiles, no INSERT/UPDATE/DELETE (read from the
 * migration; re-check provolatile = 's' after deploy).
 * `declutter_admin_item` added 2026-12-11 (DEC-573, 20261210211000): plpgsql STABLE SECURITY DEFINER, an admin check,
 * then SELECTs over one listing and its photos, no INSERT/UPDATE/DELETE (read from the migration; re-check
 * provolatile = 's' after deploy).
 * `admin_test_user_ids` added 2026-12-15 (DEC-586, 20261215194754): plpgsql STABLE SECURITY DEFINER, an admin check,
 * then one SELECT over the given ids (is_test_subject), no INSERT/UPDATE/DELETE (read from the migration; re-check
 * provolatile = 's' after deploy).
 * `declutter_admin_reported_talk_messages` added 2026-12-28 (MNO-16, 20261228102835): plpgsql STABLE SECURITY DEFINER, an
 * admin check, then one SELECT over the reported messages' writers, no INSERT/UPDATE/DELETE (read from the migration;
 * re-check provolatile = 's' after deploy).
 * `admin_notification_log`, `admin_audit_entries` (ADM-03/04, 20261228095709) and `admin_declutter_money` (ADM-09,
 * 20261228101748) added 2026-12-28: each plpgsql STABLE SECURITY DEFINER, an admin check, then SELECTs into jsonb, no
 * INSERT/UPDATE/DELETE (read from the migrations; re-check provolatile = 's' after deploy).
 */
export const READ_RPC =
  /\/rest\/v1\/rpc\/(get_|list_|count_|admin_get_|admin_list_|search_|admin_support_queue(\?|$)|admin_support_replies(\?|$)|admin_stalled_job_queue(\?|$)|admin_notification_crosses_seed_boundary(\?|$)|admin_last_activity(\?|$)|admin_email_visit_report(\?|$)|admin_payouts_held_for_review(\?|$)|admin_job_payout_holds(\?|$)|shops_admin_queue(\?|$)|admin_last_logins(\?|$)|admin_ban_settlement_reviews(\?|$)|admin_gift_card_paid_job_ids(\?|$)|admin_section_funnel(\?|$)|admin_sms_status(\?|$)|admin_approval_escalation_queue(\?|$)|admin_booking_sources(\?|$)|admin_signup_source_report(\?|$)|declutter_admin_fee_debts(\?|$)|declutter_funnel_counts(\?|$)|admin_payout_batch_money_modes(\?|$)|declutter_admin_ship_claims_due(\?|$)|admin_sales_tax_adjustments(\?|$)|admin_app_signins_week(\?|$)|admin_wish_link_requests(\?|$)|shops_admin_refund_preview(\?|$)|shops_admin_refund_part_preview(\?|$)|shops_admin_directory(\?|$)|declutter_admin_item(\?|$)|admin_test_user_ids(\?|$)|admin_flagged_job_count(\?|$)|admin_queue_counts(\?|$)|admin_notification_log(\?|$)|admin_audit_entries(\?|$)|admin_declutter_money(\?|$)|declutter_admin_reported_talk_messages(\?|$))/;

/**
 * Admin RPCs that WRITE. Not an allow-list — the opposite: naming one here is
 * how the inventory check below is told "yes, the firewall is right to refuse
 * this one". Each verified `provolatile = 'v'` on prod, 2026-09-20.
 */
export const WRITE_RPC = new Set([
  // 2026-12-28 (JWO-23, 20261228154153): "Record decision" on a crew's dispute. plpgsql VOLATILE SECURITY DEFINER, admin
  // only (has_role first), decides every member's share (read from the migration; re-check provolatile = 'v' after deploy).
  "rpc_decide_crew_dispute",
  // 2026-12-28 (ADM-07, 20261228093311): "Mark Handled" on an app problem. plpgsql VOLATILE SECURITY DEFINER, admin only
  // (has_role first), updates ops_alert_ledger and writes admin_audit_log (read from the migration; re-check
  // provolatile = 'v' after deploy).
  "admin_alert_handled",
  // audit-ml-1216 jobs train (read from the migrations; re-check provolatile = 'v' after deploy), each plpgsql VOLATILE
  // SECURITY DEFINER, admin only (has_role admin first):
  // JOB-577 (Admin > Payouts calls it now; defined 20261015022636): releases one job's payout hold.
  "admin_release_job_payout_hold",
  // JOB-579 (20261217110800): ends a Helpr's application restriction and writes admin_audit_log.
  "admin_lift_helper_restriction",
  // JOB-572 (20261217110030): marks a flagged job reviewed or reopens it (admin_job_flag_reviews + admin_audit_log).
  "admin_set_job_flag_review",
  // 2026-12-07 (land #5169, JOB-562 fix queue 12-03 Q1-01; 20261206133653, restated 20261206143054): Admin > Jobs
  // Remove Job / Manual Override > Cancel. plpgsql VOLATILE (no volatility keyword) SECURITY DEFINER, admin only
  // (has_role admin first), cancels the job and writes job_fee_waivers + admin_audit_log (read from the migration;
  // re-check provolatile = 'v' after deploy).
  "admin_cancel_job",
  // 2026-11-21 (Santa wish links, 20261121221514): fill / dismiss one queued wish-link request; each plpgsql
  // VOLATILE SECURITY DEFINER, admin only, updating wish_link_requests. The list (admin_wish_link_requests) is
  // STABLE and sits in READ_RPC above.
  "admin_wish_link_request_fill",
  "admin_wish_link_request_dismiss",
  // 2026-11-03 (train 7, b66 shipping claims/return labels; 20261103212046, 20261103213005, 20261103214253): each
  // plpgsql VOLATILE SECURITY DEFINER, admin only, writing shipping_claim_payouts / shipping_return_labels. The due list
  // (declutter_admin_ship_claims_due) is STABLE and sits in READ_RPC above.
  "declutter_admin_record_ship_claim",
  "declutter_admin_request_return_label",
  "declutter_admin_mark_ship_claim_sent",
  // 2026-11-02 (builder 156, Q1928 gap 1, 20261102065446): clears what a member still owes from a Declutter refund;
  // plpgsql VOLATILE, admin only (has_role), writes the debt row + admin_audit_log and one member notice.
  "declutter_admin_waive_fee_debt",
  // 2026-10-19 (lander33, train12): the held-for-review payout page (20261019070737).
  // "Release to automatic" puts a held payout/refund back to pending and "Settled by hand"
  // closes it with the Stripe id or off-Stripe note; both plpgsql VOLATILE, admin only
  // (has_role), writing the payout row + admin_audit_log. The list
  // (admin_payouts_held_for_review) is STABLE and sits in READ_RPC above.
  "admin_payout_release",
  "admin_payout_settle_by_hand",
  // 2026-10-19 (shops-m3): Shops orders (M4, 20261019071055). Each plpgsql VOLATILE, admin only
  // (has_role first), writing the order / payout / refund / strike row + admin_audit_log. The queue
  // (shops_admin_queue) is STABLE and sits in READ_RPC above.
  "shops_admin_pay_shop",
  "shops_admin_refund_order",
  "shops_admin_refund_part",
  "shops_admin_remove_strike",
  "shops_admin_give_strike",
  // 2026-12-07 (SHO-444): Hide shop… / Show again in Admin > Shops orders (newest 20261206204013). plpgsql VOLATILE,
  // admin only, updating shops.hidden_*, closing open orders on a hide, and writing admin_audit_log.
  "shops_admin_set_hidden",
  // 2026-10-17 (lander, section A train): admin "End series" (Q417 (c)) ends a
  // recurring series and refunds unbooked paid visits (20261012194707); "Close
  // as test" (Q1769) settles a test-mode dispute (20261015061949). Both plpgsql,
  // VOLATILE, writing jobs / disputes and admin_audit_log.
  "rpc_admin_end_recurring_series",
  "rpc_close_test_mode_dispute",
  "rpc_settle_dispute_without_payment",
  "admin_delete_review",
  "admin_reverse_violation",
  "resolve_stalled_job_flag",
  // payout-after-approval (2026-10-23, migration 20261023143240): has_role admin, UPDATEs job_approval_escalations + INSERTs admin_audit_log
  "resolve_approval_escalation",
  "review_credential",
  "rpc_decide_dispute",
  // Q764 (2026-10-04): the server-side payout hold. Each writes payout_holds and
  // admin_audit_log (migration 20261004162921, provolatile = 'v').
  "admin_set_payout_hold",
  "admin_release_payout_hold",
  "admin_deny_payout_hold",
  // Q1324 (2026-10-05): settle an automatic ban's jobs / mark a name match
  // checked. Both write (settlement, ban_evasion_matches) and admin_audit_log
  // (migration 20261006014801, plpgsql volatile).
  "admin_confirm_ban_settlement",
  "admin_resolve_ban_evasion_match",
  // 2026-10-09: an admin's direct message to a user (Louisiana Helpr Team
  // thread). Writes messages, notifications and admin_audit_log (migration
  // 20261011161100, plpgsql volatile).
  "admin_send_team_message",
  // 2026-10-12: hidden feature switches. Writes feature_switches and
  // admin_audit_log (migration 20261012031120, plpgsql volatile).
  "admin_set_feature_switch",
]);

/**
 * Every RPC name the admin surface calls, read out of the admin source itself.
 *
 * Matches `supabase.rpc("x"` AND `(supabase.rpc as any)("x"` — the second form
 * is how a brand-new RPC is called before `types.ts` is regenerated, and it is
 * exactly the form that hid `admin_stalled_job_queue` from a narrower scan.
 */
export function adminRpcNames(root: string = process.cwd()): string[] {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const p = join(dir, entry);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.tsx?$/.test(p) && !/\.test\./.test(p)) files.push(p);
    }
  };
  walk(join(root, "src/components/admin"));
  files.push(join(root, "src/pages/admin/Admin.tsx"));
  const names = new Set<string>();
  for (const f of files) {
    const src = readFileSync(f, "utf8");
    for (const m of src.matchAll(/\brpc\b[^("]{0,40}?\(\s*"([a-z0-9_]+)"/g)) names.add(m[1]);
  }
  return [...names].sort();
}


/** Admin RPC names matched by neither READ_RPC nor WRITE_RPC (base URL is irrelevant to the match). */
export function unclassifiedAdminRpcs(names: string[]): string[] {
  return names.filter((n) => !READ_RPC.test(`/rest/v1/rpc/${n}`) && !WRITE_RPC.has(n));
}

/** Names classified as a write that the read firewall would still pass. */
export function writesTheFirewallPasses(): string[] {
  return [...WRITE_RPC].filter((n) => READ_RPC.test(`/rest/v1/rpc/${n}`));
}
