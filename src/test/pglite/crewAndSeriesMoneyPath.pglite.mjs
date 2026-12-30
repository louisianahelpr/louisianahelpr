#!/usr/bin/env node
/**
 * PGlite proof for JOB-509: the whole money path, hire to payout, for a CREW job and for a REPEATING job. Every migration
 * is replayed, each step is the call the app makes as that member, and the money half is the REAL edge functions
 * (create-payment release, process-scheduled-payouts, charge-recurring-visits, the paid-visit webhook step) run
 * unedited against this database through lib/edgeOnPglite.mjs. Stripe is pretend: nothing is charged or sent.
 *
 *   node src/test/pglite/crewAndSeriesMoneyPath.pglite.mjs
 *
 * What is stood in for, and said so: the first checkout (the job row is stamped paid as stripe-webhook stamps it), and the
 * clock (PGlite cannot move now(), so `later()` moves every date on the proof's rows back instead).
 * Guard: src/test/crewAndSeriesMoneyPath.test.ts.
 */
import { allMigrationsDb } from "./lib/allMigrations.mjs";
import { edgeOnPglite } from "./lib/edgeOnPglite.mjs";

const db = await allMigrationsDb({});
const edge = await edgeOnPglite(db);
const { stripe } = edge;
const loud = process.env.LOUD === "1";
if (!loud) for (const k of ["log", "warn", "error"]) { const real = console[k]; console[k] = (...a) => { if (/^(PASS|FAIL|\n?==|\d+ pass)/.test(String(a[0]))) real(...a); }; }

let fails = 0, checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)?.slice(0, 900)}`}`); };
const rows = async (sql, params) => (await db.query(sql, params)).rows;
const one = async (sql, params) => (await rows(sql, params))[0];
/** Setup only: writes with the triggers off, for a state the proof starts from rather than proves. */
const quiet = async (sql, params) => { await db.exec("SET session_replication_role = replica"); try { return await db.query(sql, params); } finally { await db.exec("SET session_replication_role = origin"); } };
/** One statement as a signed-in member, under their role, grants and RLS. */
const as = async (id, sql, params) => {
  await db.exec(`SET ROLE authenticated; SET request.jwt.claim.role = 'authenticated'; SET request.jwt.claim.sub = '${id}'; SET request.jwt.claims = '{"sub":"${id}","role":"authenticated","aal":"aal1"}'`);
  try { return { r: await rows(sql, params) }; } catch (e) { return { err: e.message }; } finally { await db.exec("RESET ROLE; SET request.jwt.claim.role = ''; SET request.jwt.claim.sub = ''; SET request.jwt.claims = ''"); }
};
const refused = async (name, id, sql, params, why) => { const got = await as(id, sql, params); check(`refused: ${name}`, !!got.err && why.test(got.err), got); };
const did = async (name, id, sql, params) => { const got = await as(id, sql, params); check(name, !got.err, got); return got.r?.[0]; };

const uid = (n) => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const [PAT, ANA, BEN, CAL, DEE, EVE] = [1, 2, 3, 4, 5, 6].map(uid);
for (const [id, name, setupFeePaid] of [[PAT, "Pat Poster", true], [ANA, "Ana Reyes", false], [BEN, "Ben Usher", true], [CAL, "Cal Moss", true], [DEE, "Dee Fontenot", true], [EVE, "Eve Stranger", true]]) {
  const email = `${name.split(" ")[0].toLowerCase()}@pglite-proof.dev`;
  await quiet("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())", [id, email]);
  await quiet(`INSERT INTO public.profiles(user_id, full_name, email, email_verified, stripe_account_id, stripe_payouts_enabled, stripe_charges_enabled, onboarding_fee_paid, terms_version_accepted)
    VALUES ($1, $2, $3, true, $4, true, true, $5, public.current_terms_version())
    ON CONFLICT (user_id) DO UPDATE SET full_name = $2, stripe_account_id = $4, stripe_payouts_enabled = true, stripe_charges_enabled = true, onboarding_fee_paid = $5, email_verified = true`, [id, name, email, `acct_${name.slice(0, 3).toLowerCase()}`, setupFeePaid]);
}

// Payouts as prod has them on 2026-12-30 (bank setup on for everyone, asked for after the hire). The one-time setup fee is
// 0 there today; it is set to $2 here, so the walk shows it is taken once, from the first payout only.
await quiet("UPDATE public.feature_switches SET audience = 'everyone' WHERE key IN ('payout_setup', 'payout_after_hire')");
await quiet("UPDATE public.platform_settings SET onboarding_fee_cents = 200");

