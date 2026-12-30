import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { blankComments, blankSqlComments } from "./helpers/blankNonCode";
import { walkSource } from "./helpers/walkSource";
import { readdirSync } from "./helpers/trackedFiles";

/**
 * Q137 (docs/OPEN.md): a seed subject never notifies a real person.
 *
 * Before (prod, 2026-09-23): the Q100 fixture job (is_seed) was funded at
 * 11:35Z and notify_helpers_on_job_post told every matching helper in East
 * Baton Rouge "New job in your parish" and POSTed each one to
 * send-notification-email. Producers skipped a seed job only while the LAUNCH
 * switch seed_jobs_hidden_publicly() was true, and it is false on prod. 105
 * notifications in 30 days reached a non-seed account about a seed job.
 *
 * The rule now lives at the choke points (migration 20260923121354):
 *   - notifications BEFORE INSERT trg_notifications_seed_boundary (in-app AND
 *     push: push is fanned out by the AFTER INSERT trigger on the same row);
 *   - match_digest_queue BEFORE INSERT trg_match_digest_queue_seed_boundary;
 *   - send-notification-email asks notification_crosses_seed_boundary()
 *     before it sends; create-notification asks it (with the caller as actor)
 *     before it inserts;
 *   - sweep_daily_job_digest counts seed jobs only for seed recipients.
 * The trigger can only judge what a row CARRIES: its job_id, or a link naming
 * a job (job= / jobId= / quickApply= / /jobs/) or an actor (userId= /
 * offerTo= / user=). So this guard is built from the inventory of every
 * producer in the source:
 *   1. every SQL function (newest definition) that INSERTs into notifications;
 *   2. every edge-function .from("notifications").insert/upsert site;
 *   3. every email / push sender outside the choke points;
 * and each producer that does NOT carry its subject must be classified here
 * (no seed subject / a digest that filters seed itself / a KNOWN gap). A new
 * producer that neither carries its subject nor is classified fails CI.
 * Q139 (2026-09-23): KNOWN_GAP went 45 -> 0 (migration 20260923205635 + edge
 * functions). Each SQL INSERT is now judged on its own statement and each TS
 * literal on its own balanced braces; the old body-wide / 900-char judging hid
 * 6 more producers, fixed in the same change. A producer that reads the row
 * count back must ask the boundary before calling zero rows a failure, and
 * the gift email (sent to an address) asks it with the donor as actor.
 * Behaviour (live trigger chain, applied 3x):
 * src/test/pglite/seedNeverNotifiesReal.pglite.mjs — ALL PASS (30);
 * NEW_MIGRATION=skip -> 17 FAILED.
 */
// @mutate supabase/migrations/20260923121354_seed_subject_never_notifies_real.sql |   IF v_cross THEN\n    -- The record is best-effort |   IF false THEN\n    -- The record is best-effort
// @mutate supabase/migrations/20260923121354_seed_subject_never_notifies_real.sql |   BEFORE INSERT ON public.notifications\n  FOR EACH ROW EXECUTE FUNCTION public.notifications_seed_boundary(); |   AFTER INSERT ON public.notifications\n  FOR EACH ROW EXECUTE FUNCTION public.notifications_seed_boundary();
// @mutate supabase/migrations/20260923121354_seed_subject_never_notifies_real.sql | CREATE TRIGGER trg_notifications_seed_boundary | CREATE TRIGGER aaa_notifications_seed_boundary
// @mutate supabase/migrations/20260923121354_seed_subject_never_notifies_real.sql |     v_cross := true;\n    v_reason := 'seed boundary check failed, dropped: ' \|\| SQLERRM;\n  END;\n\n  IF v_cross THEN\n    -- The | v_cross := false;\n    v_reason := 'x';\n  END;\n\n  IF v_cross THEN\n    -- The
// @mutate supabase/migrations/20260923121354_seed_subject_never_notifies_real.sql |   BEFORE INSERT ON public.match_digest_queue | AFTER INSERT ON public.match_digest_queue
// @mutate supabase/migrations/20261228083918_finish_posting_link_works_a_week.sql |         AND (NOT nj.is_seed OR COALESCE(p.is_seed, false)) |         AND true
// @mutate supabase/migrations/20261030143141_admin_alerts_skip_test_accounts.sql |   v_job := COALESCE(p_job_id, public.notification_job_id_from_link(p_link)); |   v_job := p_job_id;
// @mutate supabase/migrations/20261030143141_admin_alerts_skip_test_accounts.sql | '[?&](?:userId\|offerTo\|user)= | '[?&](?:userId\|user)=
// @mutate supabase/migrations/20260923121354_seed_subject_never_notifies_real.sql | notification_crosses_seed_boundary(uuid, uuid, text, uuid) FROM PUBLIC, anon, authenticated; | notification_crosses_seed_boundary(uuid, uuid, text, uuid) FROM PUBLIC;
// @mutate supabase/functions/send-notification-email/index.ts |     if (crossesSeed === true) { |     if (crossesSeed === 'never') {
// @mutate supabase/functions/send-notification-email/index.ts |     if (seedCheckError \|\| typeof crossesSeed !== 'boolean') { |     if (false) {
// @mutate supabase/functions/send-notification-email/index.ts |     if (seedCheckError \|\| typeof crossesSeed !== 'boolean') { |     if (seedCheckError?.code !== 'PGRST202' && (seedCheckError \|\| typeof crossesSeed !== 'boolean')) {
// @mutate supabase/functions/send-notification-email/index.ts |       await logSkip('failed', `seed boundary check failed, not sent: ${why}`) |       await logSkip('failed', `seed_boundary_check_failed: ${why}`)
// @mutate supabase/functions/send-notification-email/index.ts |       await postSlackOpsAlert({\n        kind: 'custom',\n        severity: 'critical',\n        title: 'Notification email refused |      void ({\n        kind: 'custom',\n        severity: 'critical',\n        title: 'Notification email refused
// @mutate supabase/migrations/20260923130621_seed_boundary_honest_skips_and_monitor.sql |   RETURN public.notification_crosses_seed_boundary(p_recipient, p_job_id, p_link, NULL); |   RETURN public.notification_crosses_seed_boundary(p_recipient, p_job_id, NULL, NULL);
// @mutate supabase/migrations/20260923130621_seed_boundary_honest_skips_and_monitor.sql |   IF NOT COALESCE(public.has_role(auth.uid(), 'admin'::public.app_role), false) THEN |   IF false THEN
// @mutate supabase/migrations/20260923130621_seed_boundary_honest_skips_and_monitor.sql | admin_notification_crosses_seed_boundary(uuid, uuid, text) FROM PUBLIC, anon; | admin_notification_crosses_seed_boundary(uuid, uuid, text) FROM PUBLIC;
// @mutate supabase/migrations/20261004004835_client_rows_cannot_mute_server_alerts.sql |      AND l.error_message LIKE 'seed boundary check failed%';\n\n  IF v_24h = 0 THEN |      AND l.error_message LIKE 'seed_boundary_check_failed%';\n\n  IF v_24h = 0 THEN
// @mutate supabase/migrations/20261115073221_user_error_screen_close_matches_open_gate.sql |   ELSIF p_source = 'seed-boundary-check-failed' THEN |   ELSIF p_source = 'seed-boundary-check-failed-x' THEN
// @mutate supabase/migrations/20260923130621_seed_boundary_honest_skips_and_monitor.sql |     PERFORM cron.schedule('seed-boundary-failures', '41 * * * *', |     PERFORM cron.schedule('seed-boundary-failures', '41 3 1 1 *',
// @mutate .github/workflows/functions-deploy.yml |         run: node scripts/check-edge-rpcs-live.mjs --wait 300\n |         run: echo skipped\n
// @mutate supabase/functions/create-notification/index.ts |         p_actor: user.id, |         p_actor: null,
// @mutate supabase/functions/create-notification/index.ts |     if (crossesSeed === true) { |     if (crossesSeed === "never") {
// @mutate supabase/functions/saved-helper-availability-push/index.ts | .from("notifications").insert(notifications) | .from("notifications").insert(notifications); await supabase.from("notifications").insert({ user_id: "x", title: "t", message: "m", type: "job_match" })
// @mutate supabase/migrations/20260927060952_low_rating_alert_links_person.sql | '/admin?view=people&user=' \|\| p_reviewee_id, | '/admin?view=people',
// @mutate supabase/migrations/20261110205345_push_titles_fit_lock_screen.sql | INSERT INTO public.notifications (user_id, title, message, type, link, job_id)\n      VALUES (\n        _admin, | INSERT INTO public.notifications (user_id, title, message, type, link)\n      VALUES (\n        _admin,
// @mutate supabase/functions/create-payment/index.ts |             user_id: job.helper_id,\n            job_id: job.id,\n            title: "Job approved!", |             user_id: job.helper_id,\n            title: "Job approved!",
// @mutate supabase/functions/stripe-idv-webhook/index.ts |               link: `/admin?view=people&user=${userId}`, |               link: "/admin",
// @mutate supabase/functions/arrival-confirm-reminder/index.ts |       if ((await seedBoundaryDropsRow(supabase, { user_id: userId, job_id: jobId, link })) === true) return;\n |       if (false) return;\n
// @mutate supabase/functions/stripe-webhook/handlers/checkoutSessionCompleted.ts |           } else if (seedGate.crosses) { |           } else if (false) {
// @mutate supabase/functions/_shared/seedBoundary.ts |     return { crosses: data?.is_seed === true, checkFailed: null }; |     return { crosses: false, checkFailed: null };
// @mutate supabase/functions/_shared/seedBoundary.ts |     if (error \|\| typeof data !== "boolean") return null; |     if (error) return null;

