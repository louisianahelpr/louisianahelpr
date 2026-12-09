#!/usr/bin/env node
/**
 * Q2116 (PGlite proof for 20261209203135_unhireable_paid_booking_refunds_and_tells_poster): a paid quote job that can never
 * hire its quoter is cancelled for a refund and its poster is told; an unpaid direct offer cannot be declined.
 *
 *   node src/test/pglite/quoteHireFailsRefunds.pglite.mjs                     # applied 3x: all PASS
 *   NEW_MIGRATION=skip node src/test/pglite/quoteHireFailsRefunds.pglite.mjs  # the definitions before it: RED
 *   MUTANT=<name> node src/test/pglite/quoteHireFailsRefunds.pglite.mjs       # a planted defect: must FAIL
 *   FULL_REFUND=skip node src/test/pglite/quoteHireFailsRefunds.pglite.mjs    # without 20261209211846: its checks RED
 *
 * Owner 12-09 "Full refund" (20261209211846_unhireable_quote_cancel_refunds_in_full, applied 3x after this one): the
 * cancel stamps jobs.quote_unhireable_cancelled_at (void-cancelled-payments then refunds every cent), the notice says
 * full refund, and no client can set the marker. is_server_context is a stand-in: no request.jwt.claim.sub = server.
 *
 * Real: respond_to_direct_offer and quote_job_funded_hires_quoter (this migration's, or the newest before it with
 * skip), jobs_cancel_retires_direct_offer and jobs_cancel_tells_offered_helpr (their newest definitions, the
 * triggers as they create them), job_offer_cutoff, job_payment_is_listed. Stubbed, said so: the tables reduced to the
 * columns read; job_payment_is_funded, quote_job_offered_to_quoter, helper_accept_block_reason, is_caller_banned,
 * rpc_instant_book_decline, helper_accept_missing are fixed stand-ins; direct_accept_block_reason reads a per-job
 * planted answer (stub_block) or else checks the offer, its clock and the start like the real one; are_users_blocked
 * reads a stub table; quote_notify_to records calls; complete_direct_offer_accept hires.
 * pglite is not a dependency (CLAUDE.md): loaded from ~/.lh-pglite.
 */
import os from "node:os";
import { readFileSync, readdirSync } from "node:fs";

const PGLITE_DIR = process.env.PGLITE_DIR ?? `${os.homedir()}/.lh-pglite`;
const { PGlite } = await import(`${PGLITE_DIR}/node_modules/@electric-sql/pglite/dist/index.js`);
const MIG_DIR = new URL("../../../supabase/migrations/", import.meta.url).pathname;
const THIS = "20261209203135_unhireable_paid_booking_refunds_and_tells_poster.sql";
const FULL = "20261209211846_unhireable_quote_cancel_refunds_in_full.sql";
const fullSkip = process.env.FULL_REFUND === "skip";
const skip = process.env.NEW_MIGRATION === "skip";
const MUTANT = process.env.MUTANT ?? "";
const MUTANTS = {
  // The decline keeps no funding check.
  declineUnfunded: ["  IF NOT public.job_payment_is_listed(v_pay) THEN\n    RAISE EXCEPTION 'job_not_funded'", "  IF false THEN\n    RAISE EXCEPTION 'job_not_funded'"],
  // A hire that can never complete is not cancelled (the paid job stays open).
  noCancel: ["    IF v_final AND NEW.status::text = 'open' THEN", "    IF false THEN"],
  // The poster is not told.
  noPosterNotice: ["                  'Booking not completed',", "                  NULL,"],
  // The late-money reason stays offer_expired.
  keepsOfferExpired: ["    IF v_reason = 'offer_expired' AND NEW.date_needed IS NOT NULL", "    IF false AND NEW.date_needed IS NOT NULL"],
  // A blocked quoter's offer is retired as withdrawn (the cancel trigger then tells them across the block).
  // The cancel's handler forgets query_canceled (a timeout in the cancel's triggers undoes the escrow write).
  cancelTimeoutEscapes: ["-- query_canceled by name too (Q2127): a timeout in the cancel's triggers must not undo the escrow write.\n      EXCEPTION WHEN OTHERS OR query_canceled THEN\n        v_cancelled := false;", "EXCEPTION WHEN OTHERS THEN\n        v_cancelled := false;"],
  // The cancel does not stamp the full-refund marker (the sweep keeps the fees).
  noMarker: ["               quote_unhireable_cancelled_at = COALESCE(quote_unhireable_cancelled_at, now()),\n", ""],
  // The marker lock lets a client set it.
  openLock: ["  IF NEW.quote_unhireable_cancelled_at IS DISTINCT FROM OLD.quote_unhireable_cancelled_at THEN", "  IF false THEN"],
  toldAcrossBlock: ["THEN 'expired'\n                 ELSE direct_offer_status END,", "THEN 'pending'\n                 ELSE direct_offer_status END,"],
};
if (MUTANT && !MUTANTS[MUTANT]) throw new Error(`unknown MUTANT ${MUTANT}`);