/** Time passes: every date on the proof's own rows moves back by `span`. A whole number of days also moves the visit days. */
const CLOCKED = ["jobs", "group_job_helpers", "applications", "payout_transfers", "payment_refunds", "job_tracking", "series_visit_holds", "series_date_offers", "recurring_visit_releases", "recurring_visit_payments"];
const later = async (span) => {
  const days = /^(\d+) days?$/.exec(span)?.[1];
  for (const t of CLOCKED) {
    const cols = await rows("SELECT column_name AS c, data_type AS d FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 AND is_generated = 'NEVER' AND data_type IN ('date', 'timestamp with time zone')", [t]);
    const sets = cols.filter(({ c }) => !(t === "jobs" && c === "date_needed")).map(({ c, d }) => (d === "date" ? `${c} = ${c} - ${days ?? 0}` : `${c} = ${c} - interval '${span}'`));
    if (t === "jobs") {
      sets.push(`date_needed = (date_needed + COALESCE(start_time, '00:00') - interval '${span}')::date`, `start_time = (date_needed + start_time - interval '${span}')::time`);
      if (days) sets.push(`recurrence_days = (SELECT array_agg(((x - ${days}) % 7 + 7) % 7)::smallint[] FROM unnest(recurrence_days) x)`);
    }
    // visit_date is unique per series, so a plain shift can collide with a row not moved yet: step out of the way first.
    if (cols.some(({ c }) => c === "visit_date") && days) await quiet(`UPDATE public.${t} SET visit_date = visit_date + 10000`).then(() => quiet(`UPDATE public.${t} SET visit_date = visit_date - 10000 - ${days}`)), sets.splice(sets.findIndex((s) => s.startsWith("visit_date")), 1);
    await quiet(`UPDATE public.${t} SET ${sets.join(", ")}`);
  }
};
/** Minutes pass inside one day: the stamps move back, the job's own day and hour stay. */
const wait = async (span) => {
  for (const t of CLOCKED) {
    const cols = await rows("SELECT column_name AS c FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 AND is_generated = 'NEVER' AND data_type = 'timestamp with time zone'", [t]);
    await quiet(`UPDATE public.${t} SET ${cols.map(({ c }) => `${c} = ${c} - interval '${span}'`).join(", ")}`);
  }
};
/** The database is what stops a second payment, not Stripe's memory of the first (its keys last 24 hours). */
const stripeForgets = () => stripe.keys.clear();
const payouts = () => { stripeForgets(); return edge.call("process-scheduled-payouts"); };
const release = (who, jobId) => edge.call("create-payment", { as: who, body: { action: "release", jobId } });
const job = (id) => one("SELECT status::text, payment_status, helper_id, helper_completed_at IS NOT NULL AS done, payout_scheduled_at > now() + interval '2 days' AS in_3_days FROM public.jobs WHERE id = $1", [id]);
const sent = (jobId) => stripe.transfers.filter((t) => t.metadata?.job_id === jobId).map((t) => `${t.destination}:${t.amount}`).sort();
/** What a Helpr gets of `share` cents on today's fee (10% + 70c of what they earn), and what the setup costs once. */
const net = (share, setup = 0) => share - Math.round(share * 0.1) - 70 - setup;

/** A job Pat posted, not paid for yet. It starts in `startsIn`. */
async function post(id, title, budget, startsIn, extra = {}) {
  const cols = { id, title, description: "Bring gloves.", category: "yard_work", budget, location: "1 Oak St, Lafayette, LA", customer_id: PAT, status: "open", payment_status: "unpaid", latitude: 30.2, longitude: -92.0, require_photo_proof: false, ...extra };
  const names = Object.keys(cols);
  await quiet(`INSERT INTO public.jobs(${names.join(", ")}, date_needed, start_time, created_at) SELECT ${names.map((_, i) => `$${i + 1}`).join(", ")}, (s AT TIME ZONE 'America/Chicago')::date, (s AT TIME ZONE 'America/Chicago')::time, now() - interval '3 days' FROM (SELECT date_trunc('minute', now() + interval '${startsIn}') AS s) t`, Object.values(cols));
}
/** The checkout, as stripe-webhook records it: the card saved for a series, today's flat Helpr fee, no fee to the poster. */
async function paid(id, cents) {
  const pi = stripe.charge(cents, { customer: "cus_pat", payment_method: "pm_pat", setup_future_usage: "off_session" });
  await quiet("UPDATE public.jobs SET payment_status = 'escrow', stripe_payment_intent_id = $2, helper_fee_percent = 10, helper_fee_flat_cents = 70, customer_fee_amount = 0, sales_tax_amount = 0, sales_tax_rate = 0 WHERE id = $1", [id, pi.id]);
  return pi;
}
const APPLY = "SELECT public.apply_to_job($1, 'I can do it.') AS id";
const apply = async (who, name, jobId) => (await did(`${name} applies`, who, APPLY, [jobId]))?.id;

