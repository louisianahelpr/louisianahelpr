/**
 * Q1424: every SQL function that pg_cron runs and that reads the clock has a
 * PGlite proof that MOVES the clock, or is listed below by name as not proven.
 *
 * src/test/sweepClockProofs.test.ts (Q1357) holds the public.sweep_* functions
 * to a fixed-clock probe. The 2026-10-06 time inventory (docs/archive/
 * time-inventory.md) also named crons that are not sweep_*: auto_start_due_jobs,
 * reap_stranded_instant_payouts, detect_stuck_payments. This is the rest of
 * that class, read from the repo rather than a typed list:
 *
 *   inventory = every job's newest command in supabase/migrations
 *               (cronWorkRegister.jobCommands), the public.<fn>() calls in it,
 *               minus sweep_* (sweepClockProofs owns those), whose NEWEST
 *               definition reads now() / CURRENT_TIMESTAMP / current_date /
 *               clock_timestamp().
 *
 * Each must be in PROVEN, naming a src/test/pglite probe that names the
 * function and runs it on ./pglite/lib/fixedClock.mjs, or in NOT_PROVEN with
 * why. Both lists are EXACT both ways: a new clock-reading cron fails here
 * until someone decides, and an entry that no longer matches fails as stale.
 * The probes need ~/.lh-pglite and run by hand:
 *   node src/test/pglite/autoStartDueJobsClock.pglite.mjs   (26 PASS since 20261102100421; RED with
 *   AUTO_START_AS_UTC=1: 9 FAILED)
 */
// @mutate src/test/clockFunctionsProven.test.ts |   auto_start_due_jobs: "autoStartDueJobsClock.pglite.mjs",\n | \n
// @mutate src/test/pglite/autoStartDueJobsClock.pglite.mjs | import { installClock, newestFunction, onFixedClock, setClock } from "./lib/fixedClock.mjs"; | import { installClock, newestFunction, onFixedClock, setClock } from "./lib/otherClock.mjs";
// @mutate src/test/pglite/pruneRetentionClock.pglite.mjs | import { installClock, newestFunction, onFixedClock, setClock } from "./lib/fixedClock.mjs"; | import { installClock, newestFunction, onFixedClock, setClock } from "./lib/otherClock.mjs";
// @mutate src/test/clockFunctionsProven.test.ts |   start_underfilled_crews: "startUnderfilledCrewsClock.pglite.mjs",\n | \n
// @mutate src/test/clockFunctionsProven.test.ts |   approve_early_crew_members: "approveEarlyCrewMembersClock.pglite.mjs",\n | \n
// @mutate src/test/clockFunctionsProven.test.ts |   check_ops_alert_pending: "opsAlertPendingClock.pglite.mjs",\n | \n
// @mutate src/test/clockFunctionsProven.test.ts |   sms_dispatch_due: "smsDispatchClock.pglite.mjs",\n | \n
// @mutate src/test/clockFunctionsProven.test.ts |   declutter_price_drop_sweep: "declutterPriceDropClock.pglite.mjs",\n | \n
// @mutate src/test/clockFunctionsProven.test.ts |   declutter_pickup_reminder_sweep: "declutterPickupReminderClock.pglite.mjs",\n | \n
// @mutate src/test/clockFunctionsProven.test.ts |   declutter_wanted_sweep: "declutterWantedSweepClock.pglite.mjs",\n | \n
// @mutate src/test/clockFunctionsProven.test.ts |   declutter_listing_rounds_sweep: "declutterListingRoundsClock.pglite.mjs",\n | \n
// @mutate src/test/clockFunctionsProven.test.ts |   declutter_price_nudge_sweep: "declutterPriceNudgeClock.pglite.mjs",\n | \n
// @mutate src/test/clockFunctionsProven.test.ts |   rentals_rent_sweep: "homesSweepsClock.pglite.mjs",\n | \n
// @mutate src/test/pglite/homesSweepsClock.pglite.mjs |   rentals_deposit_sweep: newestFunction("rentals_deposit_sweep"), | 
// @mutate src/test/clockFunctionsProven.test.ts |   declutter_hold_unchecked_listings: "declutterHoldUncheckedClock.pglite.mjs",\n | \n
// @mutate src/test/clockFunctionsProven.test.ts |   declutter_move_reminder_sweep: "declutterMoveReminderClock.pglite.mjs",\n | \n
// @mutate src/test/clockFunctionsProven.test.ts |   declutter_alert_overdue_checks: "declutterOverdueCheckClock.pglite.mjs",\n | \n
// @mutate src/test/clockFunctionsProven.test.ts |   declutter_refund_request_sweep: "declutterRefundRequestClock.pglite.mjs",\n | \n
// @mutate src/test/clockFunctionsProven.test.ts |   declutter_ship_sweep: "declutterShipSweepClock.pglite.mjs",\n | \n
// @mutate src/test/clockFunctionsProven.test.ts |   declutter_deadline_sweep: "declutterDeadlineSweepClock.pglite.mjs",\n | \n
// @mutate src/test/clockFunctionsProven.test.ts |   declutter_haul_away_sweep: "declutterHaulAwayClock.pglite.mjs",\n | \n
// @mutate src/test/clockFunctionsProven.test.ts |   helpr_task_sweep: "helprTaskSweepClock.pglite.mjs",\n | \n
// @mutate src/test/clockFunctionsProven.test.ts |   declutter_handover_sweep: "declutterHandoverSweepClock.pglite.mjs",\n | \n
// @mutate src/test/clockFunctionsProven.test.ts |   send_job_match_roundups: "emailRoundupsClock.pglite.mjs",\n | \n
// @mutate src/test/clockFunctionsProven.test.ts |   guarantee_sweep: "guaranteeSweepClock.pglite.mjs",\n | \n
// @mutate src/test/clockFunctionsProven.test.ts |   check_stale_dispute_settlement_claims: "staleDisputeClaimsClock.pglite.mjs",\n | \n
// @mutate src/test/clockFunctionsProven.test.ts |   reap_stranded_instant_payouts: "reapInstantPayoutsClock.pglite.mjs",\n | \n
// @mutate src/test/clockFunctionsProven.test.ts |   detect_stuck_payments: "detectStuckPaymentsClock.pglite.mjs",\n | \n
// @mutate src/test/pglite/userReportsLedgerClock.pglite.mjs | const { file, stmt } = newestFunction("check_user_reports_reach_ledger"); | const { file, stmt } = newestFunction("check_user_reports");
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { readdirSync } from "./helpers/trackedFiles";
import { join } from "node:path";
import { effectiveDefs } from "./helpers/effectiveFunctionDefs";
import { blankSqlComments } from "./helpers/blankNonCode";
import { jobCommands } from "./helpers/cronWorkRegister";