/** The newest definition of public.<name> in any migration sorting before `before` (any dollar-quote tag). */
function definitionBefore(name, before) {
  let last = null;
  for (const f of readdirSync(MIG_DIR).filter((x) => x.endsWith(".sql") && x < before).sort()) {
    const sql = readFileSync(MIG_DIR + f, "utf8");
    const head = new RegExp(`CREATE\\s+(?:OR\\s+REPLACE\\s+)?FUNCTION\\s+public\\.${name}\\s*\\(`, "gi");
    for (const m of sql.matchAll(head)) {
      const rest = sql.slice(m.index);
      const tag = /\bAS\s+(\$\w*\$)/i.exec(rest);
      const end = rest.indexOf(tag[1], tag.index + tag[0].length);
      last = rest.slice(0, end + tag[1].length) + ";";
    }
  }
  if (!last) throw new Error(`no definition of ${name} before ${before}`);
  return last;
}

let failures = 0;
const check = (ok, name, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${!ok && detail ? `  (${detail})` : ""}`); if (!ok) failures++; };
const POSTER = "abab0000-0000-0000-0000-000000000001", QUOTER = "abab0000-0000-0000-0000-000000000002";
const QUOTER2 = "abab0000-0000-0000-0000-000000000003";

const db = new PGlite();
await db.exec(`
CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
CREATE TABLE public.profiles (user_id uuid PRIMARY KEY);
CREATE TABLE public.jobs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), customer_id uuid, title text, status text DEFAULT 'open',
  payment_status text DEFAULT 'unpaid', stripe_payment_intent_id text, offered_to_helper_id uuid, helper_id uuid,
  direct_offer_status text, direct_offer_expires_at timestamptz, date_needed date, start_time time, is_seed boolean DEFAULT false,
  cancelled_at timestamptz, cancellation_reason text, cancelled_by uuid, instant_decline_until timestamptz,
  quote_unhireable_cancelled_at timestamptz);
