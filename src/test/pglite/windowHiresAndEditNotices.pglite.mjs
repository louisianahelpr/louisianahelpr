#!/usr/bin/env node
/**
 * PGlite proof for 20261228084542. JPO-09: any day of an "any day this week" job can be hired for while it is still
 * ahead. JPO-18: a new day, time or place always reaches the people who applied. Every migration replayed.
 *
 *   node src/test/pglite/windowHiresAndEditNotices.pglite.mjs                     # GREEN (the migration applied 3x)
 *   NEW_MIGRATION=skip node src/test/pglite/windowHiresAndEditNotices.pglite.mjs  # RED
 */
import { readFileSync } from "node:fs";
import { allMigrationsDb, MIGRATIONS_DIR } from "./lib/allMigrations.mjs";

const MIG = "20261228084542_hire_any_day_of_the_window_and_edit_notices.sql";
const skip = process.env.NEW_MIGRATION === "skip";
const db = await allMigrationsDb({ before: "20261228084542" });
if (!skip) for (let i = 0; i < 3; i++) await db.exec(readFileSync(MIGRATIONS_DIR + MIG, "utf8"));

let fails = 0, checks = 0;
const check = (name, ok, got) => { checks++; if (!ok) fails++; console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: got ${JSON.stringify(got)?.slice(0, 300)}`}`); };
const uid = (n) => `${String(n).repeat(8)}-0000-4000-8000-000000000000`;
const [ANN, BEN, CAT] = [1, 2, 3].map(uid);
const q = async (sql, p = []) => (await db.query(sql, p)).rows;
async function as(sub, sql, params = []) {
  await db.exec("BEGIN");
  try {
    await db.query("SELECT set_config('request.jwt.claim.sub', $1, true), set_config('request.jwt.claim.role', 'authenticated', true), set_config('request.jwt.claims', $2, true)", [sub, JSON.stringify({ sub, role: "authenticated", aal: "aal1" })]);
    await db.exec("SET LOCAL ROLE authenticated");
    const { rows } = await db.query(sql, params);
    await db.exec("COMMIT");
    return { rows };
  } catch (e) {
    await db.exec("ROLLBACK");
    return { err: e.message };
  }
}

await db.exec("SET session_replication_role = replica");
for (const [id, name, i] of [[ANN, "Ann Arceneaux", 1], [BEN, "Ben Breaux", 2], [CAT, "Cat Comeaux", 3]]) {
  await db.query("INSERT INTO auth.users(id, email, email_confirmed_at) VALUES ($1, $2, now())", [id, `u${i}@example.test`]);
  await db.query(`INSERT INTO public.profiles(user_id, full_name, email, email_verified, parish, stripe_account_id, stripe_payouts_enabled, idv_status, stripe_identity_verified)
    VALUES ($1, $2, $3, true, 'Lafayette', 'acct_' || $4::text, true, 'verified', true)
    ON CONFLICT (user_id) DO UPDATE SET full_name = excluded.full_name, email_verified = true, stripe_account_id = excluded.stripe_account_id,
      stripe_payouts_enabled = true, idv_status = 'verified', stripe_identity_verified = true`, [id, name, `u${i}@example.test`, String(i)]);
}
await db.query("UPDATE public.profiles SET terms_version_accepted = public.current_terms_version(), terms_accepted_at = now()");
await db.exec("SET session_replication_role = origin");