const ROOT = join(__dirname, "..", "..");
const MIG = join(ROOT, "supabase", "migrations");
const FN_ROOT = join(ROOT, "supabase", "functions");
const FIX = "20260923121354_seed_subject_never_notifies_real.sql";
const files = readdirSync(MIG).filter((f) => f.endsWith(".sql")).sort();
const sqlOf = new Map(files.map((f) => [f, blankSqlComments(readFileSync(join(MIG, f), "utf8"))]));
const ws = (s: string) => s.replace(/\s+/g, " ").trim();

// ── SQL inventory: the NEWEST definition of every public function ──────────
type Def = { file: string; body: string; order: number };
const newest = new Map<string, Def>();
const dropped = new Map<string, number>();
{
  let order = 0;
  const head = /CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.)?"?([a-z_0-9]+)"?\s*\(/gi;
  const drop = /DROP\s+FUNCTION\s+(?:IF\s+EXISTS\s+)?(?:public\.)?"?([a-z_0-9]+)"?/gi;
  for (const file of files) {
    const sql = sqlOf.get(file)!;
    const events: Array<{ at: number; kind: "create" | "drop"; name: string; body?: string }> = [];
    for (const m of sql.matchAll(head)) {
      const rest = sql.slice(m.index!);
      const tag = rest.match(/\bAS\s+(\$[A-Za-z_0-9]*\$)/);
      if (!tag) continue;
      const open = tag.index! + tag[0].length;
      const close = rest.indexOf(tag[1], open);
      events.push({ at: m.index!, kind: "create", name: m[1].toLowerCase(), body: rest.slice(open, close) });
    }
    for (const m of sql.matchAll(drop)) events.push({ at: m.index!, kind: "drop", name: m[1].toLowerCase() });
    events.sort((a, b) => a.at - b.at);
    for (const e of events) {
      order++;
      if (e.kind === "create") newest.set(e.name, { file, body: e.body!, order });
      else dropped.set(e.name, order);
    }
  }
}
const liveDef = (name: string): Def | null => {
  const d = newest.get(name);
  if (!d) return null;
  const drop = dropped.get(name);
  return drop !== undefined && drop > d.order ? null : d;
};
const liveFunctions = [...newest.keys()].filter((n) => liveDef(n));

// A row CARRIES its subject when the trigger can read it: a job_id column, or
// a link naming a job or an actor.
const LINK_SUBJECT = /[?&](?:job|jobId|quickApply|userId|offerTo|user)=|\/jobs\//;
const INSERT_NOTIF_SQL = /INSERT\s+INTO\s+(?:public\.)?notifications\s*\(([^)]*)\)/gi;