// ── A crew of three, $100 ─────────────────────────────────────────────────────────────────────────────────────────────
console.log("== CREW: $100, three Helprs");
const CREW = "aaaaaaaa-0000-4000-8000-000000000001";
await post(CREW, "Move a piano", 100, "20 hours", { is_group_job: true, helpers_needed: 3 });
await quiet("INSERT INTO public.applications(job_id, helper_id, status) VALUES ($1, $2, 'pending')", [CREW, ANA]);
const anaApp = (await one("SELECT id FROM public.applications WHERE job_id = $1", [CREW])).id;
const HIRE = "SELECT * FROM public.accept_group_application($1)";
await refused("nobody is hired on a crew job that is not paid for", PAT, HIRE, [anaApp], /not funded yet/);
await refused("nobody can apply to it either", BEN, APPLY, [CREW], /not accepting applications yet/);
const crewCharge = await paid(CREW, 10000);
const [benApp, calApp, deeApp] = [await apply(BEN, "Ben", CREW), await apply(CAL, "Cal", CREW), await apply(DEE, "Dee", CREW)];
await refused("a stranger can't hire on Pat's job", EVE, HIRE, [anaApp], /not_authorized/);
await refused("a Helpr can't put themself on the crew", EVE, "INSERT INTO public.group_job_helpers(job_id, helper_id, share_cents) VALUES ($1, $2, 10000)", [CREW, EVE], /hire_requires_rpc|row-level security|permission denied/);
await did("Pat hires Ana", PAT, HIRE, [anaApp]);
await did("Pat hires Ben", PAT, HIRE, [benApp]);
const third = await did("Pat hires Cal", PAT, HIRE, [calApp]);
check("the crew is full", third?.roster_complete === true && third?.slots_filled === 3, third);
await refused("a fourth Helpr", PAT, HIRE, [deeApp], /roster_full/);
const shares = (await rows("SELECT share_cents FROM public.group_job_helpers WHERE job_id = $1 ORDER BY slot_no", [CREW])).map((r) => r.share_cents);
check("the three shares add up to the $100 exactly", JSON.stringify(shares) === "[3334,3333,3333]", shares);
await refused("Pat can't change the price after paying", PAT, "UPDATE public.jobs SET budget = 10 WHERE id = $1", [CREW], /budget/);
await refused("Ana can't raise her share", ANA, "UPDATE public.group_job_helpers SET share_cents = 9000 WHERE job_id = $1 RETURNING id", [CREW], /share|permission denied|server/);