CREATE FUNCTION public.is_server_context() RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '') IS NULL $$;
CREATE TABLE public.job_quote_requests (job_id uuid, status text, title text);
CREATE TABLE public.job_accept_pending (job_id uuid PRIMARY KEY, helper_id uuid, requested_at timestamptz DEFAULT now());
CREATE TABLE public.error_logs (severity text, message text NOT NULL, url text, tags jsonb, context jsonb);
CREATE TABLE public.notifications (id uuid DEFAULT gen_random_uuid(), user_id uuid, title text, message text, type text, link text, job_id uuid);
CREATE TABLE public.notices (user_id uuid, title text);
CREATE TABLE public.stub_block (job_id uuid PRIMARY KEY, reason text);
CREATE TABLE public.stub_blocked_pair (a uuid, b uuid);
CREATE FUNCTION public.job_payment_is_funded(p text) RETURNS boolean LANGUAGE sql AS $$ SELECT p IN ('escrow', 'payout_pending', 'released') $$;
CREATE FUNCTION public.quote_job_offered_to_quoter(j uuid, h uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT h IS NOT NULL AND EXISTS (SELECT 1 FROM public.job_quote_requests r WHERE r.job_id = j) $$;
CREATE FUNCTION public.are_users_blocked(a uuid, b uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT EXISTS (SELECT 1 FROM public.stub_blocked_pair p WHERE (p.a = $1 AND p.b = $2) OR (p.a = $2 AND p.b = $1)) $$;
CREATE FUNCTION public.helper_accept_block_reason(h uuid) RETURNS text LANGUAGE sql AS $$ SELECT NULL::text $$;
CREATE FUNCTION public.helper_accept_missing(h uuid) RETURNS text[] LANGUAGE sql AS $$ SELECT ARRAY[]::text[] $$;
CREATE FUNCTION public.is_caller_banned() RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
CREATE FUNCTION public.rpc_instant_book_decline(j uuid) RETURNS jsonb LANGUAGE sql AS $$ SELECT '{"action":"instant"}'::jsonb $$;
CREATE FUNCTION public.quote_notify_to(p_user uuid, p_title text, p_msg text, p_other uuid, p_email boolean, p_req uuid, p_job uuid, p_x boolean)
  RETURNS void LANGUAGE sql AS $$ INSERT INTO public.notices VALUES (p_user, p_title) $$;
CREATE FUNCTION public.complete_direct_offer_accept(p_job_id uuid, p_helper uuid) RETURNS jsonb LANGUAGE plpgsql AS $p$
BEGIN
  UPDATE public.jobs SET helper_id = p_helper, status = 'accepted', direct_offer_status = 'accepted' WHERE id = p_job_id;
  RETURN jsonb_build_object('action', 'accepted');
END $p$;
`);
await db.exec(definitionBefore("job_offer_cutoff", "99999999"));
await db.exec(definitionBefore("job_payment_is_listed", "99999999"));
// direct_accept_block_reason: a planted answer per job, else the offer, its clock, a block and the start (the real
// function's order for these).
await db.exec(`CREATE FUNCTION public.direct_accept_block_reason(p_job_id uuid, p_helper uuid) RETURNS text LANGUAGE plpgsql AS $p$
DECLARE v record; r text;
BEGIN
  SELECT reason INTO r FROM public.stub_block WHERE job_id = p_job_id;
  IF r IS NOT NULL THEN RETURN r; END IF;
  SELECT * INTO v FROM public.jobs WHERE id = p_job_id;
  IF v.status <> 'open' OR v.helper_id IS NOT NULL OR v.direct_offer_status IS DISTINCT FROM 'pending' THEN RETURN 'offer_not_active'; END IF;
  IF v.direct_offer_expires_at IS NOT NULL AND v.direct_offer_expires_at < now() THEN RETURN 'offer_expired'; END IF;
  IF public.are_users_blocked(p_helper, v.customer_id) THEN RETURN 'applicant_blocked'; END IF;
  IF v.date_needed IS NOT NULL AND public.job_offer_cutoff(v.date_needed, v.start_time) <= now() THEN RETURN 'job_date_has_passed'; END IF;
  IF NOT public.job_payment_is_listed(v.payment_status) THEN RETURN 'job_not_funded'; END IF;
  RETURN NULL;
END $p$;`);
// The cancel triggers exactly as their newest migrations create them.
await db.exec(definitionBefore("jobs_cancel_retires_direct_offer", "99999999"));
await db.exec(definitionBefore("jobs_cancel_tells_offered_helpr", "99999999"));
await db.exec(`CREATE TRIGGER zzz_jobs_cancel_retires_direct_offer BEFORE UPDATE OF status ON public.jobs
  FOR EACH ROW EXECUTE FUNCTION public.jobs_cancel_retires_direct_offer();
CREATE TRIGGER zzz_jobs_cancel_tells_offered_helpr AFTER UPDATE OF status ON public.jobs FOR EACH ROW
  WHEN (OLD.direct_offer_status = 'pending' AND NEW.direct_offer_status = 'withdrawn')
  EXECUTE FUNCTION public.jobs_cancel_tells_offered_helpr();`);

let planted = false;
const plant = (sql) => {
  if (!MUTANT) return sql;
  const [find, repl] = MUTANTS[MUTANT];
  if (!sql.includes(find)) return sql;
  planted = true;
  return sql.replace(find, repl);
};
if (skip) {
  await db.exec(definitionBefore("respond_to_direct_offer", THIS));
  await db.exec(definitionBefore("quote_job_funded_hires_quoter", THIS));
  await db.exec(`REVOKE ALL ON FUNCTION public.quote_job_funded_hires_quoter() FROM PUBLIC, anon, authenticated;
    REVOKE ALL ON FUNCTION public.respond_to_direct_offer(uuid, boolean) FROM PUBLIC, anon;`);
} else {
  const mig = plant(readFileSync(MIG_DIR + THIS, "utf8"));
  for (let k = 1; k <= 3; k++) await db.exec(mig);
}
if (!skip && !fullSkip) {
  const full = plant(readFileSync(MIG_DIR + FULL, "utf8"));
  for (let k = 1; k <= 3; k++) await db.exec(full);
}
if (MUTANT && !planted) throw new Error(`mutant ${MUTANT} did not apply`);
// The hire trigger exactly as 20261018155222 creates it.
await db.exec(`CREATE TRIGGER trg_quote_job_funded_hires_quoter
  AFTER UPDATE OF payment_status ON public.jobs
  FOR EACH ROW
  WHEN (NEW.offered_to_helper_id IS NOT NULL AND NEW.helper_id IS NULL)
  EXECUTE FUNCTION public.quote_job_funded_hires_quoter();`);

const q = async (s, p = []) => (await db.query(s, p)).rows;
async function quoteJob({ quoter = QUOTER, days = 5, offer = "pending", expires = null } = {}) {
  const id = (await q(`INSERT INTO public.jobs (customer_id, title, offered_to_helper_id, direct_offer_status, direct_offer_expires_at, date_needed)
    VALUES ($1, 'Fence repair', $2, $3, $4, (now() + make_interval(days => $5))::date) RETURNING id`, [POSTER, quoter, offer, expires, days]))[0].id;
  await q(`INSERT INTO public.job_quote_requests VALUES ($1, 'agreed', 'Fence repair')`, [id]);
  return id;
}
const fund = async (id) => {
  try { await q(`UPDATE public.jobs SET payment_status = 'escrow', stripe_payment_intent_id = 'pi_' || left($1::text, 8) WHERE id = $1`, [id]); return null; }
  catch (e) { return `${e.code ?? ""} ${e.message}`; }
};
const job = async (id) => (await q(`SELECT status, payment_status, helper_id, direct_offer_status, cancelled_by, cancellation_reason, quote_unhireable_cancelled_at FROM public.jobs WHERE id = $1`, [id]))[0];
const posterTold = async (id) => q(`SELECT title, message FROM public.notifications WHERE user_id = $1 AND job_id = $2 AND title = 'Booking not completed'`, [POSTER, id]);
const asQuoter = async (who, sql, params) => {
  await db.exec(`SELECT set_config('request.jwt.claim.sub', '${who}', false)`);
  try { return { rows: await q(sql, params) }; } catch (e) { return { err: e.message }; } finally { await db.exec(`SELECT set_config('request.jwt.claim.sub', '', false)`); }
};
await q(`INSERT INTO public.profiles VALUES ($1), ($2)`, [QUOTER, QUOTER2]);

// (1) Part 1: the quoter cannot decline an unpaid direct offer by calling the RPC; a paid one still can.
const d = await quoteJob();
const dTry = await asQuoter(QUOTER, `SELECT public.respond_to_direct_offer($1, false) AS r`, [d]);
check(dTry.err === "job_not_funded", "(1) declining an unpaid direct offer is refused with job_not_funded", JSON.stringify(dTry));
check((await job(d)).direct_offer_status === "pending", "(1) the unpaid offer stays pending (nothing tells the poster 'declined')");
const dp = await quoteJob({ quoter: QUOTER2 });
await q(`INSERT INTO public.stub_block VALUES ($1, 'applicant_blocked')`, [dp]); // keep the hire trigger from hiring
await q(`UPDATE public.jobs SET payment_status = 'held' WHERE id = $1`, [dp]);
const dpTry = await asQuoter(QUOTER2, `SELECT public.respond_to_direct_offer($1, false) AS r`, [dp]);
check(!dpTry.err && dpTry.rows[0].r.action === "declined", "(1) [control] a card-held offer can still be declined", JSON.stringify(dpTry));

// (2) Part 3: the quoter is blocked between booking and payment: the job is cancelled (refund), the poster told, the
// quoter hears nothing across the block.
const b = await quoteJob();
await q(`INSERT INTO public.stub_blocked_pair VALUES ($1, $2)`, [POSTER, QUOTER]);
const bErr = await fund(b);
check(bErr === null, "(2) the webhook's escrow write still lands", bErr ?? "");
const bJob = await job(b);
check(bJob.status === "cancelled" && bJob.payment_status === "escrow" && bJob.helper_id === null && bJob.cancelled_by === null,
  "(2) the never-hireable paid job is cancelled (cancelled + escrow: void-cancelled-payments refunds it), nobody's fault", JSON.stringify(bJob));
check(bJob.direct_offer_status === "expired", "(2) the blocked quoter's offer closes as expired", JSON.stringify(bJob));
const bTold = await posterTold(b);
check(bTold.length === 1 && /is cancelled/.test(bTold[0].message) && /can't take this job anymore/.test(bTold[0].message),
  "(2) the poster is told the booking failed and the job is cancelled", JSON.stringify(bTold));
check(bTold.length === 1 && /full refund, fees included/.test(bTold[0].message) && !/fees we can't return/.test(bTold[0].message),
  "(2) FULL: the poster is promised a full refund, fees included", JSON.stringify(bTold));
check(bJob.quote_unhireable_cancelled_at != null, "(2) FULL: the cancel stamps the full-refund marker", JSON.stringify(bJob));
const bQuoter = await q(`SELECT title FROM public.notifications WHERE user_id = $1 AND job_id = $2`, [QUOTER, b]);
check(bQuoter.length === 0, "(2) the blocked quoter is told nothing", JSON.stringify(bQuoter));
await q(`DELETE FROM public.stub_blocked_pair`);

// (3) Part 2: the money lands after the start cutoff (a late bank payment; the offer clock already in the past).
const l = await quoteJob({ days: -1, expires: new Date(Date.now() - 3600_000).toISOString() });
const lErr = await fund(l);
const lJob = await job(l);
check(lErr === null && lJob.status === "cancelled" && lJob.direct_offer_status === "withdrawn",
  "(3) late money past the start: the job is cancelled for a refund", `${lErr} ${JSON.stringify(lJob)}`);
check(lJob.quote_unhireable_cancelled_at != null, "(3) FULL: late money's cancel is marked for a full refund too", JSON.stringify(lJob));
check(/job_date_has_passed/.test(lJob.cancellation_reason ?? ""), "(3) the reason is named job_date_has_passed, not offer_expired", lJob.cancellation_reason ?? "");
const lLog = await q(`SELECT context->>'block_reason' AS r FROM public.error_logs WHERE tags->>'job_id' = $1`, [l]);
check(lLog.length === 1 && lLog[0].r === "offer_blocked:job_date_has_passed", "(3) error_logs records job_date_has_passed", JSON.stringify(lLog));
const lSev = await q(`SELECT severity FROM public.error_logs WHERE tags->>'job_id' = $1`, [l]);
check(lSev.length === 1 && lSev[0].severity === "warning", "(3) a job cancelled for a refund is logged as a warning, not an error", JSON.stringify(lSev));
const lTold = await posterTold(l);
check(lTold.length === 1 && /start time passed before your payment arrived/.test(lTold[0].message), "(3) the poster is told why", JSON.stringify(lTold));
const lQuoter = await q(`SELECT title FROM public.notifications WHERE user_id = $1 AND job_id = $2`, [QUOTER, l]);
check(lQuoter.length === 1 && lQuoter[0].title === "Offer closed", "(3) an unblocked quoter hears 'Offer closed' (the cancel trigger)", JSON.stringify(lQuoter));

// (4) A quote job whose offer was already declined (before this fix, or by any path) and is then paid.
const n = await quoteJob({ offer: "declined" });
await fund(n);
const nJob = await job(n);
const nTold = await posterTold(n);
check(nJob.status === "cancelled" && nTold.length === 1 && /no longer open/.test(nTold[0].message),
  "(4) a paid quote job whose offer is not pending is cancelled and the poster told", `${JSON.stringify(nJob)} ${JSON.stringify(nTold)}`);

// (4b) A timeout (query_canceled) inside the cancel's triggers: the escrow write still lands, the poster is told
// we are on it, and the failed cancel is an 'error' row. PGlite runs no statement timer, so a trigger plants the 57014.
await db.exec(`CREATE FUNCTION public.stub_cancel_times_out() RETURNS trigger LANGUAGE plpgsql AS $p$
BEGIN
  IF NEW.status = 'cancelled' AND NEW.title = 'TIMEOUT' THEN
    RAISE EXCEPTION 'canceling statement due to statement timeout' USING ERRCODE = '57014';
  END IF;
  RETURN NEW;
END $p$;
CREATE TRIGGER aaa_stub_cancel_times_out BEFORE UPDATE OF status ON public.jobs FOR EACH ROW EXECUTE FUNCTION public.stub_cancel_times_out();`);
const t = await quoteJob({ offer: "declined" });
await q(`UPDATE public.jobs SET title = 'TIMEOUT' WHERE id = $1`, [t]);
await q(`UPDATE public.job_quote_requests SET title = 'TIMEOUT' WHERE job_id = $1`, [t]);
const tErr = await fund(t);
const tJob = await job(t);
check(tErr === null && tJob.payment_status === "escrow" && tJob.status === "open", "(4b) a timeout in the cancel does not undo the escrow write", `${tErr} ${JSON.stringify(tJob)}`);
const tTold = await posterTold(t);
check(tTold.length === 1 && /looking into it/.test(tTold[0].message), "(4b) the poster is told we are on it", JSON.stringify(tTold));
const tLog = await q(`SELECT severity FROM public.error_logs WHERE tags->>'job_id' = $1 AND message LIKE '%could not be cancelled%'`, [t]);
check(tLog.length === 1 && tLog[0].severity === "error", "(4b) the failed cancel is an error row", JSON.stringify(tLog));
check(tJob.quote_unhireable_cancelled_at == null, "(4b) [control] FULL: a cancel that failed leaves no marker", JSON.stringify(tJob));
await db.exec(`DROP TRIGGER aaa_stub_cancel_times_out ON public.jobs`);

// (5) [controls] a hire that works hires and cancels nothing; unfinished setup still waits; a redelivered write does nothing.
const ok = await quoteJob();
await fund(ok);
const okJob = await job(ok);
check(okJob.quote_unhireable_cancelled_at == null, "(5) [control] FULL: a hire that works leaves no marker", JSON.stringify(okJob));
check(okJob.status === "accepted" && okJob.helper_id === QUOTER && (await posterTold(ok)).length === 0,
  "(5) [control] a hire that works hires the quoter; the poster gets no failure notice", JSON.stringify(okJob));
await q(`CREATE OR REPLACE FUNCTION public.helper_accept_block_reason(h uuid) RETURNS text LANGUAGE sql AS $$ SELECT 'payout_setup_required'::text $$`);
const s = await quoteJob();
await fund(s);
const sJob = await job(s);
const sPending = await q(`SELECT 1 FROM public.job_accept_pending WHERE job_id = $1`, [s]);
check(sJob.status === "open" && sJob.direct_offer_status === "pending" && sPending.length === 1 && (await posterTold(s)).length === 0,
  "(5) [control] unfinished payout setup keeps the paid job open with the yes waiting (not cancelled)", JSON.stringify(sJob));
await q(`UPDATE public.jobs SET payment_status = 'escrow' WHERE id = $1`, [b]);
check((await posterTold(b)).length === 1, "(5) [control] a redelivered escrow write tells the poster nothing again");

// (6) FULL: an ordinary cancel carries no marker, and no client can set or clear it.
const oc = await quoteJob({ quoter: QUOTER2, offer: "declined" });
await q(`UPDATE public.jobs SET status = 'cancelled', cancelled_by = $2, cancellation_reason = 'Quote booking could not be completed when payment arrived (forged)' WHERE id = $1`, [oc, POSTER]);
check((await job(oc)).quote_unhireable_cancelled_at == null, "(6) [control] an ordinary cancel (even with the same reason text) has no marker");
const forge = await asQuoter(POSTER, `UPDATE public.jobs SET quote_unhireable_cancelled_at = now() WHERE id = $1 RETURNING id`, [oc]);
check(!!forge.err && /quote_unhireable_marker_locked/.test(forge.err), "(6) FULL: a client cannot set the marker", JSON.stringify(forge));
const unset = await asQuoter(POSTER, `UPDATE public.jobs SET quote_unhireable_cancelled_at = NULL WHERE id = $1 RETURNING id`, [b]);
check(!!unset.err && /quote_unhireable_marker_locked/.test(unset.err), "(6) FULL: a client cannot clear the marker", JSON.stringify(unset));
const touch = await asQuoter(POSTER, `UPDATE public.jobs SET title = title WHERE id = $1 RETURNING id`, [b]);
check(!touch.err, "(6) [control] a client write that leaves the marker alone still works", JSON.stringify(touch));

const acl = (await q(`SELECT has_function_privilege('anon', 'public.quote_job_funded_hires_quoter()', 'EXECUTE') a,
  has_function_privilege('authenticated', 'public.quote_job_funded_hires_quoter()', 'EXECUTE') u,
  has_function_privilege('anon', 'public.respond_to_direct_offer(uuid, boolean)', 'EXECUTE') ra,
  has_function_privilege('authenticated', 'public.respond_to_direct_offer(uuid, boolean)', 'EXECUTE') ru`))[0];
check(!acl.a && !acl.u && !acl.ra && acl.ru, `grants: hire anon ${acl.a} auth ${acl.u}; respond anon ${acl.ra} auth ${acl.ru}`);

console.log(failures ? `\n${failures} FAILED` : "\nall PASS");
process.exit(failures ? 1 : 0);