type Site = { key: string; carries: boolean; text: string; zeroRowChecked?: boolean };
// The INSERT statement itself, up to its terminating `;` outside a '...' literal.
function sqlStatement(body: string, at: number): string {
  let inStr = false;
  for (let i = at; i < body.length; i++) {
    if (body[i] === "'") inStr = !inStr;
    else if (body[i] === ";" && !inStr) return body.slice(at, i);
  }
  return body.slice(at);
}
// Q139: each INSERT is judged on ITS OWN statement. Until 2026-09-23 a link
// anywhere in the body counted for every insert in it, which hid two
// producers ('Payout released' in notify_on_payment_escrowed, the admin 'Job
// disputed' in open_dispute_as) behind a sibling insert's job link. Only a
// link held in a VARIABLE (v_link, built earlier in the body) is judged on the
// body.
function sqlSites(): Site[] {
  const out: Site[] = [];
  for (const name of liveFunctions) {
    const { body } = liveDef(name)!;
    let k = 0;
    for (const m of body.matchAll(INSERT_NOTIF_SQL)) {
      k++;
      const cols = m[1].toLowerCase();
      const stmt = sqlStatement(body, m.index!);
      const values = stmt.slice(m[0].length);
      const linkVar = /\b[a-z_]*link[a-z_0-9]*\b/i.test(values.replace(/'[^']*'/g, "''"));
      const carries =
        /\bjob_id\b/.test(cols) ||
        (/\blink\b/.test(cols) && (LINK_SUBJECT.test(stmt) || (linkVar && LINK_SUBJECT.test(body))));
      out.push({ key: `sql:${name}#${k}`, carries, text: body });
    }
  }
  return out;
}

// ── TS inventory: edge functions AND the client (src/) ─────────────────────
const tsFiles = [...walkSource([FN_ROOT]), ...walkSource([join(ROOT, "src")])].filter(
  (f) => !/(^|\/)(__tests__|tests?)\/|\.test\.tsx?$|src\/integrations\/supabase\/types\.ts$/.test(relative(ROOT, f)),
);
const codeOf = new Map(tsFiles.map((f) => [f, blankComments(readFileSync(f, "utf8"))]));
const rel = (f: string) => relative(ROOT, f);
function balancedLiteral(s: string): string {
  let depth = 0;
  let quote: string | null = null;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") quote = c;
    else if (c === "{" || c === "[" || c === "(") depth++;
    else if ((c === "}" || c === "]" || c === ")") && --depth === 0) return s.slice(0, i + 1);
  }
  return s;
}
// `insertNotifications(client, rows)` (Q358) is the same insert through the
// shared helper; the helper's own `.insert(rows)` is not a producer (its
// callers are), so tsSites skips that file.
const INSERT_NOTIF_TS = /(?:from\(\s*["']notifications["']\s*\)\s*\.(?:insert|upsert)\(|\binsertNotifications\(\s*\w+\s*,)\s*/g;
const NOTIFY_HELPER = "supabase/functions/_shared/insertNotifications.ts";
function tsSites(): Site[] {
  const out: Site[] = [];
  for (const f of tsFiles) {
    if (rel(f) === NOTIFY_HELPER) continue;
    const src = codeOf.get(f)!;
    let k = 0;
    for (const m of src.matchAll(INSERT_NOTIF_TS)) {
      k++;
      const after = src.slice(m.index! + m[0].length);
      // An inline object/array literal: judge THAT literal (balanced, Q139: a
      // fixed 900-char window read the NEXT insert's job link and hid four
      // producers). A variable (rows built earlier): judge the whole file.
      const literal = /^[[{]/.test(after);
      const window = literal ? balancedLiteral(after) : src;
      const carries = /\bjob_id\b/.test(window) || LINK_SUBJECT.test(window);
      // `.insert(x).select(...)`: the producer reads the row count back.
      const rest = literal ? after.slice(window.length) : after.replace(/^[A-Za-z_$][\w$.]*/, "");
      const zeroRowChecked = /^\s*\)\s*\.select\(/.test(rest);
      out.push({ key: `ts:${rel(f)}#${k}`, carries, text: window, zeroRowChecked });
    }
  }
  return out;
}

// ── Producers that do NOT carry their subject, classified ──────────────────
// NONE: the row has no seed subject to carry. It is about the recipient's own
// account (their payout, subscription, verification, warning), or an operator
// broadcast. Anything about a JOB or a counterpart belongs in KNOWN_GAP.
const NO_SEED_SUBJECT: Record<string, string> = {
  "sql:deliver_quote_request_alert#1": "a new quote request, told like a new job: quote_request_announceable_to refuses a test request (NOT p_request.is_seed) and a test recipient (NOT p.is_seed) before the insert (20261226064903)",
  "sql:declutter_record_ai_check#1": "an admin alert that a sold listing failed its check: the insert is skipped when the seller is a test account (IF NOT public.is_test_subject(v_item.seller_id), 20261031152545)",
  "sql:declutter_alert_overdue_checks#1": "an admin alert that listings on sale 45+ minutes have no check: only listings with NOT i.is_seed AND NOT public.is_test_subject(i.seller_id) are counted, and none means no insert (20261101042045)",
  "sql:declutter_alert_held_listing#1": "an admin alert that listings are held for review (Q1-05, 20261203191654): returns before any insert unless the listing is NOT is_seed AND NOT public.is_test_subject(seller_id), and the listings it names pass the same test",
  "sql:declutter_hold_unchecked_listings#1": "an admin alert that a sold listing was never checked: the insert is skipped when the seller is a test account (IF NOT public.is_test_subject(r.seller_id), 20261031152545)",
  "sql:referral_unsettle_for#1": "a notice to the member whose own unredeemed referral credit was removed (Q2838, 20261130030445); its only caller, the declutter_refunds trigger, runs it only for a handed-over order with NOT is_seed (and items_cents > 0, buyer not the seller), so a seed order never reaches the insert",
  "sql:referral_unsettle_for#2": "FTUD-193 (20261211235100): the seller's version of #1, same function and same only caller (the declutter_refunds trigger, NOT is_seed orders only), so a seed order never reaches it",
  "sql:referral_unsettle_for#3": "FTUD-193 (20261211235100): the referrer's \"on hold\" notice when a referred friend's order is refunded; same only caller as #1 (the declutter_refunds trigger, NOT is_seed orders only), so a seed order never reaches it",
  "sql:shops_mark_pickup_address_refused#1":"a notice to the shop's own owner that their pickup address was turned down (20261110205854): the owner of the shop being written, no counterpart",
  "ts:supabase/functions/admin-update-email/index.ts#1": "own email updated by an admin",
  "ts:supabase/functions/admin-support-reply/index.ts#1": "an admin's answer to the member's own support ticket",
  "ts:supabase/functions/str-ical-sync/index.ts#1": "own calendar's checkout ready to post (Q768): the host's own STR connection, no job exists yet",
  "ts:supabase/functions/cash-out-credits/index.ts#1": "own referral-credit cash-out",
  "ts:supabase/functions/expire-subscriptions/index.ts#1": "own subscription expired",
  "ts:supabase/functions/stripe-connect/index.ts#1": "own payout account cleared while own sale money or job pay waits (DEC-285, JOB-325); seed members skipped (!isSeed)",
  "ts:supabase/functions/stripe-connect/index.ts#2": "own payout account replaced after Stripe rejected it (owner 2026-10-25, freshIfRejected)",
  "ts:supabase/functions/stripe-connect/index.ts#3": "own payout method removed",
  "ts:supabase/functions/_shared/connectGateSync.ts#1": "own payout account verified (status refresh Q873; pending-accept recheck Q1186)",
  "ts:supabase/functions/stripe-connect/index.ts#4": "own payout account reset",
  "ts:supabase/functions/stripe-idv-webhook/index.ts#1": "own identity verified",
  "ts:supabase/functions/stripe-idv-webhook/index.ts#3": "own identity under review",
  "ts:supabase/functions/stripe-webhook/handlers/accountUpdated.ts#1": "own payout account verified",
  "ts:supabase/functions/stripe-webhook/handlers/accountUpdated.ts#2": "own payout account needs attention",
  "ts:supabase/functions/stripe-webhook/handlers/checkoutSessionCompleted.ts#1": "own background check started",
  "ts:supabase/functions/stripe-webhook/handlers/settleOnboardingFee.ts#1": "own duplicate fee refunded",
  "ts:supabase/functions/stripe-webhook/handlers/payoutFailed.ts#1": "own bank payout failed (board 143): the member's own connected account, no job or other person in it",
  "ts:src/components/admin/adminusers/useAdminUserActions.ts#1": "own ban lifted (admin actor, never seed)",
  "sql:admin_activity_notice#1": "the admin bell's activity notice (20261112061000): returns before any insert when the actor or the other party is a test subject (is_test_subject), and every trigger caller skips rows marked is_seed",
  "sql:shop_items_tell_followers#1": "a notice to a shop's followers that it listed something new (20261112070000): returns before any insert when the item or the shop is is_seed or the owner is a test subject (is_test_subject)",
  "sql:shop_specials_tell_followers#1": "a notice to a shop's followers that it has a special (20261221210909): returns before any insert when the shop is is_seed or the owner is a test subject (is_test_subject)",
  "sql:giveaway_reminder_sweep#1": "a 25 Days giveaway reminder to every member (20261119200128): no job or actor subject, and the recipient set itself skips profiles.is_seed and is_test_subject",
  "sql:send_new_member_daily_summary#1": "an admin alert listing who joined: test and seed members are refused at the queue and checked again at send time (20261031152136)",
  "sql:notify_admins_support_ticket#1": "an admin alert about a ticket: a test or seed reporter is skipped in the function itself, and a guest has no account (fixed words)",
  "sql:review_credential#1": "own credential reviewed",
  "sql:notify_reporter_report_outcome#1": "own report's outcome: the reporter hears what became of their own report (case number only, nobody named); test and seed reporters are skipped in the function itself (20261102015348, 20261102040000)",
  "sql:bill_helpr_fault_card_fee#1": "own card fee billed after a Helpr-at-fault refund (the recipient's own debt; the poster is never named, and the ruling copies the job's is_seed)",
  "sql:sweep_credential_expiry#1": "own license or insurance is running out or has ended (PRO-10): about the member's own document, names no other person; the notice to the person who booked them carries its job_id",
  "sql:sweep_expired_auto_bans#1": "own restriction held while its ban review is open (FTU-1633)",
  "sql:sweep_expired_auto_bans#2": "own restriction lifted",
  "sql:sweep_expired_auto_bans#3": "own final warning over after 90 days (FTU-1652)",
  "sql:sweep_job_post_drafts#1": "own job draft reminder: about the member's own saved post, names no other person, and is_seed, test and banned members are never reminded",
  "sql:apply_consequence_ladder#1": "own warning",
  "sql:auto_restrict_repeat_violators#2": "own account suspended (30 days)",
  "sql:auto_restrict_repeat_violators#4": "own account suspended (7 days)",
  "sql:auto_restrict_repeat_violators#6": "own final warning",
  "sql:apply_message_scan_consequence#2": "own message hidden (the duplicate-hide notice; #1, JOB-603's \"Message not delivered\", carries job_id)",
  "sql:admin_reverse_violation#1": "own warning removed",
  "sql:admin_set_payout_hold#1": "own payouts on hold (JOB-496, 20261215235305): admin-only, about the Helpr's own account, names no other person",
  "sql:admin_deny_payout_hold#1": "own payout not approved (JOB-496, 20261215235305): admin-only, about the Helpr's own account, names no other person",
  "sql:enforce_retained_payment_ban#1": "operator broadcast to every admin: a ban settlement review opened (Q1324)",
  "sql:sweep_open_ban_settlement_reviews#1": "operator broadcast to every admin: a ban settlement review still waiting (Q1324)",
  // Declutter (20261014210518): no job_id exists for an item sale, so the
  // trigger cannot judge the row; the producers apply Q137 themselves.
  "sql:declutter_notify_strict#1": "Declutter notice (the insert moved into declutter_notify_strict in 20261028171944; declutter_notify wraps it): the counterpart is passed as p_other and the insert is skipped when p_other is seed and the recipient is not (the Q137 rule inside the producer; PGlite: declutterSlice3 'a seed (test) seller's sale never notifies a real buyer')",
  "sql:declutter_wanted_notify#1": "Declutter wanted alert: never called for a seed/real mix, because declutter_wanted_pairs (20261016053541) matches a post and a listing only when both the row stamps (w.is_seed = i.is_seed) and both LIVE profiles' is_seed agree, before any alert or cap (PGlite: declutterWantedPriceHint 'a test (seed) post never meets a real listing' and 'an account marked test after it posted')",
  // Rentals S3 (20261017223352): the admin-queue alert's link names no job, so the
  // producer judges Q137 itself with the landlord as the actor.
  "sql:rentals_submit_ownership_proof#1": "operator broadcast to every admin: an ownership proof waits for review; the insert skips every admin for whom notification_crosses_seed_boundary(admin, NULL, NULL, landlord) is true, so a test landlord never pages a real admin (PGlite: rentalsMaintenance)",
  "sql:rentals_submit_landlord_id#1": "operator broadcast to every admin: a landlord's ID photo waits for review; the insert skips every admin for whom notification_crosses_seed_boundary(admin, NULL, NULL, landlord) is true, so a test landlord never pages a real admin (PGlite: landlordIdReview)",
  // Q2429 (20261027204745): the watcher alert moved from the evening sweep into one trigger on every price cut.
  "sql:declutter_price_drop_alert#1": "Price dropped / now free to watchers: a seed listing alerts only seed watchers (AND (NOT NEW.is_seed OR COALESCE(wp.is_seed, false)))",
};
// DIGEST: one row about MANY jobs; the producer must exclude seed jobs for
// non-seed recipients itself (asserted below).
const DIGEST_FILTERS_SEED: Record<string, string> = {
  "sql:sweep_daily_job_digest#1": "New jobs in <parish>: counts seed jobs only for seed recipients (Q137)",
};
// KNOWN_GAP: about a job or a counterpart, but the row does not carry it, so
// the trigger cannot judge it. EXACT (two-way). EMPTY since Q139 (2026-09-23):
// all 45 listed by Q137, plus the 6 the tightened per-statement / per-literal
// judging found, now pass their subject (migration 20260923205635 and the edge
// functions). A new entry here needs a reason it truly cannot carry one.
// @two-way src/test/seedNeverNotifiesReal.test.ts:const staleClassified =
const KNOWN_GAP: Record<string, string> = {};

const sites = [...sqlSites(), ...tsSites()];
const uncarried = sites.filter((s) => !s.carries).map((s) => s.key).sort();
const classified = [...Object.keys(NO_SEED_SUBJECT), ...Object.keys(DIGEST_FILTERS_SEED), ...Object.keys(KNOWN_GAP)].sort();

// ── Senders outside the notifications table ────────────────────────────────
const sqlCalling = (needle: string) => liveFunctions.filter((n) => liveDef(n)!.body.includes(needle)).sort();
const tsCalling = (re: RegExp) => tsFiles.filter((f) => re.test(codeOf.get(f)!)).map(rel).sort();
// Email senders other than the notification mail. Each mails an account about
// ITSELF (or support / marketing), never about a job or a counterpart; the
// gift-card mail names a donor, and its caller asks the boundary first (Q139).
const EMAIL_SENDERS: Record<string, string> = {
  "supabase/functions/_shared/resend.ts": "the transport itself",
  "supabase/functions/send-notification-email/index.ts": "CHOKE POINT: asks notification_crosses_seed_boundary first",
  "supabase/functions/auth-email-hook/index.ts": "own auth mail",
  "supabase/functions/contact-support/index.ts": "to the support inbox",
  "supabase/functions/engagement-automations/index.ts": "own-account nudges + operator digest",
  "supabase/functions/notify-email-change/index.ts": "own email change",
  "supabase/functions/process-email-queue/index.ts": "drains the queue the senders above fill",
  "supabase/functions/send-account-status-email/index.ts": "own account status",
  "supabase/functions/send-marketing-blast/index.ts": "admin-authored marketing",
  "supabase/functions/come-back-emails/index.ts": "own-account nudge about the member's own sign-up; names no other person, and is_seed members and test accounts are never claimed",
  "supabase/functions/welcome-emails/index.ts": "own-account welcome after the member's own sign-up; lists open jobs and items by title and area only (no person named), is_seed members and test accounts are never claimed, and seed jobs and seed or test-account items are never listed",
  "supabase/functions/confirm-reminders/index.ts": "own-account nudge to confirm the member's own email address; names no other person, and is_seed, test, fixture and suppressed addresses are never claimed",
  "supabase/functions/signup-lead-reminders/index.ts": "a sign-up lead with no account (so no seed subject): fixture, reserved and profiled addresses are never claimed",
  "supabase/functions/sponsor-25days/index.ts": "a brand's own 25 Days sign-up confirmation to the address it typed, and the same details to admin@; no account (so no seed subject), and a test address gets neither (isTestRecipient before each send)",
  "supabase/functions/admin-update-email/index.ts": "own email changed by an admin",
  "supabase/functions/admin-delete-user/index.ts": "own account closed by an admin, with the reason, to its own address (FTU-1654)",
  "supabase/functions/gift-price-alerts/index.ts": "an address's own saved-gift price alerts, to the address that opted in; names no other person (only products), is_seed subscriptions are never read outside test mode, and test or suppressed addresses are skipped",
  "supabase/functions/admin-support-reply/index.ts": "an admin's answer to the member's own support ticket, to their own address",
  "supabase/functions/admin-user-actions/index.ts": "own verification / ID re-upload / password reset / formal warning",
  "supabase/functions/_shared/giftCardEmail.ts": "names the donor: its one caller asks giftEmailCrossesSeedBoundary first (Q139, asserted below)",
  "supabase/functions/stripe-webhook/handlers/declutterCheckout.ts": "own money: the Declutter buyer's own receipt / refund; names no other person",
  "supabase/functions/declutter-money/index.ts": "own money: the Declutter buyer's own refund notice (retried refunds); names no other person",
  "supabase/functions/_shared/declutterSellerEmail.ts": "own money: the Declutter seller's own sale / payout (\"You sold\", \"Your payout is on its way\"); names the item, no other person",
};

describe("Q137: a seed subject never notifies a real person", () => {
  it("the inventory is real (floors)", () => {
    const sqlFns = new Set(sites.filter((s) => s.key.startsWith("sql:")).map((s) => s.key.split("#")[0]));
    // Live 2026-09-23 (pg_proc bodies that INSERT into notifications): 44
    // functions; the repo's newest definitions name the same 44.
    expect(sqlFns.size).toBeGreaterThan(40);
    expect(sites.filter((s) => s.key.startsWith("sql:")).length).toBeGreaterThan(55);
    expect(sites.filter((s) => s.key.startsWith("ts:supabase/functions/")).length).toBeGreaterThan(65);
    // 2 since 2026-12-07 (fix queue 12-03 Q1-29 JOB-495, 20261206175919): GroupJobHelpers' browser insert of the
    // "no longer on this group job" notice (refused for every poster by RLS) moved into rpc_poster_remove_crew_member,
    // which this scan counts under sql:. The browser producers left are the admin screens' own notices.
    expect(sites.filter((s) => s.key.startsWith("ts:src/")).length).toBeGreaterThanOrEqual(2);
    expect(sites.filter((s) => s.carries).length).toBeGreaterThan(40);
    expect(Object.keys(EMAIL_SENDERS).length).toBeGreaterThan(8);
  });

  it("every producer that does not carry its subject is classified, exactly (two-way)", () => {
    const missing = uncarried.filter((k) => !classified.includes(k));
    // A classified producer that now carries its subject (or is gone): remove its line.
    const staleClassified = classified.filter((k) => !uncarried.includes(k));
    expect({ missing, stale: staleClassified }).toEqual({ missing: [], stale: [] });
    expect(new Set(classified).size).toBe(classified.length);
  });

  it("Q139: a producer that reads the row count back asks the boundary before calling zero rows a failure", () => {
    // Once a row carries its subject, the trigger DROPS it for a seed subject
    // and a real recipient: zero rows BY DESIGN. A producer that treats zero
    // rows as a failed write (throws, records a defect, pages) must ask the
    // boundary (seedBoundaryDropsRow / notification_crosses_seed_boundary /
    // the admin twin) or it pages on every seed job with a real party (Q158).
    const checked = sites.filter((s) => s.key.startsWith("ts:") && s.carries && s.zeroRowChecked);
    expect(checked.length).toBeGreaterThan(6);
    const asks = /seedBoundaryDropsRow\(|["']notification_crosses_seed_boundary["']|["']admin_notification_crosses_seed_boundary["']/;
    const silent = checked
      .map((s) => s.key.replace(/^ts:/, "").replace(/#\d+$/, ""))
      .filter((f) => !asks.test(codeOf.get(join(ROOT, f))!));
    expect([...new Set(silent)].sort()).toEqual([]);
    // The helper asks the trigger's own question with the trigger's arguments.
    const helper = ws(codeOf.get(join(FN_ROOT, "_shared", "seedBoundary.ts"))!);
    expect(helper).toContain(
      'supabase.rpc("notification_crosses_seed_boundary", { p_recipient: row.user_id, p_job_id: row.job_id ?? null, p_link: row.link ?? null, });',
    );
    expect(helper).toMatch(/if \(error \|\| typeof data !== "boolean"\) return null; return data;/);
  });

  it("Q139: the gift email (an address, outside both choke points) asks the boundary with the donor as actor", () => {
    const h = codeOf.get(join(FN_ROOT, "stripe-webhook", "handlers", "checkoutSessionCompleted.ts"))!;
    const ask = h.indexOf("await giftEmailCrossesSeedBoundary(supabase, donorId, recipientId)");
    expect(ask).toBeGreaterThan(0);
    const send = h.indexOf("await sendGiftCardEmail(");
    expect(send).toBeGreaterThan(ask);
    // The send lives only in the branch where the check answered AND said no.
    expect(ws(h.slice(ask, send))).toMatch(
      /if \(seedGate\.checkFailed\) \{ await postSlackOpsAlert\(.*\} else if \(seedGate\.crosses\) \{ .* \} else \{ const emailed =$/,
    );
    expect(h.split("sendGiftCardEmail(").length - 1).toBe(1);
    const g = ws(codeOf.get(join(FN_ROOT, "_shared", "seedBoundary.ts"))!);
    // With an account: the trigger's question, donor as actor.
    expect(g).toContain("p_recipient: recipientId, p_job_id: null, p_link: null, p_actor: donorId,");
    // No account behind the address: an unknown person is REAL, so a seed donor is refused.
    expect(g).toContain("return { crosses: data?.is_seed === true, checkFailed: null };");
    // Fails closed on every error.
    expect(g.match(/return \{ crosses: true, checkFailed:/g)?.length).toBe(3);
  });

  it("a digest producer filters seed jobs itself", () => {
    for (const key of Object.keys(DIGEST_FILTERS_SEED)) {
      const site = sites.find((s) => s.key === key);
      expect(site, key).toBeTruthy();
      expect(ws(site!.text), `${key} must exclude seed jobs for non-seed recipients`).toMatch(
        /AND \(NOT nj\.is_seed OR COALESCE\(p\.is_seed, false\)\)/,
      );
    }
  });

  it("push leaves the database only through the notifications row", () => {
    // FTU-0583 (20261230144409): release_held_pushes sends the push of a notifications row that waited for quiet hours to end.
    expect(sqlCalling("send-push-notification")).toEqual(["fan_out_push_on_notification", "release_held_pushes"]);
    expect(tsCalling(/functions\/v1\/send-push-notification/)).toEqual(["supabase/functions/admin-test-push/index.ts"]);
  });

  it("every SQL email producer also writes the notifications row (the email sender re-checks)", () => {
    const emailers = sqlCalling("send-notification-email");
    // Q225 (2026-09-26): the parish fan-out queues; deliver_parish_match_alert sends.
    // Rentals S1 (2026-10-15): rentals_notify mails beside its own notifications row, judged with the actor (20261017205605).
    // Q2429 (2026-10-27): declutter_price_drop_alert mails each watcher beside its own notifications row.
    // OPS-3 (2026-10-30): sweep_job_post_drafts mails beside its own row; seed and test members are skipped before either.
    // JOB-542 (Q4-61, 2026-12-09): sweep_unread_message_reminders mails a job chat's first reminder beside its own row.
    // Q2432 (2026-10-27): declutter_pickup_remind mails beside its own row, written through declutter_notify (the other side as the seed actor).
    expect(emailers).toEqual([
      "declutter_pickup_remind",
      "declutter_price_drop_alert",
      "declutter_wanted_email",
      "deliver_job_match",
      "deliver_parish_match_alert",
      "deliver_quote_request_alert", // JOBS-17 (20261226064903): beside its own row; never for a test request
      "deliver_saved_search_alert",
      "deliver_saved_search_item_alerts",
      "notify_message_recipient",
      "notify_on_application",
      "quote_notify_to",
      "rentals_notify",
      "rentals_tell_emergency", // HOM-03 (20261228140254): beside its own row; asks notification_crosses_seed_boundary itself, with the tenant as the actor
      "send_application_roundups",
      "send_backout_email",
      "send_job_match_roundups",
      "send_notice_email",
      "sweep_job_post_drafts",
      "sweep_unanswered_applications",
      "sweep_unread_message_reminders",
    ]);
    // D4-11 (2026-10-30): declutter_wanted_email only posts; its two callers write the row first and apply the boundary.
    expect(liveDef("declutter_wanted_notify")!.body).toMatch(/IF v_id IS NOT NULL THEN\s+PERFORM public\.declutter_wanted_email/);
    // DEC-421 (20261211000500): declutter_wanted_reply no longer emails by itself. Its notice is a declutter_offers row
    // written through declutter_notify with the seller as the actor (the seed boundary above), and
    // trg_email_declutter_notice emails from that row.
    const reply = liveDef("declutter_wanted_reply")!.body;
    expect(reply).not.toMatch(/public\.declutter_wanted_email\s*\(/);
    const replyNotices = [...reply.matchAll(/public\.declutter_notify\(w\.user_id,[\s\S]*?\);/g)].map((m) => m[0]);
    expect(replyNotices.length).toBe(2);
    for (const n of replyNotices) expect(n).toMatch(/v_uid\);$/);
    // Q1575: the back-out email rides beside the RPCs' own notifications row,
    // so it applies the row's seed boundary itself instead of writing a second row.
    // Q2275: the Declutter saved-search sender writes its row through declutter_notify (the seller as the seed actor).
    // Roundups (2026-10-25, owner: applicant emails first-then-roundup, job matches one a day): they
    // only COUNT emails that notify_on_application / the match senders held back, each of which already
    // wrote its own notifications row through its seed boundary; the roundup adds no new subject.
    const ROUNDUPS = ["send_application_roundups", "send_job_match_roundups"];
    for (const fn of ROUNDUPS) expect(liveDef(fn)!.body, fn).toMatch(/FROM public\.(application|job_match)_email_state s/);
    // Continue day (20261108160000), Declutter notices (20261108202546), trades (20261108195151) and Jobs notices (20261108201000): send_notice_email
    // only posts; its callers are AFTER INSERT triggers on notifications (email_*), so it fires only for a row
    // notifications_seed_boundary (BEFORE INSERT) let through. Every migration that calls it wires such a trigger.
    // notify_poster_on_status_change (20261108160000 F5/F6) is the one direct caller: it INSERTs the poster's
    // notifications row (through the BEFORE seed boundary) first, then mails; a migration that only restates
    // that function (20261110202142, audit 11-10 titles by outcome) wires no new trigger.
    // confirm_job_still_on (20261206043000, Q4-08 JOB-238) is the second: it INSERTs the other side's notifications row
    // (through the BEFORE seed boundary) RETURNING its id, and mails only when that row landed.
    const DIRECT_CALLERS: Record<string, RegExp> = {
      notify_poster_on_status_change: /INSERT INTO public\.notifications \(user_id, title, message, type, link, job_id\)[\s\S]*PERFORM public\.send_notice_email\(NEW\.customer_id,/,
      confirm_job_still_on: /INSERT INTO public\.notifications \(user_id, title, message, type, link, job_id\)[\s\S]*?RETURNING id INTO v_notice_id;\s*IF v_notice_id IS NOT NULL THEN[\s\S]*?PERFORM public\.send_notice_email\(v_recipient,/,
    };
    for (const [fn, rx] of Object.entries(DIRECT_CALLERS)) expect(liveDef(fn)!.body, fn).toMatch(rx);
    const restatesDirectCallerOnly = (sql: string) =>
      Object.keys(DIRECT_CALLERS).some((fn) => new RegExp(`FUNCTION public\\.${fn}\\(`).test(sql)) && !/AFTER INSERT ON public\.notifications/.test(sql);
    // A migration that only restates a trigger function wired by an earlier one (20261226052720, email_jobs_notice) wires no
    // new trigger either: every function in it that mails is already an AFTER INSERT trigger on notifications.
    const WIRED = /AFTER INSERT ON public\.notifications\s+FOR EACH ROW[\s\S]*?EXECUTE FUNCTION public\.(email_[a-z_]+)\(\)/g;
    const wiredBefore = (name: string) => new Set([...sqlOf.entries()].filter(([n]) => n < name).flatMap(([, sql]) => [...sql.matchAll(WIRED)].map((m) => m[1])));
    const mailers = (sql: string) =>
      [...sql.matchAll(/FUNCTION public\.(\w+)\s*\([\s\S]*?\bAS (\$\w*\$)([\s\S]*?)\2/g)].filter((m) => /\bsend_notice_email\s*\(/.test(m[3])).map((m) => m[1]);
    const restatesWiredOnly = (name: string, sql: string) => {
      const [fns, wired] = [mailers(sql), wiredBefore(name)];
      return fns.length > 0 && fns.every((fn) => wired.has(fn)) && !/DROP TRIGGER|CREATE TRIGGER/.test(sql);
    };
    const MUST_ACT = "20261226052720_must_act_notices_are_emailed.sql";
    expect(restatesWiredOnly(MUST_ACT, sqlOf.get(MUST_ACT)!)).toBe(true);
    // Not a way round: a new function that mails, or one that is not wired, still has to show its trigger.
    expect(restatesWiredOnly(MUST_ACT, sqlOf.get(MUST_ACT)!.replace("FUNCTION public.email_jobs_notice()", "FUNCTION public.email_other_notice()"))).toBe(false);
    const noticeEmailSql = [...sqlOf.entries()]
      .filter(([name, sql]) => /\bsend_notice_email\s*\(/.test(sql) && !restatesDirectCallerOnly(sql) && !restatesWiredOnly(name, sql)).map(([name]) => name);
    expect(noticeEmailSql.length).toBeGreaterThan(1);
    const emailTriggers = new Set<string>();
    for (const name of noticeEmailSql) {
      const fns = [...sqlOf.get(name)!.matchAll(/AFTER INSERT ON public\.notifications\s+FOR EACH ROW[\s\S]*?EXECUTE FUNCTION public\.(email_[a-z_]+)\(\)/g)].map((m) => m[1]);
      expect(fns.length, name).toBeGreaterThan(0);
      for (const fn of fns) emailTriggers.add(fn);
    }
    for (const fn of emailTriggers) expect(liveDef(fn)?.body ?? "", fn).toMatch(/PERFORM public\.send_notice_email\(NEW\.user_id,/);
    // Trades (20261108195151): email_declutter_trade_notice emails the trade notices the same way.
    expect([...emailTriggers].sort()).toEqual(["email_continue_day_notice", "email_declutter_notice", "email_declutter_trade_notice", "email_jobs_notice", "email_shop_order_notice"]);
    for (const fn of emailers.filter((f) => f !== "send_backout_email" && f !== "declutter_wanted_email" && f !== "send_notice_email" && !ROUNDUPS.includes(f))) expect(/INSERT\s+INTO\s+(?:public\.)?notifications\b|public\.declutter_notify(?:_strict)?\(/i.test(liveDef(fn)!.body), fn).toBe(true);
    expect(liveDef("send_backout_email")!.body).toMatch(/IF public\.notification_crosses_seed_boundary\(p_user, p_job, p_link\) THEN\s+RETURN;/);
  });

  it("every email sender outside send-notification-email is listed, exactly", () => {
    const senders = tsCalling(/sendWithResend\(|queueEmail\(|["']enqueue_email["']|api\.resend\.com/);
    expect(senders).toEqual(Object.keys(EMAIL_SENDERS).sort());
  });

  it("the choke points exist in the newest definitions", () => {
    const fix = sqlOf.get(FIX);
    expect(fix, "migration present").toBeTruthy();
    const trg = ws(liveDef("notifications_seed_boundary")!.body);
    expect(trg).toMatch(/v_cross := public\.notification_crosses_seed_boundary\(NEW\.user_id, NEW\.job_id, NEW\.link\);/);
    expect(trg).toMatch(/EXCEPTION WHEN OTHERS THEN v_cross := true;/);
    expect(trg).toMatch(/IF v_cross THEN .* RETURN NULL; END IF; RETURN NEW;/);
    const q = ws(liveDef("match_digest_queue_seed_boundary")!.body);
    expect(q).toMatch(/v_cross := public\.notification_crosses_seed_boundary\(NEW\.user_id, NEW\.job_id, NULL\);/);
    expect(q).toMatch(/EXCEPTION WHEN OTHERS THEN v_cross := true;/);
    expect(q).toMatch(/IF v_cross THEN .* RETURN NULL; END IF; RETURN NEW;/);
    const all = files.map((f) => sqlOf.get(f)!).join("\n");
    const lastTrigger = (name: string) =>
      [...all.matchAll(new RegExp(`CREATE\\s+TRIGGER\\s+(\\w+)\\s+(BEFORE|AFTER)\\s+INSERT\\s+ON\\s+public\\.(\\w+)\\s+FOR\\s+EACH\\s+ROW\\s+EXECUTE\\s+FUNCTION\\s+public\\.${name}\\(`, "gi"))].pop();
    const t1 = lastTrigger("notifications_seed_boundary");
    expect(t1?.slice(1)).toEqual(["trg_notifications_seed_boundary", "BEFORE", "notifications"]);
    const t2 = lastTrigger("match_digest_queue_seed_boundary");
    expect(t2?.slice(1)).toEqual(["trg_match_digest_queue_seed_boundary", "BEFORE", "match_digest_queue"]);
    // BEFORE triggers fire in name order: the boundary must sort after the one
    // that recovers job_id from the link.
    expect(t1![1] > "trg_notifications_fill_job_id").toBe(true);
    const later = files.filter((f) => f > FIX).map((f) => sqlOf.get(f)!).join("\n");
    expect(later).not.toMatch(/DROP\s+TRIGGER\s+(IF\s+EXISTS\s+)?trg_(notifications|match_digest_queue)_seed_boundary/i);
    const b = ws(liveDef("notification_crosses_seed_boundary")!.body);
    expect(b).toMatch(/v_job := COALESCE\(p_job_id, public\.notification_job_id_from_link\(p_link\)\);/);
    expect(b).toContain("(?:userId|offerTo|user)=");
    expect(b).toMatch(/v_actor := COALESCE\(p_actor, v_actor_text::uuid\);/);
    expect(ws(fix!)).toContain(
      "REVOKE ALL ON FUNCTION public.notification_crosses_seed_boundary(uuid, uuid, text, uuid) FROM PUBLIC, anon, authenticated;",
    );
  });

  it("send-notification-email and create-notification ask the boundary before they send / insert", () => {
    const mail = codeOf.get(join(FN_ROOT, "send-notification-email", "index.ts"))!;
    const ask = mail.indexOf("'notification_crosses_seed_boundary'");
    expect(ask).toBeGreaterThan(0);
    expect(ask).toBeLessThan(mail.indexOf("rpc('enqueue_email'"));
    expect(ask).toBeLessThan(mail.indexOf("sendWithResend("));
    expect(ws(mail)).toContain("if (seedCheckError || typeof crossesSeed !== 'boolean') {");
    // Q159: NO error code falls through to a send (PGRST202 used to).
    expect(mail).not.toMatch(/PGRST202/);
    expect(ws(mail)).toMatch(/if \(crossesSeed === true\) \{ await logSkip\('suppressed_seed'/);
    const cn = codeOf.get(join(FN_ROOT, "create-notification", "index.ts"))!;
    const ask2 = cn.indexOf('"notification_crosses_seed_boundary"');
    expect(ask2).toBeGreaterThan(0);
    // The insert, not the read before it: an offer first asks whether the Helpr was already told.
    const insertAt = cn.search(/\.from\("notifications"\)\s*\.insert\(/);
    expect(insertAt).toBeGreaterThan(0);
    expect(ask2).toBeLessThan(insertAt);
    expect(ws(cn)).toContain("p_actor: user.id,");
    expect(ws(cn)).toMatch(/if \(crossesSeed === true\) \{ return new Response/);
  });
});

// ── Q157 / Q159 / Q160 (review of Q137, 2026-09-23) ─────────────────────────
const HONEST = "20260923130621_seed_boundary_honest_skips_and_monitor.sql";
describe("Q157/Q159/Q160: the seed boundary is honest and observable", () => {
  it("Q157: admins can ask the trigger's exact question, and only admins", () => {
    const d = liveDef("admin_notification_crosses_seed_boundary");
    expect(d, "admin_notification_crosses_seed_boundary defined").toBeTruthy();
    const b = ws(d!.body);
    // Same arguments as trg_notifications_seed_boundary (user_id, job_id, link; no actor).
    expect(b).toContain("RETURN public.notification_crosses_seed_boundary(p_recipient, p_job_id, p_link, NULL);");
    expect(b).toMatch(/IF NOT COALESCE\(public\.has_role\(auth\.uid\(\), 'admin'::public\.app_role\), false\) THEN RAISE EXCEPTION/);
    const mig = ws(sqlOf.get(HONEST)!);
    expect(mig).toContain("REVOKE ALL ON FUNCTION public.admin_notification_crosses_seed_boundary(uuid, uuid, text) FROM PUBLIC, anon;");
    expect(mig).toContain("GRANT EXECUTE ON FUNCTION public.admin_notification_crosses_seed_boundary(uuid, uuid, text) TO authenticated, service_role;");
    // The client asks it BEFORE the insert and treats TRUE as a skip.
    const admin = codeOf.get(join(ROOT, "src", "components", "admin", "adminJobs", "notifyJobParty.ts"))!;
    const ask = admin.indexOf('"admin_notification_crosses_seed_boundary"');
    expect(ask).toBeGreaterThan(0);
    expect(ask).toBeLessThan(admin.indexOf('.from("notifications").insert(row)'));
  });

  it("Q160: every writer of a check-failure row uses the prefix the monitor reads", () => {
    const PREFIX = "seed boundary check failed";
    const trg = liveDef("notifications_seed_boundary")!.body;
    const q = liveDef("match_digest_queue_seed_boundary")!.body;
    for (const [name, body] of [["notifications_seed_boundary", trg], ["match_digest_queue_seed_boundary", q]] as const) {
      expect(body, name).toContain(`v_reason := '${PREFIX}, dropped: ' || SQLERRM;`);
    }
    const mail = codeOf.get(join(FN_ROOT, "send-notification-email", "index.ts"))!;
    expect(mail).toContain("await logSkip('failed', `" + PREFIX + ", not sent: ${why}`)");
    // A deliberate suppression must NOT match the prefix, or every seed skip pages.
    expect("seed subject to a non-seed recipient".startsWith(PREFIX)).toBe(false);
    const chk = ws(liveDef("check_seed_boundary_failures")!.body);
    expect(chk).toContain(`AND l.error_message LIKE '${PREFIX}%';`);
    expect(chk).toContain("jsonb_build_object('source', 'seed-boundary-check-failed', 'area', 'notifications')");
    expect(chk).toMatch(/IF v_reported IS NULL OR v_newest > v_reported THEN INSERT INTO public\.error_logs/);
    const cond = ws(liveDef("ops_alert_condition")!.body);
    expect(cond).toMatch(
      new RegExp(`ELSIF p_source = 'seed-boundary-check-failed' THEN IF p_probe_only THEN RETURN true; END IF; RETURN EXISTS \\( SELECT 1 FROM public\\.notification_logs l WHERE l\\.created_at > now\\(\\) - interval '24 hours' AND l\\.error_message LIKE '${PREFIX}%'\\);`),
    );
    const mig = ws(sqlOf.get(HONEST)!);
    expect(mig).toContain("PERFORM cron.schedule('seed-boundary-failures', '41 * * * *', 'SELECT public.check_seed_boundary_failures();');");
    expect(mig).toContain("VALUES ('seed-boundary-failures', interval '3 hours',");
  });

  it("Q159: the email path fails closed on every check error, and says so", () => {
    const mail = codeOf.get(join(FN_ROOT, "send-notification-email", "index.ts"))!;
    const refuse = mail.indexOf("if (seedCheckError || typeof crossesSeed !== 'boolean') {");
    expect(refuse).toBeGreaterThan(0);
    const branch = mail.slice(refuse, mail.indexOf("if (crossesSeed === true) {", refuse));
    expect(branch).toContain("postSlackOpsAlert(");
    expect(branch).toContain("status: 503");
    expect(refuse).toBeLessThan(mail.indexOf("sendWithResend("));
  });

  it("Q159: functions-deploy fails while an RPC an edge function calls is missing on prod, before uploading", () => {
    const wf = readFileSync(join(ROOT, ".github", "workflows", "functions-deploy.yml"), "utf8");
    const step = wf.indexOf("run: node scripts/check-edge-rpcs-live.mjs --wait 300\n");
    expect(step).toBeGreaterThan(0);
    expect(step).toBeLessThan(wf.indexOf("- name: Deploy each function"));
    const block = wf.slice(wf.lastIndexOf("- name:", step), step);
    expect(block).not.toMatch(/continue-on-error/);
    // The script's inventory is derived from source, so it covers this RPC.
    const script = readFileSync(join(ROOT, "scripts", "check-edge-rpcs-live.mjs"), "utf8");
    expect(script).toContain("/\\.rpc\\(\\s*[\"'`]([a-z_][a-z_0-9]*)[\"'`]/g");
    expect(script).toContain("process.exit(1);");
  });
});