const DONE = "SELECT public.rpc_group_member_mark_done($1) AS r", WAY = "SELECT public.rpc_group_member_on_the_way($1) AS r", HERE = "SELECT public.rpc_group_member_mark_arrival($1, $2, $3) AS r", OK = "SELECT public.rpc_poster_approve_member($1, $2) AS r", NOSHOW = "SELECT public.rpc_poster_report_member_no_show($1, $2) AS r";
await refused("Ana sets out before she said yes", ANA, WAY, [CREW], /job_not_active|helper_not_confirmed/);
for (const [who, name] of [[ANA, "Ana"], [BEN, "Ben"], [CAL, "Cal"]]) await did(`${name} says yes`, who, "SELECT public.rpc_group_member_confirm($1) AS r", [CREW]);
await refused("Ana sets out the day before", ANA, WAY, [CREW], /on_the_way_too_early/);
await refused("Cal is reported before the start", PAT, NOSHOW, [CREW, CAL], /job_not_started/);
await later("19 hours");
await did("Ana sets out", ANA, WAY, [CREW]);
await did("Ben sets out", BEN, WAY, [CREW]);
await refused("Ana finishes before she arrives", ANA, DONE, [CREW], /completion_requires_confirmed_arrival/);
check("Ana's phone proves she is there", (await did("Ana arrives", ANA, HERE, [CREW, 30.2, -92.0]))?.r.verified === true);
check("Ben's location is off, so nothing is proved", (await did("Ben arrives", BEN, HERE, [CREW, null, null]))?.r.verified === false);
await refused("Ana finishes a minute after arriving", ANA, DONE, [CREW], /completion_min_work_time/);
await refused("Pat confirms Ana's work before it is done", PAT, OK, [CREW, ANA], /helper_not_done/);
await later("95 minutes");
await refused("Ben finishes while his arrival is unproved", BEN, DONE, [CREW], /completion_requires_confirmed_arrival/);
await did("Ana marks her part done", ANA, DONE, [CREW]);
await refused("Ana confirms her own work", ANA, OK, [CREW, ANA], /not_authorized/);
check("Pat can't approve the whole job while the others work", (await release(PAT, CREW)).status !== 200);
await did("Pat confirms Ana's work", PAT, OK, [CREW, ANA]);
await refused("Pat confirms it twice", PAT, OK, [CREW, ANA], /already_approved/);
await refused("Ana can't put a payout in the books", ANA, "INSERT INTO public.payout_transfers(job_id, helper_id, amount_cents, platform_fee_cents, initiated_by) VALUES ($1, $2, 3334, 0, 'system')", [CREW, ANA], /permission denied|row-level security/);
await payouts();
check("nobody is paid before the 3 days are up", sent(CREW).length === 0, sent(CREW));
await did("Pat confirms Ben is there", PAT, "SELECT public.rpc_poster_confirm_member_arrival($1, $2) AS r", [CREW, BEN]);
await later("3 days");
const run1 = await payouts();
check("Ana alone is paid: her $33.34 less 10%, 70c and the one-time $2 setup", JSON.stringify(sent(CREW)) === JSON.stringify([`acct_ana:${net(3334, 200)}`]), { sent: sent(CREW), run1 });
check("the job is still under way and its money still held", ((j) => j.status === "in_progress" && j.payment_status === "escrow")(await job(CREW)), await job(CREW));
await payouts();
check("a second run does not pay Ana again", sent(CREW).length === 1, sent(CREW));
await did("Ben marks his part done", BEN, DONE, [CREW]);
check("the crew is not finished while Cal is still owed", (await job(CREW)).done === false);
const noShow = await did("Pat reports that Cal never came", PAT, NOSHOW, [CREW, CAL]);
check("with Cal gone the crew is finished", noShow?.r.job_complete === true && (await job(CREW)).done === true, noShow);
await refused("Cal marks a part done after he was removed", CAL, DONE, [CREW], /not_on_this_crew/);
check("a stranger can't release the money", (await release(EVE, CREW)).status !== 200);
check("nor can Ben", (await release(BEN, CREW)).status !== 200);
const rel = await release(PAT, CREW);
check("Pat approves the job: done, and the pay is set for 3 days out", rel.body?.bothDone === true && ((j) => j.status === "completed" && j.payment_status === "payout_pending" && j.in_3_days)(await job(CREW)), { rel, job: await job(CREW) });
await payouts();
check("Ben is not paid early", sent(CREW).length === 1, sent(CREW));
await later("4 days");
stripe.unpayable.add("acct_ben");
await payouts();
check("a Helpr whose bank setup broke is not paid, and the job stays open for it", sent(CREW).length === 1 && (await job(CREW)).payment_status === "payout_pending", { sent: sent(CREW), job: await job(CREW) });
stripe.unpayable.clear();
await quiet("UPDATE public.profiles SET stripe_payouts_enabled = true, stripe_charges_enabled = true WHERE user_id = $1", [BEN]);
await quiet("DELETE FROM public.payout_holds WHERE helper_id = $1", [BEN]);
const run2 = await payouts();
check("then Ben is paid his $33.33 less the fee, Ana nothing more, Cal nothing", JSON.stringify(sent(CREW)) === JSON.stringify([`acct_ana:${net(3334, 200)}`, `acct_ben:${net(3333)}`]), { sent: sent(CREW), run2 });
const back = stripe.refunds.filter((r) => r.payment_intent === crewCharge.id);
check("Cal's share goes back to Pat once, less its part of the card fee", back.length === 1 && back[0].amount === 3333 - Math.floor((320 * 3333) / 10000), back);
check("the job is closed as paid", (await job(CREW)).payment_status === "released", await job(CREW));
const books = await one("SELECT count(*)::int AS n, sum(amount_cents)::int AS out, sum(platform_fee_cents)::int AS fee FROM public.payout_transfers WHERE job_id = $1 AND status = 'paid'", [CREW]);
check("the books agree with Stripe to the cent, and no more went out than came in", books.n === 2 && books.out === stripe.transfers.filter((t) => t.metadata.job_id === CREW).reduce((a, t) => a + t.amount, 0) && books.out + back[0].amount <= 10000, books);
await payouts();
check("running it all again moves nothing", sent(CREW).length === 2 && stripe.refunds.filter((r) => r.payment_intent === crewCharge.id).length === 1);