const ROOT = join(__dirname, "..", "..");
const MIGRATIONS = join(ROOT, "supabase/migrations");
const PROBES = join(ROOT, "src/test/pglite");
// localtimestamp too: prune_retention_tables reads it (fixedClock.mjs points it at the probe clock, 2026-10-13).
const CLOCK = /\bnow\s*\(\s*\)|\bcurrent_timestamp\b|\bcurrent_date\b|\bclock_timestamp\s*\(|\blocaltimestamp\b/i;

/** function -> the probe that runs it on the fixed clock. */
// @two-way src/test/clockFunctionsProven.test.ts:PROVEN names a function that is gone, not cron-run, or reads no clock
const PROVEN: Record<string, string> = {
  auto_start_due_jobs: "autoStartDueJobsClock.pglite.mjs",
  start_underfilled_crews: "startUnderfilledCrewsClock.pglite.mjs",
  approve_early_crew_members: "approveEarlyCrewMembersClock.pglite.mjs",
  prune_cron_run_log: "pruneRetentionClock.pglite.mjs",
  prune_cron_run_details: "pruneRetentionClock.pglite.mjs",
  prune_cron_http_requests: "pruneRetentionClock.pglite.mjs",
  prune_edge_rate_limit_log: "pruneRetentionClock.pglite.mjs",
  cleanup_observability_tables: "pruneRetentionClock.pglite.mjs",
  cleanup_stripe_webhook_events: "pruneRetentionClock.pglite.mjs",
  prune_retention_tables: "pruneRetentionClock.pglite.mjs",
  sms_dispatch_due: "smsDispatchClock.pglite.mjs",
  check_seed_boundary_failures: "monitorWindowsClock.pglite.mjs",
  check_error_log_throttle: "monitorWindowsClock.pglite.mjs",
  check_push_token_health: "monitorWindowsClock.pglite.mjs",
  send_ops_daily_digest: "monitorWindowsClock.pglite.mjs",
  detect_suspicious_user_patterns: "suspiciousPatternsClock.pglite.mjs",
  check_ops_alert_pending: "opsAlertPendingClock.pglite.mjs",
  check_user_reports_reach_ledger: "userReportsLedgerClock.pglite.mjs",
  check_db_saturation: "dbSaturationClock.pglite.mjs",
  run_missed_cron_catch_up: "cronCatchUpClock.pglite.mjs",
  // Q1424, 11-02 (Builder 8): 14 PASS; PRICE_DROP_AS_UTC=1: 4 FAILED; PRICE_DROP_INCLUSIVE=1: 1 FAILED.
  declutter_price_drop_sweep: "declutterPriceDropClock.pglite.mjs",
  declutter_pickup_reminder_sweep: "declutterPickupReminderClock.pglite.mjs",
  declutter_wanted_sweep: "declutterWantedSweepClock.pglite.mjs",
  declutter_listing_rounds_sweep: "declutterListingRoundsClock.pglite.mjs",
  declutter_price_nudge_sweep: "declutterPriceNudgeClock.pglite.mjs",
  rentals_rent_sweep: "homesSweepsClock.pglite.mjs",
  rentals_deposit_sweep: "homesSweepsClock.pglite.mjs",
  declutter_hold_unchecked_listings: "declutterHoldUncheckedClock.pglite.mjs",
  declutter_move_reminder_sweep: "declutterMoveReminderClock.pglite.mjs",
  declutter_alert_overdue_checks: "declutterOverdueCheckClock.pglite.mjs",
  declutter_refund_request_sweep: "declutterRefundRequestClock.pglite.mjs",
  declutter_ship_sweep: "declutterShipSweepClock.pglite.mjs",
  declutter_deadline_sweep: "declutterDeadlineSweepClock.pglite.mjs",
  // Q5-08 (DEC-103), 12-11: the 12-hour answer reminder; NEW_MIGRATION=skip, REMIND_WINDOW_24=1 and REMIND_EVERY_RUN=1 go red.
  declutter_answer_reminders: "declutterAnswerRemindersClock.pglite.mjs",
  declutter_haul_away_sweep: "declutterHaulAwayClock.pglite.mjs",
  helpr_task_sweep: "helprTaskSweepClock.pglite.mjs",
  declutter_handover_sweep: "declutterHandoverSweepClock.pglite.mjs",
  send_application_roundups: "emailRoundupsClock.pglite.mjs",
  send_job_match_roundups: "emailRoundupsClock.pglite.mjs",
  guarantee_sweep: "guaranteeSweepClock.pglite.mjs",
  check_stale_dispute_settlement_claims: "staleDisputeClaimsClock.pglite.mjs",
  reap_stranded_instant_payouts: "reapInstantPayoutsClock.pglite.mjs",
  detect_stuck_payments: "detectStuckPaymentsClock.pglite.mjs",
  end_idle_admin_sessions: "adminIdleSessionsClock.pglite.mjs",
  // FTU-0850, 12-11: once a day to the minute; MUTANT=daily red.
  declutter_confirm_spot_reminder_sweep: "declutterRoughPickupSpot.pglite.mjs",
};

/** function -> why it has no fixed-clock probe yet. Each is open work under docs/OPEN.md Q1424. */
// @two-way src/test/clockFunctionsProven.test.ts:NOT_PROVEN names a function that is gone, not cron-run, reads no clock, or is proven
const NOT_PROVEN: Record<string, string> = {
  shop_specials_start_sweep: "shop specials (20261221210909), measured 12-22: shopSpecials.pglite.mjs proves the sweep by moving starts_on to today (not the clock) and asserts who is told, once; no fixedClock.mjs probe yet",
  shops_inform_near_line_sweep: "SHO-521 federal seller line (20261221210908), measured 12-22: shopsInformNearLine.pglite.mjs proves the 12-month window by dating sales 13 months back and moving alerted_at 13 months back (not the clock); no fixedClock.mjs probe yet",
  helpr_task_unfilled_alert_sweep: "DEC-197 delivery with no Helpr alert (20261215090000), measured 12-15: deliveryReopenOffersAndUnfilledAlert.pglite.mjs proves the 12-hour alert by moving open_since 13 hours back (not the clock), that it alerts once, and that a reopen clears and restarts it; no fixedClock.mjs probe yet",
  declutter_wanted_send_pending_answers: "DEC-440 held Wanted answers (20261213071330), measured 12-13: dec440WantedPendingAnswer.pglite.mjs proves the 14-day drop by moving a held row's created_at 15 days back (not the clock), and that a row still in review waits; no fixedClock.mjs probe yet",
  gift_price_alerts_expire: "saved-gift price alerts cleanup (*_gift_price_alerts.sql), measured 11-21: giftPriceAlerts.pglite.mjs proves it by moving a subscription's created_at 400 days back (only that row goes); no fixedClock.mjs probe yet, the season line is relative to now()",
  secret_santa_expire: "gift guides Secret Santa cleanup (20261120062334), measured 11-20: giftGuideSecretSanta.pglite.mjs proves it by moving expires_at into the past (not the clock) and asserts the group and its people are deleted; no fixedClock.mjs probe yet",
  declutter_away_sweep: "Declutter top 5 #5 away mode (20261120015456), measured 11-19: declutterBulkAndAway.pglite.mjs proves the sweep by moving back_on to today (not the clock) and asserts which listings come back; no fixedClock.mjs probe yet",
  declutter_shop_sale_sweep: "Declutter top 5 #4 shop-wide sale (20261120014036), measured 11-19: declutterShopSale.pglite.mjs proves the sweep by moving starts_at / ends_at into the past (not the clock) and asserts started, ended, discounted and put-back prices; no fixedClock.mjs probe yet",
  gift_wish_list_prune: "gift guides wish list snapshot cleanup (20261120062130), measured 11-20: giftWishLists.pglite.mjs proves it by moving a snapshot's and an account row's created_at 91 days back (the old snapshot goes, a fresh one and the account row stay); no fixedClock probe, the 90-day line is relative to now()",
  giveaway_reminder_sweep: "25 Days giveaway reminders (20261119200128), measured 11-19: giveawayReminders.pglite.mjs proves the sweep by moving send_at relative to now() (due, not-yet-due, older than the 6-hour window) and asserts sends and dedupe; no fixedClock.mjs probe yet",
  declutter_swap_sweep: "Declutter trades slice 1 (20261106163703), measured 11-06: declutterTrades.pglite.mjs proves the sweep by moving respond_by into the past (not the clock) and asserts the expired and lapsed counts; no fixedClock.mjs probe yet",
  expire_unanswered_schedule_changes: "JOB-240 schedule-change expiry (20261031023227; restated by 20261203192005 so it tells the asker only while the job is still booked), measured 2026-12-06: scheduleChangeExpiryNotice.pglite.mjs and confirmRemindersSayTheDeadline.pglite.mjs prove the sweep by moving expires_at around now() (past, a minute ago, tomorrow) and assert which requests expire and who is told; no fixedClock.mjs probe yet",
  declutter_bundle_sweep: "Q2268 bundle-request expiry (20261104103528), measured 11-04: declutterBundleRequest.pglite.mjs proves the sweep by moving respond_by into the past (not the clock) and asserts the swept count; no fixedClock.mjs probe yet",
  send_new_member_daily_summary: "LEAD-NOID21 daily new-member summary (20261031152136): newMemberDailySummary.pglite.mjs proves the queue by its summarized_at marks, not by moving the clock; it has no time window (it names everyone not yet summarized), so no fixedClock.mjs probe yet",
  // Measured 2026-10-13 (grep of src/test/pglite for `public.<fn>(` and for fixedClock.mjs imports).
  check_browse_view_definer: "reads the clock only to stamp a row or a message; it has no time window to prove (newest body read 2026-10-13)",
  // Train D (2026-10-27), measured: neither probe imports fixedClock.mjs; both move row timestamps.
  cron_http_tag: "reads the clock only to stamp a row or a message; it has no time window to prove (newest body read 2026-10-13)",
  cron_record_work: "reads the clock only to stamp a row or a message; it has no time window to prove (newest body read 2026-10-13)",
};

const files = readdirSync(MIGRATIONS)
  .filter((f) => f.endsWith(".sql"))
  .sort()
  .map((f) => ({ file: f, sql: readFileSync(join(MIGRATIONS, f), "utf8") }));
const defs = effectiveDefs(MIGRATIONS);
const called = new Set<string>();
for (const { command } of jobCommands(files).values()) {
  for (const m of blankSqlComments(command).matchAll(/\bpublic\.([a-z_][a-z0-9_]*)\s*\(/gi)) called.add(m[1].toLowerCase());
}
const clockReaders = [...called]
  .filter((fn) => !fn.startsWith("sweep_"))
  .filter((fn) => {
    const def = defs.get(fn);
    return !!def && CLOCK.test(blankSqlComments(def.stmt));
  })
  .sort();

describe("every clock-reading cron function outside sweep_* moves the clock in a probe (Q1424)", () => {
  it("reads the cron inventory (floor)", () => {
    expect(called.size).toBeGreaterThan(30);
    expect(clockReaders.length).toBeGreaterThan(5);
    expect(clockReaders).toContain("auto_start_due_jobs");
  });

  it("each is PROVEN or NOT_PROVEN, and neither list is stale", () => {
    const decided = new Set([...Object.keys(PROVEN), ...Object.keys(NOT_PROVEN)]);
    expect(clockReaders.filter((f) => !decided.has(f)), "clock-reading cron functions with no probe and no decision").toEqual([]);
    expect([...decided].filter((f) => !clockReaders.includes(f)), "stale entries").toEqual([]);
    expect(Object.keys(PROVEN).filter((f) => f in NOT_PROVEN), "in both lists").toEqual([]);
  });

  it.each(Object.entries(PROVEN))("%s: its probe names it and runs it on the fixed clock", (fn, probe) => {
    const src = readFileSync(join(PROBES, probe), "utf8");
    // Named in the probe: a newestFunction("<fn>") call, or a key of the table it loads by name.
    expect(src).toMatch(new RegExp(`newestFunction\\("${fn}"\\)|\\b${fn}:`));
    expect(src).toContain("newestFunction(");
    expect(src).toMatch(/from "\.\/lib\/fixedClock\.mjs"/);
    expect(src).toMatch(/onFixedClock\(/);
  });
});