const today = (await q("SELECT (now() AT TIME ZONE 'America/Chicago')::date::text AS d"))[0].d;
const day = (n) => { const d = new Date(`${today}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
let n = 0;
/** An open, paid "any day this week" job whose first day was yesterday, with one applicant. */
async function job(over = {}, applicant = BEN) {
  const row = {
    id: `bbbbbbbb-0000-4000-8000-${String(++n).padStart(12, "0")}`, title: `Rake leaves ${n}`, description: "x", category: "yard_work", budget: 60,
    location: "1 Oak St, Lafayette, LA 70501", parish: "Lafayette", customer_id: ANN, status: "open", payment_status: "escrow",
    date_needed: day(-1), date_window_end: day(5), start_time: "09:00", is_flexible_schedule: true, created_at: new Date(Date.now() - 3 * 864e5).toISOString(), ...over,
  };
  const keys = Object.keys(row);
  await db.exec("SET session_replication_role = replica");
  await db.query(`INSERT INTO public.jobs(${keys.join(",")}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(",")})`, Object.values(row));
  if (applicant) await db.query("INSERT INTO public.applications(job_id, helper_id, status) VALUES ($1, $2, 'pending')", [row.id, applicant]);
  await db.exec("SET session_replication_role = origin");
  const app = applicant ? (await q("SELECT id FROM public.applications WHERE job_id = $1", [row.id]))[0].id : null;
  return { id: row.id, app };
}
const quietly = async (work) => { await db.exec("SET session_replication_role = replica"); try { return await work(); } finally { await db.exec("SET session_replication_role = origin"); } };
const row = async (id) => (await q("SELECT *, date_needed::text AS d, date_window_end::text AS w FROM public.jobs WHERE id = $1", [id]))[0];
const hire = (app, d, who = ANN) => as(who, "SELECT public.accept_application_on_day($1, $2::date, now() + interval '4 hours', 'See you then')", [app, d]);

// JPO-09 -------------------------------------------------------------------------------------------------------------
for (const [name, d] of [["tomorrow", day(1)], ["a day in the middle", day(3)], ["the last day", day(5)]]) {
  const w = await job();
  const res = await hire(w.app, d);
  const got = await row(w.id);
  check(`the first day has gone: hired for ${name}`, !res.err && got.status === "accepted" && got.helper_id === BEN && got.d === d && got.w === null, res.err ?? got);
}
let j = await job({ date_needed: day(1) });
let r = await hire(j.app, day(1));
check("the first day, still ahead, is hired for as before", !r.err && (await row(j.id)).d === day(1), r);
j = await job();
r = await hire(j.app, day(2));
await db.query("UPDATE public.jobs SET response_deadline = now() - interval '1 minute' WHERE id = $1", [j.id]);
await db.query("SELECT public.expire_unanswered_offers()");
let x = await row(j.id);
check("an offer nobody accepts gives the other days back", x.status === "open" && x.d === day(-1) && x.w === day(5), { r, d: x.d, w: x.w, s: x.status });
j = await job();
check("a day after the window is refused", /day_not_in_window/.test((await hire(j.app, day(6))).err ?? ""));
check("a day that has gone is refused", /job_starts_too_soon/.test((await hire(j.app, day(-1))).err ?? ""));
check("a stranger cannot hire on it", /not_authorized/.test((await hire(j.app, day(2), CAT)).err ?? ""));
check("a refusal changes nothing", (await row(j.id)).d === day(-1) && (await row(j.id)).w === day(5));
j = await job({ date_window_end: null, date_needed: day(2) });
check("a one-day job keeps its day", /day_not_in_window/.test((await hire(j.app, day(3))).err ?? ""));

const offer = { offered_to_helper_id: BEN, direct_offer_status: "pending", direct_offer_expires_at: new Date(Date.now() + 5 * 3600e3).toISOString() };
j = await job(offer, null);
await db.query("INSERT INTO public.applications(job_id, helper_id, status) VALUES ($1, $2, 'pending')", [j.id, CAT]);
r = await as(BEN, "SELECT public.respond_to_direct_offer($1, true)", [j.id]);
x = await row(j.id);
check("a direct offer on it is accepted after the first day, for a day at least 24 hours ahead", !r.err && x.helper_id === BEN && [day(1), day(2)].includes(x.d), r.err ?? x.d);
check("nobody is told the poster changed the job", (await q("SELECT 1 FROM public.notifications WHERE job_id = $1 AND title LIKE '%changed'", [j.id])).length === 0);
j = await job({ ...offer, payment_status: "unpaid", date_needed: day(0), start_time: "00:01" }, null);
await db.query("UPDATE public.jobs SET payment_status = 'held' WHERE id = $1", [j.id]);
x = await row(j.id);
check("its clock runs past the first day's start", new Date(x.direct_offer_expires_at) > new Date(), x.direct_offer_expires_at);

// Review F1: the Helpr's yes sets the day, so it is never one the poster can only leave for a fee while another is free.
const clock = async (minutes) => (await q("SELECT to_char((now() AT TIME ZONE 'America/Chicago') + make_interval(mins => $1), 'HH24:MI') AS t", [minutes]))[0].t;
// Free of every earlier booking in this file, unless the case is about them.
const freeBen = () => quietly(() => db.query("UPDATE public.jobs SET helper_completed_at = now() WHERE helper_id = $1", [BEN]));
const accept = async (over, keep = false) => {
  if (!keep) await freeBen();
  const w = await job({ ...offer, budget: 200, date_needed: day(0), ...over }, null);
  const res = await as(BEN, "SELECT public.respond_to_direct_offer($1, true) AS r", [w.id]);
  return { ...w, err: res.err, day: res.rows?.[0]?.r?.booked_day, row: await row(w.id) };
};
let a = await accept({ start_time: null });
check("any time, window from today: not today and not tomorrow (its midnight is under 24 h), the day after", !a.err && a.row.d === day(2) && a.day === day(2) && a.row.w === null, a.err ?? a.row.d);
const said = await q("SELECT user_id, title, message, link FROM public.notifications WHERE job_id = $1 AND title = 'The day is set'", [a.id]);
const label = (await q("SELECT to_char($1::date, 'Dy, Mon FMDD') AS l", [day(2)]))[0].l;
check("both people are told the day", said.length === 2 && said.every((m) => m.message.endsWith(`is booked for ${label}.`)) && said.some((m) => m.user_id === ANN && m.link.startsWith("/posts")) && said.some((m) => m.user_id === BEN && m.link.startsWith("/jobs/")), said);
r = await as(ANN, "SELECT public.poster_cancel_job($1, 'changed my mind') AS r", [a.id]);
let c = (await q("SELECT status::text AS s, COALESCE(cancellation_fee, 0)::float AS fee FROM public.jobs WHERE id = $1", [a.id]))[0];
const strikes = async () => (await q("SELECT count(*)::int AS n FROM public.user_violations WHERE user_id = $1", [ANN]))[0].n;
check("the poster cancels at once: no fee and no strike", !r.err && c.s === "cancelled" && c.fee === 0 && (await strikes()) === 0, { r, c, s: await strikes() });
a = await accept({ start_time: await clock(3) });
check("a start 3 minutes away: tomorrow at that time (24 h and 3 min), never today", a.row.d === day(1), a.err ?? a.row.d);
a = await accept({ start_time: await clock(-3) });
check("a start 3 minutes ago: tomorrow is under 24 h, so the day after", a.row.d === day(2), a.err ?? a.row.d);
a = await accept({ start_time: null, date_needed: day(-4), date_window_end: day(1) });
check("no day is 24 h away: the last one still ahead", a.row.d === day(1), a.err ?? a.row.d);
a = await accept({ start_time: null, date_needed: day(-6), date_window_end: day(0) });
check("only today is left: today", a.row.d === day(0), a.err ?? a.row.d);
a = await accept({ start_time: null, date_needed: day(4), date_window_end: day(6) });
check("a window later in the week books its first day", a.row.d === day(4), a.err ?? a.row.d);
a = await accept({ date_needed: day(1), date_window_end: null });
check("a one-day offer keeps its day and sends no extra notice", a.row.d === day(1) && (await q("SELECT 1 FROM public.notifications WHERE job_id = $1 AND title = 'The day is set'", [a.id])).length === 0, a.err ?? a.row.d);
// Review N3: a day they already have a job at that time is passed over while another is free.
const busy = (d, start, over = {}) => job({ status: "accepted", helper_id: BEN, helper_confirmed_at: new Date().toISOString(), date_needed: d, date_window_end: null, start_time: start, estimated_hours: 2, ...over }, null);
const late = await clock(30);
await freeBen();
const booked1 = await busy(day(1), late);
a = await accept({ start_time: late }, true);
check("busy at that time tomorrow: the day after", a.row.d === day(2), a.err ?? a.row.d);
await db.query("UPDATE public.jobs SET start_time = (start_time - interval '3 hours')::time WHERE id = $1", [booked1.id]);
await quietly(() => db.query("DELETE FROM public.jobs WHERE id = $1", [a.id]));
a = await accept({ start_time: late }, true);
check("busy earlier that day, not at that time: still tomorrow", a.row.d === day(1), a.err ?? a.row.d);
await db.query("UPDATE public.jobs SET helper_completed_at = now() WHERE helper_id = $1", [BEN]);
const all3 = [await busy(day(0), late), await busy(day(1), late), await busy(day(2), late)];
a = await accept({ start_time: late, date_window_end: day(2) }, true);
check("busy every day: the first day at least 24 hours off, as before", a.row.d === day(1), a.err ?? a.row.d);
await db.query("UPDATE public.jobs SET helper_completed_at = now() WHERE helper_id = $1", [BEN]);

// Review N2: the yes is to the day on the card, and to no other.
const shown = async (id) => (await as(BEN, "SELECT public.my_direct_offer_day($1) AS d", [id])).rows?.[0]?.d?.day;
const clash = async (id) => (await as(BEN, "SELECT public.my_direct_offer_day($1) AS d", [id])).rows?.[0]?.d?.clash;
const yes = (id, d) => as(BEN, "SELECT public.accept_direct_offer_on_day($1, $2::date) AS r", [id, d]);
const weekOffer = (over = {}) => job({ ...offer, date_needed: day(0), start_time: null, ...over }, null);
// Review N7: notice first, then the clash. [what, hours to today's start, busy days, last day, the day, its clash]
const feeOf = async (id) => { await as(ANN, "SELECT public.poster_cancel_job($1, 'changed my mind')", [id]); return (await q("SELECT COALESCE(cancellation_fee, 0)::float AS f FROM public.jobs WHERE id = $1", [id]))[0].f; };
const hourOfDay = Number((await clock(0)).slice(0, 2)), room = hourOfDay < 19; // 3 hours from now is still today
for (const [what, minutes, busyDays, last, want, wantClash, fee] of [
  ["the reviewer's case: today starts in 30 minutes, busy tomorrow", 30, [1], 1, 1, true, 0],
  ["3 hours away and free, tomorrow has a clash: tomorrow, free to cancel, the clash said", 180, [1], 1, 1, true, 0],
  ["a free day later in the week beats both", 180, [1], 2, 2, false, 0],
  ["busy every day but this one, 3 hours off: still the first day with 24 hours", 180, [1, 2], 2, 1, true, 0],
  ["only today is left, 3 hours off: today, and cancelling costs the poster 25%", 180, [], 0, 0, false, 50],
  ["only today is left, 30 minutes off: today, 50%", 30, [], 0, 0, false, 100],
]) {
  if (!room) { console.log("SKIP (run before 7 PM Louisiana time)", what); continue; }
  await freeBen();
  const at = await clock(minutes);
  for (const n of busyDays) await busy(day(n), at);
  const w = await job({ ...offer, budget: 200, date_needed: day(0), date_window_end: last === 0 ? day(0) : day(last), start_time: at, ...(last === 0 ? { date_needed: day(-1) } : {}) }, null);
  const d = await shown(w.id), k = await clash(w.id);
  const res = await yes(w.id, d), got = await row(w.id);
  check(what, d === day(want) && k === wantClash && !res.err && got.d === d, { d, k, res, booked: got.d });
  const f = await feeOf(w.id);
  check(`  cancelled at once it costs the poster $${fee}`, f === fee, f);
}
// The start is one hour of the day, so between 2 and 24 hours off there is only ever one day: nothing to weigh there.
if (room && hourOfDay >= 4) {
  await freeBen();
  const soon = await clock(-120); // today's has gone; tomorrow's is 22 hours off
  await busy(day(1), soon);
  const w = await job({ ...offer, date_needed: day(0), date_window_end: day(1), start_time: soon }, null);
  check("tomorrow, 22 hours off with a clash, is the only day left: it is booked and the clash is said", (await shown(w.id)) === day(1) && (await clash(w.id)) === true, [await shown(w.id), await clash(w.id)]);
}
await freeBen();

j = await weekOffer();
check("the card's day is the day a yes books", (await shown(j.id)) === day(2), await shown(j.id));
check("nobody else is told it", (await as(CAT, "SELECT public.my_direct_offer_day($1) AS d", [j.id])).rows[0]?.d == null);
r = await yes(j.id, day(1));
check("a yes to another day is refused and books nothing", /offer_day_changed/.test(r.err ?? "") && (await row(j.id)).status === "open", r);
r = await yes(j.id, null);
check("so is a yes to no day", /offer_day_changed/.test(r.err ?? ""), r);
r = await yes(j.id, day(2));
check("a yes to the day shown books that day", !r.err && (await row(j.id)).d === day(2) && (await row(j.id)).status === "accepted", r);
check("and leaves nothing waiting", (await q("SELECT 1 FROM public.job_accept_pending WHERE job_id = $1", [j.id])).length === 0);
j = await weekOffer({ payment_status: "held" });
r = await yes(j.id, day(1));
check("a held card: the wrong day is refused before the charge is asked for", /offer_day_changed/.test(r.err ?? ""), r);
r = await yes(j.id, day(2));
check("a held card: the right day asks for the charge", /payment_not_captured/.test(r.err ?? ""), r);
await quietly(() => db.query("UPDATE public.jobs SET payment_status = 'escrow' WHERE id = $1", [j.id]));
r = await yes(j.id, day(1));
check("charged by nobody just now: the old day is still refused", /offer_day_changed/.test(r.err ?? ""), r);
await quietly(() => db.query("INSERT INTO public.job_card_holds(job_id, amount_cents, state, stripe_mode, stripe_customer_id) VALUES ($1, 6000, 'captured', 'test', 'cus_x')", [j.id]));
r = await yes(j.id, day(1));
check("the card was just charged for this yes: the day shown is kept, never a charge with no hire", !r.err && (await row(j.id)).d === day(1), r);
// The yes that waits on bank or ID setup.
const setup = (on) => quietly(() => db.query("UPDATE public.profiles SET stripe_payouts_enabled = $2 WHERE user_id = $1", [BEN, on]));
const finish = () => db.query("UPDATE public.profiles SET stripe_payouts_enabled = true WHERE user_id = $1", [BEN]);
await setup(false);
j = await weekOffer();
r = await yes(j.id, day(2));
check("with setup unfinished the yes waits, with its day", r.rows?.[0]?.r?.action === "pending_setup" && (await q("SELECT agreed_day::text AS d FROM public.job_accept_pending WHERE job_id = $1", [j.id]))[0]?.d === day(2), r);
await finish();
check("setup done, same day: booked for it", (await row(j.id)).status === "accepted" && (await row(j.id)).d === day(2), await row(j.id));
await setup(false);
j = await weekOffer();
await yes(j.id, day(2));
await quietly(() => db.query("UPDATE public.job_accept_pending SET agreed_day = $2 WHERE job_id = $1", [j.id, day(1)])); // a day later, day(1) is what they said yes to
await finish();
const told2 = await q("SELECT title, link FROM public.notifications WHERE job_id = $1 AND user_id = $2", [j.id, BEN]);
check("setup done, but that day is no longer it: not booked, the yes ends, they are told once, the offer stays", (await row(j.id)).status === "open" && (await row(j.id)).direct_offer_status === "pending" && (await q("SELECT 1 FROM public.job_accept_pending WHERE job_id = $1", [j.id])).length === 0 && told2.filter((m) => m.title === "The day changed").length === 1, told2);
r = await yes(j.id, await shown(j.id));
check("and a new yes to the new day books it", !r.err && (await row(j.id)).status === "accepted", r);
j = await job({ ...offer, date_needed: day(3), date_window_end: null }, null);
r = await yes(j.id, null);
check("a one-day offer needs no day", !r.err && (await row(j.id)).d === day(3), r);
const [priv] = await q("SELECT has_function_privilege('anon', 'public.accept_direct_offer_on_day(uuid,date)', 'EXECUTE') AS a, has_function_privilege('authenticated', 'public.end_accepts_whose_day_changed(uuid)', 'EXECUTE') AS b, has_function_privilege('authenticated', 'public.helpr_busy_at(uuid,date,time without time zone,numeric)', 'EXECUTE') AS c");
check("only the offered Helpr's own calls are open", !priv.a && !priv.b && !priv.c, priv);
// The ordinary hire: the POSTER picks the day, and that day is what is booked.
j = await job({ date_needed: day(0), start_time: null });
r = await hire(j.app, day(1));
check("a hire books the day the poster picked", !r.err && (await row(j.id)).d === day(1), r);
// A crew seat has no window to choose from.
check("a crew job cannot carry a window", /window/.test(await quietly(() => db.query("INSERT INTO public.jobs(title, description, category, budget, customer_id, is_group_job, helpers_needed, date_needed, date_window_end) VALUES ('c', 'c', 'moving', 100, $1, true, 3, $2, $3)", [ANN, day(1), day(5)])).then(() => "", (e) => e.message)));

// JPO-18 -------------------------------------------------------------------------------------------------------------
const told = async (id) => (await q("SELECT message FROM public.notifications WHERE job_id = $1 AND user_id = $2 AND title = 'A job you applied to changed' ORDER BY created_at", [id, BEN])).map((m) => m.message);
j = await job({ date_needed: day(4), date_window_end: null, is_flexible_schedule: false });
const edit = (sql, p = []) => as(ANN, `UPDATE public.jobs SET ${sql} WHERE id = '${j.id}'`, p);
r = await edit("title = 'Rake the leaves'");
check("a wording fix tells them once", (await told(j.id)).length === 1, r.err ?? await told(j.id));
await edit("description = 'Front yard'");
check("a second wording fix in the hour stays quiet", (await told(j.id)).length === 1, await told(j.id));
r = await edit("date_needed = $1", [day(6)]);
check("a new day in the same hour is told", (await told(j.id)).length === 2 && /the date and time/.test((await told(j.id))[1]), r.err ?? await told(j.id));
r = await edit("start_time = '14:00'");
check("so is a new time, minutes later, and it says when", (await told(j.id)).length === 3 && /It's now \w{3}, \w{3} \d+ at 2 PM\./.test((await told(j.id))[2]), r.err ?? await told(j.id));
r = await edit("location = '5 Elm St, Lafayette, LA 70501'");
check("and a new place", (await told(j.id)).length === 4 && /the place/.test((await told(j.id))[3]), r.err ?? await told(j.id));

// Review F3: the last notice is always the true one.
j = await job({ date_needed: day(4), date_window_end: null, is_flexible_schedule: false });
const L = async (d) => (await q("SELECT to_char($1::date, 'Dy, Mon FMDD') AS l", [d]))[0].l;
const errs = [];
// Two seconds apart: the quickest a person can save two edits.
const pause = () => new Promise((done) => setTimeout(done, 2000));
for (const d of [day(6), day(5), day(6), day(5)]) { await pause(); errs.push((await edit("date_needed = $1", [d])).err); }
let all = await told(j.id);
check("a day moved back and forth in one minute: four notices, four different texts, the last one true", all.length === 4 && new Set(all).size === 4 && all[3].includes(`It's now ${await L(day(5))}`), { errs, all });
await pause();
await edit("location = '9 Elm St, Lafayette, LA 70501'");
await pause();
await edit("location = '11 Elm St, Lafayette, LA 70501'");
all = await told(j.id);
check("two new addresses are two notices", all.length === 6 && all[4] !== all[5], all);

console.log(`${checks - fails}/${checks} passed`);
process.exit(fails ? 1 : 0);