// ── A repeating job, $80 a visit, four weeks ──────────────────────────────────────────────────────────────────────────
console.log("== REPEATING: $80 a visit, once a week for four weeks, dates can be split");
const SERIES = "bbbbbbbb-0000-4000-8000-000000000001";
const dow = async (startsIn) => (await one(`SELECT extract(dow FROM (now() + interval '${startsIn}') AT TIME ZONE 'America/Chicago')::int AS d`)).d;
await post(SERIES, "Mow the lawn", 80, "25 hours", { recurrence_days: [await dow("25 hours")], recurrence_weeks: 4, is_recurring: true, series_split_ok: true });
const firstCharge = await paid(SERIES, 8000);
const dates = async (id = SERIES) => (await rows("SELECT d::text FROM public.jobs j, public.series_visit_dates(j.date_needed, j.recurrence_days, j.recurrence_weeks) d WHERE j.id = $1 ORDER BY 1", [id])).map((r) => r.d);
const [sAna, sBen] = [await apply(ANA, "Ana", SERIES), await apply(BEN, "Ben", SERIES)];
const TAKE = "SELECT public.accept_application($1, now() + interval '20 hours')", YES = "SELECT public.accept_job_offer($1) AS r", CLAIM = "SELECT public.claim_series_dates($1, $2::date[]) AS r", GIVEUP = "SELECT public.give_up_series_dates($1, $2::date[]) AS r", OFFER = "SELECT public.offer_series_dates($1, $2) AS r";
await refused("a stranger hires on the series", EVE, TAKE, [sAna], /not_authorized/);
await did("Pat hires Ana", PAT, TAKE, [sAna]);
await refused("Ben says yes to Ana's offer", BEN, YES, [SERIES], /not_authorized/);
await refused("dates are offered before anyone is hired for good", PAT, OFFER, [SERIES, BEN], /series_not_hired_yet/);
await did("Ana says yes", ANA, YES, [SERIES]);
let [d1, d2, d3, d4] = await dates();
const anaDates = await did("Ana picks weeks 2 and 3", ANA, CLAIM, [SERIES, [d2, d3]]);
check("both are hers", anaDates?.r.claimed.length === 2, anaDates);
await refused("Ben takes a date nobody offered him", BEN, CLAIM, [SERIES, [d4]], /not_authorized/);
await refused("Ana offers Pat's dates to Ben", ANA, OFFER, [SERIES, BEN], /not_authorized/);
await did("Pat offers Ben the open dates", PAT, OFFER, [SERIES, BEN]);
const benDates = await did("Ben asks for weeks 3 and 4", BEN, CLAIM, [SERIES, [d3, d4]]);
check("he gets week 4; week 3 is Ana's", JSON.stringify([benDates?.r.claimed, benDates?.r.taken]) === JSON.stringify([[d4], [d3]]), benDates);
check("a day that is not a visit day is refused", (await did("Ben asks for the first visit's own day", BEN, CLAIM, [SERIES, [d1]]))?.r.refused.length === 1);
const fund = () => { stripeForgets(); return edge.call("charge-recurring-visits"); };
const visits = (id = SERIES) => rows("SELECT id, date_needed::text AS d, helper_id, status::text, payment_status, stripe_payment_intent_id AS pi, budget::float8 AS budget, helper_fee_flat_cents AS flat FROM public.jobs WHERE parent_job_id = $1 ORDER BY date_needed", [id]);
let before = stripe.intents.size;
await fund();
check("no later visit is charged a week ahead", stripe.intents.size === before && (await visits()).length === 0);

/** One Helpr, one visit: the taps from the day-of yes to done, then Pat approves and the pay goes out 3 days later. */
async function workVisit(who, name, id, share) {
  await quiet("UPDATE public.jobs SET helper_dayof_confirmed_at = now() WHERE id = $1", [id]);
  await did(`${name} sets out`, who, "SELECT public.helper_mark_on_the_way($1) AS r", [id]);
  await did(`${name} arrives`, who, "SELECT public.mark_helper_arrival($1, 30.2, -92.0) AS r", [id]);
  await did(`${name} starts working`, who, "UPDATE public.job_tracking SET status = 'working' WHERE job_id = $1 AND helper_id = $2 RETURNING id", [id, who]);
  check("Pat can't approve before the Helpr is done", (await release(PAT, id)).status !== 200);
  await wait("40 minutes");
  await did(`${name} marks it done`, who, "SELECT public.rpc_helper_mark_done($1) AS r", [id]);
  const ok = await release(PAT, id);
  check("Pat approves the visit", ok.body?.bothDone === true && (await job(id)).payment_status === "payout_pending", { ok, job: await job(id) });
  await payouts();
  check("the pay waits its 3 days", sent(id).length === 0, sent(id));
  await later("4 days");
  await payouts();
  check(`${name} is paid $${share / 100} less the fee, once`, JSON.stringify(sent(id)) === JSON.stringify([`acct_${name.toLowerCase()}:${net(share)}`]) && (await job(id)).payment_status === "released", { sent: sent(id), job: await job(id) });
}
await refused("Ana sets out for the first visit the day before", ANA, "SELECT public.helper_mark_on_the_way($1)", [SERIES], /helper_not_dayof_confirmed|on_the_way_too_early/);
await later("1 day");
await workVisit(ANA, "Ana", SERIES, 8000);

// Four days on, week 2 is inside the 3-day window.
[d1, d2, d3, d4] = await dates();
stripe.declineNext = Object.assign(new Error("Your card was declined."), { type: "StripeCardError", code: "card_declined" });
before = stripe.intents.size;
await fund();
check("a declined card books no visit", (await visits()).length === 0 && stripe.intents.size === before, await visits());
const f2 = await fund();
let v = await visits();
check("week 2 is charged once and booked for Ana, its money held", v.length === 1 && v[0].d === d2 && v[0].helper_id === ANA && v[0].status === "accepted" && v[0].payment_status === "escrow" && v[0].pi !== firstCharge.id && stripe.intents.get(v[0].pi)?.amount >= 8000 && v[0].flat === 70, { v, f2, d2 });
before = stripe.intents.size;
await fund();
check("a second run the same day charges nothing", stripe.intents.size === before && (await visits()).length === 1);
await refused("Ben works Ana's visit", BEN, "SELECT public.helper_mark_on_the_way($1)", [v[0].id], /not_the_assigned_helper/);
await refused("Ana gives up a visit that is already paid for", ANA, GIVEUP, [SERIES, [d2]], /not_your_dates/);
await refused("a member writes their own visit into the series", BEN, "INSERT INTO public.jobs(title, description, budget, location, date_needed, customer_id, parent_job_id, helper_id, status, payment_status) VALUES ('x', 'x', 80, 'x', $2, $1, $3, $1, 'accepted', 'escrow')", [BEN, d4, SERIES], /series_locked/);
const gave = await did("Ana gives up week 3", ANA, GIVEUP, [SERIES, [d3]]);
check("week 3 is open again", gave?.r.released[0] === d3, gave);
await refused("Ana gives up Ben's week 4", ANA, GIVEUP, [SERIES, [d4]], /not_your_dates/);
await did("Ben picks week 3 up", BEN, CLAIM, [SERIES, [d3]]);

await later("3 days");
await workVisit(ANA, "Ana", v[0].id, 8000);
// Four days on again: week 3 is inside the window, and it is Ben's now.
[d1, d2, d3, d4] = await dates();
await fund();
v = await visits();
check("week 3 is charged and booked for Ben, who picked it up", v.length === 2 && v[1].d === d3 && v[1].helper_id === BEN && v[1].payment_status === "escrow" && v[1].pi !== v[0].pi, v);
await refused("a stranger ends the series", EVE, "SELECT public.end_recurring_series($1)", [SERIES], /not_authorized/);
const ended = await did("Pat ends the series", PAT, "SELECT public.end_recurring_series($1) AS r", [SERIES]);
check("the visit already paid for still goes ahead", ended?.r.action === "ended" && ended?.r.booked_visits_remaining === 1, ended);
await refused("Ana picks a date on an ended series", ANA, CLAIM, [SERIES, [d4]], /series_ended/);
await later("3 days");
await workVisit(BEN, "Ben", v[1].id, 8000);
before = stripe.intents.size;
await fund();
check("week 4 is never charged once the series has ended", stripe.intents.size === before && (await visits()).length === 2, await visits());
[d1, d2, d3, d4] = await dates();
const late = await edge.admin.from("jobs").insert({ title: "Mow the lawn", description: "x", budget: 80, location: "1 Oak St", date_needed: d4, customer_id: PAT, parent_job_id: SERIES, helper_id: BEN, status: "accepted", payment_status: "escrow" }).select("id");
check("refused: the server itself books a visit after the end", /series_ended/.test(late.error?.message ?? ""), late);
const seriesOut = [SERIES, v[0].id, v[1].id].flatMap(sent);
check("three visits paid out, three charged, one fee each", seriesOut.length === 3 && seriesOut.every((s) => s.endsWith(`:${net(8000)}`)), seriesOut);

// ── A visit of $300 or more: the bank asks the payer, so it waits for Pat to pay it herself ───────────────────────────
console.log("== REPEATING: $350 a visit, paid by hand");
const BIG = "cccccccc-0000-4000-8000-000000000001";
await post(BIG, "Deep clean", 350, "25 hours", { recurrence_days: [await dow("25 hours")], recurrence_weeks: 2, is_recurring: true });
await paid(BIG, 35000);
const bigApp = await apply(DEE, "Dee", BIG);
await did("Pat hires Dee", PAT, TAKE, [bigApp]);
await did("Dee says yes", DEE, YES, [BIG]);
await later("5 days");
const [, big2] = await dates(BIG);
before = stripe.intents.size;
await fund();
const owed = async () => rows("SELECT id, status, amount_cents, visit_date::text AS d, stripe_payment_intent_id AS pi FROM public.recurring_visit_payments WHERE parent_job_id = $1 ORDER BY created_at", [BIG]);
let bill = await owed();
check("the card is not charged and nothing is booked: Pat has a bill to pay", stripe.intents.size === before && (await visits(BIG)).length === 0 && bill.length === 1 && bill[0].status === "pending" && bill[0].d === big2, bill);
await fund();
check("a second run makes no second bill", (await owed()).length === 1);
await refused("Pat marks her own bill paid", PAT, "UPDATE public.recurring_visit_payments SET status = 'paid' WHERE id = $1 RETURNING id", [bill[0]?.id], /permission denied|row-level security/);
const { settleRecurringVisitCheckout } = await edge.load("stripe-webhook/handlers/settleRecurringVisitCheckout.ts");
const pay = async (cents, pi, payer = PAT) => { stripeForgets(); return settleRecurringVisitCheckout({ id: "cs_live_visit", payment_status: "paid", payment_intent: pi.id, amount_total: cents, currency: "usd", metadata: { recurring_visit_payment_id: bill[0].id, payer_id: payer } }, { stripe: edge.stripeClient, supabase: edge.admin, logStep: () => {} }); };
const short = stripe.charge(100);
await pay(100, short);
check("paying the wrong amount books nothing and is given back", (await owed())[0].status === "pending" && stripe.refunds.some((r) => r.payment_intent === short.id), await owed());
const right = stripe.charge(bill[0].amount_cents);
await pay(bill[0].amount_cents, right);
check("paying the bill marks it paid", ((b) => b.status === "paid" && b.pi === right.id)((await owed())[0]), await owed());
before = stripe.intents.size;
await fund();
const bigVisit = (await visits(BIG))[0];
check("the next run books Dee on that payment and charges nothing more", stripe.intents.size === before && bigVisit?.helper_id === DEE && bigVisit?.pi === right.id && bigVisit?.payment_status === "escrow" && (await owed())[0].status === "funded", { bigVisit, bill: await owed() });
await later("3 days");
await workVisit(DEE, "Dee", bigVisit.id, 35000);

check("nothing in either half asked Stripe for the same Helpr's pay twice", new Set(stripe.transfers.map((t) => `${t.metadata.job_id}:${t.destination}`)).size === stripe.transfers.length, stripe.transfers.length);
console.log(`${checks - fails} pass, ${fails} fail`);
process.exit(fails ? 1 : 0);
